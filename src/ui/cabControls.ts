// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { Notch } from '../types';
import { PHONE, viewPoint } from '../phone';
import { CAB_REST_PITCH, type CabAction, type CabCockpit, type CabLook } from '../world/cabCockpit';

export interface CabControlCallbacks {
  /** A control was pressed. The lever reports through `onNotch` instead. */
  onAction: (action: CabAction) => void;
  onHorn: (down: boolean) => void;
  onNotch: (n: Notch) => void;
  getNotch: () => Notch;
}

const YAW_LIMIT = 2.45;
const PITCH_MIN = -1.15;
const PITCH_MAX = 0.75;
/** Radians per second while an arrow key is held. */
const KEY_TURN = 1.7;
const HINT_KEY = 'kochi_metro_cab_hint_v1';
/** On a phone the buttons cover what the desk offers, so the driver looks up at the track. */
const REST_PITCH = PHONE ? 0.08 : CAB_REST_PITCH;
/** Low enough for every control on the desk to be in view. */
const DESK_PITCH = -0.75;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Looking round the cab and working its controls with a mouse or finger. */
export class CabControls {
  readonly look: CabLook = { yaw: 0, pitch: REST_PITCH };
  private deskNear = false;
  private readonly goal: CabLook = { yaw: 0, pitch: REST_PITCH };
  private mode: 'on' | 'paused' | 'off' = 'off';
  private active = false;
  private pointer: { id: number; x: number; y: number; mode: 'look' | 'lever' | 'button'; notch: Notch } | null = null;
  private hornHeld = false;
  private readonly keys = new Set<string>();
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tip: HTMLDivElement;
  private readonly centreBtn: HTMLButtonElement;
  private readonly hint: HTMLDivElement;
  private hintDone = PHONE;
  /** Keeps the first tip away while there is no time to read it. */
  noTip = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    container: HTMLElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly cab: CabCockpit,
    private readonly cb: CabControlCallbacks
  ) {
    this.tip = document.createElement('div');
    this.tip.className =
      'hidden pointer-events-none fixed z-20 glass-pill rounded-lg px-2.5 py-1 text-xs font-semibold text-white whitespace-nowrap';
    this.centreBtn = document.createElement('button');
    this.centreBtn.id = 'cab-look-ahead';
    this.centreBtn.className =
      'hidden pointer-events-auto cursor-pointer fixed z-20 bottom-28 left-1/2 -translate-x-1/2 glass-pill hover:bg-white/15 rounded-full px-4 py-2 text-xs font-bold text-white';
    this.centreBtn.innerHTML = 'Look ahead <kbd class="ml-1 px-1 py-0.5 rounded bg-white/15 font-mono">V</kbd>';
    this.centreBtn.addEventListener('click', () => this.recentre());
    this.hint = document.createElement('div');
    // No wider than the room between the keys on the left, 289 px with their margin, and the same on the right
    this.hint.className =
      'hidden pointer-events-none fixed z-20 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 lg:max-w-[calc(100vw-602px)] glass-pill rounded-xl px-4 py-2 text-sm font-semibold text-white text-center';
    this.hint.textContent = 'Drag to look around, or press V to look down at the desk. Click its controls to use them.';
    container.append(this.tip, this.centreBtn, this.hint);
    try {
      this.hintDone ||= localStorage.getItem(HINT_KEY) === '1';
    } catch {
      // Storage can be blocked; the hint then shows once per visit
    }

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(ev, (e) => {
        if (this.pointer?.id === e.pointerId) this.release();
      });
    }
    canvas.addEventListener('pointerleave', () => this.showTip(null));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.release();
    });
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        this.keys.add(e.code);
        this.dismissHint();
      } else if (e.code === 'KeyV' && !e.repeat) {
        // Down to the whole desk from the resting view, and back to it from anywhere else
        if (this.lookingAway) this.recentre();
        else this.goal.pitch = DESK_PITCH;
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  /** `paused` keeps the gaze where it is but ignores input. */
  setMode(mode: 'on' | 'paused' | 'off'): void {
    if (mode === this.mode) return;
    this.mode = mode;
    const on = mode === 'on';
    this.active = on;
    this.canvas.style.touchAction = on ? 'none' : '';
    this.canvas.style.cursor = '';
    this.release();
    this.keys.clear();
    this.showTip(null);
    this.hint.classList.toggle('hidden', !on || this.hintDone || this.noTip);
    if (!on) this.centreBtn.classList.add('hidden');
    if (mode === 'off') {
      this.recentre();
      Object.assign(this.look, this.goal);
    }
  }

  /** True while the displays are in view, so the HUD need not repeat them. */
  get facingDesk(): boolean {
    return Math.abs(this.look.yaw) < 0.3 && Math.abs(this.look.pitch - CAB_REST_PITCH) < 0.16;
  }

  update(dt: number): void {
    if (!this.active) return;
    if (this.keys.has('ArrowLeft')) this.goal.yaw = clamp(this.goal.yaw + KEY_TURN * dt, -YAW_LIMIT, YAW_LIMIT);
    if (this.keys.has('ArrowRight')) this.goal.yaw = clamp(this.goal.yaw - KEY_TURN * dt, -YAW_LIMIT, YAW_LIMIT);
    const k = 1 - Math.exp(-dt * 14);
    this.look.yaw += (this.goal.yaw - this.look.yaw) * k;
    this.look.pitch += (this.goal.pitch - this.look.pitch) * k;
    this.centreBtn.classList.toggle('hidden', !this.lookingAway);
  }

  /** The gaze is down on the desk, where the small lettering is and little of the scenery. */
  get atDesk(): boolean {
    return (this.deskNear = this.look.pitch < (this.deskNear ? -0.5 : -0.6));
  }

  private get lookingAway(): boolean {
    return Math.abs(this.goal.yaw) > 0.3 || Math.abs(this.goal.pitch - REST_PITCH) > 0.3;
  }

  private recentre(): void {
    this.goal.yaw = 0;
    this.goal.pitch = REST_PITCH;
  }

  private pick(e: PointerEvent): THREE.Intersection | null {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    this.ray.setFromCamera(this.ndc, this.camera);
    return this.ray.intersectObjects(this.cab.targets, false)[0] ?? null;
  }

  private down(e: PointerEvent): void {
    if (!this.active || this.pointer || e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.dismissHint();
    const hit = PHONE ? null : this.pick(e);
    const spot = hit && this.cab.hotspotOf(hit.object);
    this.pointer = { id: e.pointerId, ...viewPoint(e), mode: spot ? 'button' : 'look', notch: 0 };
    if (!hit || !spot) {
      this.canvas.style.cursor = 'grabbing';
      this.showTip(null);
      return;
    }
    this.cab.setPressed(spot.action);
    if (spot.action === 'lever') {
      const chosen = this.cab.notchAt(hit);
      this.pointer.mode = 'lever';
      this.pointer.notch = chosen ?? this.cb.getNotch();
      if (chosen !== null && chosen !== this.cb.getNotch()) this.cb.onNotch(chosen);
    } else if (spot.action === 'horn') {
      this.hornHeld = true;
      this.cb.onHorn(true);
    } else {
      this.cb.onAction(spot.action);
      // Turned once and done with, so its tip goes as well
      if (spot.action === 'key') this.showTip(null);
    }
  }

  private move(e: PointerEvent): void {
    if (!this.active) return;
    const p = this.pointer;
    if (!p) {
      if (e.pointerType !== 'mouse') return;
      const hit = this.pick(e);
      const spot = hit && this.cab.hotspotOf(hit.object);
      this.cab.setHover(spot?.action ?? null);
      this.canvas.style.cursor = !spot ? 'grab' : spot.action === 'lever' ? 'ns-resize' : 'pointer';
      this.showTip(spot ? { text: spot.label, key: spot.key, x: e.clientX, y: e.clientY } : null);
      return;
    }
    if (p.id !== e.pointerId) return;
    if (p.mode === 'look') {
      // The view follows the hand: one pixel of drag is one pixel of scene at the centre
      const perPx = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.canvas.clientHeight;
      const at = viewPoint(e);
      this.goal.yaw = clamp(this.goal.yaw + (at.x - p.x) * perPx, -YAW_LIMIT, YAW_LIMIT);
      this.goal.pitch = clamp(this.goal.pitch + (at.y - p.y) * perPx, PITCH_MIN, PITCH_MAX);
      p.x = at.x;
      p.y = at.y;
    } else if (p.mode === 'lever') {
      const n = this.cab.dragNotch(p.notch, p.y - e.clientY, this.camera, this.canvas.clientHeight);
      if (n !== this.cb.getNotch()) this.cb.onNotch(n);
    }
  }

  private release(): void {
    const id = this.pointer?.id;
    this.pointer = null;
    if (id !== undefined && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    if (this.hornHeld) {
      this.hornHeld = false;
      this.cb.onHorn(false);
    }
    this.cab.setPressed(null);
    if (this.active) this.canvas.style.cursor = 'grab';
  }

  private showTip(t: { text: string; key: string; x: number; y: number } | null): void {
    this.tip.classList.toggle('hidden', !t);
    if (!t) {
      this.cab.setHover(null);
      return;
    }
    this.tip.textContent = t.key ? `${t.text} · ${t.key}` : t.text;
    this.tip.style.left = `${Math.min(t.x + 14, window.innerWidth - this.tip.offsetWidth - 8)}px`;
    this.tip.style.top = `${t.y - 36}px`;
  }

  private dismissHint(): void {
    if (this.hintDone) return;
    this.hintDone = true;
    this.hint.classList.add('hidden');
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // Not remembered; harmless
    }
  }
}

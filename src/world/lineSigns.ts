// SPDX-License-Identifier: GPL-3.0-or-later
//
// Starter signals and speed boards along a line, shared by the Blue Line and the pink line.
import * as THREE from 'three';
import { starterSignalS } from '../sim/berth';
import type { SlowZone, TrackSpline } from '../sim/spline';
import type { StationData } from '../types';
import { platformZone } from './corridor';
import { GeoBatch, at, canvasTexture, frameAt } from './geoKit';

/** What a signal shows: amber only counts down to the start of a race. */
export interface SignalLights {
  red: boolean;
  amber: boolean;
  green: boolean;
}

export interface LineSigns {
  group: THREE.Group;
  update: (
    worldS: number,
    targetStationIdx: number,
    holdRedSignal: boolean,
    scoredIndices: ReadonlySet<number>,
    reversed: boolean,
    held?: ReadonlySet<string>,
    race?: SignalLights
  ) => void;
  /** Puts up the boards of a limit that holds for the first drive only, or hides them. */
  setLesson: (zone: SlowZone | null) => void;
  /** The lights of the signal at the head of a station's platform. */
  lightsOf: (stationIdx: number, reversed: boolean) => THREE.Object3D[];
  dispose: () => void;
}

export interface LineSignOptions {
  /** Speed boards stand this far from the middle of the deck, on the driver's left. */
  boardLateralM?: number;
  /** Chainage where the line's own speed boards begin. */
  boardsFrom?: number;
  /** Also signal the departure beyond the last station, for trains that turn back there. */
  turnback?: boolean;
}

function makeSpeedSignTexture(limitKmh: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#dc2626';
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 50px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(limitKmh), 64, 67);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface StarterSignal {
  s: number;
  stationIdx: number;
  reversed: boolean;
  green: THREE.MeshBasicMaterial;
  red: THREE.MeshBasicMaterial;
  amber: THREE.MeshBasicMaterial;
  group: THREE.Group;
  /** Where it stands, and where it stands for a race: further on, so that a waiting driver sees all of it. */
  home: THREE.Vector3;
  raceAt: THREE.Vector3;
}

/** How much further on the start signal of a race stands. */
const RACE_FURTHER_M = 8;

export function buildLineSigns(
  spline: TrackSpline,
  stations: StationData[],
  galv: THREE.Material,
  { boardLateralM = 4.0, boardsFrom = 0, turnback = false }: LineSignOptions = {}
): LineSigns {
  const group = new THREE.Group();
  // All boards share one disc: opening the edge wall beside one of them would cut a piece out of every one
  group.userData.keepWhole = true;
  const centre = (s: number) => -spline.getTrackCentreAt(s) * 0.5;
  const platforms = stations.map((st) => platformZone(st, spline));
  const geometries: THREE.BufferGeometry[] = [];
  // --- Starter signals, one per direction at each station -----------------------------------------
  const signals: StarterSignal[] = [];
  const sigMats: THREE.Material[] = [];
  const sigBody = new THREE.MeshStandardMaterial({ color: 0x11161c, roughness: 0.5, metalness: 0.5 });
  const mTex = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#090d12';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 44px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('M', 32, 34);
  });
  const mMat = new THREE.MeshBasicMaterial({ map: mTex });
  sigMats.push(sigBody, mMat);
  const lensGeo = new THREE.CircleGeometry(0.13, 18);
  geometries.push(lensGeo);
  // The glow of the start signal in a race, moved to the signal the train waits at
  const haloTex = canvasTexture(64, 64, (ctx) => {
    const blur = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    blur.addColorStop(0, 'rgba(255,255,255,.8)');
    blur.addColorStop(0.35, 'rgba(255,255,255,.25)');
    blur.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = blur;
    ctx.fillRect(0, 0, 64, 64);
  });
  const haloGeo = new THREE.PlaneGeometry(1.1, 1.1);
  geometries.push(haloGeo);
  const halos = ([['green', 3.62, 0x2bff8a], ['amber', 3.25, 0xffb020], ['red', 2.88, 0xff3626]] as const).map(([key, y, color]) => {
    const mat = new THREE.MeshBasicMaterial({ map: haloTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    sigMats.push(mat);
    const mesh = new THREE.Mesh(haloGeo, mat);
    mesh.position.set(0, y, 0.36);
    mesh.visible = false;
    return { key, mesh };
  });
  const textures: THREE.Texture[] = [mTex, haloTex];
  const sigShell = (() => {
    const b = new GeoBatch();
    b.box('galv', 0.12, 4.0, 0.12, at(0, 1.6, 0));
    b.box('body', 0.44, 1.2, 0.26, at(0, 3.25, 0));
    b.box('body', 0.44, 0.42, 0.24, at(0, 4.1, 0));
    const visor = new THREE.CylinderGeometry(0.15, 0.15, 0.2, 16, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
    visor.rotateX(Math.PI / 2);
    for (const y of [3.62, 3.25, 2.88]) b.add('body', visor, at(0, y, 0.23));
    b.add('m', new THREE.PlaneGeometry(0.36, 0.34), at(0, 4.1, 0.125));
    visor.dispose();
    return b.geometries();
  })();
  sigShell.forEach((g) => geometries.push(g));
  stations.forEach((st, i) => {
    for (const reversed of [false, true]) {
      if (i === (reversed ? 0 : stations.length - 1) && !(turnback && !reversed)) continue;
      const s = starterSignalS(st, reversed);
      const g = new THREE.Group();
      g.applyMatrix4(frameAt(spline, s, centre(s), -0.1, reversed ? Math.PI : 0));
      for (const [key, geo] of sigShell) {
        g.add(new THREE.Mesh(geo, key === 'galv' ? galv : key === 'm' ? mMat : sigBody));
      }
      const green = new THREE.MeshBasicMaterial({ color: 0x22c55e });
      const red = new THREE.MeshBasicMaterial({ color: 0x450a0a });
      const amber = new THREE.MeshBasicMaterial({ color: 0x2a1c04 });
      sigMats.push(green, red, amber);
      const gl = new THREE.Mesh(lensGeo, green);
      gl.position.set(0, 3.62, 0.14);
      const rl = new THREE.Mesh(lensGeo, red);
      rl.position.set(0, 2.88, 0.14);
      const al = new THREE.Mesh(lensGeo, amber);
      al.position.set(0, 3.25, 0.14);
      g.add(gl, rl, al);
      group.add(g);
      const on = s + (reversed ? -1 : 1) * RACE_FURTHER_M;
      const raceAt = new THREE.Vector3().setFromMatrixPosition(frameAt(spline, on, centre(on), -0.1, 0));
      signals.push({ s, stationIdx: i, reversed, green, red, amber, group: g, home: g.position.clone(), raceAt });
    }
  });

  // --- Speed boards where a lower limit starts, for both directions ---------------------------------
  const boardGeo = new THREE.CircleGeometry(0.42, 28);
  const boardPole = new THREE.BoxGeometry(0.07, 2.1, 0.07);
  geometries.push(boardGeo, boardPole);
  const boardMats = new Map<number, THREE.MeshBasicMaterial>();
  const boards: Array<{ s: number; group: THREE.Group }> = [];
  /** Boards of the first drive, which has a low limit of its own; put up when it is first needed. */
  let lesson: Array<{ s: number; group: THREE.Group }> | null = null;
  let lessonOn = false;
  function addBoard(s: number, limit: number, reversed: boolean): { s: number; group: THREE.Group } {
    const z = platforms.find((p) => s > p.from - 3 && s < p.to + 3);
    if (z) s = reversed ? z.to + 4 : z.from - 4;
    let m = boardMats.get(limit);
    if (!m) {
      const tex = makeSpeedSignTexture(limit);
      textures.push(tex);
      m = new THREE.MeshBasicMaterial({ map: tex });
      boardMats.set(limit, m);
      sigMats.push(m);
    }
    const lateral = centre(s) + (reversed ? boardLateralM : -boardLateralM);
    const g = new THREE.Group();
    g.applyMatrix4(frameAt(spline, s, lateral, 0, reversed ? Math.PI : 0));
    const pole = new THREE.Mesh(boardPole, galv);
    pole.position.set(0, 0.63, -0.05);
    const disc = new THREE.Mesh(boardGeo, m);
    disc.position.y = 1.95;
    g.add(pole, disc);
    group.add(g);
    const board = { s, group: g };
    boards.push(board);
    return board;
  }
  function setLesson(zone: SlowZone | null): void {
    lessonOn = !!zone;
    if (zone && !lesson) lesson = [addBoard(zone.from, zone.kmh, false), addBoard(zone.to, spline.limitAt(zone.to + 10), false)];
  }
  for (let i = 1; i < spline.samples.length; i++) {
    const a = spline.samples[i - 1];
    const b = spline.samples[i];
    if (a.s < boardsFrom) continue;
    if (b.limitKmh < a.limitKmh) addBoard(b.s, b.limitKmh, false);
    if (a.limitKmh < b.limitKmh) addBoard(a.s, a.limitKmh, true);
  }

  function update(
    worldS: number,
    targetStationIdx: number,
    holdRedSignal: boolean,
    scoredIndices: ReadonlySet<number>,
    reversed: boolean,
    /** For a train on neither line's timetable: the stations whose signal in its direction is red. */
    held?: ReadonlySet<string>,
    /** In a race the signal ahead of the train shows these, and the rest are green. */
    race?: SignalLights
  ): void {
    const n = stations.length;
    for (const { mesh } of halos) mesh.visible = false;
    for (const sig of signals) {
      const near = Math.abs(sig.s - worldS) < 1500;
      sig.group.visible = near;
      if (!near) continue;
      sig.group.position.copy(race && sig.reversed === reversed ? sig.raceAt : sig.home);
      // The yard run has its own signal at Muttom, drawn with the depot
      if (targetStationIdx < 0 && sig.reversed && stations[sig.stationIdx].name === 'Muttom') sig.group.visible = false;
      // Those for the other direction would only mislead a driver who has the line to themself
      if (held && sig.reversed !== reversed) sig.group.visible = false;
      let showAmber = false;
      let showGreen: boolean | null = null;
      let showRed = !!held?.has(stations[sig.stationIdx].code);
      if (!held && sig.reversed === reversed) {
        // Red on the approach to a booked stop, while berthed, and until the route is set again
        const idx = reversed ? n - 1 - sig.stationIdx : sig.stationIdx;
        const ahead = reversed ? worldS - sig.s : sig.s - worldS;
        showRed =
          (idx === targetStationIdx && !scoredIndices.has(idx)) ||
          (holdRedSignal && ahead > -8 && ahead < 80);
        if (race) {
          const mine = ahead > -8 && ahead < 80 && !holdRedSignal;
          showRed = mine ? race.red : holdRedSignal && ahead > -8 && ahead < 80;
          showAmber = mine && race.amber;
          showGreen = mine ? race.green : !showRed;
          if (mine) {
            for (const { key, mesh } of halos) {
              if (mesh.parent !== sig.group) sig.group.add(mesh);
              mesh.visible = race[key];
            }
          }
        }
      }
      sig.green.color.setHex(showGreen ?? !showRed ? 0x2bff8a : 0x05281a);
      sig.amber.color.setHex(showAmber ? 0xffb020 : 0x2a1c04);
      sig.red.color.setHex(showRed ? 0xff3626 : 0x2a0606);
    }
    for (const b of boards) b.group.visible = Math.abs(b.s - worldS) < 700 && (lessonOn || !lesson?.includes(b));
  }

  function dispose(): void {
    geometries.forEach((g) => g.dispose());
    textures.forEach((t) => t.dispose());
    sigMats.forEach((m) => m.dispose());
  }

  const lightsOf = (stationIdx: number, reversed: boolean): THREE.Object3D[] =>
    signals.find((sig) => sig.stationIdx === stationIdx && sig.reversed === reversed)?.group.children.slice(-3) ?? [];

  return { group, update, setLesson, lightsOf, dispose };
}

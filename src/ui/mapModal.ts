// SPDX-License-Identifier: GPL-3.0-or-later
import { PHONE, pointIn } from '../phone';
import type { StationData } from '../types';
import type { TrackSpline } from '../sim/spline';
import type { OsmCorridorData } from '../world/scenery';

interface MapPoint {
  x: number;
  z: number;
}

export interface MapModalCallbacks {
  onSelectStation: (station: StationData, direction: 'south' | 'north') => void;
  /** Why a trip cannot start at a station yet, or null if it can. */
  lockNote?: (station: StationData) => string | null;
}

/**
 * Full-screen interactive Kochi Metro Blue Line map page rendering the real
 * 27.9 km corridor with OSM roads, Periyar River/canals, parks, speed limits,
 * live train position, zoom/pan, layer toggles, and click-to-jump stations!
 */
export class MapModal {
  readonly root: HTMLElement;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private hoverEl!: HTMLElement;
  private isOpen = false;
  private spline: TrackSpline;
  private stations: StationData[];
  private osm: OsmCorridorData | null;
  private cb: MapModalCallbacks;

  private layers = { roads: true, water: true, parks: true, limits: false };
  private direction: 'south' | 'north' = 'south';
  private train: MapPoint = { x: 0, z: 0 };

  // Map view state in world metres (Aluva = 0,0)
  private centerX = 0;
  private centerZ = 9500;
  private pxPerM = 0.032;
  private dragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragCenterX = 0;
  private dragCenterZ = 0;
  private hoveredStation: StationData | null = null;
  private airOsm: { roads: Array<[number, number, number, number[]]>; waters: Array<[number, number[]]>; canals: Array<[number, number, number[]]>; greens: Array<[number, number, number[]]> } | null = null;
  private airOsmLoaded = false;

  constructor(
    container: HTMLElement,
    spline: TrackSpline,
    stations: StationData[],
    osm: OsmCorridorData | null,
    /** The pink line and its stations, drawn for reference. */
    private readonly pink: { path: readonly MapPoint[]; stations: ReadonlyArray<MapPoint & { name: string }> },
    cb: MapModalCallbacks,
    private readonly air?: { path: readonly MapPoint[]; stations: ReadonlyArray<MapPoint & { name: string }>; dataUrl?: string }
  ) {
    this.spline = spline;
    this.stations = stations;
    this.osm = osm;
    this.cb = cb;

    this.root = document.createElement('div');
    this.root.className = 'pointer-events-auto fixed inset-0 z-50 hidden bg-slate-950/92 backdrop-blur-md flex flex-col';
    this.root.innerHTML = this.template();
    container.appendChild(this.root);

    this.canvas = this.root.querySelector('#map-canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.hoverEl = this.root.querySelector('#map-hover')!;
    this.resetBounds();
    this.bind();
  }

  private template(): string {
    return /* html */ `
      <div class="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-slate-950/80 shrink-0">
        <div class="flex items-center gap-3 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full bg-teal-400 shrink-0"></span>
          <div class="min-w-0">
            <div class="text-sm font-extrabold text-white tracking-tight truncate">Kochi Metro · Interactive Corridor Map</div>
            <div class="text-[11px] text-slate-400 truncate">${PHONE ? 'Tap a station to start there. Drag to move the map.' : 'Click any station to spawn directly there · Drag to pan · Scroll to zoom'}</div>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <div class="hidden sm:flex bg-black/40 rounded-xl p-1 border border-white/10 text-[11px] font-bold">
            <button data-dir="south" class="cursor-pointer px-2.5 py-1 rounded-lg bg-teal-400 text-slate-950">Aluva → TRPT</button>
            <button data-dir="north" class="cursor-pointer px-2.5 py-1 rounded-lg text-slate-300 hover:text-white">TRPT → Aluva</button>
          </div>
          <button id="map-close" class="cursor-pointer px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold">Close</button>
        </div>
      </div>

      <div class="relative flex-1 overflow-hidden">
        <canvas id="map-canvas" class="w-full h-full block cursor-grab active:cursor-grabbing"></canvas>

        <!-- Layer toggles -->
        <div class="absolute top-3 left-3 glass-pill rounded-2xl p-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
          <button data-layer="roads" class="cursor-pointer px-2.5 py-1 rounded-lg bg-teal-400/25 text-teal-200 border border-teal-400/40">Roads</button>
          <button data-layer="water" class="cursor-pointer px-2.5 py-1 rounded-lg bg-sky-400/25 text-sky-200 border border-sky-400/40">Waterways</button>
          <button data-layer="parks" class="cursor-pointer px-2.5 py-1 rounded-lg bg-emerald-400/25 text-emerald-200 border border-emerald-400/40">Parks</button>
          <button data-layer="limits" class="cursor-pointer px-2.5 py-1 rounded-lg bg-white/5 text-slate-300 border border-white/15">Speed Limits</button>
        </div>

        <!-- Zoom controls -->
        <div class="absolute bottom-4 right-4 flex flex-col gap-1.5">
          <button id="map-zoom-in" class="cursor-pointer glass-pill w-9 h-9 rounded-xl text-white font-bold text-lg hover:bg-white/15">+</button>
          <button id="map-zoom-out" class="cursor-pointer glass-pill w-9 h-9 rounded-xl text-white font-bold text-lg hover:bg-white/15">−</button>
          <button id="map-fit" title="Fit full corridor" class="cursor-pointer glass-pill w-9 h-9 rounded-xl text-teal-300 font-bold text-xs hover:bg-white/15">Fit</button>
        </div>

        <!-- Hover card -->
        <div id="map-hover" class="hidden absolute pointer-events-none glass-pill rounded-xl px-3 py-2 text-xs text-white shadow-xl border border-teal-400/35"></div>
      </div>

      <div class="h-6 bg-slate-950/90 border-t border-white/10 flex items-center justify-center text-[10px] text-white/55 px-3">
        © OpenStreetMap contributors (ODbL) · Blue Line · Pink Line (dashed): under construction · Airport link (amber dashed): proposal, unofficial
      </div>
    `;
  }

  private resetBounds(): void {
    let minX = 1e9;
    let maxX = -1e9;
    let minZ = 1e9;
    let maxZ = -1e9;
    for (const s of [...this.stations, ...(this.pink?.stations ?? []), ...(this.air?.stations ?? [])]) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    this.centerX = (minX + maxX) * 0.5;
    this.centerZ = (minZ + maxZ) * 0.5;
    const h = Math.max(300, this.canvas.clientHeight || 600);
    const w = Math.max(300, this.canvas.clientWidth || 1000);
    this.pxPerM = Math.min(w / Math.max(1000, maxX - minX + 4500), h / Math.max(1000, maxZ - minZ + 3200));
  }

  private worldToScreen(wx: number, wz: number): [number, number] {
    const w = this.canvas.clientWidth || 1000;
    const h = this.canvas.clientHeight || 600;
    return [w * 0.5 + (wx - this.centerX) * this.pxPerM, h * 0.5 + (wz - this.centerZ) * this.pxPerM];
  }

  private screenToWorld(sx: number, sy: number): [number, number] {
    const w = this.canvas.clientWidth || 1000;
    const h = this.canvas.clientHeight || 600;
    return [this.centerX + (sx - w * 0.5) / this.pxPerM, this.centerZ + (sy - h * 0.5) / this.pxPerM];
  }

  private bind(): void {
    this.root.querySelector('#map-close')?.addEventListener('click', () => this.close());
    this.root.querySelector('#map-zoom-in')?.addEventListener('click', () => {
      this.pxPerM = Math.min(0.6, this.pxPerM * 1.45);
      this.render();
    });
    this.root.querySelector('#map-zoom-out')?.addEventListener('click', () => {
      this.pxPerM = Math.max(0.015, this.pxPerM / 1.45);
      this.render();
    });
    this.root.querySelector('#map-fit')?.addEventListener('click', () => {
      this.resetBounds();
      this.render();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.direction = btn.dataset.dir === 'north' ? 'north' : 'south';
        this.root.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach((b) => {
          const on = b.dataset.dir === this.direction;
          b.className = on
            ? 'cursor-pointer px-2.5 py-1 rounded-lg bg-teal-400 text-slate-950'
            : 'cursor-pointer px-2.5 py-1 rounded-lg text-slate-300 hover:text-white';
        });
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-layer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.layer as keyof typeof this.layers;
        this.layers[key] = !this.layers[key];
        btn.className = this.layers[key]
          ? 'cursor-pointer px-2.5 py-1 rounded-lg bg-teal-400/25 text-teal-200 border border-teal-400/40'
          : 'cursor-pointer px-2.5 py-1 rounded-lg bg-white/5 text-slate-400 border border-white/10';
        this.render();
      });
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      const p = pointIn(this.canvas, e);
      this.dragStartX = p.x;
      this.dragStartY = p.y;
      this.dragCenterX = this.centerX;
      this.dragCenterZ = this.centerZ;
    });
    for (const ev of ['pointerup', 'pointercancel'] as const) {
      window.addEventListener(ev, () => {
        this.dragging = false;
      });
    }
    this.canvas.addEventListener('pointermove', (e) => {
      const { x: sx, y: sy } = pointIn(this.canvas, e);
      if (this.dragging) {
        this.centerX = this.dragCenterX - (sx - this.dragStartX) / this.pxPerM;
        this.centerZ = this.dragCenterZ - (sy - this.dragStartY) / this.pxPerM;
        this.render();
        return;
      }
      this.hover(sx, sy);
    });

    this.canvas.addEventListener('click', (e) => {
      const p = pointIn(this.canvas, e);
      if (Math.hypot(p.x - this.dragStartX, p.y - this.dragStartY) > (PHONE ? 12 : 6)) return;
      // A finger does not hover first
      if (PHONE) this.hover(p.x, p.y);
      if (this.hoveredStation) {
        const st = this.hoveredStation;
        if (this.cb.lockNote?.(st)) return;
        this.close();
        this.cb.onSelectStation(st, this.direction);
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
        this.pxPerM = Math.max(0.015, Math.min(0.6, this.pxPerM * factor));
        this.render();
      },
      { passive: false }
    );
  }

  /** Marks the station under a point, if there is one. */
  private hover(sx: number, sy: number): void {
    const [wx, wz] = this.screenToWorld(sx, sy);
    const hitDist = 14 / this.pxPerM;
    let hit: StationData | null = null;
    let bestD = hitDist;
    for (const st of this.stations) {
      const d = Math.hypot(st.x - wx, st.z - wz);
      if (d < bestD) {
        bestD = d;
        hit = st;
      }
    }
    this.hoveredStation = hit;
    if (hit) {
      const lock = this.cb.lockNote?.(hit) ?? null;
      this.canvas.style.cursor = lock ? 'not-allowed' : 'pointer';
      this.hoverEl.innerHTML = `
        <div class="font-extrabold text-teal-300">${hit.code} · ${hit.name}</div>
        <div class="font-ml text-[11px] text-white/90">${hit.nameMl}</div>
        <div class="text-[10px] text-slate-300 mt-0.5">${(hit.s / 1000).toFixed(2)} km · ${lock ?? 'Click to start here'}</div>
      `;
      this.hoverEl.style.left = `${Math.min(this.canvas.clientWidth - 180, sx + 14)}px`;
      this.hoverEl.style.top = `${Math.max(10, sy - 58)}px`;
      this.hoverEl.classList.remove('hidden');
    } else {
      this.canvas.style.cursor = 'grab';
      this.hoverEl.classList.add('hidden');
    }
    this.render();
  }

  private render(): void {
    if (!this.isOpen) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 1000;
    const h = this.canvas.clientHeight || 600;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#07141b';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid backdrop
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    const gridM = 1000;
    const [wx0, wz0] = this.screenToWorld(0, 0);
    const [wx1, wz1] = this.screenToWorld(w, h);
    for (let x = Math.floor(wx0 / gridM) * gridM; x <= wx1; x += gridM) {
      const [sx] = this.worldToScreen(x, 0);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    for (let z = Math.floor(wz0 / gridM) * gridM; z <= wz1; z += gridM) {
      const [, sy] = this.worldToScreen(0, z);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }

    if (this.osm) {
      if (this.layers.parks) {
        ctx.fillStyle = 'rgba(34, 110, 62, 0.42)';
        for (const [, flat] of this.osm.parks) {
          if (flat.length < 6) continue;
          ctx.beginPath();
          for (let i = 0; i < flat.length; i += 2) {
            const [sx, sy] = this.worldToScreen(flat[i], flat[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
      if (this.layers.water) {
        ctx.fillStyle = 'rgba(14, 116, 144, 0.65)';
        for (const [, flat] of this.osm.waters) {
          if (flat.length < 6) continue;
          ctx.beginPath();
          for (let i = 0; i < flat.length; i += 2) {
            const [sx, sy] = this.worldToScreen(flat[i], flat[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
      if (this.layers.roads) {
        ctx.lineCap = 'round';
        for (const [, , major, flat] of this.osm.roads) {
          if (flat.length < 4) continue;
          if (!major && this.pxPerM < 0.05) continue;
          ctx.strokeStyle = major ? 'rgba(148, 163, 184, 0.34)' : 'rgba(100, 116, 139, 0.16)';
          ctx.lineWidth = major ? Math.max(1.2, 10 * this.pxPerM) : 0.9;
          ctx.beginPath();
          for (let i = 0; i < flat.length; i += 2) {
            const [sx, sy] = this.worldToScreen(flat[i], flat[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
      }
    }

    if (this.airOsm) {
      if (this.layers.parks) {
        ctx.fillStyle = 'rgba(34, 110, 62, 0.42)';
        for (const [, kind, flat] of this.airOsm.greens) {
          if (kind === 4 || flat.length < 6) continue;
          ctx.beginPath();
          for (let i = 0; i < flat.length; i += 2) {
            const [sx, sy] = this.worldToScreen(flat[i], flat[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
      if (this.layers.water) {
        ctx.fillStyle = 'rgba(14, 116, 144, 0.65)';
        for (const [, flat] of this.airOsm.waters) {
          if (flat.length < 6) continue;
          ctx.beginPath();
          for (let i = 0; i < flat.length; i += 2) {
            const [sx, sy] = this.worldToScreen(flat[i], flat[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(14, 116, 144, 0.75)';
        ctx.lineCap = 'round';
        for (const [, width, flat] of this.airOsm.canals) {
          if (flat.length < 4) continue;
          ctx.lineWidth = Math.max(1, width * this.pxPerM);
          ctx.beginPath();
          for (let i = 0; i < flat.length; i += 2) {
            const [sx, sy] = this.worldToScreen(flat[i], flat[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
      }
      if (this.layers.roads) {
        ctx.lineCap = 'round';
        for (const [, , cls, flat] of this.airOsm.roads) {
          if (flat.length < 4) continue;
          if (!cls && this.pxPerM < 0.05) continue;
          ctx.strokeStyle = cls ? 'rgba(148, 163, 184, 0.34)' : 'rgba(100, 116, 139, 0.16)';
          ctx.lineWidth = cls ? Math.max(1.2, 10 * this.pxPerM) : 0.9;
          ctx.beginPath();
          for (let i = 0; i < flat.length; i += 2) {
            const [sx, sy] = this.worldToScreen(flat[i], flat[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
      }
    }

    // Pink Line, under construction
    ctx.strokeStyle = '#f472b6';
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    ctx.setLineDash([9, 5]);
    ctx.beginPath();
    this.pink.path.forEach((p, i) => {
      const [sx, sy] = this.worldToScreen(p.x, p.z);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    this.pink.stations.forEach((st, i) => {
      const [sx, sy] = this.worldToScreen(st.x, st.z);
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#f9a8d4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (this.pxPerM >= 0.085 || i === this.pink.stations.length - 1) {
        ctx.font = '600 10.5px Inter, sans-serif';
        ctx.fillStyle = 'rgba(251, 207, 232, 0.9)';
        ctx.fillText(st.name, sx + 9, sy);
      }
    });

    // Proposed Airport extension (Phase 3 concept, Aluva → Airport)
    if (this.air && this.air.path.length > 1) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      this.air.path.forEach((p, i) => {
        const [sx, sy] = this.worldToScreen(p.x, p.z);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      this.air.stations.forEach((st, i) => {
        const [sx, sy] = this.worldToScreen(st.x, st.z);
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#fcd34d';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (this.pxPerM >= 0.06 || i === this.air!.stations.length - 1 || st.name === 'Kariyad') {
          ctx.font = '600 10.5px Inter, sans-serif';
          ctx.fillStyle = 'rgba(253, 230, 138, 0.95)';
          ctx.fillText(st.name, sx + 9, sy);
        }
      });
    }

    // Blue Line track alignment (optionally color-coded by DPR curve speed limit!)
    const step = 4;
    if (this.layers.limits) {
      ctx.lineWidth = 5;
      for (let i = 0; i < this.spline.samples.length - step; i += step) {
        const a = this.spline.samples[i];
        const b = this.spline.samples[i + step];
        const [x0, y0] = this.worldToScreen(a.x, a.z);
        const [x1, y1] = this.worldToScreen(b.x, b.z);
        ctx.strokeStyle = a.limitKmh <= 45 ? '#ef4444' : a.limitKmh <= 65 ? '#f59e0b' : '#2dd4bf';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = '#14b8a6';
      ctx.lineWidth = 4.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < this.spline.samples.length; i += step) {
        const p = this.spline.samples[i];
        const [sx, sy] = this.worldToScreen(p.x, p.z);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    // Station markers & smart non-cluttered labels
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.stations.length; i++) {
      const st = this.stations[i];
      const [sx, sy] = this.worldToScreen(st.x, st.z);
      const isHover = this.hoveredStation?.index === st.index;
      ctx.fillStyle = isHover ? '#facc15' : '#0f172a';
      ctx.strokeStyle = isHover ? '#ffffff' : '#5eead4';
      ctx.lineWidth = isHover ? 3 : 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, isHover ? 7.5 : 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const showLbl = isHover || this.pxPerM >= 0.085 || i % 3 === 0 || st.isTerminal;
      if (showLbl) {
        ctx.font = isHover ? '800 12px Inter, sans-serif' : '600 10.5px Inter, sans-serif';
        ctx.fillStyle = isHover ? '#fef08a' : 'rgba(226, 232, 240, 0.9)';
        const above = st.code === 'ELMK' || st.code === 'KDVN';
        ctx.textAlign = above ? 'center' : i % 2 === 0 ? 'left' : 'right';
        ctx.fillText(st.name, sx + (above ? 0 : i % 2 === 0 ? 10 : -10), above ? sy - 14 : sy);
      }
    }

    // Live train position dot
    const [tx, ty] = this.worldToScreen(this.train.x, this.train.z);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(tx, ty, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  open(train: MapPoint): void {
    this.train = train;
    this.isOpen = true;
    this.root.classList.remove('hidden');
    if (this.air?.dataUrl && !this.airOsmLoaded) {
      this.airOsmLoaded = true;
      void fetch(this.air.dataUrl)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d) {
            this.airOsm = d;
            this.render();
          }
        })
        .catch(() => {});
    }
    requestAnimationFrame(() => {
      this.resetBounds();
      this.render();
    });
  }

  close(): void {
    this.isOpen = false;
    this.hoverEl.classList.add('hidden');
    this.root.classList.add('hidden');
  }
}

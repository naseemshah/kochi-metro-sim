// SPDX-License-Identifier: GPL-3.0-or-later
import { pointIn } from '../phone';

interface MapPoint {
  x: number;
  z: number;
}

const TILE_MIN_ZOOM = 9;
const TILE_MAX_ZOOM = 14;
const TILE_SIZE = 256;
const WEB_MERCATOR_CIRCUMFERENCE = 2 * Math.PI * 6378137;
const MAP_EARTH_RADIUS = 6371000;
const MAP_ORIGIN_LAT = 10.1102298;
const MAP_ORIGIN_LON = 76.3493897;
const MAP_ORIGIN_COS_LAT = Math.cos((MAP_ORIGIN_LAT * Math.PI) / 180);

interface MapStation extends MapPoint {
  name: string;
  code?: string;
}

export interface SatelliteMapRoute {
  phase: string;
  status: string;
  color: string;
  dash?: number[];
  path: readonly MapPoint[];
  stations: readonly MapStation[];
}

export interface SatelliteMapBounds {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

export interface SatelliteTrainPose extends MapPoint {
  tx: number;
  tz: number;
}

export class SatelliteMapModal {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly statusEl: HTMLElement;
  private readonly tileImages = new Map<string, HTMLImageElement>();
  private readonly failedTiles = new Set<string>();
  private isOpen = false;
  private train: SatelliteTrainPose = { x: 0, z: 0, tx: 0, tz: 1 };
  private centerX = 0;
  private centerZ = 0;
  private pxPerM = 0.02;
  private dragging = false;
  private readonly pointers = new Map<number, [number, number]>();
  private dragStartX = 0;
  private dragStartY = 0;
  private dragCenterX = 0;
  private dragCenterZ = 0;
  private pinchStartDistance = 0;
  private pinchStartScale = 0;
  private pinchAnchor: [number, number] = [0, 0];

  constructor(
    container: HTMLElement,
    private readonly tilesBaseUrl: string,
    private readonly imageBounds: SatelliteMapBounds,
    private readonly routes: readonly SatelliteMapRoute[]
  ) {
    this.root = document.createElement('div');
    this.root.className =
      'pointer-events-auto fixed inset-0 z-50 hidden flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm';
    this.root.innerHTML = this.template();
    container.appendChild(this.root);

    this.canvas = this.root.querySelector('#satellite-map-canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.statusEl = this.root.querySelector('#satellite-map-status')!;
    this.bind();
  }

  private template(): string {
    return /* html */ `
      <section class="relative overflow-hidden rounded-2xl border border-white/80 bg-slate-900 shadow-2xl" style="width:min(92vw,170.2vh,1440px);aspect-ratio:1.85;">
        <canvas id="satellite-map-canvas" class="absolute inset-0 block h-full w-full touch-none cursor-grab active:cursor-grabbing"></canvas>
      <header class="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2">
        <div class="pointer-events-auto flex min-w-0 max-w-[60vw] items-center gap-3 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 shadow-xl backdrop-blur-md">
          <span class="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0"></span>
          <div class="min-w-0">
            <div class="text-sm font-extrabold text-slate-900 tracking-tight truncate">Kochi Metro · Satellite Map</div>
            <div class="hidden text-[11px] text-slate-500 truncate sm:block">G or Esc to close · Drag to pan · Scroll to zoom</div>
          </div>
        </div>
        <div class="pointer-events-auto flex shrink-0 items-center gap-1 rounded-xl border border-slate-200/80 bg-white/80 p-1.5 shadow-xl backdrop-blur-md">
          <button id="satellite-map-center" class="cursor-pointer rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-slate-700">Train</button>
          <button id="satellite-map-fit" class="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100">Fit all</button>
          <button id="satellite-map-close" class="cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100">Close</button>
        </div>
      </header>
      <div class="absolute left-3 top-[4.25rem] z-10 space-y-2 rounded-2xl border border-slate-200/80 bg-white/80 p-3 text-[11px] font-semibold text-slate-800 shadow-xl backdrop-blur-md">
        ${this.routes.map((route) => `
          <div class="flex items-center gap-2">
            <span class="inline-block w-5 border-t-[3px]" style="border-color:${route.color};box-shadow:0 0 0 1px rgba(15,23,42,.3);${route.dash ? 'border-top-style:dashed' : ''}"></span>
            <span><b>${route.phase}</b><span class="text-slate-500"> · ${route.status}</span></span>
          </div>
        `).join('')}
        <div class="flex items-center gap-2 border-t border-slate-200 pt-2">
          <span class="inline-block w-3 h-3 rounded-full bg-amber-400 border-2 border-white shadow-[0_0_0_1px_#334155]"></span>
          <span>Current train location</span>
        </div>
      </div>
      <div id="satellite-map-status" class="hidden absolute right-3 top-16 z-10 rounded-xl border border-amber-300 bg-white/95 px-3 py-2 text-xs text-amber-900 shadow-lg"></div>
      <div class="absolute bottom-3 right-3 z-10 flex flex-col gap-1.5">
        <button id="satellite-map-zoom-in" class="cursor-pointer h-9 w-9 rounded-xl border border-slate-200 bg-white/95 text-lg font-bold text-slate-800 shadow-lg hover:bg-slate-100">+</button>
        <button id="satellite-map-zoom-out" class="cursor-pointer h-9 w-9 rounded-xl border border-slate-200 bg-white/95 text-lg font-bold text-slate-800 shadow-lg hover:bg-slate-100">−</button>
      </div>
      <footer class="absolute bottom-3 left-3 z-10 max-w-[80vw] rounded-lg border border-slate-200/70 bg-white/75 px-2.5 py-1.5 text-center text-[10px] text-slate-600 shadow-md backdrop-blur-md">
        Contains modified Copernicus Sentinel data 2026 · Phase alignments are game representations
      </footer>
      </section>
    `;
  }

  private bind(): void {
    this.root.querySelector('#satellite-map-close')?.addEventListener('click', () => this.close());
    this.root.querySelector('#satellite-map-fit')?.addEventListener('click', () => {
      this.fitBounds();
      this.render();
    });
    this.root.querySelector('#satellite-map-center')?.addEventListener('click', () => this.centerOnTrain());
    this.root.querySelector('#satellite-map-zoom-in')?.addEventListener('click', () => this.zoom(1.4));
    this.root.querySelector('#satellite-map-zoom-out')?.addEventListener('click', () => this.zoom(1 / 1.4));

    this.canvas.addEventListener('pointerdown', (event) => {
      this.canvas.setPointerCapture(event.pointerId);
      const point = pointIn(this.canvas, event);
      this.pointers.set(event.pointerId, [point.x, point.y]);
      if (this.pointers.size === 2) {
        const [first, second] = [...this.pointers.values()];
        this.pinchStartDistance = Math.hypot(second[0] - first[0], second[1] - first[1]);
        this.pinchStartScale = this.pxPerM;
        this.pinchAnchor = this.screenToWorld((first[0] + second[0]) / 2, (first[1] + second[1]) / 2);
        this.dragging = false;
      } else if (this.pointers.size === 1) {
        this.startDrag(point.x, point.y);
      }
    });
    const stopPointer = (event: PointerEvent): void => {
      this.pointers.delete(event.pointerId);
      if (this.pointers.size === 1) {
        const [[, point]] = this.pointers;
        this.startDrag(point[0], point[1]);
      } else {
        this.dragging = false;
      }
    };
    this.canvas.addEventListener('pointerup', stopPointer);
    this.canvas.addEventListener('pointercancel', stopPointer);
    this.canvas.addEventListener('lostpointercapture', stopPointer);
    this.canvas.addEventListener('dblclick', (event) => {
      const point = pointIn(this.canvas, event);
      this.zoom(1.5, [point.x, point.y]);
    });
    this.canvas.addEventListener('pointermove', (event) => {
      const point = pointIn(this.canvas, event);
      if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, [point.x, point.y]);
      if (this.pointers.size >= 2) {
        const [first, second] = [...this.pointers.values()];
        const distance = Math.hypot(second[0] - first[0], second[1] - first[1]);
        this.pxPerM = this.clampScale(this.pinchStartScale * (distance / Math.max(1, this.pinchStartDistance)));
        const midpointX = (first[0] + second[0]) / 2;
        const midpointY = (first[1] + second[1]) / 2;
        this.centerX = this.pinchAnchor[0] - (midpointX - (this.canvas.clientWidth || 1000) / 2) / this.pxPerM;
        this.centerZ = this.pinchAnchor[1] - (midpointY - (this.canvas.clientHeight || 600) / 2) / this.pxPerM;
      } else if (this.dragging) {
        this.centerX = this.dragCenterX - (point.x - this.dragStartX) / this.pxPerM;
        this.centerZ = this.dragCenterZ - (point.y - this.dragStartY) / this.pxPerM;
      } else {
        return;
      }
      this.constrainCenter();
      this.render();
    });
    this.canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const point = pointIn(this.canvas, event);
        this.zoom(event.deltaY < 0 ? 1.2 : 1 / 1.2, [point.x, point.y]);
      },
      { passive: false }
    );
    window.addEventListener('resize', () => this.render());
  }

  private startDrag(x: number, y: number): void {
    this.dragging = true;
    this.dragStartX = x;
    this.dragStartY = y;
    this.dragCenterX = this.centerX;
    this.dragCenterZ = this.centerZ;
  }

  private fitBounds(): void {
    const points = this.routes.flatMap((route) => [...route.path, ...route.stations]);
    const bounds = points.reduce(
      (acc, point) => ({
        xMin: Math.min(acc.xMin, point.x),
        xMax: Math.max(acc.xMax, point.x),
        zMin: Math.min(acc.zMin, point.z),
        zMax: Math.max(acc.zMax, point.z),
      }),
      { xMin: Infinity, xMax: -Infinity, zMin: Infinity, zMax: -Infinity }
    );
    const width = this.canvas.clientWidth || 1000;
    const height = this.canvas.clientHeight || 600;
    const padding = 48;
    this.centerX = (bounds.xMin + bounds.xMax) / 2;
    this.centerZ = (bounds.zMin + bounds.zMax) / 2;
    this.pxPerM = Math.max(
      this.minimumScale(),
      Math.min(
        this.maximumScale(),
        Math.min(
          (width - padding * 2) / Math.max(1000, bounds.xMax - bounds.xMin),
          (height - padding * 2) / Math.max(1000, bounds.zMax - bounds.zMin)
        )
      )
    );
    this.constrainCenter();
  }

  private centerOnTrain(): void {
    this.centerX = this.train.x;
    this.centerZ = this.train.z;
    this.pxPerM = Math.max(this.minimumScale(), Math.min(0.075, this.maximumScale()));
    this.constrainCenter();
    this.render();
  }

  private minimumScale(): number {
    const width = this.canvas.clientWidth || 1000;
    const height = this.canvas.clientHeight || 600;
    return Math.max(
      width / (this.imageBounds.xMax - this.imageBounds.xMin),
      height / (this.imageBounds.zMax - this.imageBounds.zMin)
    );
  }

  private maximumScale(): number {
    const tileResolution = (TILE_SIZE * 2 ** TILE_MAX_ZOOM) /
      (WEB_MERCATOR_CIRCUMFERENCE * MAP_ORIGIN_COS_LAT);
    return Math.min(0.1, tileResolution);
  }

  private clampScale(scale: number): number {
    return Math.max(this.minimumScale(), Math.min(this.maximumScale(), scale));
  }

  private constrainCenter(): void {
    const width = this.canvas.clientWidth || 1000;
    const height = this.canvas.clientHeight || 600;
    const halfWidth = width / (2 * this.pxPerM);
    const halfHeight = height / (2 * this.pxPerM);
    const minX = this.imageBounds.xMin + halfWidth;
    const maxX = this.imageBounds.xMax - halfWidth;
    const minZ = this.imageBounds.zMin + halfHeight;
    const maxZ = this.imageBounds.zMax - halfHeight;
    this.centerX = minX > maxX ? (this.imageBounds.xMin + this.imageBounds.xMax) / 2 : Math.max(minX, Math.min(maxX, this.centerX));
    this.centerZ = minZ > maxZ ? (this.imageBounds.zMin + this.imageBounds.zMax) / 2 : Math.max(minZ, Math.min(maxZ, this.centerZ));
  }

  private zoom(factor: number, anchor?: [number, number]): void {
    const worldAnchor = anchor ? this.screenToWorld(anchor[0], anchor[1]) : null;
    this.pxPerM = this.clampScale(this.pxPerM * factor);
    if (anchor && worldAnchor) {
      const nextAnchor = this.screenToWorld(anchor[0], anchor[1]);
      this.centerX += worldAnchor[0] - nextAnchor[0];
      this.centerZ += worldAnchor[1] - nextAnchor[1];
    }
    this.constrainCenter();
    this.render();
  }

  private tileZoom(): number {
    const zoom = Math.round(
      Math.log2(
        (this.pxPerM * WEB_MERCATOR_CIRCUMFERENCE * MAP_ORIGIN_COS_LAT) / TILE_SIZE
      )
    );
    return Math.max(TILE_MIN_ZOOM, Math.min(TILE_MAX_ZOOM, zoom));
  }

  private localXToLon(x: number): number {
    return MAP_ORIGIN_LON + (x / (MAP_EARTH_RADIUS * MAP_ORIGIN_COS_LAT)) * (180 / Math.PI);
  }

  private localZToLat(z: number): number {
    return MAP_ORIGIN_LAT - (z / MAP_EARTH_RADIUS) * (180 / Math.PI);
  }

  private tileXForLon(lon: number, zoom: number): number {
    return Math.floor(((lon + 180) / 360) * 2 ** zoom);
  }

  private tileYForLat(lat: number, zoom: number): number {
    const radians = (lat * Math.PI) / 180;
    return Math.floor(
      ((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * 2 ** zoom
    );
  }

  private tileMapBounds(zoom: number, tileX: number, tileY: number): SatelliteMapBounds {
    const tilesAtZoom = 2 ** zoom;
    const westLon = (tileX / tilesAtZoom) * 360 - 180;
    const eastLon = ((tileX + 1) / tilesAtZoom) * 360 - 180;
    const latitudeForTileY = (y: number): number => {
      const mercatorY = Math.PI * (1 - (2 * y) / tilesAtZoom);
      return (Math.atan(Math.sinh(mercatorY)) * 180) / Math.PI;
    };
    const northLat = latitudeForTileY(tileY);
    const southLat = latitudeForTileY(tileY + 1);
    return {
      xMin: (westLon - MAP_ORIGIN_LON) * (Math.PI / 180) * MAP_EARTH_RADIUS * MAP_ORIGIN_COS_LAT,
      xMax: (eastLon - MAP_ORIGIN_LON) * (Math.PI / 180) * MAP_EARTH_RADIUS * MAP_ORIGIN_COS_LAT,
      zMin: (MAP_ORIGIN_LAT - northLat) * (Math.PI / 180) * MAP_EARTH_RADIUS,
      zMax: (MAP_ORIGIN_LAT - southLat) * (Math.PI / 180) * MAP_EARTH_RADIUS,
    };
  }

  private drawTiles(): { drawn: number; pending: number; failed: number } {
    const zoom = this.tileZoom();
    const tilesAtZoom = 2 ** zoom;
    const viewHalfWidth = (this.canvas.clientWidth || 1000) / (2 * this.pxPerM);
    const viewHalfHeight = (this.canvas.clientHeight || 600) / (2 * this.pxPerM);
    const west = this.localXToLon(Math.max(this.imageBounds.xMin, this.centerX - viewHalfWidth));
    const east = this.localXToLon(Math.min(this.imageBounds.xMax, this.centerX + viewHalfWidth));
    const north = this.localZToLat(Math.max(this.imageBounds.zMin, this.centerZ - viewHalfHeight));
    const south = this.localZToLat(Math.min(this.imageBounds.zMax, this.centerZ + viewHalfHeight));
    const minTileX = Math.max(0, this.tileXForLon(west, zoom));
    const maxTileX = Math.min(tilesAtZoom - 1, this.tileXForLon(east, zoom));
    const minTileY = Math.max(0, this.tileYForLat(north, zoom));
    const maxTileY = Math.min(tilesAtZoom - 1, this.tileYForLat(south, zoom));
    let drawn = 0;
    let pending = 0;
    let failed = 0;

    for (let tileY = minTileY; tileY <= maxTileY; tileY += 1) {
      for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
        const key = `${zoom}/${tileX}/${tileY}`;
        if (this.failedTiles.has(key)) {
          failed += 1;
          continue;
        }
        let tile = this.tileImages.get(key);
        if (!tile) {
          tile = new Image();
          this.tileImages.set(key, tile);
          tile.onload = () => {
            this.render();
          };
          tile.onerror = () => {
            this.failedTiles.add(key);
            this.render();
          };
          tile.src = `${this.tilesBaseUrl}${key}.jpg`;
        }

        if (!tile.complete || tile.naturalWidth === 0) {
          pending += 1;
          continue;
        }
        const bounds = this.tileMapBounds(zoom, tileX, tileY);
        const [left, top] = this.worldToScreen(bounds.xMin, bounds.zMin);
        const [right, bottom] = this.worldToScreen(bounds.xMax, bounds.zMax);
        this.ctx.drawImage(tile, left, top, right - left, bottom - top);
        drawn += 1;
      }
    }

    return { drawn, pending, failed };
  }

  private worldToScreen(x: number, z: number): [number, number] {
    const width = this.canvas.clientWidth || 1000;
    const height = this.canvas.clientHeight || 600;
    return [width / 2 + (x - this.centerX) * this.pxPerM, height / 2 + (z - this.centerZ) * this.pxPerM];
  }

  private screenToWorld(x: number, y: number): [number, number] {
    const width = this.canvas.clientWidth || 1000;
    const height = this.canvas.clientHeight || 600;
    return [this.centerX + (x - width / 2) / this.pxPerM, this.centerZ + (y - height / 2) / this.pxPerM];
  }

  private render(): void {
    if (!this.isOpen) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = this.canvas.clientWidth || 1000;
    const height = this.canvas.clientHeight || 600;
    this.pxPerM = this.clampScale(this.pxPerM);
    this.constrainCenter();
    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#163127';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    const [left, top] = this.worldToScreen(this.imageBounds.xMin, this.imageBounds.zMin);
    const [right, bottom] = this.worldToScreen(this.imageBounds.xMax, this.imageBounds.zMax);
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    const tileState = this.drawTiles();
    ctx.restore();

    if (tileState.failed > 0) {
      this.statusEl.textContent = 'Some offline satellite map tiles could not be loaded.';
      this.statusEl.classList.remove('hidden');
    } else if (tileState.drawn === 0 && tileState.pending > 0) {
      this.statusEl.textContent = 'Loading offline satellite map tiles…';
      this.statusEl.classList.remove('hidden');
    } else {
      this.statusEl.classList.add('hidden');
    }

    const labelBounds: Array<[number, number, number, number]> = [];
    for (const route of this.routes) this.drawRoute(route, labelBounds);
    this.drawTrain();
  }

  private drawRoute(route: SatelliteMapRoute, labelBounds: Array<[number, number, number, number]>): void {
    if (route.path.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(route.dash ?? []);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    route.path.forEach((point, index) => {
      const [x, y] = this.worldToScreen(point.x, point.z);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.strokeStyle = route.color;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.setLineDash([]);

    const every = this.pxPerM >= 0.1 ? 1 : route.phase === 'Phase 1' ? 5 : 4;
    route.stations.forEach((station, index) => {
      const [x, y] = this.worldToScreen(station.x, station.z);
      ctx.fillStyle = '#0b1216';
      ctx.strokeStyle = route.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (index % every === 0 || index === route.stations.length - 1) {
        const label = station.name;
        const align = index % 2 === 0 ? 'left' : 'right';
        const offset = align === 'left' ? 7 : -7;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.font = this.pxPerM >= 0.075 ? '600 11px system-ui, sans-serif' : '600 9px system-ui, sans-serif';
        const labelX = x + offset;
        const labelY = y - 7;
        const labelWidth = ctx.measureText(label).width;
        const left = align === 'left' ? labelX : labelX - labelWidth;
        const right = left + labelWidth;
        const top = labelY - 7;
        const bottom = labelY + 7;
        if (labelBounds.some(([x0, y0, x1, y1]) => left < x1 + 4 && right + 4 > x0 && top < y1 + 2 && bottom + 2 > y0)) {
          return;
        }
        labelBounds.push([left, top, right, bottom]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
        ctx.strokeText(label, labelX, labelY);
        ctx.fillStyle = '#fff';
        ctx.fillText(label, labelX, labelY);
      }
    });
    ctx.restore();
  }

  private drawTrain(): void {
    const [x, y] = this.worldToScreen(this.train.x, this.train.z);
    const [aheadX, aheadY] = this.worldToScreen(
      this.train.x + this.train.tx * 80,
      this.train.z + this.train.tz * 80
    );
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(aheadY - y, aheadX - x));
    ctx.fillStyle = 'rgba(250, 204, 21, 0.38)';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, -6);
    ctx.lineTo(-7, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  open(train: SatelliteTrainPose): void {
    this.train = train;
    this.isOpen = true;
    this.root.classList.remove('hidden');
    this.statusEl.textContent = 'Loading offline satellite map tiles…';
    this.statusEl.classList.remove('hidden');
    this.fitBounds();
    this.render();
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.add('hidden');
  }
}

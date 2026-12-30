// SPDX-License-Identifier: GPL-3.0-or-later
import './satelliteMap.css';
import { PHONE, pointIn } from '../phone';
import {
  boundsOf, fitView, keepWithin, placeLabels, type LabelRequest, type MapBounds, type MapPoint, type MapView,
} from './satelliteMapView';

const TILE_MIN_ZOOM = 10;
const TILE_MAX_ZOOM = 14;
const TILE_SIZE = 256;
/** The whole area at this zoom is a handful of tiles. They are kept, to stand in while sharper ones load. */
const BASE_ZOOM = 11;
/** Sharper tiles kept in memory, about 0.25 MB each. More than any one view needs. */
const MAX_TILES = 200;
const WEB_MERCATOR_CIRCUMFERENCE = 2 * Math.PI * 6378137;
const MAP_EARTH_RADIUS = 6371000;
const MAP_ORIGIN_LAT = 10.1102298;
const MAP_ORIGIN_LON = 76.3493897;
/** Room round the lines when they are all in view, px. */
const FIT_PADDING = 36;
/** The satellite picture fades out over this much at its edges, px. */
const EDGE_FADE = 28;
const BACKGROUND = '22, 49, 39';
const TRAIN_SCALE = 0.075;
/** From this scale every station with room for it is named. */
const ALL_NAMES_SCALE = 0.04;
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

export interface SatelliteTrainPose extends MapPoint {
  tx: number;
  tz: number;
}

export class SatelliteMapModal {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly statusEl: HTMLElement;
  private readonly fitBtn: HTMLButtonElement;
  private readonly trainBtn: HTMLButtonElement;
  private readonly zoomInBtn: HTMLButtonElement;
  private readonly zoomOutBtn: HTMLButtonElement;
  private readonly tileImages = new Map<string, HTMLImageElement>();
  private readonly failedTiles = new Set<string>();
  private isOpen = false;
  private train: SatelliteTrainPose = { x: 0, z: 0, tx: 0, tz: 1 };
  // The view (MapView)
  centerX = 0;
  centerZ = 0;
  pxPerM = 0.02;
  /** What the view was last asked to show; null once the player has moved it. */
  private shows: 'all' | 'train' | null = 'all';
  private renderQueued = false;
  private readonly routesBounds: MapBounds;
  /** Ends of lines, and stations where another line starts. */
  private readonly majorStations = new Set<MapStation>();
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
    private readonly imageBounds: MapBounds,
    private readonly routes: readonly SatelliteMapRoute[]
  ) {
    this.routesBounds = boundsOf(routes.flatMap((route) => [...route.path, ...route.stations]));
    for (const route of routes) {
      const { stations } = route;
      this.majorStations.add(stations[0]).add(stations[stations.length - 1]);
      for (const other of routes) {
        const start = other.path[0];
        const change = stations.find((st) => Math.hypot(st.x - start.x, st.z - start.z) < 300);
        if (other !== route && change) this.majorStations.add(change);
      }
      // A line that starts at another line's station has its own first stop further on
      if (route !== routes[0]) this.majorStations.delete(stations[0]);
    }

    this.root = document.createElement('div');
    this.root.id = 'satellite-map';
    this.root.className =
      'pointer-events-auto fixed inset-0 z-50 hidden flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm';
    this.root.innerHTML = this.template();
    container.appendChild(this.root);

    this.canvas = this.root.querySelector('#satellite-map-canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.statusEl = this.root.querySelector('#satellite-map-status')!;
    this.fitBtn = this.root.querySelector('#satellite-map-fit')!;
    this.trainBtn = this.root.querySelector('#satellite-map-center')!;
    this.zoomInBtn = this.root.querySelector('#satellite-map-zoom-in')!;
    this.zoomOutBtn = this.root.querySelector('#satellite-map-zoom-out')!;
    this.bind();
  }

  private template(): string {
    const button = 'cursor-pointer rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 aria-pressed:border-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white';
    const zoomButton = 'cursor-pointer h-9 w-9 rounded-xl border border-slate-200 bg-white/95 text-lg font-bold text-slate-800 shadow-lg hover:bg-slate-100 disabled:cursor-default disabled:opacity-50';
    return /* html */ `
      <section id="satellite-map-card" role="dialog" aria-label="Satellite map" class="overflow-hidden rounded-2xl border border-white/80 bg-slate-100 shadow-2xl">
        <aside id="satellite-map-key" class="flex shrink-0 flex-col gap-3 overflow-y-auto p-3.5 text-[11px] font-semibold text-slate-800">
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="text-sm font-extrabold leading-tight tracking-tight text-slate-900">Kochi Metro</div>
              <div class="text-slate-500">Satellite map</div>
            </div>
            <button id="satellite-map-close" class="${button}">Close</button>
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <button id="satellite-map-fit" class="${button}">Fit all</button>
            <button id="satellite-map-center" class="${button}">Train</button>
          </div>
          <div class="space-y-2 border-t border-slate-300 pt-3">
            ${this.routes.map((route) => `
              <div class="flex items-center gap-2">
                <svg class="shrink-0" width="24" height="8" aria-hidden="true">
                  <path d="M2 4H22" stroke="#0f172a" stroke-width="7" stroke-linecap="round"/>
                  <path d="M2 4H22" stroke="${route.color}" stroke-width="4" ${route.dash ? 'stroke-dasharray="6 4"' : 'stroke-linecap="round"'}/>
                </svg>
                <span><b>${route.phase}</b><span class="text-slate-500"> · ${route.status}</span></span>
              </div>
            `).join('')}
            <div class="flex items-center gap-2">
              <svg class="shrink-0" width="24" height="16" viewBox="-12 -8 24 16" aria-hidden="true">
                <path d="M8 0L-6 -6L-3 0L-6 6Z" fill="#facc15" stroke="#1e293b" stroke-width="1.5" stroke-linejoin="round"/>
              </svg>
              <span>Your train</span>
            </div>
          </div>
          <div class="mt-auto space-y-1.5 text-[10px] font-medium leading-snug text-slate-500">
            <p>${PHONE ? 'Drag to pan, pinch to zoom.' : 'Drag to pan, scroll to zoom. G or Esc closes the map.'}</p>
            <p>Contains modified Copernicus Sentinel data 2026. Phase alignments are game representations.</p>
          </div>
        </aside>
        <div id="satellite-map-view" class="relative min-h-0 shrink-0">
          <canvas id="satellite-map-canvas" class="absolute inset-0 block h-full w-full touch-none cursor-grab active:cursor-grabbing"></canvas>
          <div id="satellite-map-status" role="status" class="hidden absolute left-3 bottom-3 z-10 max-w-[70%] rounded-xl border border-amber-300 bg-white/95 px-3 py-2 text-xs text-amber-900 shadow-lg"></div>
          <div class="absolute left-3 top-3 z-10 flex flex-col gap-1.5">
            <button id="satellite-map-zoom-in" aria-label="Zoom in" class="${zoomButton}">+</button>
            <button id="satellite-map-zoom-out" aria-label="Zoom out" class="${zoomButton}">−</button>
          </div>
        </div>
      </section>
    `;
  }

  private bind(): void {
    this.root.querySelector('#satellite-map-close')?.addEventListener('click', () => this.close());
    this.root.querySelector('#satellite-map-fit')?.addEventListener('click', () => this.showAll());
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
        this.pxPerM = this.pinchStartScale * (distance / Math.max(1, this.pinchStartDistance));
        this.constrain();
        const midpointX = (first[0] + second[0]) / 2;
        const midpointY = (first[1] + second[1]) / 2;
        this.centerX = this.pinchAnchor[0] - (midpointX - this.size()[0] / 2) / this.pxPerM;
        this.centerZ = this.pinchAnchor[1] - (midpointY - this.size()[1] / 2) / this.pxPerM;
      } else if (this.dragging) {
        this.centerX = this.dragCenterX - (point.x - this.dragStartX) / this.pxPerM;
        this.centerZ = this.dragCenterZ - (point.y - this.dragStartY) / this.pxPerM;
      } else {
        return;
      }
      this.shows = null;
      this.constrain();
      this.queueRender();
    });
    this.canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const point = pointIn(this.canvas, event);
        // A mouse wheel sends a few large steps, a trackpad many small ones
        const px = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 33 : 1);
        this.zoom(Math.exp(-Math.max(-120, Math.min(120, px)) * 0.002), [point.x, point.y]);
      },
      { passive: false }
    );
    new ResizeObserver(() => {
      if (!this.isOpen) return;
      if (this.shows === 'all') this.showAll();
      else this.render();
    }).observe(this.canvas);
  }

  private startDrag(x: number, y: number): void {
    this.dragging = true;
    this.dragStartX = x;
    this.dragStartY = y;
    this.dragCenterX = this.centerX;
    this.dragCenterZ = this.centerZ;
  }

  private size(): [number, number] {
    return [this.canvas.clientWidth || 600, this.canvas.clientHeight || 650];
  }

  private fit(): MapView {
    return fitView(this.routesBounds, ...this.size(), FIT_PADDING);
  }

  private showAll(): void {
    Object.assign(this, this.fit());
    this.shows = 'all';
    this.render();
  }

  private centerOnTrain(): void {
    this.centerX = this.train.x;
    this.centerZ = this.train.z;
    this.pxPerM = TRAIN_SCALE;
    this.shows = 'train';
    this.render();
  }

  private maximumScale(): number {
    const tileResolution = (TILE_SIZE * 2 ** TILE_MAX_ZOOM) /
      (WEB_MERCATOR_CIRCUMFERENCE * MAP_ORIGIN_COS_LAT);
    return Math.min(0.1, tileResolution);
  }

  private constrain(): void {
    Object.assign(this, keepWithin(this, this.fit(), ...this.size(), this.maximumScale()));
  }

  private zoom(factor: number, anchor?: [number, number]): void {
    const worldAnchor = anchor ? this.screenToWorld(anchor[0], anchor[1]) : null;
    this.pxPerM *= factor;
    this.constrain();
    if (anchor && worldAnchor) {
      const nextAnchor = this.screenToWorld(anchor[0], anchor[1]);
      this.centerX += worldAnchor[0] - nextAnchor[0];
      this.centerZ += worldAnchor[1] - nextAnchor[1];
      this.constrain();
    }
    this.shows = null;
    this.queueRender();
  }

  private dpr(): number {
    return Math.min(window.devicePixelRatio || 1, 2);
  }

  private tileZoom(): number {
    const zoom = Math.round(
      Math.log2(
        (this.pxPerM * this.dpr() * WEB_MERCATOR_CIRCUMFERENCE * MAP_ORIGIN_COS_LAT) / TILE_SIZE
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

  private tileMapBounds(zoom: number, tileX: number, tileY: number): MapBounds {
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

  private tile(zoom: number, tileX: number, tileY: number): HTMLImageElement {
    const key = `${zoom}/${tileX}/${tileY}`;
    let tile = this.tileImages.get(key);
    if (tile) {
      // Last in the map is last used
      this.tileImages.delete(key);
      this.tileImages.set(key, tile);
    } else {
      tile = new Image();
      tile.decoding = 'async';
      this.tileImages.set(key, tile);
      tile.onload = () => this.queueRender();
      tile.onerror = () => {
        this.failedTiles.add(key);
        this.queueRender();
      };
      tile.src = `${this.tilesBaseUrl}${key}.jpg`;
    }
    return tile;
  }

  /** The tiles covering a part of the ground, as far as there is a picture of it. */
  private tileRange(zoom: number, xMin: number, xMax: number, zMin: number, zMax: number): [number, number, number, number] {
    // A metre in from the edge, which is itself the edge of a tile
    const west = Math.max(this.imageBounds.xMin + 1, xMin);
    const east = Math.min(this.imageBounds.xMax - 1, xMax);
    const north = Math.max(this.imageBounds.zMin + 1, zMin);
    const south = Math.min(this.imageBounds.zMax - 1, zMax);
    return [
      this.tileXForLon(this.localXToLon(west), zoom),
      this.tileXForLon(this.localXToLon(east), zoom),
      this.tileYForLat(this.localZToLat(north), zoom),
      this.tileYForLat(this.localZToLat(south), zoom),
    ];
  }

  private loadBase(): void {
    const { xMin, xMax, zMin, zMax } = this.imageBounds;
    const [x0, x1, y0, y1] = this.tileRange(BASE_ZOOM, xMin, xMax, zMin, zMax);
    for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) this.tile(BASE_ZOOM, x, y);
  }

  /** Forgets the tiles used longest ago. */
  private dropOldTiles(): void {
    let extra = this.tileImages.size - MAX_TILES;
    for (const key of this.tileImages.keys()) {
      if (extra <= 0) break;
      if (key.startsWith(`${BASE_ZOOM}/`)) continue;
      this.tileImages.delete(key);
      extra -= 1;
    }
  }

  private drawTiles(): { pending: number; failed: number } {
    const zoom = this.tileZoom();
    const [width, height] = this.size();
    const [viewWest, viewNorth] = this.screenToWorld(0, 0);
    const [viewEast, viewSouth] = this.screenToWorld(width, height);
    const [minTileX, maxTileX, minTileY, maxTileY] = this.tileRange(zoom, viewWest, viewEast, viewNorth, viewSouth);
    // Tiles end on whole screen pixels, or a dark hairline shows where two of them meet
    const dpr = this.dpr();
    const snap = (px: number): number => Math.round(px * dpr) / dpr;
    let pending = 0;
    let failed = 0;

    for (let tileY = minTileY; tileY <= maxTileY; tileY += 1) {
      for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
        const tile = this.tile(zoom, tileX, tileY);
        const ready = tile.complete && tile.naturalWidth > 0;
        if (!ready) {
          if (this.failedTiles.has(`${zoom}/${tileX}/${tileY}`)) failed += 1;
          else pending += 1;
        }
        const bounds = this.tileMapBounds(zoom, tileX, tileY);
        const [left, top] = this.worldToScreen(bounds.xMin, bounds.zMin).map(snap);
        const [right, bottom] = this.worldToScreen(bounds.xMax, bounds.zMax).map(snap);
        if (ready) {
          this.ctx.drawImage(tile, left, top, right - left, bottom - top);
          continue;
        }
        // Until it is here, the same ground from the sharpest coarser tile that is
        for (let up = 1; zoom - up >= TILE_MIN_ZOOM; up += 1) {
          const span = 2 ** up;
          const coarse = this.tileImages.get(`${zoom - up}/${Math.floor(tileX / span)}/${Math.floor(tileY / span)}`);
          if (!coarse?.complete || coarse.naturalWidth === 0) continue;
          const part = TILE_SIZE / span;
          this.ctx.drawImage(
            coarse, (tileX % span) * part, (tileY % span) * part, part, part, left, top, right - left, bottom - top
          );
          break;
        }
      }
    }

    this.dropOldTiles();
    return { pending, failed };
  }

  /** Where an odd window shape reaches past the picture, it fades out instead of stopping at a hard edge. */
  private fadeEdges(left: number, top: number, right: number, bottom: number): void {
    const ctx = this.ctx;
    const [width, height] = this.size();
    const edge = (x0: number, y0: number, x1: number, y1: number, x: number, y: number, w: number, h: number): void => {
      const fade = ctx.createLinearGradient(x0, y0, x1, y1);
      fade.addColorStop(0, `rgb(${BACKGROUND})`);
      fade.addColorStop(1, `rgba(${BACKGROUND}, 0)`);
      ctx.fillStyle = fade;
      ctx.fillRect(x, y, w, h);
    };
    if (top > 0) edge(0, top, 0, top + EDGE_FADE, 0, top - 1, width, EDGE_FADE + 1);
    if (bottom < height) edge(0, bottom, 0, bottom - EDGE_FADE, 0, bottom - EDGE_FADE, width, EDGE_FADE + 1);
    if (left > 0) edge(left, 0, left + EDGE_FADE, 0, left - 1, 0, EDGE_FADE + 1, height);
    if (right < width) edge(right, 0, right - EDGE_FADE, 0, right - EDGE_FADE, 0, EDGE_FADE + 1, height);
  }

  private worldToScreen(x: number, z: number): [number, number] {
    const [width, height] = this.size();
    return [width / 2 + (x - this.centerX) * this.pxPerM, height / 2 + (z - this.centerZ) * this.pxPerM];
  }

  private screenToWorld(x: number, y: number): [number, number] {
    const [width, height] = this.size();
    return [this.centerX + (x - width / 2) / this.pxPerM, this.centerZ + (y - height / 2) / this.pxPerM];
  }

  private queueRender(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.render();
    });
  }

  private render(): void {
    if (!this.isOpen) return;
    const dpr = this.dpr();
    const [width, height] = this.size();
    this.constrain();
    const zoomedOut = this.pxPerM <= this.fit().pxPerM * 1.001;
    if (zoomedOut) this.shows = 'all';
    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = `rgb(${BACKGROUND})`;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    const [left, top] = this.worldToScreen(this.imageBounds.xMin, this.imageBounds.zMin);
    const [right, bottom] = this.worldToScreen(this.imageBounds.xMax, this.imageBounds.zMax);
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    const tileState = this.drawTiles();
    ctx.restore();
    this.fadeEdges(left, top, right, bottom);

    this.statusEl.classList.toggle('hidden', tileState.failed === 0 && tileState.pending === 0);
    this.statusEl.textContent = tileState.failed > 0
      ? 'Some of the satellite picture could not be loaded.'
      : 'Loading the satellite picture…';

    this.fitBtn.setAttribute('aria-pressed', String(this.shows === 'all'));
    this.trainBtn.setAttribute('aria-pressed', String(this.shows === 'train'));
    this.zoomInBtn.disabled = this.pxPerM >= this.maximumScale() * 0.999;
    this.zoomOutBtn.disabled = zoomedOut;

    // All lines, then all stations, then all names, so that no line runs over a name. Phase 1 on top.
    const upwards = [...this.routes].reverse();
    for (const route of upwards) this.drawLine(route);
    for (const route of upwards) this.drawStations(route);
    this.drawTrain();
    this.drawNames();
  }

  private drawLine(route: SatelliteMapRoute): void {
    if (route.path.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    route.path.forEach((point, index) => {
      const [x, y] = this.worldToScreen(point.x, point.z);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    if (route.dash) {
      ctx.lineCap = 'butt';
      ctx.setLineDash(route.dash);
    }
    ctx.strokeStyle = route.color;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
  }

  private drawStations(route: SatelliteMapRoute): void {
    const ctx = this.ctx;
    for (const station of route.stations) {
      const major = this.majorStations.has(station);
      const [x, y] = this.worldToScreen(station.x, station.z);
      ctx.fillStyle = major ? '#fff' : '#0b1216';
      ctx.strokeStyle = major ? '#0b1216' : route.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, major ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawNames(): void {
    const ctx = this.ctx;
    const [width, height] = this.size();
    const close = this.pxPerM >= ALL_NAMES_SCALE;
    const fontFor = (major: boolean): string => `${major ? 700 : 600} ${close || major ? 11 : 10}px system-ui, sans-serif`;
    const avoid: Array<[number, number]> = [this.worldToScreen(this.train.x, this.train.z)];
    const wanted: LabelRequest[] = [];
    ctx.save();
    for (const route of this.routes) {
      let last: [number, number] | null = null;
      for (const point of route.path) {
        const at = this.worldToScreen(point.x, point.z);
        if (last && Math.hypot(at[0] - last[0], at[1] - last[1]) < 5) continue;
        last = at;
        if (at[0] > -200 && at[0] < width + 200 && at[1] > -50 && at[1] < height + 50) avoid.push(at);
      }
      for (const station of route.stations) {
        const major = this.majorStations.has(station);
        const [x, y] = this.worldToScreen(station.x, station.z);
        ctx.font = fontFor(major);
        wanted.push({ text: station.name, x, y, width: ctx.measureText(station.name).width, height: 12, major });
      }
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.fillStyle = '#fff';
    for (const label of placeLabels(wanted, avoid, width, height)) {
      ctx.font = fontFor(label.major);
      ctx.strokeText(label.text, label.left, label.top + label.height / 2);
      ctx.fillText(label.text, label.left, label.top + label.height / 2);
    }
    ctx.restore();
  }

  private drawTrain(): void {
    const [x, y] = this.worldToScreen(this.train.x, this.train.z);
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(this.train.tz, this.train.tx));
    ctx.fillStyle = 'rgba(250, 204, 21, 0.38)';
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-8, -8);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  open(train: SatelliteTrainPose): void {
    this.train = train;
    this.isOpen = true;
    this.root.classList.remove('hidden');
    // Another try for tiles that did not load last time
    for (const key of this.failedTiles) this.tileImages.delete(key);
    this.failedTiles.clear();
    this.loadBase();
    this.showAll();
  }

  close(): void {
    this.isOpen = false;
    this.root.classList.add('hidden');
  }
}

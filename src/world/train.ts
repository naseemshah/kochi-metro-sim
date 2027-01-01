// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { CameraMode, Notch, StationData, TrainsetInfo, WeatherMode } from '../types';
import { NOTCH_LABELS } from '../types';
import type { TrackSpline } from '../sim/spline';
import { finishShadersSteps, graphicsCaughtUp, inSlices } from './steps';
import { screenSharpness } from './geoKit';
import { buildCabCockpit, type CabCockpit } from './cabCockpit';
import type { MetroTrainKit } from './metroTrain';
import { isNight, isRain } from '../sim/weather';
import { layoutTcmsRoute } from './tcmsRoute';
import { cameraAtPlatform, platformCameraShot } from './platformCamera';

/** The lens of the platform cameras, unless the picture asks for its own. */
const CCTV_FOV = 58;

export interface TrainUpdateInput {
  s: number;
  speedMs: number;
  permittedKmh: number;
  notch: Notch;
  /** Reverser: +1 forward, -1 reverse. */
  direction: 1 | -1;
  doorsOpen: boolean;
  doorClosingAnnouncing?: boolean;
  doorProgress: number;
  atpWarning: boolean;
  /** The protection is switched off: the screen shows the board and says so. */
  unprotected?: boolean;
  atoActive: boolean;
  cameraMode: CameraMode;
  nextStation: StationData;
  routeStations: StationData[];
  stoppingStations: StationData[];
  /** To the next stop; below zero once the nose has passed it. */
  distToNextM: number;
  /** The board is out of sight in the rain, so no display says how far it is. */
  boardHidden?: boolean;
  /** Nobody can tell how far along the train is, so the route shows no train between two stations. */
  stopHidden?: boolean;
  /** A second mark on the speedometer, km/h: the speed a train without power needs. */
  markKmh?: number | null;
  /** The supply is gone: the cab lamp is out. */
  dark?: boolean;
  /** The third rail is dead and the train runs on its battery: the left screen says so. */
  supplyLost?: boolean;
  /** The key has not been turned yet: no lights, and a dark desk. */
  switchedOff?: boolean;
  boardingPct: number | null;
  /** False on runs to or from the yard, which carry nobody. */
  inService: boolean;
  dwellRemainingSec: number | null;
  weather: WeatherMode;
  elapsedSec: number;
  /** Seconds as the player lives them, also when the game runs faster. */
  playerSec: number;
  runElapsedSec: number;
  /** A picture for the right screen in place of the platform cameras. */
  camera?: { from: THREE.Vector3; look: THREE.Vector3; title: string; fov?: number };
}

/** Switches on the desk that belong to the train itself. */
// The train headlight is the only spot light in the game and casts no shadow, so by itself it would
// shine through the viaduct deck onto the road. Nothing far below the lamp is lit.
{
  const at = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (chunk.includes(at)) {
    THREE.ShaderChunk.lights_fragment_begin = chunk.replace(
      at,
      `${at}
		directLight.color *= 1.0 - smoothstep( 3.0, 5.0, dot( spotLight.position - geometryPosition, ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) );`
    );
  }
}

export type CabSwitch = 'headlight' | 'cabLight' | 'wiper';

export interface TrainSystem {
  group: THREE.Group;
  /** Front to back, each with +Z towards the front and +X to the left. */
  coaches: readonly THREE.Group[];
  cab: CabCockpit;
  toggleSwitch: (name: CabSwitch) => void;
  setTrainset: (info: TrainsetInfo) => void;
  setWeather: (mode: WeatherMode) => void;
  /** Below the street the headlights come on by day and the wipers stop. */
  setUnderground: (on: boolean) => void;
  update: (input: TrainUpdateInput, spline: TrackSpline) => void;
  renderLiveCctv: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    input: TrainUpdateInput,
    spline: TrackSpline
  ) => void;
  /** Prepares the shaders for the live CCTV picture while the page stays free, then draws it once. */
  prewarmCctv: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, spline: TrackSpline, s: number) => Promise<void>;
  dispose: () => void;
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/**
 * Articulated 3-coach Alstom Metropolis (DMC + TC + DMC, 66.55m).
 * Carries the driving cab, shown in Cab view, and draws its three displays:
 *  - Left TCMS screen (route line, timetable, power/brake bar, 3-coach doors)
 *  - Center ATP Speedometer screen (radial analog dial, digital km/h, limit arc, clock)
 *  - Right Platform CCTV monitor (live animated door/platform schematic)
 */
export function buildTrain(initialTrainset: TrainsetInfo, kit: MetroTrainKit): TrainSystem {
  const group = new THREE.Group();
  group.name = 'train-alstom-metropolis';

  const train = kit.createTrain(initialTrainset, 'TRPT');
  group.add(train.group);
  const lead = train.coaches[0];
  // Light in the air ahead of the lamps. It fades with distance and towards the sides of the cone,
  // so that from outside it reads as a glow and not as a sheet of glass.
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying float vAhead; varying vec3 vN; varying vec3 vV;
      void main() {
        vAhead = position.z / 38.0;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal;
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uOpacity; varying float vAhead; varying vec3 vN; varying vec3 vV;
      void main() {
        float along = smoothstep(0.0, 0.03, vAhead) * pow(1.0 - clamp(vAhead, 0.0, 1.0), 2.5);
        float facing = abs(dot(normalize(vN), normalize(vV)));
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.58) * along * facing * facing * uOpacity, 1.0);
        #include <logdepthbuf_fragment>
      }`,
  });

  // Screens are drawn in units of 512 by 360, with as many pixels as the player's display can show
  const fine = 2 * screenSharpness();
  const screenCanvas = (w: number, h: number): [CanvasRenderingContext2D, THREE.CanvasTexture] => {
    const c = document.createElement('canvas');
    c.width = Math.round(w * fine);
    c.height = Math.round(h * fine);
    const ctx = c.getContext('2d')!;
    ctx.scale(c.width / w, c.height / h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return [ctx, t];
  };
  const [tcmsCtx, tcmsTex] = screenCanvas(512, 360);
  const [speedoCtx, speedoTex] = screenCanvas(512, 360);
  const [cctvCtx, cctvTex] = screenCanvas(512, 360);

  // REAL live 3D Platform CCTV camera + render target (just like Delhi NCR Drive!)
  const cctvRT = new THREE.WebGLRenderTarget(Math.round(512 * fine), Math.round(360 * fine), {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  });
  const prevClear = new THREE.Color();
  const cctvCam = new THREE.PerspectiveCamera(CCTV_FOV, 512 / 360, 0.2, 160);
  const cctvScreenMat = new THREE.MeshBasicMaterial({ map: cctvTex });
  const [cctvOverlayCtx, cctvOverlayTex] = screenCanvas(512, 36);
  let lastCctvRender = -999;

  const cab = buildCabCockpit(tcmsTex, speedoTex, cctvScreenMat, cctvOverlayTex);
  const { cctvOverlayMesh } = cab;
  // On the group rather than the lead coach, whose shell is hidden while the cab is shown
  cab.group.rotation.order = 'YXZ';
  cab.group.visible = false;
  group.add(cab.group);

  // Headlights ride on the group, not the lead coach, because the coach is hidden in cab view
  const lampRig = new THREE.Group();
  lampRig.rotation.order = 'YXZ';
  const coneGeo = new THREE.ConeGeometry(4.4, 38, 18, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, 19);
  for (const lx of [-0.95, 0.95]) {
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(lx, 1.5, 11.2);
    cone.rotation.x = 0.08;
    lampRig.add(cone);
  }
  const headlightSpot = new THREE.SpotLight(0xfff3d1, 0, 95, Math.PI / 6.2, 0.52, 1.15);
  headlightSpot.position.set(0, 1.8, 11.4);
  headlightSpot.target.position.set(0, 0.4, 55);
  lampRig.add(headlightSpot, headlightSpot.target);
  group.add(lampRig);

  let currentTrainset = initialTrainset;
  let lastDrawTime = -999;
  let lastCabSec = 0;
  let lastPlayerSec = 0;
  let lastDestCode = 'TRPT';

  function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let shortened = text;
    while (shortened.length && ctx.measureText(`${shortened}...`).width > maxWidth) {
      shortened = shortened.slice(0, -1);
    }
    return `${shortened.trimEnd()}...`;
  }

  function drawTcmsScreen(input: TrainUpdateInput): void {
    const ctx = tcmsCtx;
    // Crisp light-mode TCMS panel for authentic metro cab contrast against dark dashboard
    ctx.fillStyle = '#e8edf2';
    ctx.fillRect(0, 0, 512, 360);

    // Header, red while the supply is gone
    ctx.fillStyle = input.supplyLost ? '#b91c1c' : '#0f3f4c';
    ctx.fillRect(0, 0, 512, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 23px Inter, sans-serif';
    ctx.textAlign = 'left';
    const originName = input.routeStations[0]?.name ?? input.nextStation.name;
    const destName = input.routeStations[input.routeStations.length - 1]?.name ?? 'Thrippunithura';
    ctx.fillText(fitText(ctx, `From ${originName} to ${destName}`, 362), 14, 30);
    ctx.textAlign = 'right';
    ctx.fillStyle = input.supplyLost ? '#ffffff' : input.atoActive ? '#6ee7b7' : '#bae6fd';
    ctx.font = '800 21px Inter, sans-serif';
    ctx.fillText(input.supplyLost ? 'Supply lost' : input.atoActive ? 'ATO On' : 'On time', 498, 30);

    // Keep every station in view by following the train through a bounded itinerary window.
    const route = layoutTcmsRoute(input.routeStations, input.stoppingStations, input.s, input.speedMs);
    const firstY = 78;
    const lastY = 260;
    const rowGap = route.visibleCount > 1 ? Math.min(32, (lastY - firstY) / (route.visibleCount - 1)) : 32;
    const markerY = firstY + ((input.stopHidden ? Math.floor(route.trainPosition) : route.trainPosition) - route.firstVisibleIndex) * rowGap;
    const visibleRows = route.rows.slice(route.firstVisibleIndex, route.firstVisibleIndex + route.visibleCount);

    if (route.visibleCount > 1) {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(34, firstY);
      ctx.lineTo(34, firstY + (route.visibleCount - 1) * rowGap);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(34, firstY);
      ctx.lineTo(34, Math.max(firstY, Math.min(firstY + (route.visibleCount - 1) * rowGap, markerY)));
      ctx.stroke();
    }

    visibleRows.forEach(({ station, index, action }) => {
      const y = firstY + (index - route.firstVisibleIndex) * rowGap;
      const isTrainAtStation = route.stoppedAtIndex === index;
      const hasPassed = index < route.trainPosition - 0.02;
      ctx.fillStyle = hasPassed ? '#bfdbfe' : '#f8fafc';
      ctx.strokeStyle = hasPassed || isTrainAtStation ? '#0284c7' : '#64748b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(34, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = isTrainAtStation ? '#0f172a' : '#334155';
      ctx.font = isTrainAtStation ? '800 21px Inter, sans-serif' : '700 20px Inter, sans-serif';
      ctx.fillText(fitText(ctx, station.name, 262), 54, y + 7);

      ctx.textAlign = 'right';
      ctx.fillStyle = action === 'STOP' ? '#0f3f4c' : '#64748b';
      ctx.font = '800 15px Inter, sans-serif';
      ctx.fillText(action, 384, y + 5);
    });

    if (route.rows.length > route.visibleCount) {
      const trackTop = firstY;
      const trackHeight = (route.visibleCount - 1) * rowGap;
      const thumbHeight = Math.max(18, trackHeight * route.visibleCount / route.rows.length);
      const thumbTravel = trackHeight - thumbHeight;
      const startRatio = route.firstVisibleIndex / (route.rows.length - route.visibleCount);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(392, trackTop, 3, trackHeight);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(391, trackTop + thumbTravel * startRatio, 5, thumbHeight);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#475569';
      ctx.font = '700 13px Inter, sans-serif';
      ctx.fillText(
        `${route.firstVisibleIndex + 1}-${route.firstVisibleIndex + route.visibleCount}/${route.rows.length}`,
        388,
        64
      );
    }

    // The moving train marker is smaller than the station nodes; at a stop it sits inside the node.
    if (!input.stopHidden) {
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.arc(34, Math.max(firstY - 5, Math.min(lastY + 5, markerY)), 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Right vertical Power / Brake notch gauge
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(402, 62, 86, 212);
    ctx.fillStyle = '#334155';
    ctx.font = '800 19px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Power', 445, 84);
    ctx.fillText('Brake', 445, 260);

    const n = input.notch;
    const midY = 168;
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(420, midY - 1, 50, 2);
    if (n > 0) {
      const h = (n / 3) * 68;
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(422, midY - h, 46, h);
    } else if (n < 0) {
      const h = (Math.abs(n) / 4) * 68;
      ctx.fillStyle = n === -4 ? '#dc2626' : '#f59e0b';
      ctx.fillRect(422, midY, 46, h);
    }
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 28px Inter, sans-serif';
    ctx.fillText(NOTCH_LABELS[n], 445, midY + 10);

    // 3-coach door indicators
    const coachLabels = ['Coach 1', 'Coach 2', 'Coach 3'];
    for (let c = 0; c < 3; c++) {
      const x = 18 + c * 158;
      ctx.fillStyle = input.doorsOpen ? '#fef3c7' : '#d1fae5';
      ctx.strokeStyle = input.doorsOpen ? '#d97706' : '#059669';
      ctx.lineWidth = 2;
      ctx.fillRect(x, 286, 146, 36);
      ctx.strokeRect(x, 286, 146, 36);
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 19px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(coachLabels[c], x + 73, 311);
    }

    // Bottom status bar (Boarding XX% / Departure in MM:SS or All doors shut)
    ctx.fillStyle = '#dbe4ec';
    ctx.fillRect(0, 330, 512, 30);
    ctx.font = '800 19px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = input.doorsOpen ? '#b45309' : '#065f46';
    if (input.doorsOpen && input.boardingPct !== null) {
      ctx.fillText(`Boarding ${Math.round(input.boardingPct)}%`, 16, 352);
    } else if (input.doorsOpen) {
      ctx.fillText('Doors open', 16, 352);
    } else {
      ctx.fillText('All doors shut', 16, 352);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    if (input.dwellRemainingSec !== null && input.doorsOpen) {
      ctx.fillText(`Departure in ${fmtClock(input.dwellRemainingSec)}`, 496, 352);
    } else {
      ctx.fillText(input.boardHidden ? 'Out of sight' : `${Math.max(0, Math.round(input.distToNextM))} m`, 496, 352);
    }

    tcmsTex.needsUpdate = true;
  }

  function drawSpeedoScreen(input: TrainUpdateInput): void {
    const ctx = speedoCtx;
    ctx.fillStyle = '#05080c';
    ctx.fillRect(0, 0, 512, 360);

    // Left vertical braking-distance tape bar (just like the reference ATP display!)
    const barX = 56;
    const barTop = 62;
    const barBot = 282;
    const barH = barBot - barTop;
    ctx.strokeStyle = 'rgba(148,163,184,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(barX, barTop);
    ctx.lineTo(barX, barBot);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 17px Inter, sans-serif';
    ctx.textAlign = 'right';
    for (const [m, frac] of [
      ['1000', 0],
      ['500', 0.25],
      ['200', 0.5],
      ['100', 0.72],
      ['0', 1],
    ] as Array<[string, number]>) {
      const yy = barTop + frac * barH;
      ctx.fillText(m, barX - 8, yy + 4);
      ctx.fillRect(barX - 4, yy, 8, 2);
    }

    const distClamped = input.boardHidden ? 1000 : Math.max(0, Math.min(1000, input.distToNextM));
    const distFrac = 1 - Math.sqrt(distClamped / 1000);
    const fillH = Math.max(0, (1 - distFrac) * barH);
    ctx.fillStyle = input.distToNextM < 180 && !input.stopHidden ? '#facc15' : '#38bdf8';
    ctx.fillRect(barX + 4, barBot - fillH, 12, fillH);

    // Speedometer dial shifted nicely right of the braking tape
    const cx = 290;
    const cy = 180;
    const r = 122;
    const startA = Math.PI * 0.75;
    const sweepA = Math.PI * 1.5;

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, startA + sweepA);
    ctx.stroke();

    const permFrac = Math.min(1, input.permittedKmh / 100);
    ctx.strokeStyle = input.atpWarning ? '#ef4444' : '#14b8a6';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, startA + sweepA * permFrac);
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '800 24px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let spd = 0; spd <= 100; spd += 10) {
      const f = spd / 100;
      const a = startA + sweepA * f;
      const inner = spd % 20 === 0 ? r - 22 : r - 12;
      ctx.strokeStyle = spd >= input.permittedKmh ? '#f87171' : '#e2e8f0';
      ctx.lineWidth = spd % 20 === 0 ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
      ctx.stroke();
      if (spd % 20 === 0) {
        ctx.fillText(String(spd), cx + Math.cos(a) * (r - 43), cy + Math.sin(a) * (r - 43));
      }
    }

    if (input.markKmh) {
      const a = startA + sweepA * Math.min(1, input.markKmh / 100);
      const p = (d: number, off: number): [number, number] => [cx + Math.cos(a + off) * d, cy + Math.sin(a + off) * d];
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(...p(r - 4, 0));
      ctx.lineTo(...p(r + 20, 0.11));
      ctx.lineTo(...p(r + 20, -0.11));
      ctx.fill();
    }

    const spdKmh = input.speedMs * 3.6;
    const spdFrac = Math.min(1, spdKmh / 100);
    const na = startA + sweepA * spdFrac;
    ctx.strokeStyle = input.atpWarning ? '#ef4444' : '#f8fafc';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(na) * (r - 20), cy + Math.sin(na) * (r - 20));
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx, cy, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = input.atpWarning ? '#fca5a5' : '#ffffff';
    ctx.font = '800 46px Inter, sans-serif';
    ctx.fillText(String(Math.round(spdKmh)), cx, cy - 4);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 17px Inter, sans-serif';
    ctx.fillText('km/h', cx, cy + 25);

    // Top bar
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5eead4';
    ctx.font = '800 20px Inter, sans-serif';
    ctx.fillText(currentTrainset.name, 16, 26);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(input.unprotected ? 'ATP off' : `ATP ${Math.round(input.permittedKmh)}`, 494, 26);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 17px Inter, sans-serif';
    ctx.fillText(input.unprotected ? 'Cut-out' : input.atoActive ? 'Automatic' : 'Coded manual', 498, 52);

    // What the train is doing, in the gap of the dial, and the two keys of the real screen
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 25px Inter, sans-serif';
    ctx.fillText(input.speedMs < 0.05 ? 'STOP' : input.notch > 0 ? 'POWER' : input.notch < 0 ? 'BRAKE' : 'COAST', cx, cy + 92);
    ctx.font = '800 15px Inter, sans-serif';
    ['MENU', 'CREW ID'].forEach((t, i) => {
      ctx.fillStyle = '#7fb2cf';
      ctx.fillRect(418, 246 + i * 32, 82, 27);
      ctx.fillStyle = '#05131c';
      ctx.fillText(t, 459, 260 + i * 32);
    });

    // Bottom status bar: target distance + run clock
    ctx.textAlign = 'left';
    ctx.fillStyle = input.doorsOpen ? '#fbbf24' : '#cbd5e1';
    ctx.font = '800 21px Inter, sans-serif';
    ctx.fillText(
      input.doorsOpen
        ? 'Doors open'
        : input.boardHidden ? 'Platform out of sight' : `0 km/h in ${Math.max(0, Math.round(input.distToNextM))} m`,
      16,
      334
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '800 21px Inter, sans-serif';
    ctx.fillText(fmtClock(input.runElapsedSec), 494, 334);

    speedoTex.needsUpdate = true;
  }

  function drawCctvStandby(): void {
    const ctx = cctvCtx;
    ctx.fillStyle = '#070a0e';
    ctx.fillRect(0, 0, 512, 360);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = '700 20px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Cameras', 18, 28);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '800 28px Inter, sans-serif';
    ctx.fillText('Platform cameras', 256, 168);
    ctx.fillStyle = '#64748b';
    ctx.font = '600 22px Inter, sans-serif';
    ctx.fillText('Picture at the next stop', 256, 204);
    cctvTex.needsUpdate = true;
  }

  function updateCctvOverlay(input: TrainUpdateInput): void {
    const ctx = cctvOverlayCtx;
    ctx.clearRect(0, 0, 512, 36);
    ctx.fillStyle = 'rgba(5, 10, 15, 0.78)';
    ctx.fillRect(0, 0, 512, 36);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 21px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(input.camera?.title ?? `${input.nextStation.name}, left side`, 14, 26);
    ctx.textAlign = 'right';
    ctx.fillStyle = input.doorsOpen ? '#fbbf24' : '#34d399';
    ctx.fillText(input.doorsOpen && input.inService ? '● BOARDING' : '● LIVE', 500, 26);
    cctvOverlayTex.needsUpdate = true;
  }

  function aimCctvCam(spline: TrackSpline, s: number, override?: { from: THREE.Vector3; look: THREE.Vector3 }): void {
    const shot = override ?? platformCameraShot(spline, s);
    cctvCam.position.copy(shot.from);
    cctvCam.lookAt(shot.look);
  }

  function renderToCctvTarget(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    // Temporarily reveal lead coach exterior & hide cab overlay during CCTV render pass!
    const prevCabVis = cab.group.visible;
    const prevLeadVis = lead.visible;
    cab.group.visible = false;
    lead.visible = true;

    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(cctvRT);
    // The sky is beyond the camera's reach: haze takes its place, once the scene's own dark background is out of the way
    const { background } = scene;
    scene.background = null;
    renderer.getClearColor(prevClear);
    const prevAlpha = renderer.getClearAlpha();
    if (scene.fog) renderer.setClearColor(scene.fog.color, 1);
    renderer.clear();
    renderer.render(scene, cctvCam);
    scene.background = background;
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.shadowMap.autoUpdate = prevShadow;

    // Restore visibility
    cab.group.visible = prevCabVis;
    lead.visible = prevLeadVis;
  }

  /**
   * Renders a REAL live 3D platform CCTV feed from a camera mounted beside the lead coach
   * looking back down the platform (real articulated commuters, open doors, yellow edge, signs!).
   */
  function renderLiveCctv(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    input: TrainUpdateInput,
    spline: TrackSpline
  ): void {
    const inCab = input.cameraMode === 'cab';
    const atStation = cameraAtPlatform(input.distToNextM) || input.doorsOpen;
    if (!inCab || !(atStation || input.camera)) {
      if (cctvScreenMat.map !== cctvTex) {
        cctvScreenMat.map = cctvTex;
        cctvScreenMat.needsUpdate = true;
      }
      cctvOverlayMesh.visible = false;
      return;
    }

    // Throttle live CCTV re-render to ~10 Hz so main viewport stays silky 60 FPS
    if (input.playerSec - lastCctvRender < 0.095 && cctvScreenMat.map === cctvRT.texture) return;
    lastCctvRender = input.playerSec;

    updateCctvOverlay(input);
    aimCctvCam(spline, input.s, input.camera);
    const fov = input.camera?.fov ?? CCTV_FOV;
    if (cctvCam.fov !== fov) {
      cctvCam.fov = fov;
      cctvCam.updateProjectionMatrix();
    }
    renderToCctvTarget(renderer, scene);

    if (cctvScreenMat.map !== cctvRT.texture) {
      cctvScreenMat.map = cctvRT.texture;
      cctvScreenMat.needsUpdate = true;
    }
    cctvOverlayMesh.visible = true;
  }

  async function prewarmCctv(renderer: THREE.WebGLRenderer, scene: THREE.Scene, spline: TrackSpline, s: number): Promise<void> {
    aimCctvCam(spline, s);
    // A picture drawn into a texture needs its own version of each shader
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(cctvRT);
    const compiled = renderer.compileAsync(scene, cctvCam);
    renderer.setRenderTarget(prevTarget);
    await compiled;
    await graphicsCaughtUp(renderer);
    await inSlices(finishShadersSteps(renderer));
    renderToCctvTarget(renderer, scene);
  }

  function setTrainset(info: TrainsetInfo): void {
    currentTrainset = info;
    train.setIdentity(info, lastDestCode);
  }

  let weather: WeatherMode = 'day';
  let underground = false;
  let off = false;
  const switches: Record<CabSwitch, boolean> = { headlight: false, cabLight: true, wiper: false };

  function applyHeadlights(): void {
    const on = switches.headlight && !off;
    coneMat.uniforms.uOpacity.value = !on ? 0 : isNight(weather) || underground ? 0.22 : isRain(weather) ? 0.15 : 0.03;
    headlightSpot.intensity = !on ? 0 : isNight(weather) || underground ? 24 : 14;
  }

  function toggleSwitch(name: CabSwitch): void {
    switches[name] = !switches[name];
    applyHeadlights();
  }

  /** A change of weather resets headlights and wiper; the cab light stays as the driver left it. */
  function setWeather(mode: WeatherMode): void {
    weather = mode;
    cab.setWeather(mode);
    setSwitches();
  }

  function setSwitches(): void {
    switches.headlight = underground || isNight(weather) || isRain(weather);
    switches.wiper = !underground && isRain(weather);
    applyHeadlights();
  }

  /** So does going into a tunnel, or coming out. */
  function setUnderground(on: boolean): void {
    if (on === underground) return;
    underground = on;
    setSwitches();
  }

  function update(input: TrainUpdateInput, spline: TrackSpline): void {
    train.place(spline, input.s, 1);
    if (off !== !!input.switchedOff) {
      off = !off;
      applyHeadlights();
    }
    const doorsClosing = Boolean(input.doorClosingAnnouncing) || (!input.doorsOpen && input.doorProgress > 0.01);
    train.setDoors(input.doorProgress, doorsClosing, input.elapsedSec);
    train.setOccupied(input.inService);
    lampRig.position.copy(lead.position);
    lampRig.rotation.copy(lead.rotation);

    // The modelled cab stands in for the lead coach's shell in Cab view
    const inCab = input.cameraMode === 'cab';
    cab.group.visible = inCab;
    if (inCab) {
      cab.group.position.copy(lead.position);
      cab.group.rotation.copy(lead.rotation);
      cab.update(
        {
          notch: input.notch,
          doorsOpen: input.doorsOpen,
          doorClosingAnnouncing: input.doorClosingAnnouncing,
          atoActive: input.atoActive,
          direction: input.direction,
          on: !off,
          ...switches,
          cabLight: switches.cabLight && !input.dark,
          elapsedSec: input.elapsedSec,
        },
        Math.min(0.1, Math.max(0, input.elapsedSec - lastCabSec)),
        Math.min(0.1, Math.max(0, input.playerSec - lastPlayerSec))
      );
    }
    lastCabSec = input.elapsedSec;
    lastPlayerSec = input.playerSec;
    lead.visible = !inCab;

    const dest = input.inService ? input.nextStation.code : 'DEPOT';
    if (dest !== lastDestCode) {
      lastDestCode = dest;
      train.setIdentity(currentTrainset, lastDestCode);
    }

    // Refresh cockpit displays cleanly at ~8 Hz when in Cab view
    if (inCab && input.playerSec - lastDrawTime > 0.12) {
      lastDrawTime = input.playerSec;
      drawTcmsScreen(input);
      drawSpeedoScreen(input);
      if (!cameraAtPlatform(input.distToNextM) && !input.doorsOpen && !input.camera) {
        drawCctvStandby();
      }
    }
  }

  function dispose(): void {
    cab.dispose();
    train.dispose();
    tcmsTex.dispose();
    speedoTex.dispose();
    cctvTex.dispose();
    cctvOverlayTex.dispose();
    cctvRT.dispose();
    cctvScreenMat.dispose();
    coneMat.dispose();
    coneGeo.dispose();
  }

  return {
    group,
    coaches: train.coaches,
    cab,
    toggleSwitch,
    setTrainset,
    setWeather,
    setUnderground,
    update,
    renderLiveCctv,
    prewarmCctv,
    dispose,
  };
}

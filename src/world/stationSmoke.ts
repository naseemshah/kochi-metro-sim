// SPDX-License-Identifier: GPL-3.0-or-later
//
// Smoke that hangs in the hall of a station and drifts along it: soft clouds that always face the camera, drawn
// in one call. They keep out of the train, and thin out close to the eye. Where the smoke tears open along the line
// the same clouds stand over the track in banks, with daylight between them.
import * as THREE from 'three';
import { platformEnds } from '../sim/berth';
import type { TrackSpline } from '../sim/spline';
import type { StationData } from '../types';
import { PLATFORM_TOP_M, platformEdgeAt } from './corridor';
import { canvasTexture, seededRandom } from './geoKit';

/** Clouds in one hall, with the graphics at their best. */
export const PUFFS = 170;
/** The smoke reaches this far out of either end of the hall. */
const OUT_M = 14;
/** A cloud lives while it drifts this far, at this speed. */
const DRIFT = { m: 15, ms: 0.75 };
const TRAIN_M = 66;

/** One cloud: along and across the track it stands by, up from the rail, and its half width. */
export interface PuffSpot {
  s: number;
  lat: number;
  up: number;
  size: number;
  /** The floor below it, up from the rail. */
  floor: number;
}

/** Where the clouds hang. Any first part of the list fills the hall as evenly as all of it. */
export function puffSpots(from: number, to: number, edgeM: number, otherTrackM: number, n = PUFFS, seed = 4242): PuffSpot[] {
  const r = seededRandom(seed);
  const [left, right] = [-edgeM - 4, otherTrackM + edgeM + 4];
  return Array.from({ length: n }, () => {
    const lat = left + r() * (right - left);
    const low = r();
    const size = 2.3 + r() * 2.7;
    const track = lat > -edgeM && lat < otherTrackM + edgeM;
    return { s: from - OUT_M + r() * (to - from + OUT_M * 2), lat, up: (track ? 0.9 : 1.7) + low * low * 4.9, size, floor: track ? 0.2 : PLATFORM_TOP_M };
  });
}

/** Banks over the line, and the middle of the gaps between them, in metres. */
export const BANK = { m: 46, gapM: 62 };

/** Clouds along the open line: each bank smaller and thinner than the one before it. */
export function bankSpots(from: number, to: number, otherTrackM: number, n = PUFFS, seed = 77): PuffSpot[] {
  const r = seededRandom(seed);
  const banks = Math.max(1, Math.floor((to - from + BANK.gapM) / (BANK.m + BANK.gapM)));
  const weight = Array.from({ length: banks }, (_, i) => 1 - (0.6 * i) / banks);
  const all = weight.reduce((a, b) => a + b, 0);
  return Array.from({ length: n }, () => {
    let pick = r() * all;
    const bank = Math.max(0, weight.findIndex((w) => (pick -= w) <= 0));
    const lat = otherTrackM / 2 + (r() - 0.5) * 2 * (10 + r() * 24);
    const onDeck = Math.abs(lat - otherTrackM / 2) < otherTrackM / 2 + 3;
    const floor = onDeck ? 0.2 : -7;
    return { s: from + bank * (BANK.m + BANK.gapM) + r() * BANK.m, lat, up: floor + 1.5 + r() * r() * (onDeck ? 9 : 17), size: (4 + r() * 4.5) * weight[bank] ** 0.5, floor };
  });
}

const VERTEX = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec4 aPuff;   // place, half width
  attribute vec4 aMove;   // direction of the track, phase, turn
  attribute vec4 aAt;     // along the track, across it, height of the floor, which of the four pictures
  uniform float uTime, uThick, uSight;
  uniform vec2 uTrain;
  varying vec2 vUv;
  varying vec2 vIn;
  varying float vFade;
  varying float vOver;
  void main() {
    float life = fract(aMove.z + uTime * ${(DRIFT.ms / DRIFT.m).toFixed(4)});
    float drift = (life - 0.5) * ${DRIFT.m.toFixed(1)};
    vec3 at = aPuff.xyz + vec3(aMove.x, 0.0, aMove.y) * drift;
    at.y += sin(uTime * 0.35 + aMove.w) * 0.25;
    vec4 mvPosition = viewMatrix * vec4(at, 1.0);
    float depth = -mvPosition.z;
    float s = aAt.x + drift;
    float beside = smoothstep(1.2, 1.9, abs(aAt.y) - aPuff.w * 0.3);
    float within = smoothstep(uTrain.x - 3.0, uTrain.x, s) * smoothstep(uTrain.y + 3.0, uTrain.y, s);
    vFade = uThick * smoothstep(0.0, 0.22, life) * smoothstep(1.0, 0.78, life) * smoothstep(1.5, 2.0 + 1.3 * aPuff.w, depth) * (1.0 - within * (1.0 - beside));
    // Farther than this it has the colour of the haze it stands in
    if (vFade < 0.004 || depth > uSight * 1.7) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    float c = cos(aMove.w), n = sin(aMove.w);
    vIn = position.xy;
    vUv = (position.xy * 0.5 + 0.5 + vec2(mod(aAt.w, 2.0), floor(aAt.w * 0.5))) * 0.5;
    vec2 off = mat2(c, n, -n, c) * position.xy * aPuff.w * vec2(1.3, 0.9);
    mvPosition.xy += off;
    vOver = at.y + off.y - aAt.z;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FRAGMENT = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform sampler2D uMap;
  uniform vec3 uColour;
  varying vec2 vUv;
  varying vec2 vIn;
  varying float vFade;
  varying float vOver;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    // No hard line where a cloud meets the floor
    float a = t.a * vFade * smoothstep(1.0, 0.7, length(vIn)) * smoothstep(0.0, 0.9, vOver);
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColour * (0.72 + 0.5 * t.r), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/** Four clouds on one sheet: how thick in the alpha, how light in the colour. */
function cloudPictures(): THREE.Texture {
  const t = canvasTexture(512, 512, (g) => {
    for (let k = 0; k < 4; k++) {
      const r = seededRandom(11 + k * 77);
      const [ox, oy] = [(k % 2) * 256, (k >> 1) * 256];
      g.save();
      g.beginPath();
      g.rect(ox, oy, 256, 256);
      g.clip();
      for (let i = 0; i < 46; i++) {
        const a = r() * 6.28;
        const d = Math.sqrt(r()) * 66;
        const x = ox + 128 + Math.cos(a) * d;
        const y = oy + 128 + Math.sin(a) * d;
        const size = 20 + r() * 40;
        const v = 110 + Math.round(r() * 145);
        const soft = g.createRadialGradient(x, y, 0, x, y, size);
        soft.addColorStop(0, `rgba(${v},${v},${v},0.15)`);
        soft.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.fillStyle = soft;
        g.fillRect(ox, oy, 256, 256);
      }
      g.restore();
    }
  });
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 1;
  return t;
}

export interface StationSmoke {
  group: THREE.Group;
  /** `smoke` from 0 to 1; null puts it away. `s` is the nose of the train on this track, `share` how many of the clouds to draw. */
  update: (at: { spline: TrackSpline; stations: readonly StationData[]; s: number; smoke: number; sightM: number; share: number; torn?: { from: number; to: number } } | null, elapsedSec: number) => void;
  dispose: () => void;
}

/** Where the train has left the last hall before `s` behind it. */
function hallEndM(stations: readonly StationData[], s: number): number {
  return Math.max(...stations.map((st) => platformEnds(st).to + TRAIN_M + OUT_M).filter((e) => e < s), s - 200);
}

export function buildStationSmoke(): StationSmoke {
  const group = new THREE.Group();
  group.name = 'station-smoke';
  const map = cloudPictures();
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const attr = (name: string) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
    geo.setAttribute(name, a);
    return a;
  };
  const [puff, move, where] = ['aPuff', 'aMove', 'aAt'].map(attr);
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uMap: { value: map },
    uTime: { value: 0 },
    uThick: { value: 0 },
    uSight: { value: 45 },
    uTrain: { value: new THREE.Vector2(-1e6, -1e6) },
    uColour: { value: new THREE.Color('#a99578') },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: true });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;
  group.add(mesh);
  let shown: { spline: TrackSpline; code: string } | null = null;
  const HALL = new THREE.Color('#a99578');
  const LIT = new THREE.Color('#ecd2a6');

  const inHall = (spline: TrackSpline, st: StationData): PuffSpot[] => {
    const { from, to } = platformEnds(st);
    const mid = (from + to) / 2;
    return puffSpots(from, to, platformEdgeAt(spline, mid), Math.abs(spline.getTrackCentreAt(mid)));
  };

  function fill(spline: TrackSpline, spots: PuffSpot[]): void {
    spots.forEach((q, i) => {
      const p = spline.sampleAt(q.s);
      const r = (k: number) => (Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;
      puff.setXYZW(i, p.x + p.rx * q.lat, p.y + q.up, p.z + p.rz * q.lat, q.size);
      move.setXYZW(i, p.tx, p.tz, Math.abs(r(1)), r(2) * 6.28);
      where.setXYZW(i, q.s, q.lat, p.y + q.floor, i % 4);
    });
    for (const a of [puff, move, where]) a.needsUpdate = true;
  }

  return {
    group,
    update(at, elapsedSec) {
      const st = at && at.smoke > 0.01 ? at.stations.find((x) => platformEnds(x).to + TRAIN_M + OUT_M > at.s) : undefined;
      // Out of the last hall in the thick of it, the clouds move on to the open line
      const torn = at?.torn && at.s < at.torn.to + TRAIN_M && st && platformEnds(st).from > at.torn.from ? at.torn : undefined;
      mesh.visible = !!st && (torn?.from ?? platformEnds(st).from - OUT_M) - at!.s < at!.sightM * 2;
      if (!mesh.visible) return;
      const code = torn ? 'torn' : st!.code;
      if (shown?.spline !== at!.spline || shown.code !== code) {
        shown = { spline: at!.spline, code };
        fill(at!.spline, torn ? bankSpots(torn.from, torn.to, Math.abs(at!.spline.getTrackCentreAt(torn.from))) : inHall(at!.spline, st!));
      }
      uniforms.uColour.value.lerpColors(LIT, HALL, at!.smoke);
      uniforms.uTime.value = elapsedSec;
      uniforms.uSight.value = at!.sightM;
      uniforms.uTrain.value.set(at!.s - TRAIN_M, at!.s);
      // Fewer clouds are each a little thicker
      // The clouds change places behind the train and are gone by then; the new ones come up little by little
      const leaves = torn ? torn.to + TRAIN_M : platformEnds(st!).to + TRAIN_M + OUT_M;
      const ease = THREE.MathUtils.smoothstep(leaves - at!.s, 0, 60) * (torn ? THREE.MathUtils.smoothstep(at!.s, hallEndM(at!.stations, torn.from), torn.from) * THREE.MathUtils.smoothstep(at!.smoke, 0.02, 0.3) : 1);
      const thick = ease * (torn ? 0.5 : 0.62 * Math.min(1, 50 / at!.sightM));
      uniforms.uThick.value = Math.min(1, thick * (1 + (1 - at!.share) * 0.7));
      geo.instanceCount = Math.round(PUFFS * at!.share);
    },
    dispose() {
      geo.dispose();
      material.dispose();
      map.dispose();
    },
  };
}

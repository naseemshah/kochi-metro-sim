// SPDX-License-Identifier: GPL-3.0-or-later
//
// Diwali on the ground: rows of oil lamps, strings of fairy lights, and people out on the terraces,
// some with sparklers. Each light is one point, so that tens of thousands cost little.
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import type { StationData } from '../types';
import { PLATFORM_TOP_M, PLATFORM_WIDTH_M, platformEdgeAt, platformZone } from './corridor';
import { at, frameAt, seededRandom } from './geoKit';
import type { InfillBuilding } from './infillPlan';
import type { RiderSpot } from './metroTrain';

/** A house as far as the lights care. */
export interface House {
  sApprox: number;
  h: number;
  roofStyle: number;
  flat: number[];
}

export interface FestiveSources {
  spline: TrackSpline;
  stations: StationData[];
  /** Mapped houses beside a stretch of the line. */
  mapped: (from: number, to: number) => readonly House[];
  infill: readonly InfillBuilding[];
  /** The jetty's own frame: x away from the line, z along it. */
  jetty: THREE.Matrix4;
  people: { make: (spots: RiderSpot[], seed: number) => THREE.BufferGeometry; material: THREE.Material } | null;
  /** Where crowds watch from: along the line, to the right, how many, how far they spread. */
  crowds: ReadonlyArray<readonly [s: number, right: number, n: number, spread: number]>;
}

export interface FestiveLights {
  group: THREE.Group;
  update: (now: number, camera: THREE.PerspectiveCamera, viewHeightPx: number) => void;
  dispose: () => void;
}

const FROM = 18700;
const TO = 27880;
const PIECE = 500;
/** Lamps only this close to the line; behind that the houses hide them. */
const REACH = 190;
const FLAME = 0;
const FAIRY = 1;
const SPARKLER = 2;
const FLAME_COLOUR = [1, 0.56, 0.17] as const;
const STRINGS: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
  [[1, 0.74, 0.36]], [[1, 0.82, 0.52]], [[1, 0.74, 0.36]],
  [[1, 0.24, 0.16], [0.25, 1, 0.36], [0.3, 0.46, 1], [1, 0.72, 0.2]],
  [[0.4, 0.6, 1]], [[1, 0.3, 0.55], [1, 0.76, 0.36]],
];

/** What one stretch of the line shows. */
class Lights {
  readonly pos: number[] = [];
  readonly look: number[] = [];
  readonly col: number[] = [];

  /** `size` in metres: how large the light itself looks. */
  add(x: number, y: number, z: number, kind: number, size: number, c: readonly [number, number, number] | readonly number[], seed: number): void {
    this.pos.push(x, y, z);
    this.look.push(kind, size, seed);
    this.col.push(c[0], c[1], c[2]);
  }
}

export function lightsMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uNow: { value: 0 }, uFocal: { value: 900 }, uThin: { value: 2.2 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec3 aLook; attribute vec3 aCol;
      uniform float uNow; uniform float uFocal; uniform float uThin;
      varying vec3 vCol; varying float vKind; varying float vPx; varying float vSeed;
      void main() {
        float kind = aLook.x, seed = aLook.z;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float away = max(0.3, -mv.z);
        float px = aLook.y * uFocal / away;
        float k = 1.0;
        if (kind < 0.5) k = 0.8 + 0.14 * sin(uNow * (7.0 + seed * 5.0) + seed * 50.0) + 0.1 * sin(uNow * 17.3 + seed * 91.0);
        else if (kind < 1.5) k = 0.72 + 0.28 * sin(uNow * 1.6 + seed * 6.2832);
        else k = 0.75 + 0.5 * fract(sin(floor(uNow * 24.0) + seed * 71.0) * 437.5);
        // Smaller than a pixel or two: keep the size and dim it with distance instead
        float wide = max(px, uThin);
        k *= clamp(px / uThin, 0.62, 1.0) * (1.0 - smoothstep(900.0, 1500.0, away) * 0.8);
        // Far off, thousands of them share a few pixels, and would add up to a white bar on the horizon
        k *= pow(min(1.0, 500.0 / away), 3.0);
        vCol = aCol * k;
        vKind = kind; vPx = wide; vSeed = seed;
        gl_PointSize = min(wide * (kind < 1.5 ? 3.2 : 4.0), 220.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNow;
      varying vec3 vCol; varying float vKind; varying float vPx; varying float vSeed;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        p.y = -p.y;
        float r = length(p);
        if (r > 1.0) discard;
        float halo = (1.0 - r) * (1.0 - r);
        vec3 c;
        if (vKind > 1.5) {
          // A sparkler: needles of light that change all the time
          float a = atan(p.y, p.x);
          float tick = floor(uNow * 26.0);
          float arm = fract(sin(floor((a + 3.1416) * 5.5) * 12.98 + tick * 3.7 + vSeed * 40.0) * 4375.5);
          float needle = smoothstep(arm, arm * 0.35, r) * pow(abs(cos(a * 5.5 + 1.5708)), 3.0);
          c = vCol * (needle * 1.5 + halo * halo * 0.7) + vec3(1.0) * exp(-r * r * 60.0);
        } else if (vKind < 0.5 && vPx > 5.0) {
          // Near enough to have a shape: a drop with a white heart
          vec2 q = vec2(p.x * 1.9, (p.y - 0.04) * 0.86);
          q.x *= 1.0 + smoothstep(-0.15, 0.5, q.y) * 2.6;
          float d = length(q);
          float body = smoothstep(0.34, 0.2, d);
          c = vCol * (body * 1.35 + halo * halo * 0.6) + vec3(1.0, 0.86, 0.55) * smoothstep(0.24, 0.05, d) * 0.7;
        } else {
          c = vCol * (halo * halo * 1.1 + exp(-r * r * 14.0) * 1.2);
        }
        gl_FragColor = vec4(1.0 - exp(-c * 1.5), 1.0);
      }`,
  });
}

export function lightsGeometry(pos: number[], look: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aLook', new THREE.Float32BufferAttribute(look, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export function buildFestiveLights(src: FestiveSources): FestiveLights {
  const { spline } = src;
  const group = new THREE.Group();
  group.name = 'festive-lights';
  const material = lightsMaterial();
  const geos: THREE.BufferGeometry[] = [];
  const bowls: THREE.Matrix4[] = [];

  /** Rows of lamps where houses are the whole view. */
  const plenty = (s: number): number => (s > 19400 && s < 20250 ? 0.96 : 0.66);

  /** Lamps along the edges of a house that face the line, and lights down some fronts. */
  function dress(l: Lights, b: House, people: RiderSpot[]): void {
    const n = b.flat.length >> 1;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      cx += b.flat[i * 2] / n;
      cz += b.flat[i * 2 + 1] / n;
    }
    const r = seededRandom(Math.abs(Math.floor(cx * 7.3 + cz * 13.1)) + 1);
    const roll = r();
    const p = spline.sampleAt(b.sApprox);
    const right = (cx - p.x) * p.rx + (cz - p.z) * p.rz;
    if (Math.abs(right) > REACH || b.h > 70) return;
    const strung = r() < 0.2 && b.h > 5;
    const lamps = roll < plenty(b.sApprox);
    if (!lamps && !strung) return;
    const colours = STRINGS[Math.floor(r() * STRINGS.length)];
    const top = b.h + (b.roofStyle === 0 && b.h >= 5.5 ? 0.78 : 0.06);
    /** Floors with lamps along them, under the roof. */
    const floors = Array.from({ length: Math.max(0, Math.floor((b.h - 1.5) / 3.2)) }, (_, k) => 1.05 + k * 3.2).filter(() => r() < (b.h > 24 ? 0.3 : 0.55));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [x0, z0, x1, z1] = [b.flat[i * 2], b.flat[i * 2 + 1], b.flat[j * 2], b.flat[j * 2 + 1]];
      const len = Math.hypot(x1 - x0, z1 - z0);
      if (len < 2.4) continue;
      // Outwards, and only where that is towards the line
      let nx = (z1 - z0) / len;
      let nz = -(x1 - x0) / len;
      if (nx * ((x0 + x1) / 2 - cx) + nz * ((z0 + z1) / 2 - cz) < 0) [nx, nz] = [-nx, -nz];
      if ((nx * p.rx + nz * p.rz) * Math.sign(right) > 0.3) continue;
      const row = (y: number, out: number, step: number): void => {
        for (let d = step / 2; d < len; d += step) {
          const t = d / len;
          l.add(x0 + (x1 - x0) * t + nx * out, y + 0.09, z0 + (z1 - z0) * t + nz * out, FLAME, 0.17, FLAME_COLOUR, r());
        }
      };
      const far = Math.abs(right) > 90 ? 1.7 : 1;
      if (lamps) {
        row(top, b.roofStyle === 0 ? -0.08 : 0.3, 1.35 * far);
        for (const y of floors) row(y, 0.16, 1.7 * far);
      }
      if (strung) {
        const drop = Math.min(b.h - 2.5, 13);
        const c = colours[Math.floor(r() * colours.length)];
        for (let d = 0.6; d < len; d += 1.5 * far) {
          const hang = drop * (0.55 + 0.45 * r());
          for (let y = 0; y < hang; y += 0.62 * far) {
            const lit = colours.length > 1 ? colours[Math.floor(r() * colours.length)] : c;
            const t = d / len;
            l.add(x0 + (x1 - x0) * t + nx * 0.14, b.h - 0.15 - y, z0 + (z1 - z0) * t + nz * 0.14, FAIRY, 0.075, lit, r());
          }
        }
      }
      // A family on the terrace, at the edge that faces the line
      if (lamps && b.roofStyle === 0 && b.h > 5 && b.h < 17 && Math.abs(right) < 75 && len > 6 && r() < 0.34) {
        const count = 2 + Math.floor(r() * 4);
        const mid = 0.25 + r() * 0.5;
        for (let k = 0; k < count; k++) {
          const t = mid + ((k - count / 2) * 0.75) / len;
          const back = 0.65 + r() * 0.7;
          const [x, z] = [x0 + (x1 - x0) * t - nx * back, z0 + (z1 - z0) * t - nz * back];
          people.push({ matrix: at(x, b.h, z, 0, Math.atan2(nx, nz) + (r() - 0.5) * 1.6), seated: false });
          if (r() < 0.3) l.add(x + nx * 0.42, b.h + 1.32, z + nz * 0.42, SPARKLER, 0.5, [1, 0.86, 0.56], r());
        }
      }
    }
  }

  /** The drawn houses have no floor plan to hand, so their lamps stand on the wall in front. */
  function dressInfill(l: Lights, b: InfillBuilding): void {
    const roll = (b.seed * 17.3) % 1;
    if (roll > plenty(b.s)) return;
    const [sin, cos] = [Math.sin(b.yaw), Math.cos(b.yaw)];
    const p = spline.sampleAt(b.s);
    if (Math.abs((b.x - p.x) * p.rx + (b.z - p.z) * p.rz) > REACH) return;
    const r = seededRandom(Math.floor(b.seed * 1e6) + 3);
    const put = (side: number, out: number, y: number, kind: number, size: number, c: readonly number[]): void =>
      l.add(b.x + cos * side + sin * out, y, b.z - sin * side + cos * out, kind, size, c, r());
    for (let d = -b.w / 2; d <= b.w / 2; d += 1.15) put(d, b.d / 2 + 0.35, 0.62, FLAME, 0.17, FLAME_COLOUR);
    if (r() < 0.3) {
      const colours = STRINGS[Math.floor(r() * STRINGS.length)];
      for (let d = -b.w / 2; d <= b.w / 2; d += 0.42) put(d, b.d / 2 + 0.2, 2.75 * b.tall + 0.12 * Math.cos(d * 2.6), FAIRY, 0.075, colours[Math.floor(r() * colours.length)]);
    }
  }

  function addPiece(from: number, to: number): void {
    const l = new Lights();
    const people: RiderSpot[] = [];
    for (const b of src.mapped(from, to)) dress(l, b, people);
    for (const b of src.infill) if (b.s >= from && b.s < to) dressInfill(l, b);
    for (const st of src.stations) {
      if (st.s < from || st.s >= to) continue;
      const zone = platformZone(st, spline);
      const r = seededRandom(st.index + 90);
      for (const side of [1, -1] as const) {
        for (let s = zone.from + 1.2; s < zone.to - 1; s += 0.8) {
          const edge = platformEdgeAt(spline, s) + PLATFORM_WIDTH_M - 0.34;
          const q = spline.sampleAt(s);
          const right = side === 1 ? edge : -spline.getTrackCentreAt(s) - edge;
          const y = q.y + PLATFORM_TOP_M;
          l.add(q.x + q.rx * right, y + 0.12, q.z + q.rz * right, FLAME, 0.17, FLAME_COLOUR, r());
          bowls.push(at(q.x + q.rx * right, y, q.z + q.rz * right));
        }
      }
    }
    for (const [s, right, count, spread] of src.crowds) {
      if (s < from || s >= to) continue;
      const r = seededRandom(Math.floor(s));
      const q = frameAt(spline, s, right, -spline.sampleAt(s).y);
      const o = new THREE.Vector3();
      for (let i = 0; i < count; i++) {
        const m = q.clone().multiply(at((r() - 0.5) * spread * 0.7, 0.16, (r() - 0.5) * spread, 0, r() * 6.28));
        people.push({ matrix: m, seated: false });
        o.setFromMatrixPosition(m);
        if (r() < 0.24) l.add(o.x + (r() - 0.5) * 0.8, 1.55, o.z + (r() - 0.5) * 0.8, SPARKLER, 0.5, [1, 0.86, 0.56], r());
      }
    }
    if (l.pos.length) {
      const g = lightsGeometry(l.pos, l.look, l.col);
      geos.push(g);
      const points = new THREE.Points(g, material);
      points.renderOrder = 20;
      group.add(points);
    }
    if (people.length && src.people) {
      const g = src.people.make(people, Math.floor(from));
      g.computeBoundingSphere();
      geos.push(g);
      group.add(new THREE.Mesh(g, src.people.material));
    }
  }
  for (let s = FROM; s < TO; s += PIECE) addPiece(s, Math.min(TO, s + PIECE));

  // ---- the jetty: lights along the roof and down the quay, and two boats dressed overall ---------
  {
    const l = new Lights();
    const v = new THREE.Vector3();
    const r = seededRandom(77);
    const put = (x: number, y: number, z: number, kind: number, size: number, c: readonly number[]): void => {
      v.set(x, y, z).applyMatrix4(src.jetty);
      l.add(v.x, v.y, v.z, kind, size, c, r());
    };
    const line = (a: readonly number[], b: readonly number[], step: number, sag: number, colours: ReadonlyArray<readonly number[]>): void => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const n = Math.max(2, Math.round(len / step));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        put(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t, FAIRY, 0.1, colours[i % colours.length]);
      }
    };
    const warm = STRINGS[0];
    const many = STRINGS[3];
    for (const y of [5.95, 6.45]) {
      line([11.3, y, -90.5], [32.7, y, -90.5], 0.5, 0, warm);
      line([11.3, y, -55.5], [32.7, y, -55.5], 0.5, 0, warm);
      line([11.3, y, -90.5], [11.3, y, -55.5], 0.5, 0, warm);
      line([32.7, y, -90.5], [32.7, y, -55.5], 0.5, 0, warm);
    }
    // Lamps down the edge of the quay and the canal wall
    for (let x = 33; x < 70; x += 0.9) put(x, 1.1, -58.9, FLAME, 0.17, FLAME_COLOUR);
    for (let x = 71; x < 230; x += 1.5) for (const z of [-60.6, -89.4]) put(x, 1.08, z, FLAME, 0.17, FLAME_COLOUR);
    // The ferry lies along the quay, the other boat along the jetty: bow, stern and mast
    const dressBoat = (x: number, z: number, along: 'x' | 'z'): void => {
      const o = (a: number, y: number, c: number): number[] => (along === 'x' ? [x + a, y, z + c] : [x + c, y, z + a]);
      line(o(-11.5, 2.4, 0), o(0, 7.6, 0), 0.36, 0.5, many);
      line(o(11.5, 2.4, 0), o(0, 7.6, 0), 0.36, 0.5, many);
      for (const c of [-3, 3]) line(o(-10, 4.4, c), o(10, 4.4, c), 0.4, 0.12, warm);
    };
    dressBoat(54, -64, 'x');
    dressBoat(36, -78, 'z');
    const g = lightsGeometry(l.pos, l.look, l.col);
    geos.push(g);
    const points = new THREE.Points(g, material);
    points.renderOrder = 20;
    group.add(points);
  }

  // Clay bowls under the lamps that pass close by
  const bowlGeo = clayBowl();
  geos.push(bowlGeo);
  const clay = new THREE.MeshStandardMaterial({ color: 0x8c4527, roughness: 0.9, emissive: 0x5a2408, emissiveIntensity: 0.7 });
  const bowl = new THREE.InstancedMesh(bowlGeo, clay, Math.max(1, bowls.length));
  bowls.forEach((m, i) => bowl.setMatrixAt(i, m));
  bowl.count = bowls.length;
  bowl.frustumCulled = false;
  group.add(bowl);

  return {
    group,
    update: (now, camera, viewHeightPx) => {
      material.uniforms.uNow.value = now;
      material.uniforms.uFocal.value = viewHeightPx / 2 / Math.tan((camera.fov * Math.PI) / 360);
      material.uniforms.uThin.value = Math.max(1.7, viewHeightPx / 440);
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      material.dispose();
      clay.dispose();
      bowl.dispose();
    },
  };
}

/** A small clay lamp with a lip for the wick, 9 cm across. */
export function clayBowl(): THREE.BufferGeometry {
  const line = [[0.001, 0], [0.026, 0], [0.043, 0.022], [0.047, 0.036], [0.042, 0.036], [0.034, 0.02], [0.001, 0.016]];
  return new THREE.LatheGeometry(line.map(([x, y]) => new THREE.Vector2(x, y)), 12);
}

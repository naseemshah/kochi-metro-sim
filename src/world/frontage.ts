// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Draws the noted front row on both sides of a line. `frontagePlan.ts` says what stands where and
 * `frontageModels.ts` shapes it; this file owns the materials and hands out one stretch at a time, so
 * that a scenery chunk can be built over many frames.
 */
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import { isNight, isRain } from '../sim/weather';
import type { FrontageData, FrontagePlan } from './frontagePlan';
import { Batch, buildFrontBuilding, buildFrontEdge, buildFrontGround, buildFrontThing, type FrontBatches } from './frontageModels';
import { FIRST_CUT, FRONT_LAYER, LAST_CUT, makeFrontTexture, makeLettering } from './frontageTextures';
import { CAR_PAINTS } from './vehicleLooks';
import { buildParkedVehicles, type VehicleKind } from './vehicles';

export interface FrontageOptions {
  /** Height of the ground. Level without it. */
  heightAt?: (x: number, z: number) => number;
  /** The painted textures of another front row, to share. */
  layers?: THREE.DataArrayTexture;
}

export interface Frontage {
  plan: FrontagePlan;
  layers: THREE.DataArrayTexture;
  /** Adds the stretch to `parent` piece by piece; its geometries go on the list to be disposed. */
  build(from: number, to: number, parent: THREE.Group, disposables: THREE.BufferGeometry[]): Generator<void, void>;
  setWeather(mode: WeatherMode, windowLight?: number): void;
  dispose(): void;
}

/** Pieces short enough that those behind the camera are not drawn. */
const PIECE_M = 250;

function patch(m: THREE.MeshStandardMaterial, key: string, uniforms: Record<string, THREE.IUniform>, vertex: Record<string, string>, fragment: Record<string, string>): void {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const swap = (src: string, map: Record<string, string>): string => {
      let out = src;
      for (const [chunk, code] of Object.entries(map)) {
        const mark = `#include <${chunk}>`;
        if (!out.includes(mark)) throw new Error(`frontage: shader chunk ${chunk} not found`);
        out = out.replace(mark, code.replace('@@', mark));
      }
      return out;
    };
    shader.vertexShader = swap(shader.vertexShader, vertex);
    shader.fragmentShader = swap(shader.fragmentShader, fragment);
  };
  m.customProgramCacheKey = () => `frontage-${key}`;
}

/** Vehicles standing where parking was noted, in rows. */
function parked(plan: FrontagePlan, from: number, to: number, groundAt: (x: number, z: number) => number): Array<{ kind: VehicleKind; colour: number; m: THREE.Matrix4 }> {
  const out: Array<{ kind: VehicleKind; colour: number; m: THREE.Matrix4 }> = [];
  const put = (kind: VehicleKind, colour: number, x: number, z: number, yaw: number): void => {
    out.push({ kind, colour, m: new THREE.Matrix4().makeRotationY(yaw).setPosition(x, groundAt(x, z) + 0.08, z) });
  };
  const paints = CAR_PAINTS.reduce((sum, [, share]) => sum + share, 0);
  for (const p of plan.parked) {
    if (p.s < from || p.s >= to) continue;
    let left = p.roll * paints;
    const colour = CAR_PAINTS.findIndex(([, share]) => (left -= share) < 0);
    put((['hatchback', 'sedan', 'hatchback', 'suv'] as const)[Math.floor(p.roll * 400) % 4], Math.max(0, colour), p.x, p.z, p.yaw);
  }
  for (const p of plan.things) {
    if (p.t !== 'autos' || p.s < from || p.s >= to) continue;
    const n = Math.max(2, Math.min(7, Math.round((p.w || 9) / 3)));
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * 3.1;
      put('auto', 0, p.x + Math.cos(p.yaw) * u, p.z - Math.sin(p.yaw) * u, p.yaw + Math.PI / 2);
    }
  }
  return out;
}

/** Level at which a building stands on a slope, and the lowest corner of its plot. */
export function standOn(flat: readonly number[], toRoad: readonly [number, number], heightAt: (x: number, z: number) => number): { floor: number; low: number } {
  const n = flat.length / 2;
  let [low, sum, front, reach] = [Infinity, 0, -Infinity, -Infinity];
  for (let i = 0; i < flat.length; i += 2) reach = Math.max(reach, flat[i] * toRoad[0] + flat[i + 1] * toRoad[1]);
  for (let i = 0; i < flat.length; i += 2) {
    const y = heightAt(flat[i], flat[i + 1]);
    low = Math.min(low, y);
    sum += y;
    if (flat[i] * toRoad[0] + flat[i + 1] * toRoad[1] > reach - 3) front = Math.max(front, y);
  }
  // No doorway may end up below the street
  return { floor: Math.max(sum / n, front - 0.2), low: low - 0.3 };
}

export function buildFrontage(data: FrontageData, plan: FrontagePlan, opts: FrontageOptions = {}): Frontage {
  const { heightAt } = opts;
  const layers = opts.layers ?? makeFrontTexture();
  const letters = makeLettering(data);
  const uniforms = { uLayers: { value: layers }, uLit: { value: 0 }, uLampGlow: { value: 0 }, uWet: { value: 0 } };

  const slope = heightAt ? '-slope' : '';
  const vertex = {
    common: /* glsl */ `@@
      attribute vec2 look;${heightAt ? '\n      attribute float foot;' : ''}
      flat varying float vLayer; flat varying float vLamp; varying vec2 vTile; varying float vHigh;`,
    color_vertex: /* glsl */ `vColor = color * color;`,
    begin_vertex: /* glsl */ `@@
      vLayer = look.x;
      vLamp = fract(sin(look.y * 12.9898) * 4375.85);
      vTile = uv;
      vHigh = position.y${heightAt ? ' - foot' : ''};`,
  };
  const wallMaterial = (cut: boolean): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, vertexColors: true });
    patch(m, (cut ? 'trim' : 'mass') + slope, uniforms, vertex, {
      common: /* glsl */ `@@
        uniform highp sampler2DArray uLayers; uniform float uLit; uniform float uLampGlow; uniform float uWet;
        flat varying float vLayer; flat varying float vLamp; varying vec2 vTile; varying float vHigh;
        bool is(float l) { return abs(vLayer - l) < 0.5; }`,
      map_fragment: /* glsl */ `
        vec4 tex = texture(uLayers, vec3(vTile, vLayer));
        bool pierced = vLayer > ${FIRST_CUT - 0.5} && vLayer < ${LAST_CUT + 0.5};
        ${cut ? 'if (pierced && tex.a < 0.5) discard;' : ''}
        diffuseColor.rgb *= tex.rgb;
        // Red earth splashes up the foot of every wall in the rains
        if (is(${FRONT_LAYER.plaster}.0)) diffuseColor.rgb *= mix(vec3(0.70, 0.58, 0.48), vec3(1.0), smoothstep(0.0, 0.8, vHigh));
        float shine = pierced ? 0.0 : tex.a;
        bool pane = is(${FRONT_LAYER.window}.0) || is(${FRONT_LAYER.slider}.0) || is(${FRONT_LAYER.curtain}.0) || is(${FRONT_LAYER.ribbon}.0) || is(${FRONT_LAYER.glazing}.0) || is(${FRONT_LAYER.archwin}.0);
        diffuseColor.rgb *= 1.0 - 0.24 * uWet * (1.0 - shine);`,
      roughnessmap_fragment: /* glsl */ `
        float roughnessFactor = pane ? mix(roughness, 0.14, shine) : roughness - 0.36 * uWet;`,
      emissivemap_fragment: /* glsl */ `
        if (pane) {
          vec3 lamp = fract(vLamp * 13.7) > 0.4 ? vec3(1.0, 0.74, 0.42) : vec3(0.84, 0.92, 1.0);
          totalEmissiveRadiance += lamp * (shine * uLampGlow * 0.55 * step(vLamp, uLit));
        } else totalEmissiveRadiance += tex.rgb * (shine * uLampGlow * 0.95);`,
    });
    return m;
  };
  const mass = wallMaterial(false);
  const trim = wallMaterial(true);
  const boards = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const sheet = { uSheet: { value: letters.texture }, uLampGlow: uniforms.uLampGlow };
  patch(boards, 'boards' + slope, sheet, vertex, {
    common: /* glsl */ `@@
      uniform sampler2D uSheet; uniform float uLampGlow;
      flat varying float vLayer; flat varying float vLamp; varying vec2 vTile; varying float vHigh;`,
    // 0 is the plain board, 1 letters on it in black or white, 2 letters that stand free in their own colour
    color_fragment: /* glsl */ `@@
      if (vLayer > 0.5) {
        float ink = texture2D(uSheet, vTile).r;
        if (vLayer > 1.5) { if (ink < 0.45) discard; }
        else {
          float bright = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb = mix(diffuseColor.rgb, bright > 0.3 ? vec3(0.02, 0.025, 0.05) : vec3(1.0, 0.97, 0.9), smoothstep(0.25, 0.75, ink));
        }
      }`,
    emissivemap_fragment: /* glsl */ `totalEmissiveRadiance += diffuseColor.rgb * (0.05 + uLampGlow * (vLayer > 1.5 ? 1.0 : 0.6));`,
  });

  /** Entries of a list that is sorted by chainage. */
  const within = <T extends { s: number }>(list: readonly T[], from: number, to: number): T[] => list.filter((e) => e.s >= from && e.s < to);

  function* build(from: number, to: number, parent: THREE.Group, disposables: THREE.BufferGeometry[]): Generator<void, void> {
    const last = to + (to % PIECE_M === 0 ? 0 : 1);
    for (let a = from; a < to; a += PIECE_M) {
      const b = Math.min(last, a + PIECE_M);
      const out: FrontBatches = { mass: new Batch(), trim: new Batch(), boards: new Batch() };
      const ground = new Batch();
      const raise = (groundAt: (x: number, z: number) => number): void => [out.mass, out.trim, out.boards].forEach((q) => q.raise(groundAt));
      let n = 0;
      for (const e of within(plan.buildings, a, b)) {
        buildFrontBuilding(out, e, letters);
        if (heightAt) {
          const { floor, low } = standOn(e.flat, e.toRoad, heightAt);
          out.mass.raise(() => floor, low);
          raise(() => floor);
        }
        if (++n % 4 === 0) yield;
      }
      yield;
      for (const e of within(plan.edges, a, b)) buildFrontEdge(out, e);
      if (heightAt) raise(heightAt);
      yield;
      for (const g of within(plan.grounds, a, b)) buildFrontGround(ground, g);
      if (heightAt) ground.raise(heightAt);
      for (const p of within(plan.things, a, b)) {
        buildFrontThing(out, p);
        if (!heightAt) continue;
        const y = heightAt(p.x, p.z);
        raise(() => y);
      }
      yield;
      for (const [batch, material, cast] of [[ground, mass, false], [out.mass, mass, true], [out.trim, trim, false], [out.boards, boards, false]] as const) {
        const g = batch.geometry();
        if (!g) continue;
        const mesh = new THREE.Mesh(g, material);
        mesh.name = 'front-row';
        mesh.castShadow = cast;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        parent.add(mesh);
        disposables.push(g);
        yield;
      }
      const cars = parked(plan, a, b, heightAt ?? (() => 0));
      if (cars.length) {
        const { group } = buildParkedVehicles(cars);
        group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) disposables.push((o as THREE.Mesh).geometry);
        });
        parent.add(group);
        yield;
      }
    }
  }

  function setWeather(mode: WeatherMode, windowLight = 1): void {
    const night = isNight(mode);
    const wet = isRain(mode);
    uniforms.uLit.value = night ? 0.5 : wet ? 0.24 : 0;
    uniforms.uLampGlow.value = (night ? 1 : wet ? 0.4 : 0) * windowLight;
    uniforms.uWet.value = wet ? 1 : 0;
  }

  function dispose(): void {
    for (const m of [mass, trim, boards]) m.dispose();
    if (!opts.layers) layers.dispose();
    letters.texture.dispose();
  }

  setWeather('day');
  return { plan, layers, build, setWeather, dispose };
}

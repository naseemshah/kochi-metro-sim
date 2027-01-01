// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Draws the invented houses, shops and sheds that infillPlan.ts places on built-up land without
 * mapped buildings.
 *
 * Every kind has a detailed and a plain model, each drawn from one instance pool that is refilled
 * from the visible buildings whenever the camera moves. The number of draw calls therefore stays
 * the same however many buildings are loaded. `buildChunk` only queues a stretch of the line;
 * `update` prepares it within a small time budget per frame.
 */
import * as THREE from 'three';
import { isNight, mix, rainOf, weatherOf } from '../sim/weather';
import type { WeatherMode } from '../types';
import { INFILL_KIND, INFILL_KINDS, INFILL_SIZE, infillCorners, planInfill, type InfillBuilding, type InfillSource } from './infillPlan';
import { INFILL_HEIGHT, LAYER, SIGN_COUNT, buildForecourt, buildInfillModels, makeInfillTexture } from './infillModels';

export interface InfillSystem {
  /** Add it to the scene once. */
  group: THREE.Group;
  /** Every planned building of the line; their footprints are already in the index. */
  buildings: readonly InfillBuilding[];
  buildChunk(from: number, to: number): void;
  disposeChunk(from: number): void;
  /** Call once per frame, after the camera has moved. */
  update(camera: THREE.Camera): void;
  /** Finishes all queued work at once, for use behind a loading screen. */
  flush(): void;
  setWeather(mode: WeatherMode, wet?: number): void;
  dispose(): void;
}

/** Detailed models up to this distance. */
const NEAR_M = 125;
/** Beyond this the sun's shadow map has ended, straight ahead as well. */
const SHADOW_M = 200;
const FAR_M = 1500;
const FORECOURT_FAR_M = 700;
const FORECOURT_Y = 0.07;
const FRAME_BUDGET_MS = 0.6;
/** Matrix, then wall colour and seed, then roof colour and accent. */
const STRIDE = 24;

const WALLS = ['#f4f0e4', '#fbfaf5', '#efe3b8', '#e8d3a0', '#cfe0cf', '#bcd6dd', '#ecc9b0', '#e3b7a4', '#d8d3e2', '#d9d5cb', '#e6a86c', '#9fc4b4'];
const TILES = ['#a8492c', '#98402a', '#b5573a', '#7d3a2b', '#6b3b30', '#8a4a35', '#a03028'];
const SHEETS = ['#9aa5ab', '#5f86a8', '#7f9c86', '#b9bcb8', '#a26a4c', '#4f6f93'];
const ACCENTS = ['#5f7f9c', '#7a8a80', '#a0a4a6', '#4d6b57', '#93503c', '#bf9a4a', '#6a5f78'];

const WEATHER: Record<WeatherMode, { lit: number; glow: number; wet: number }> = {
  day: { lit: 0, glow: 0, wet: 0 },
  night: { lit: 0.46, glow: 1, wet: 0 },
  'day-rain': { lit: 0.2, glow: 0.42, wet: 1 },
  'night-rain': { lit: 0.46, glow: 1, wet: 1 },
};

interface Placed {
  kind: number;
  x: number;
  z: number;
  midY: number;
  bound: number;
  /** STRIDE numbers, ready to copy into a pool. */
  data: Float32Array;
  forecourt: Float32Array | null;
}

interface Chunk {
  x: number;
  z: number;
  todo: InfillBuilding[];
  ready: Placed[];
}

/** Instanced mesh over one interleaved buffer that grows on demand. */
class Pool {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.Material>;
  private buffer!: THREE.InstancedInterleavedBuffer;
  private used = 0;

  constructor(model: THREE.BufferGeometry, material: THREE.Material, private capacity: number, name: string, shadow: boolean) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = model.index;
    for (const [k, a] of Object.entries(model.attributes)) g.setAttribute(k, a);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.allocate(capacity);
  }

  private allocate(n: number): void {
    const old = this.buffer?.array;
    this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(n * STRIDE), STRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    if (old) this.buffer.array.set(old);
    const g = this.mesh.geometry;
    // Frees the old instance buffer on the GPU; the shared model is uploaded again when next drawn.
    if (old) g.dispose();
    for (let i = 0; i < 6; i++) g.setAttribute(`inst${i}`, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4));
    this.capacity = n;
  }

  begin(): void {
    this.used = 0;
  }

  push(data: Float32Array): void {
    if (this.used === this.capacity) this.allocate(this.capacity * 2);
    this.buffer.array.set(data, this.used * STRIDE);
    this.used++;
  }

  end(): void {
    this.mesh.geometry.instanceCount = this.used;
    this.mesh.visible = this.used > 0;
    if (!this.used) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.used * STRIDE);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

const INSTANCE_GLSL = /* glsl */ `
  attribute vec4 inst0; attribute vec4 inst1; attribute vec4 inst2; attribute vec4 inst3;
`;

/** Replaces shader chunks; '@@' stands for the original one. */
function patch(material: THREE.Material, key: string, uniforms: Record<string, THREE.IUniform>, vertex: Record<string, string>, fragment: Record<string, string>): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const swap = (src: string, map: Record<string, string>): string => {
      let out = src;
      for (const [chunk, code] of Object.entries(map)) {
        const mark = `#include <${chunk}>`;
        if (!out.includes(mark)) throw new Error(`infill: shader chunk ${chunk} not found`);
        out = out.replace(mark, code.replace('@@', mark));
      }
      return out;
    };
    shader.vertexShader = swap(shader.vertexShader, vertex);
    shader.fragmentShader = swap(shader.fragmentShader, fragment);
  };
  material.customProgramCacheKey = () => `infill-${key}`;
}

export function buildInfillBuildings(source: InfillSource, preplanned?: InfillBuilding[]): InfillSystem {
  const buildings = (preplanned ? [...preplanned] : planInfill(source)).sort((a, b) => a.s - b.s);
  const group = new THREE.Group();
  group.name = 'infill-buildings';

  const texture = makeInfillTexture();
  const uniforms = { uLayers: { value: texture }, uLit: { value: 0 }, uLampGlow: { value: 0 }, uWet: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  patch(
    material,
    'wall',
    uniforms,
    {
      common: /* glsl */ `@@
        ${INSTANCE_GLSL}
        attribute vec4 inst4; attribute vec4 inst5; attribute vec3 part;
        flat varying float vLayer; flat varying float vLamp; flat varying vec3 vPaint;
        varying vec2 vTile; varying float vHeight;
        float infillHash(float a, float b) { return fract(sin(a * 91.7 + b * 17.31) * 4373.17); }`,
      begin_vertex: /* glsl */ `
        vec3 transformed = (mat4(inst0, inst1, inst2, inst3) * vec4(position, 1.0)).xyz;
        float roll = infillHash(inst4.w, part.z);
        vLayer = part.x;
        vTile = uv;
        vHeight = position.y;
        vLamp = roll;
        if (part.x == ${LAYER.shutter}.0 && fract(roll * 7.3) > 0.42) vLayer = ${LAYER.shopfront}.0;
        if (part.x == ${LAYER.sign}.0) {
          float n = floor(infillHash(inst4.w + 0.37, part.z) * ${SIGN_COUNT}.0);
          vLayer += floor(n / 4.0);
          vTile.y = (3.0 - mod(n, 4.0) + mix(0.02, 0.98, uv.y)) / 4.0;
        }
        vec3 accent = vec3(fract(inst5.w), fract(inst5.w * 256.0), fract(inst5.w * 65536.0));
        vPaint = part.y == 1.0 ? inst4.rgb : part.y == 2.0 ? inst5.rgb : part.y == 3.0 && vLayer != ${LAYER.shopfront}.0 ? accent : vec3(1.0);`,
      beginnormal_vertex: /* glsl */ `
        // Buildings only turn about the vertical and stretch little, so the matrix will do.
        vec3 objectNormal = normalize(mat3(inst0.xyz, inst1.xyz, inst2.xyz) * normal);`,
    },
    {
      common: /* glsl */ `@@
        uniform highp sampler2DArray uLayers; uniform float uLit; uniform float uLampGlow; uniform float uWet;
        flat varying float vLayer; flat varying float vLamp; flat varying vec3 vPaint;
        varying vec2 vTile; varying float vHeight;`,
      map_fragment: /* glsl */ `
        vec4 infillTex = texture(uLayers, vec3(vTile, vLayer));
        diffuseColor.rgb *= infillTex.rgb * vPaint;
        // Red earth splashes up the foot of every wall in the rains.
        if (vLayer == 0.0) diffuseColor.rgb *= mix(vec3(0.66, 0.53, 0.43), vec3(1.0), smoothstep(0.0, 0.85, vHeight));
        diffuseColor.rgb *= 1.0 - 0.24 * uWet * (1.0 - infillTex.a);`,
      roughnessmap_fragment: /* glsl */ `
        float roughnessFactor = roughness;
        bool infillGlass = vLayer == ${LAYER.window}.0 || vLayer == ${LAYER.glazing}.0;
        if (infillGlass) roughnessFactor = mix(roughness, 0.16, infillTex.a);
        else roughnessFactor -= 0.34 * uWet;`,
      emissivemap_fragment: /* glsl */ `
        if (infillGlass) {
          float shop = vLayer == ${LAYER.glazing}.0 ? 0.35 : 0.0;
          vec3 lamp = fract(vLamp * 13.7) > 0.4 ? vec3(1.0, 0.72, 0.40) : vec3(0.82, 0.92, 1.0);
          totalEmissiveRadiance += lamp * (infillTex.a * uLampGlow * 0.62 * step(vLamp, uLit + shop * uLampGlow));
        } else {
          totalEmissiveRadiance += infillTex.rgb * (infillTex.a * uLampGlow * 1.3);
        }`,
    }
  );
  // The shadow pass needs the same instance transform.
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  patch(
    depth,
    'depth',
    {},
    {
      common: `@@\n${INSTANCE_GLSL}`,
      begin_vertex: 'vec3 transformed = (mat4(inst0, inst1, inst2, inst3) * vec4(position, 1.0)).xyz;',
    },
    {}
  );

  const models = buildInfillModels();
  const court = buildForecourt();
  const near = models.map((m, i) => new Pool(m.near, material, 24, `infill-near-${INFILL_KINDS[i]}`, true));
  const far = models.map((m, i) => new Pool(m.far, material, 96, `infill-far-${INFILL_KINDS[i]}`, true));
  const courts = new Pool(court, material, 64, 'infill-forecourt', false);
  const pools = [...near, ...far, courts];
  for (const p of [...near, ...far]) p.mesh.customDepthMaterial = depth;
  for (const p of pools) group.add(p.mesh);

  const colour = new THREE.Color();
  /** Accent packed into one number, 8 bits a channel; the shader unpacks it. */
  const pack = (hex: string): number => {
    colour.set(hex);
    const q = (v: number): number => Math.min(254, Math.round(v * 255));
    // fract() of the shifted value also holds the lower channels, which is far below one step.
    return (q(colour.r) + q(colour.g) / 256 + q(colour.b) / 65536) / 256;
  };
  const accents = ACCENTS.map(pack);
  const pickFrom = (list: readonly string[], u: number): THREE.Color => colour.set(list[Math.floor(u * list.length) % list.length]);

  /** A house stands at the level of its lowest corner. */
  const groundUnder = (b: InfillBuilding): number => {
    if (!source.heightAt) return 0;
    const c = infillCorners(b);
    return Math.min(source.heightAt(c[0], c[1]), source.heightAt(c[2], c[3]), source.heightAt(c[4], c[5]), source.heightAt(c[6], c[7]));
  };

  function prepare(b: InfillBuilding): Placed {
    const kind = INFILL_KINDS[b.kind];
    const [w, d] = INFILL_SIZE[kind];
    const [sin, cos] = [Math.sin(b.yaw), Math.cos(b.yaw)];
    const [sx, sz] = [b.w / w, b.d / d];
    const height = INFILL_HEIGHT[kind] * b.tall;
    const data = new Float32Array(STRIDE);
    const y = groundUnder(b);
    data.set([cos * sx, 0, -sin * sx, 0, 0, b.tall, 0, 0, sin * sz, 0, cos * sz, 0, b.x, y, b.z, 1]);
    const age = 0.82 + 0.22 * ((b.seed * 7.7) % 1);
    pickFrom(WALLS, b.wall).multiplyScalar(age).toArray(data, 16);
    data[19] = b.seed;
    const sheet = b.kind === INFILL_KIND.shed || b.kind === INFILL_KIND.shopRow1;
    pickFrom(sheet ? SHEETS : TILES, b.roof).multiplyScalar(0.8 + 0.4 * ((b.seed * 3.1) % 1)).toArray(data, 20);
    data[23] = accents[Math.floor(((b.seed * 23.3) % 1) * accents.length)];
    let forecourt: Float32Array | null = null;
    if (b.forecourt > 0) {
      forecourt = new Float32Array(data);
      const o = b.d / 2;
      const [x, z] = [b.x + sin * o, b.z + cos * o];
      const at = source.heightAt ?? (() => 0);
      // Paving lies on the slope
      const y0 = at(x, z);
      const across = at(x + (cos * b.w) / 2, z - (sin * b.w) / 2) - at(x - (cos * b.w) / 2, z + (sin * b.w) / 2);
      const out = at(x + sin * b.forecourt, z + cos * b.forecourt) - y0;
      forecourt.set([cos * b.w, across, -sin * b.w, 0, 0, 1, 0, 0, sin * b.forecourt, out, cos * b.forecourt, 0, x, y0 + FORECOURT_Y, z, 1]);
    }
    return { kind: b.kind, x: b.x, z: b.z, midY: y + height / 2, bound: Math.hypot(b.w, b.d, height) / 2 + 1 + b.forecourt, data, forecourt };
  }

  // --- Work queue ---------------------------------------------------------------------------
  const chunks = new Map<number, Chunk>();
  const eye = new THREE.Vector3();
  let dirty = true;

  function buildChunk(from: number, to: number): void {
    const last = to >= source.spline.totalLengthM - 0.01;
    const todo = buildings.filter((b) => b.s >= from && (b.s < to || last));
    const mid = source.spline.sampleAt((from + to) / 2);
    chunks.set(from, { x: mid.x, z: mid.z, todo, ready: [] });
  }

  function disposeChunk(from: number): void {
    if (chunks.delete(from)) dirty = true;
  }

  function work(budgetMs: number): void {
    const end = performance.now() + budgetMs;
    for (;;) {
      let next: Chunk | null = null;
      let best = Infinity;
      for (const c of chunks.values()) {
        const d = c.todo.length ? Math.hypot(c.x - eye.x, c.z - eye.z) : Infinity;
        if (d < best) {
          best = d;
          next = c;
        }
      }
      if (!next) return;
      do {
        for (let i = 0; i < 16 && next.todo.length; i++) next.ready.push(prepare(next.todo.pop()!));
        dirty = true;
        if (performance.now() >= end) return;
      } while (next.todo.length);
    }
  }

  // --- Selection ----------------------------------------------------------------------------
  const frustum = new THREE.Frustum();
  const viewProj = new THREE.Matrix4();
  const lastEye = new THREE.Vector3(Infinity, 0, 0);
  const lastDir = new THREE.Vector3();
  const dir = new THREE.Vector3();

  function visible(p: Placed, pad: number): boolean {
    for (const f of frustum.planes) {
      if (f.normal.x * p.x + f.normal.y * p.midY + f.normal.z * p.z + f.constant < -p.bound - pad) return false;
    }
    return true;
  }

  function select(): void {
    for (const p of pools) p.begin();
    for (const c of chunks.values()) {
      for (const p of c.ready) {
        const d2 = (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2;
        if (d2 > FAR_M * FAR_M) continue;
        const close = d2 < NEAR_M * NEAR_M;
        // Houses just out of view still throw shadows into it.
        if (!visible(p, d2 < SHADOW_M * SHADOW_M ? 14 : 4)) continue;
        (close ? near : far)[p.kind].push(p.data);
        if (p.forecourt && d2 < FORECOURT_FAR_M * FORECOURT_FAR_M) courts.push(p.forecourt);
      }
    }
    for (const p of pools) p.end();
  }

  function update(camera: THREE.Camera): void {
    camera.updateWorldMatrix(true, false);
    camera.getWorldPosition(eye);
    camera.getWorldDirection(dir);
    work(FRAME_BUDGET_MS);
    if (!dirty && eye.distanceToSquared(lastEye) < 1.5 && dir.dot(lastDir) > 0.9995) return;
    viewProj.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix);
    frustum.setFromProjectionMatrix(viewProj);
    select();
    lastEye.copy(eye);
    lastDir.copy(dir);
    dirty = false;
  }

  function setWeather(mode: WeatherMode, wet = rainOf(mode)): void {
    const [dry, rain] = [WEATHER[weatherOf(isNight(mode), false)], WEATHER[weatherOf(isNight(mode), true)]];
    uniforms.uLit.value = mix(dry.lit, rain.lit, wet);
    uniforms.uLampGlow.value = mix(dry.glow, rain.glow, wet);
    uniforms.uWet.value = mix(dry.wet, rain.wet, wet);
  }

  function dispose(): void {
    chunks.clear();
    for (const p of pools) p.dispose();
    for (const m of models) {
      m.near.dispose();
      m.far.dispose();
    }
    court.dispose();
    material.dispose();
    depth.dispose();
    texture.dispose();
    group.clear();
    group.removeFromParent();
  }

  setWeather('day');
  return { group, buildings, buildChunk, disposeChunk, update, flush: () => work(Infinity), setWeather, dispose };
}

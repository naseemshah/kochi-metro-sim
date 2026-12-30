// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Ground cover, bushes and trees along the corridor.
 *
 * - Ground: one mesh per chunk, tinted in the shader by world-space noise (lush, dry, bare).
 * - Grass: tufts in 16 m tiles around the camera, coloured by the same function as the ground, so
 *   that they thin out into it without an edge.
 * - Plants: instanced per species in three distance levels that dissolve into each other; stands
 *   of trees far from the track are single instances.
 *
 * Instance buffers are refilled from the visible plants whenever the camera moves, so the number
 * of draw calls does not depend on how many chunks are loaded. `buildChunk` only queues work;
 * `update` carries it out within a small time budget per frame.
 */
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import type { WeatherMode } from '../types';
import { makeFoliageAtlas, makeGroundDetailTexture, makeNoiseTexture, ATLAS } from './foliageTextures';
import { buildPlantLibrary, type FarShape, type TreeSpecies } from './treeGen';
import {
  ChunkFrame, KIND, KINDS, TILE_M, TUFT_STRIDE, TUFTS_PER_TILE,
  greenAt, planGrassTile, planPlants, type FixedPlant, type MedianSpec, type PlacementSource, type Plant,
} from './vegPlacement';
import { isNight, mix, rainOf, weatherOf } from '../sim/weather';

export interface FoliageTextures {
  atlas: THREE.DataTexture;
  detail: THREE.CanvasTexture;
  noise: THREE.DataTexture;
}

export interface VegetationOptions {
  spline: TrackSpline;
  /** ESA WorldCover class at a spot. Without it everything counts as grassland. */
  sampleLandCover?: (x: number, z: number) => number;
  /** True if a building, road, water, railway, pier or station lies within `margin` metres. */
  isBlocked: (x: number, z: number, margin: number) => boolean;
  /** Cuts holes in the ground sheet, where something else shows the ground. */
  cutGround?: (material: THREE.Material) => void;
  /** Height of the ground sheet; keep it above the terrain and below the roads. */
  groundY?: number;
  /** Planted strip under the viaduct. Left out by default. */
  median?: MedianSpec;
  /** Trees placed by hand. */
  fixed?: readonly FixedPlant[];
  seed?: number;
  /** Ground that is not level: its height, and the grid its triangles lie on. */
  relief?: { heightAt: (x: number, z: number) => number; cellM: number };
  /** How far the ground sheet reaches from the line. */
  groundReach?: number;
  /** Plant growth by chainage. */
  lush?: (s: number) => number;
  /** Ground whose plants and grass were noted by eye; see `PlacementSource`. */
  isNoted?: PlacementSource['isNoted'];
  notedGreen?: PlacementSource['notedGreen'];
  /** Reused foliage textures from another VegetationSystem so they are only drawn once. */
  textures?: FoliageTextures;
}

export interface VegetationSystem {
  /** Grass and plants; add it to the scene once. */
  group: THREE.Group;
  /** Foliage textures created for (or shared with) this system. */
  readonly textures: FoliageTextures;
  /** Queues the stretch and returns its ground, to be added to the scene by the caller. */
  buildChunk(from: number, to: number): THREE.Group;
  disposeChunk(g: THREE.Group): void;
  /** Call once per frame, after the camera has moved. */
  update(camera: THREE.Camera, elapsedSec: number): void;
  setWeather(mode: WeatherMode, wet?: number): void;
  /** 1 is the default; lower thins out the plants, higher (up to 1.5) shows detail further away. */
  setDensity(k: number): void;
  /** Finishes all queued work at once, for use behind a loading screen. */
  flush(camera?: THREE.Camera): void;
  dispose(): void;
}

const GRASS_FAR = 108;
const FRAME_BUDGET_MS = 2.2;
const CATCH_UP_BUDGET_MS = 9;

const WEATHER: Record<WeatherMode, { ambient: number[]; tint: number[]; wind: number; dry: number; glow: number }> = {
  day: { ambient: [1.25, 1.42, 1.38], tint: [1, 1, 1], wind: 0.55, dry: 0, glow: 0.3 },
  night: { ambient: [0.16, 0.3, 0.4], tint: [0.8, 0.9, 1], wind: 0.35, dry: 0, glow: 0.05 },
  'day-rain': { ambient: [0.85, 1.05, 1.05], tint: [0.78, 0.92, 0.84], wind: 1.5, dry: -0.22, glow: 0.12 },
  'night-rain': { ambient: [0.13, 0.25, 0.33], tint: [0.68, 0.84, 0.88], wind: 1.5, dry: -0.22, glow: 0.05 },
};

/** Shared by ground and grass, so that both have the same colour at the same place. */
const COLOUR_GLSL = /* glsl */ `
  uniform sampler2D uNoise;
  uniform vec3 uTint;
  uniform float uDry;
  vec3 vegGrassColour(vec2 p) {
    vec4 a = texture2D(uNoise, p * 0.0083);
    vec4 b = texture2D(uNoise, p.yx * 0.047 + 0.31);
    float dry = smoothstep(0.52, 0.8, a.r * 0.66 + b.g * 0.34 + uDry);
    float deep = smoothstep(0.36, 0.7, a.g * 0.6 + b.b * 0.4);
    vec3 c = mix(vec3(0.128, 0.182, 0.048), vec3(0.062, 0.122, 0.030), deep);
    c = mix(c, vec3(0.290, 0.245, 0.105), dry * 0.72);
    return c * (0.76 + 0.48 * b.a) * uTint;
  }
  /** Share of the ground that grass covers; ragged where the land cover is mixed. */
  float vegCover(vec2 p, float green) {
    vec4 a = texture2D(uNoise, p * 0.021 + 0.7);
    vec4 b = texture2D(uNoise, p * 0.113);
    return smoothstep(0.34, 0.56, green + (a.b * 0.68 + b.r * 0.32 - 0.5) * 1.05);
  }
`;

interface Uniforms {
  [name: string]: THREE.IUniform;
}

/** Swaps shader chunks; `common` receives the declarations. */
function patch(material: THREE.Material, key: string, uniforms: Uniforms, vertex: Record<string, string>, fragment: Record<string, string>): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const swap = (src: string, map: Record<string, string>): string => {
      let out = src;
      for (const [chunk, code] of Object.entries(map)) {
        const mark = `#include <${chunk}>`;
        if (!out.includes(mark)) throw new Error(`vegetation: shader chunk ${chunk} not found`);
        out = out.replace(mark, code.replace('@@', mark));
      }
      return out;
    };
    shader.vertexShader = swap(shader.vertexShader, vertex);
    shader.fragmentShader = swap(shader.fragmentShader, fragment);
  };
  material.customProgramCacheKey = () => `veg-${key}`;
}

/** Leaves let some sunlight through and get their skylight from a uniform, not an environment map. */
const FOLIAGE_LIGHT_GLSL = /* glsl */ `
  @@
  reflectedLight.indirectDiffuse += uAmbient * diffuseColor.rgb * RECIPROCAL_PI;
  #if NUM_DIR_LIGHTS > 0
    float vegBack = pow(saturate(dot(-geometryViewDir, directionalLights[0].direction)), 3.0);
    reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vegBack * uGlow;
  #endif
`;
/** Card normals describe the crown, so they must not flip on the back of a card. */
const UNFLIPPED_NORMAL_GLSL = /* glsl */ `
  vec3 normal = dot(vNormal, vNormal) > 0.01 ? normalize(vNormal) : vec3(0.0, 1.0, 0.0);
  vec3 nonPerturbedNormal = normal;
`;

/**
 * Smooth cut-out edges. The edge value goes out as alpha, which must not reach the canvas: a canvas
 * pixel that is not opaque lets the page behind it through, and the leaves glitter.
 */
function softEdges(mat: THREE.Material): void {
  mat.alphaToCoverage = true;
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.ZeroFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
}

/** Growable instanced mesh whose content is rewritten from plain arrays. */
class PlantPool {
  readonly mesh: THREE.InstancedMesh;
  private used = 0;

  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, private capacity: number, name: string, shadow: boolean) {
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.matrixAutoUpdate = false;
    this.allocate(capacity);
  }

  private allocate(n: number): void {
    const old = this.mesh.instanceMatrix;
    const oldCol = this.mesh.instanceColor;
    const matrices = new Float32Array(n * 16);
    const colours = new Float32Array(n * 3);
    matrices.set(old.array.subarray(0, this.used * 16) as Float32Array);
    if (oldCol) colours.set(oldCol.array.subarray(0, this.used * 3) as Float32Array);
    // Frees the GPU buffers of the old attributes; the mesh keeps its geometry and material.
    this.mesh.dispose();
    this.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(matrices, 16).setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(colours, 3).setUsage(THREE.DynamicDrawUsage);
    this.capacity = n;
  }

  begin(): void {
    this.used = 0;
  }

  push(p: Placed, sx: number, sy: number): void {
    if (this.used === this.capacity) this.allocate(this.capacity * 2);
    const m = this.mesh.instanceMatrix.array;
    const o = this.used * 16;
    m[o] = p.cos * sx;
    m[o + 1] = 0;
    m[o + 2] = -p.sin * sx;
    m[o + 3] = 0;
    m[o + 4] = p.leanX * sy;
    m[o + 5] = sy;
    m[o + 6] = p.leanZ * sy;
    m[o + 7] = 0;
    m[o + 8] = p.sin * sx;
    m[o + 9] = 0;
    m[o + 10] = p.cos * sx;
    m[o + 11] = 0;
    m[o + 12] = p.x;
    m[o + 13] = p.y;
    m[o + 14] = p.z;
    m[o + 15] = 1;
    const c = this.mesh.instanceColor!.array;
    c[this.used * 3] = p.r;
    c[this.used * 3 + 1] = p.g;
    c[this.used * 3 + 2] = p.b;
    this.used++;
  }

  end(): void {
    this.mesh.count = this.used;
    this.mesh.visible = this.used > 0;
    if (!this.used) return;
    for (const [attr, stride] of [[this.mesh.instanceMatrix, 16], [this.mesh.instanceColor!, 3]] as const) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.used * stride);
      attr.needsUpdate = true;
    }
  }
}

/** A plant with everything precomputed that the per-frame loop needs. */
interface Placed {
  kind: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  tall: number;
  cos: number;
  sin: number;
  leanX: number;
  leanZ: number;
  r: number;
  g: number;
  b: number;
  rank: number;
  /** Bounding sphere for culling: centre height and radius. */
  midY: number;
  bound: number;
}

interface Chunk {
  group: THREE.Group;
  x: number;
  z: number;
  plants: Placed[];
  job: Generator<void, void> | null;
  geometry: THREE.BufferGeometry | null;
}

interface GrassTile {
  data: Float32Array;
  x: number;
  z: number;
  d: number;
}

const BOUND: Record<(typeof KINDS)[number], [number, number]> = {
  rainTree: [13.5, 9.5], mango: [11.5, 6.5], jackfruit: [13, 5], gulmohar: [8.8, 7], coconut: [15, 5.5], areca: [11, 2.2], shrub: [1.6, 2], banana: [4, 3], grove: [15, 15],
};

export function buildVegetation(opts: VegetationOptions): VegetationSystem {
  const src: PlacementSource = {
    spline: opts.spline,
    sampleLandCover: opts.sampleLandCover,
    isBlocked: opts.isBlocked,
    seed: opts.seed ?? 1,
    fixed: opts.fixed,
    isNoted: opts.isNoted,
    notedGreen: opts.notedGreen,
    heightAt: opts.relief?.heightAt,
    lush: opts.lush,
  };
  const GROUND_CELL = opts.relief?.cellM ?? 14;
  const GROUND_REACH = opts.groundReach ?? 235;
  const heightAt = opts.relief?.heightAt ?? (() => 0);
  const groundY = opts.groundY ?? 0.02;
  const group = new THREE.Group();
  group.name = 'vegetation';

  const ownTextures = !opts.textures;
  const textures: FoliageTextures = opts.textures ?? {
    atlas: makeFoliageAtlas(),
    detail: makeGroundDetailTexture(),
    noise: makeNoiseTexture(),
  };
  const { atlas, detail, noise } = textures;
  const plants = buildPlantLibrary();

  const shared: Uniforms = {
    uNoise: { value: noise },
    uDetail: { value: detail },
    uTint: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(1, 1, 1) },
    uDry: { value: 0 },
    uGlow: { value: 0.3 },
    uTime: { value: 0 },
    uWind: { value: 0.5 },
    uEye: { value: new THREE.Vector3() },
    uDensity: { value: 1 },
    uGrassFar: { value: GRASS_FAR },
  };

  // --- Ground -------------------------------------------------------------------------------
  const groundMat = new THREE.MeshStandardMaterial({
    roughness: 0.96,
    metalness: 0,
    transparent: true,
    depthWrite: false,
  });
  patch(
    groundMat,
    'ground',
    shared,
    {
      common: '@@\n attribute vec2 veg; varying vec2 vVeg; varying vec2 vGround;',
      begin_vertex: '@@\n vVeg = veg; vGround = position.xz;',
    },
    {
      common: `@@\n varying vec2 vVeg; varying vec2 vGround; uniform sampler2D uDetail; ${COLOUR_GLSL}`,
      map_fragment: /* glsl */ `
        vec2 vegP = vGround;
        vec2 fineTex = texture2D(uDetail, vegP * 0.19).rg;
        vec2 wideTex = texture2D(uDetail, vec2(vegP.x * 0.8 - vegP.y * 0.6, vegP.x * 0.6 + vegP.y * 0.8) * 0.043).rg;
        vec4 patchy = texture2D(uNoise, vegP * 0.031 + 0.17);
        float grassTex = fineTex.r * 0.58 + wideTex.r * 0.42;
        float cover = vegCover(vegP, vVeg.x);
        vec3 grass = vegGrassColour(vegP) * (0.42 + 1.16 * grassTex);
        vec3 soil = mix(vec3(0.190, 0.174, 0.136), vec3(0.215, 0.150, 0.100), 0.7 * smoothstep(0.45, 0.75, patchy.b));
        soil *= (0.66 + 0.62 * mix(fineTex.g, patchy.a, 0.45)) * mix(vec3(1.0), uTint, 0.75);
        // Yards are never clean: a film of weeds, thicker near the grass.
        soil = mix(soil, grass, 0.6 * smoothstep(0.38, 0.72, patchy.g * 0.55 + wideTex.r * 0.3 + cover * 0.4));
        float edge = smoothstep(0.25, 0.75, cover + (grassTex - 0.5) * 0.9);
        // Negative greenness marks the concrete kerb of the median.
        vec3 vegCol = vVeg.x < 0.0 ? vec3(0.42, 0.41, 0.39) : mix(soil, grass, edge);
        diffuseColor = vec4(vegCol, vVeg.y);
      `,
    }
  );

  opts.cutGround?.(groundMat);

  function* buildGround(frame: ChunkFrame, out: (g: THREE.BufferGeometry) => void): Generator<void, void> {
    const pos: number[] = [];
    const veg: number[] = [];
    const idx: number[] = [];
    const ids = new Map<number, number>();
    const corner = (ix: number, iz: number): number => {
      const k = ix * 65537 + iz;
      let id = ids.get(k);
      if (id === undefined) {
        id = veg.length / 2;
        ids.set(k, id);
        const x = ix * GROUND_CELL;
        const z = iz * GROUND_CELL;
        // Distance to the whole line near the chunk, so that shared corners agree between chunks.
        let d = Infinity;
        for (let i = 0; i < frame.x.length; i++) d = Math.min(d, (x - frame.x[i]) ** 2 + (z - frame.z[i]) ** 2);
        const fade = Math.max(0, Math.min(1, (GROUND_REACH - 12 - Math.sqrt(d)) / 60));
        pos.push(x, heightAt(x, z) + groundY, z);
        veg.push(greenAt(src, x, z), fade * fade * (3 - 2 * fade));
      }
      return id;
    };
    const per = 5;
    for (const [bx, bz] of frame.blocks(GROUND_CELL * per, GROUND_REACH)) {
      for (let k = 0; k < per * per; k++) {
        const ix = bx * per + (k % per);
        const iz = bz * per + Math.floor(k / per);
        const lat = frame.lateral((ix + 0.5) * GROUND_CELL, (iz + 0.5) * GROUND_CELL);
        if (lat < 0 || lat > GROUND_REACH) continue;
        const a = corner(ix, iz);
        const b = corner(ix + 1, iz);
        const c = corner(ix, iz + 1);
        const d = corner(ix + 1, iz + 1);
        idx.push(a, c, b, b, c, d);
      }
      yield;
    }
    const med = opts.median;
    if (med && frame.from >= 0) {
      // Kerb, soil, kerb: a shallow raised strip that skips crossings.
      const rows = [[-1, 0, -1], [-1, 1, -1], [-0.88, 1, -1], [-0.88, 1, 0.86], [0.88, 1, 0.86], [0.88, 1, -1], [1, 1, -1], [1, 0, -1]];
      let prev = -1;
      const gaps = med.gaps ?? [];
      const ends = [...gaps.flatMap((z) => [z.from, z.to]), frame.to];
      for (let s = frame.from; ; s = Math.min(s + 6, ...ends.filter((e) => e > s))) {
        const p = opts.spline.sampleAt(s);
        const base = veg.length / 2;
        for (const [o, h, green] of rows) {
          const off = med.centreOffset + o * med.halfWidth;
          pos.push(p.x + p.rx * off, heightAt(p.x, p.z) + (h ? med.topY : 0), p.z + p.rz * off);
          veg.push(green, 1);
        }
        if (prev >= 0 && !gaps.some((z) => s > z.from && s <= z.to)) {
          for (let k = 0; k + 1 < rows.length; k++) {
            if (k === 2 || k === 4) continue;
            idx.push(prev + k, prev + k + 1, base + k, prev + k + 1, base + k + 1, base + k);
          }
        }
        prev = base;
        if (s >= frame.to) break;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('veg', new THREE.Float32BufferAttribute(veg, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    out(g);
  }

  // --- Plants -------------------------------------------------------------------------------
  const bands: Array<{ mat: THREE.Material; metres: number[]; uniform: THREE.Vector4 }> = [];
  /** Fades in over [a, b] and out over [c, d] metres from the camera. */
  const plantMaterial = (a: number, b: number, c: number, d: number): THREE.MeshLambertMaterial => {
    const uniform = new THREE.Vector4(a, b, c, d);
    const mat = new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true });
    softEdges(mat);
    patch(
      mat,
      'plant',
      { ...shared, uBand: { value: uniform } },
      {
        common: /* glsl */ `@@
          attribute float sway; uniform float uTime; uniform float uWind; uniform vec3 uEye; uniform vec4 uBand;
          varying vec2 vFade;`,
        project_vertex: /* glsl */ `
          vec4 mvPosition = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            mvPosition = instanceMatrix * mvPosition;
            vec2 vegAt = instanceMatrix[3].xz;
          #else
            vec2 vegAt = vec2(0.0);
          #endif
          float gust = sin(uTime * 0.9 - dot(vegAt, vec2(0.031, 0.022))) * 0.6 + sin(uTime * 1.7 + dot(vegAt, vec2(0.11, -0.07))) * 0.4;
          float flutter = sin(uTime * 4.1 + dot(mvPosition.xyz, vec3(1.3, 0.9, 1.7)));
          mvPosition.xz += vec2(0.8, 0.45) * (uWind * sway * (0.35 + 0.42 * gust) + uWind * min(sway, 0.6) * 0.09 * flutter);
          float vegDist = distance(vegAt, uEye.xz);
          vFade = vec2(smoothstep(uBand.x, uBand.y, vegDist), 1.0 - smoothstep(uBand.z, uBand.w, vegDist));
          mvPosition = modelViewMatrix * mvPosition;
          gl_Position = projectionMatrix * mvPosition;`,
      },
      {
        common: '@@\n varying vec2 vFade; uniform vec3 uAmbient; uniform vec3 uTint; uniform float uGlow;',
        alphatest_fragment: /* glsl */ `
          float vegNoise = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
          if (vegNoise >= vFade.y || 1.0 - vegNoise > vFade.x) discard;
          diffuseColor.rgb = clamp(diffuseColor.rgb * uTint, 0.0, 1.0);
          @@`,
        normal_fragment_begin: UNFLIPPED_NORMAL_GLSL,
        lights_fragment_end: FOLIAGE_LIGHT_GLSL,
      }
    );
    bands.push({ mat, metres: [a, b, c, d], uniform });
    return mat;
  };
  const NEAR = [50, 60];
  const MID = [165, 190];
  const SHRUB = [190, 235];
  const nearMat = plantMaterial(-2, -1, NEAR[0], NEAR[1]);
  const midMat = plantMaterial(NEAR[0], NEAR[1], MID[0], MID[1]);
  const farMat = plantMaterial(MID[0], MID[1], 1e6, 1e6 + 1);
  const shrubMat = plantMaterial(-2, -1, SHRUB[0], SHRUB[1]);
  const groveMat = plantMaterial(-2, -1, 1e6, 1e6 + 1);

  const species = KINDS.slice(0, 6) as unknown as TreeSpecies[];
  const nearPools = species.map((s) => new PlantPool(plants.trees[s].near, nearMat, 32, `veg-near-${s}`, true));
  const midPools = species.map((s) => new PlantPool(plants.trees[s].mid, midMat, 128, `veg-mid-${s}`, false));
  const farShapes: FarShape[] = ['umbrella', 'dome', 'palm'];
  const farPools = farShapes.map((s) => new PlantPool(plants.far[s], farMat, 512, `veg-far-${s}`, false));
  const shrubPool = new PlantPool(plants.shrub, shrubMat, 512, 'veg-shrub', false);
  const bananaPool = new PlantPool(plants.banana, shrubMat, 128, 'veg-banana', false);
  const grovePool = new PlantPool(plants.grove, groveMat, 1024, 'veg-grove', false);
  const pools = [...nearPools, ...midPools, ...farPools, shrubPool, bananaPool, grovePool];
  for (const p of pools) group.add(p.mesh);
  const farOf = species.map((s) => {
    const t = plants.trees[s];
    const size = plants.farSize[t.far];
    return { pool: farPools[farShapes.indexOf(t.far)], sx: t.crownR / size.crownR, sy: t.heightM / size.heightM };
  });

  function precompute(p: Plant): Placed {
    const [h, r] = BOUND[KINDS[p.kind]];
    const tall = p.scale * p.stretch;
    const bright = 0.78 + 0.42 * p.shade;
    const warm = (p.hue - 0.5) * 0.34;
    const halfH = (h * tall) / 2;
    return {
      kind: p.kind, x: p.x, y: p.y, z: p.z, scale: p.scale, tall,
      cos: Math.cos(p.yaw), sin: Math.sin(p.yaw),
      leanX: p.lean * Math.cos(p.yaw * 3.1), leanZ: p.lean * Math.sin(p.yaw * 3.1),
      r: bright * (1 + warm), g: bright, b: bright * (1 - warm * 0.6),
      rank: p.rank, midY: p.y + halfH, bound: Math.hypot(halfH, r * p.scale),
    };
  }

  // --- Grass --------------------------------------------------------------------------------
  const TUFT_CAPACITY = 26000;
  const tuftBuffer = new THREE.InstancedInterleavedBuffer(new Float32Array(TUFT_CAPACITY * TUFT_STRIDE), TUFT_STRIDE, 1);
  tuftBuffer.setUsage(THREE.DynamicDrawUsage);
  const tuftGeo = new THREE.InstancedBufferGeometry();
  {
    // Three cards of blades leaning outwards, so that a tuft also reads from above.
    const p: number[] = [];
    const uv: number[] = [];
    const ix: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const [dx, dz] = [Math.cos(a), Math.sin(a)];
      for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
        const out = 0.1 + v * 0.42;
        p.push(dx * u * (0.62 + 0.12 * v) - dz * out, v * 0.86, dz * u * (0.62 + 0.12 * v) + dx * out);
        uv.push((u + 1) / 2, v);
      }
      const b = k * 4;
      ix.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    tuftGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    tuftGeo.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    tuftGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    tuftGeo.setIndex(ix);
    tuftGeo.setAttribute('tuftA', new THREE.InterleavedBufferAttribute(tuftBuffer, 4, 0));
    tuftGeo.setAttribute('tuftB', new THREE.InterleavedBufferAttribute(tuftBuffer, 4, 4));
    tuftGeo.instanceCount = 0;
  }
  const grassMat = new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.42, side: THREE.DoubleSide });
  softEdges(grassMat);
  const g = ATLAS.grass;
  const glf = (v: number): string => v.toFixed(6);
  patch(
    grassMat,
    'grass',
    shared,
    {
      common: /* glsl */ `@@
        attribute vec4 tuftA; attribute vec4 tuftB;
        uniform float uTime; uniform float uWind; uniform vec3 uEye; uniform float uDensity; uniform float uGrassFar;
        varying vec3 vTuft; varying float vTip;
        ${COLOUR_GLSL}`,
      uv_vertex: /* glsl */ `
        vMapUv = vec2(
          ${glf(g.x / 1024)} + (tuftB.y + mix(0.02, 0.98, uv.x)) * ${glf(g.w / 4 / 1024)},
          ${glf((g.y + g.h) / 1024)} - mix(0.004, 0.985, uv.y) * ${glf(g.h / 1024)});`,
      begin_vertex: /* glsl */ `
        vec2 tuftP = tuftA.xy;
        float eyeDist = distance(tuftP, uEye.xz);
        float t = clamp(eyeDist / uGrassFar, 0.0, 1.0);
        float keep = min(1.0, uDensity) * (1.0 - smoothstep(0.32, 1.0, t));
        float grow = smoothstep(0.0, 0.1, keep - tuftB.x) * smoothstep(0.2, 0.7, vegCover(tuftP, tuftB.z));
        vec4 tuftN = texture2D(uNoise, tuftP * 0.037 + 0.53);
        float size = tuftA.w * (0.62 + 0.85 * tuftN.g) * grow;
        float cs = cos(tuftA.z);
        float sn = sin(tuftA.z);
        // Fewer tufts far away, each one wider.
        vec3 q = vec3(position.x * (1.0 + 0.9 * t), position.y, position.z * (1.0 + 0.9 * t)) * size;
        vec3 transformed = vec3(q.x * cs - q.z * sn, q.y, q.x * sn + q.z * cs);
        float gust = sin(uTime * 1.6 - dot(tuftP, vec2(0.16, 0.11))) * 0.6 + sin(uTime * 3.3 + dot(tuftP, vec2(0.7, -0.5))) * 0.4;
        transformed.xz += vec2(0.8, 0.45) * q.y * uWind * (0.12 + 0.24 * gust);
        transformed += vec3(tuftP.x, tuftB.w, tuftP.y);
        vTip = uv.y;
        vTuft = vegGrassColour(tuftP);
      `,
    },
    {
      common: '@@\n varying vec3 vTuft; varying float vTip; uniform vec3 uAmbient; uniform float uGlow;',
      map_fragment: /* glsl */ `
        @@
        // On a blade's edge the GPU extends these values past the card, which made bright specks
        diffuseColor.rgb = clamp(diffuseColor.rgb * clamp(vTuft, 0.0, 1.0) * (0.95 + 1.15 * clamp(vTip, 0.0, 1.0)), 0.0, 1.0);
      `,
      normal_fragment_begin: UNFLIPPED_NORMAL_GLSL,
      lights_fragment_end: FOLIAGE_LIGHT_GLSL,
    }
  );
  const grassMesh = new THREE.Mesh(tuftGeo, grassMat);
  grassMesh.name = 'veg-grass';
  grassMesh.frustumCulled = false;
  grassMesh.receiveShadow = true;
  group.add(grassMesh);

  // --- Work queue ---------------------------------------------------------------------------
  const chunks = new Map<THREE.Group, Chunk>();
  const tiles = new Map<number, GrassTile>();
  const eye = shared.uEye.value as THREE.Vector3;
  let density = 1;
  let reachK = 1;
  let dirty = true;
  let missingTiles: Array<{ key: number; tx: number; tz: number; d: number }> = [];
  let tileCentre = NaN;

  function* chunkJob(c: Chunk, frame: ChunkFrame): Generator<void, void> {
    yield* buildGround(frame, (geo) => {
      c.geometry = geo;
      const mesh = new THREE.Mesh(geo, groundMat);
      mesh.name = 'veg-ground';
      mesh.receiveShadow = true;
      c.group.add(mesh);
    });
    yield;
    const list = yield* planPlants(src, frame, opts.median);
    c.plants = list.map(precompute);
    dirty = true;
  }

  function buildChunk(from: number, to: number): THREE.Group {
    const g = new THREE.Group();
    g.name = `veg-chunk-${Math.round(from)}`;
    const mid = opts.spline.sampleAt((from + to) / 2);
    const c: Chunk = { group: g, x: mid.x, z: mid.z, plants: [], job: null, geometry: null };
    // The generator body, and with it all the work, starts in `update`.
    c.job = (function* () {
      yield* chunkJob(c, new ChunkFrame(opts.spline, from, to));
    })();
    chunks.set(g, c);
    return g;
  }

  function disposeChunk(g: THREE.Group): void {
    const c = chunks.get(g);
    if (!c) return;
    chunks.delete(g);
    c.geometry?.dispose();
    g.clear();
    g.removeFromParent();
    dirty = true;
  }

  const tileKey = (tx: number, tz: number): number => (tx + 32768) * 65536 + tz + 32768;
  /** Lists grass tiles that should exist around the camera, nearest first, and drops old ones. */
  function refreshTiles(): void {
    const cx = Math.floor(eye.x / TILE_M);
    const cz = Math.floor(eye.z / TILE_M);
    const here = tileKey(cx, cz);
    if (here === tileCentre) return;
    tileCentre = here;
    const far = GRASS_FAR * reachK + TILE_M;
    const n = Math.ceil(far / TILE_M);
    missingTiles = [];
    for (let tx = cx - n; tx <= cx + n; tx++) {
      for (let tz = cz - n; tz <= cz + n; tz++) {
        const d = Math.hypot(tx - cx, tz - cz) * TILE_M;
        if (d <= far && !tiles.has(tileKey(tx, tz))) missingTiles.push({ key: tileKey(tx, tz), tx, tz, d });
      }
    }
    missingTiles.sort((a, b) => b.d - a.d);
    for (const [k, t] of tiles) {
      if (Math.hypot(t.x - eye.x, t.z - eye.z) > far + TILE_M * 3) tiles.delete(k);
    }
  }

  const lineX: number[] = [];
  const lineZ: number[] = [];
  for (let s = 0; s <= opts.spline.totalLengthM; s += 40) {
    const p = opts.spline.sampleAt(s);
    lineX.push(p.x);
    lineZ.push(p.z);
  }
  /** Grass grows on the ground sheet only, which ends at some distance from the line. */
  const hasSheet = (x: number, z: number): boolean => lineX.some((lx, i) => Math.hypot(lx - x, lineZ[i] - z) < GROUND_REACH);

  function growNextTile(): void {
    const t = missingTiles.pop()!;
    const x = (t.tx + 0.5) * TILE_M;
    const z = (t.tz + 0.5) * TILE_M;
    tiles.set(t.key, {
      data: hasSheet(x, z) ? planGrassTile(src, t.tx, t.tz, groundY) : new Float32Array(0),
      x,
      z,
      d: 0,
    });
    dirty = true;
  }

  function nextChunk(): Chunk | null {
    let best: Chunk | null = null;
    let bestD = Infinity;
    for (const c of chunks.values()) {
      const d = c.job ? Math.hypot(c.x - eye.x, c.z - eye.z) : Infinity;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  function work(budgetMs: number): void {
    const end = performance.now() + budgetMs;
    let chunk = nextChunk();
    while (performance.now() < end) {
      // Grass close by first, then chunks, then grass at the edge of its range.
      const nextTile = missingTiles[missingTiles.length - 1];
      if (nextTile && (nextTile.d < 70 || !chunk)) growNextTile();
      else if (chunk) {
        if (chunk.job!.next().done) {
          chunk.job = null;
          chunk = nextChunk();
        }
      } else break;
    }
  }

  // --- Selection ----------------------------------------------------------------------------
  const frustum = new THREE.Frustum();
  const viewProj = new THREE.Matrix4();
  const lastEye = new THREE.Vector3(Infinity, 0, 0);
  const lastDir = new THREE.Vector3();
  const dir = new THREE.Vector3();

  /** Whether a sphere is in view; the padding covers the camera's motion until the next refill. */
  function visible(x: number, y: number, z: number, r: number): boolean {
    for (const p of frustum.planes) {
      if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant < -r) return false;
    }
    return true;
  }

  function select(): void {
    for (const p of pools) p.begin();
    const near1 = (NEAR[1] * reachK) ** 2;
    const near0 = (NEAR[0] * reachK) ** 2;
    const mid1 = (MID[1] * reachK) ** 2;
    const mid0 = (MID[0] * reachK) ** 2;
    const shrub1 = (SHRUB[1] * reachK) ** 2;
    for (const c of chunks.values()) {
      for (const p of c.plants) {
        if (p.rank > density) continue;
        const d2 = (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2;
        if (p.kind >= KIND.shrub && p.kind !== KIND.grove && d2 > shrub1) continue;
        // Trees just out of view still throw shadows into it.
        if (!visible(p.x, p.midY, p.z, p.bound + (d2 < near1 ? 12 : 4))) continue;
        if (p.kind === KIND.grove) grovePool.push(p, p.scale, p.tall);
        else if (p.kind === KIND.shrub) shrubPool.push(p, p.scale, p.tall);
        else if (p.kind === KIND.banana) bananaPool.push(p, p.scale, p.tall);
        else {
          if (d2 < near1) nearPools[p.kind].push(p, p.scale, p.tall);
          if (d2 > near0 && d2 < mid1) midPools[p.kind].push(p, p.scale, p.tall);
          if (d2 > mid0) farOf[p.kind].pool.push(p, p.scale * farOf[p.kind].sx, p.tall * farOf[p.kind].sy);
        }
      }
    }
    for (const p of pools) p.end();

    const far = GRASS_FAR * reachK;
    const seen: GrassTile[] = [];
    for (const t of tiles.values()) {
      t.d = Math.hypot(t.x - eye.x, t.z - eye.z);
      if (t.d < far + 12 && visible(t.x, (t.data[7] ?? 0) + 0.5, t.z, 14)) seen.push(t);
    }
    seen.sort((a, b) => a.d - b.d);
    let used = 0;
    const out = tuftBuffer.array as Float32Array;
    for (const t of seen) {
      // The shader hides tufts by rank and distance; skip the part of the tile it would hide.
      const u = Math.max(0, Math.min(1, ((t.d - 12) / far - 0.32) / 0.68));
      const keep = Math.min(1, density) * (1 - u * u * (3 - 2 * u));
      const have = t.data.length / TUFT_STRIDE;
      let n = have;
      if (have && keep < 1) {
        // Blocked tufts are missing, so look the rank up instead of assuming it.
        n = Math.min(have, Math.ceil(keep * TUFTS_PER_TILE));
        while (n > 0 && t.data[(n - 1) * TUFT_STRIDE + 4] > keep) n = Math.floor(n * 0.93);
        while (n < have && t.data[n * TUFT_STRIDE + 4] <= keep) n++;
      }
      n = Math.min(n, TUFT_CAPACITY - used);
      out.set(t.data.subarray(0, n * TUFT_STRIDE), used * TUFT_STRIDE);
      used += n;
    }
    tuftGeo.instanceCount = used;
    grassMesh.visible = used > 0;
    tuftBuffer.clearUpdateRanges();
    tuftBuffer.addUpdateRange(0, used * TUFT_STRIDE);
    tuftBuffer.needsUpdate = true;
  }

  function look(camera: THREE.Camera): void {
    camera.updateWorldMatrix(true, false);
    camera.getWorldPosition(eye);
    camera.getWorldDirection(dir);
    viewProj.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix);
    frustum.setFromProjectionMatrix(viewProj);
    refreshTiles();
  }

  function update(camera: THREE.Camera, elapsedSec: number): void {
    shared.uTime.value = elapsedSec;
    const jump = Number.isFinite(lastEye.x) ? eye.distanceTo(lastEye) : Infinity;
    look(camera);
    const pending = nextChunk();
    const bareNearby =
      (missingTiles.length > 0 && missingTiles[missingTiles.length - 1].d < 60) ||
      (pending !== null && Math.hypot(pending.x - eye.x, pending.z - eye.z) < 600);
    work(bareNearby || jump > 40 ? CATCH_UP_BUDGET_MS : FRAME_BUDGET_MS);
    if (dirty || eye.distanceToSquared(lastEye) > 1.5 || dir.dot(lastDir) < 0.9995) {
      select();
      lastEye.copy(eye);
      lastDir.copy(dir);
      dirty = false;
    }
  }

  function flush(camera?: THREE.Camera): void {
    if (camera) look(camera);
    work(Infinity);
    dirty = true;
  }

  function setWeather(mode: WeatherMode, wet = rainOf(mode)): void {
    const [dry, rain] = [WEATHER[weatherOf(isNight(mode), false)], WEATHER[weatherOf(isNight(mode), true)]];
    const rgb = (c: THREE.Color, a: number[], b: number[]) => c.setRGB(mix(a[0], b[0], wet), mix(a[1], b[1], wet), mix(a[2], b[2], wet));
    rgb(shared.uAmbient.value as THREE.Color, dry.ambient, rain.ambient);
    rgb(shared.uTint.value as THREE.Color, dry.tint, rain.tint);
    shared.uWind.value = mix(dry.wind, rain.wind, wet);
    shared.uDry.value = mix(dry.dry, rain.dry, wet);
    shared.uGlow.value = mix(dry.glow, rain.glow, wet);
    groundMat.roughness = mix(0.96, 0.72, wet);
  }

  function setDensity(k: number): void {
    density = Math.max(0, Math.min(1.5, k));
    reachK = 0.7 + 0.3 * density;
    shared.uDensity.value = density;
    shared.uGrassFar.value = GRASS_FAR * reachK;
    for (const b of bands) b.uniform.fromArray(b.metres.map((v) => (v > 0 && v < 1e5 ? v * reachK : v)));
    tileCentre = NaN;
    dirty = true;
  }

  function dispose(): void {
    for (const g of [...chunks.keys()]) disposeChunk(g);
    tiles.clear();
    missingTiles = [];
    for (const p of pools) p.mesh.dispose();
    for (const b of bands) b.mat.dispose();
    tuftGeo.dispose();
    grassMat.dispose();
    groundMat.dispose();
    plants.dispose();
    if (ownTextures) {
      atlas.dispose();
      detail.dispose();
      noise.dispose();
    }
    group.clear();
    group.removeFromParent();
  }

  setWeather('day');
  return { group, textures, buildChunk, disposeChunk, update, setWeather, setDensity, flush, dispose };
}

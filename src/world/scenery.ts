import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { TrackSpline } from '../sim/spline';
import type { LoadedGeoLayers } from './geoLayers';
import {
  makeAsphaltPbrSet,
  makeBuildingFacadePbrSet,
  makeTerraceRoofPbrSet,
  makeTileRoofPbrSet,
  makeWaterNormalMap,
} from './pbrTextures';
import {
  createProceduralVehicle,
  disposeSharedVehicleAssets,
  setTrafficHeadlightIntensity,
  type VehicleKind,
  type VehicleRig,
} from './vehicles';

export interface OsmCorridorData {
  meta: {
    source: string;
    counts: { buildings: number; roads: number; waters: number; parks: number };
  };
  // [sApprox, heightM, colorIdx, [x0, z0, x1, z1, ...]]
  buildings: Array<[number, number, number, number[]]>;
  // [sApprox, widthM, isMajor, [x0, z0, x1, z1, ...]]
  roads: Array<[number, number, number, number[]]>;
  // [sApprox, [x0, z0, x1, z1, ...]]
  waters: Array<[number, number[]]>;
  // [sApprox, [x0, z0, x1, z1, ...]]
  parks: Array<[number, number[]]>;
}

export interface ScenerySystem {
  group: THREE.Group;
  update: (trainS: number, dt: number, elapsedSec: number, oppIsMainTrack?: boolean) => void;
  setWeather: (mode: WeatherMode) => void;
  setChunkRadius: (r: number) => void;
  dispose: () => void;
}

const CHUNK_SIZE_M = 500;

interface ChunkHandle {
  index: number;
  group: THREE.Group;
  disposables: THREE.BufferGeometry[];
}

interface TrafficCar {
  rig: VehicleRig;
  s: number;
  laneRightOffset: number;
  speedMs: number;
  dir: 1 | -1;
}

interface AiTrain {
  coaches: THREE.Group[];
  gangways: THREE.Mesh[];
  s: number;
  speedMs: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeAiTrainSideTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  // Brushed pearl-silver stainless Alstom Metropolis flank matching ie_kochi_coach.jpg
  ctx.fillStyle = '#dde3e6';
  ctx.fillRect(0, 0, 512, 192);
  // Dark upper cantrail stripe
  ctx.fillStyle = '#121920';
  ctx.fillRect(0, 12, 512, 22);
  // 3 recessed flush sliding double doors + 4 rectangular dark tinted side windows
  for (const wx of [24, 152, 286, 418]) {
    ctx.fillStyle = '#0f1d24';
    ctx.beginPath();
    ctx.roundRect(wx, 44, 68, 62, 6);
    ctx.fill();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  for (const dx of [98, 228, 362]) {
    ctx.fillStyle = '#cfd7db';
    ctx.fillRect(dx, 36, 48, 128);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(dx, 36, 48, 128);
    ctx.fillStyle = '#0f1d24';
    ctx.fillRect(dx + 6, 46, 15, 50);
    ctx.fillRect(dx + 27, 46, 15, 50);
    ctx.fillStyle = '#009e9c';
    ctx.fillRect(dx + 22.5, 36, 3, 128);
  }
  // Subtle lower skirt line & turquoise wave accent
  ctx.fillStyle = '#00a1a8';
  ctx.fillRect(0, 128, 512, 16);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 144, 512, 3);
  ctx.fillStyle = '#bcc6cb';
  ctx.fillRect(0, 166, 512, 26);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeAiTrainFrontTexture(isRear: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#008c8a');
  grad.addColorStop(0.55, '#00aba8');
  grad.addColorStop(1, '#0b5257');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#0a141a';
  ctx.beginPath();
  ctx.roundRect(22, 34, 212, 102, 22);
  ctx.fill();
  ctx.fillStyle = '#05080b';
  ctx.fillRect(58, 12, 140, 20);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 13px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isRear ? 'TRPT' : 'ALVA · ആലുവാ', 128, 27);
  ctx.strokeStyle = isRear ? '#ff3b30' : '#fffdf0';
  ctx.lineWidth = 13;
  ctx.lineCap = 'round';
  ctx.shadowColor = isRear ? '#ef4444' : '#fff3b0';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.moveTo(54, 198);
  ctx.quadraticCurveTo(34, 174, 28, 138);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(202, 198);
  ctx.quadraticCurveTo(222, 174, 228, 138);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#facc15';
  ctx.fillRect(62, 222, 132, 8);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface UnifiedBuilding {
  sApprox: number;
  h: number;
  cidx: number;
  roofStyle: number; // 0 = flat concrete parapet terrace, 1 = Kerala Mangalore-tile pitched roof
  flat: number[];
}

interface GeomBucket {
  pos: number[];
  uv: number[];
  idx: number[];
}

/** Builds procedural extruded walls + parapet lip / pitched Mangalore roof + rooftop prop anchors! */
function buildProceduralBuildings(
  items: UnifiedBuilding[],
  wallBuckets: GeomBucket[],
  terraceRoofBucket: GeomBucket,
  tileRoofBucket: GeomBucket,
  parapetBucket: GeomBucket,
  rooftopProps: Array<{ x: number; y: number; z: number; span: number; kind: 'tank' | 'penthouse' | 'ac' }>
): void {
  for (const bldg of items) {
    const { h, cidx, roofStyle, flat } = bldg;
    const n = flat.length >> 1;
    if (n < 3) continue;
    const wb = wallBuckets[cidx % wallBuckets.length];

    let area = 0;
    let cx = 0;
    let cz = 0;
    let minX = 1e9;
    let maxX = -1e9;
    let minZ = 1e9;
    let maxZ = -1e9;
    for (let i = 0; i < n; i++) {
      const x0 = flat[i * 2];
      const z0 = flat[i * 2 + 1];
      cx += x0;
      cz += z0;
      if (x0 < minX) minX = x0;
      if (x0 > maxX) maxX = x0;
      if (z0 < minZ) minZ = z0;
      if (z0 > maxZ) maxZ = z0;
      const j = (i + 1) % n;
      const x1 = flat[j * 2];
      const z1 = flat[j * 2 + 1];
      area += x0 * z1 - x1 * z0;
    }
    cx /= n;
    cz /= n;
    const span = Math.min(maxX - minX, maxZ - minZ);

    // 1. Extrude PBR meter-scaled facade walls
    let uAccum = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = flat[i * 2];
      const z0 = flat[i * 2 + 1];
      const x1 = flat[j * 2];
      const z1 = flat[j * 2 + 1];
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      if (segLen < 0.3) continue;

      const base = wb.pos.length / 3;
      wb.pos.push(x0, 0, z0, x1, 0, z1, x1, h, z1, x0, h, z0);
      const u0 = uAccum * 0.068;
      const u1 = (uAccum + segLen) * 0.068;
      const v1 = h * 0.095;
      wb.uv.push(u0, 0, u1, 0, u1, v1, u0, v1);
      if (area >= 0) {
        wb.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      } else {
        wb.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }

      // Low concrete parapet coping wall around flat terraces (huge silhouette upgrade!)
      if (roofStyle === 0 && h >= 5.5) {
        const pb = parapetBucket.pos.length / 3;
        const pH = h + 0.72;
        parapetBucket.pos.push(x0, h - 0.1, z0, x1, h - 0.1, z1, x1, pH, z1, x0, pH, z0);
        parapetBucket.uv.push(u0, 0, u1, 0, u1, 0.2, u0, 0.2);
        if (area >= 0) {
          parapetBucket.idx.push(pb, pb + 2, pb + 1, pb, pb + 3, pb + 2);
        } else {
          parapetBucket.idx.push(pb, pb + 1, pb + 2, pb, pb + 2, pb + 3);
        }
      }

      uAccum += segLen;
    }

    // 2. Roof geometry: Pitched Kerala Mangalore clay-tile pyramid/hip OR Flat terrace roof!
    if (roofStyle === 1 && span >= 4.0 && span <= 20.0) {
      const ridgeH = h + Math.min(3.4, Math.max(1.4, span * 0.24));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const x0 = flat[i * 2];
        const z0 = flat[i * 2 + 1];
        const x1 = flat[j * 2];
        const z1 = flat[j * 2 + 1];
        // Slight traditional Kerala roof eave overhang outward from centroid
        const ox0 = cx + (x0 - cx) * 1.07;
        const oz0 = cz + (z0 - cz) * 1.07;
        const ox1 = cx + (x1 - cx) * 1.07;
        const oz1 = cz + (z1 - cz) * 1.07;
        const base = tileRoofBucket.pos.length / 3;
        tileRoofBucket.pos.push(ox0, h - 0.08, oz0, ox1, h - 0.08, oz1, cx, ridgeH, cz);
        tileRoofBucket.uv.push(0, 0, Math.hypot(x1 - x0, z1 - z0) * 0.16, 0, 0.5, 1.15);
        tileRoofBucket.idx.push(base, base + 2, base + 1);
      }
    } else {
      const contour: THREE.Vector2[] = [];
      for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(flat[i * 2], flat[i * 2 + 1]));
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      const rBase = terraceRoofBucket.pos.length / 3;
      for (let i = 0; i < n; i++) {
        terraceRoofBucket.pos.push(flat[i * 2], h, flat[i * 2 + 1]);
        terraceRoofBucket.uv.push(flat[i * 2] * 0.08, flat[i * 2 + 1] * 0.08);
      }
      for (const [a, b, c] of tris) {
        terraceRoofBucket.idx.push(rBase + a, rBase + c, rBase + b);
      }

      // Queue realistic Kerala rooftop details (Sintex water tank, stair penthouse, AC chillers)
      if (span >= 7.5 && Math.abs(area * 0.5) >= 65) {
        const roll = Math.abs(Math.floor(cx * 3 + cz * 7)) % 5;
        if (roll === 0 || roll === 2) {
          rooftopProps.push({ x: cx + (maxX - cx) * 0.22, y: h, z: cz, span, kind: 'tank' });
        }
        if (roll === 1 || (h > 13 && span >= 10)) {
          rooftopProps.push({ x: cx - (cx - minX) * 0.18, y: h, z: cz, span, kind: 'penthouse' });
        }
        if (h > 11 && roll === 3) {
          rooftopProps.push({ x: cx, y: h, z: cz + (maxZ - cz) * 0.2, span, kind: 'ac' });
        }
      }
    }
  }
}

function buildFlatPolygons(items: Array<[number, number[]]>, y: number): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const [, flat] of items) {
    const n = flat.length >> 1;
    if (n < 3) continue;
    const contour: THREE.Vector2[] = [];
    for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(flat[i * 2], flat[i * 2 + 1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      pos.push(flat[i * 2], y, flat[i * 2 + 1]);
      uv.push(flat[i * 2] * 0.025, flat[i * 2 + 1] * 0.025);
    }
    for (const [a, b, c] of tris) idx.push(base + a, base + c, base + b);
  }
  if (idx.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function buildOsmRoads(items: Array<[number, number, number, number[]]>, y: number): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const [, width, , flat] of items) {
    const n = flat.length >> 1;
    if (n < 2) continue;
    const hw = width * 0.5;
    for (let i = 0; i < n - 1; i++) {
      const x0 = flat[i * 2];
      const z0 = flat[i * 2 + 1];
      const x1 = flat[(i + 1) * 2];
      const z1 = flat[(i + 1) * 2 + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < 0.4) continue;
      const nx = (-dz / len) * hw;
      const nz = (dx / len) * hw;
      const b = pos.length / 3;
      pos.push(x0 - nx, y, z0 - nz, x0 + nx, y, z0 + nz, x1 + nx, y, z1 + nz, x1 - nx, y, z1 - nz);
      idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
  }
  if (idx.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a natural irregular multi-lobe tropical rain-tree / gulmohar canopy by merging
 * 5 overlapping displaced sub-crowns into one draw-call-friendly BufferGeometry!
 */
function makeClusteredCanopyGeo(): THREE.BufferGeometry {
  const lobes: Array<[number, number, number, number, number, number]> = [
    [0.0, 0.45, 0.0, 2.35, 1.45, 2.15],
    [-1.75, 0.05, 0.65, 1.85, 1.15, 1.65],
    [1.82, 0.12, -0.55, 1.78, 1.18, 1.72],
    [0.55, 0.2, 1.65, 1.65, 1.05, 1.55],
    [-0.65, -0.05, -1.58, 1.72, 1.08, 1.6],
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const rand = mulberry32(7331);
  let vOffset = 0;

  for (const [ox, oy, oz, sx, sy, sz] of lobes) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      // Organic foliage clump irregularity
      const jitter = 0.86 + Math.sin(x * 3.1 + ox) * 0.09 + Math.cos(z * 2.7 + oz) * 0.09 + (rand() - 0.5) * 0.08;
      // Flatten underside naturally like tropical rain trees
      if (y < 0) y *= 0.62;
      pos.setXYZ(i, x * sx * jitter + ox, y * sy * jitter + oy, z * sz * jitter + oz);
    }
    g.computeVertexNormals();
    const nonIdx = g.index ? g.toNonIndexed() : g;
    const pArr = (nonIdx.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const nArr = (nonIdx.attributes.normal as THREE.BufferAttribute).array as Float32Array;
    for (let i = 0; i < pArr.length; i++) {
      positions.push(pArr[i]);
      normals.push(nArr[i]);
    }
    const vertCount = pArr.length / 3;
    for (let i = 0; i < vertCount; i++) indices.push(vOffset + i);
    vOffset += vertCount;
    g.dispose();
    if (nonIdx !== g) nonIdx.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setIndex(indices);
  return out;
}

/** Creates a slightly arched curved palm trunk geometry (unit height 1m, scaled per tree). */
function makeCurvedPalmTrunkGeo(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.05, 0.34, 0.02),
    new THREE.Vector3(0.14, 0.68, 0.06),
    new THREE.Vector3(0.22, 1.0, 0.09),
  ]);
  return new THREE.TubeGeometry(curve, 6, 0.19, 6, false);
}

/**
 * Chunked 500m scenery streaming fusing:
 * - REAL OpenStreetMap buildings, roads, waterways & parks
 * - REAL Microsoft Global ML Building Footprints (deduplicated)
 * - REAL ESA WorldCover 10m mask guiding palms & tropical broadleaf trees
 * - Full paired PBR materials (normal + roughness + sparse night emissive maps)
 * - Procedural parapet curbs, Mangalore terracotta roofs & rooftop water tanks/penthouses
 * - Multi-part sculpted Kerala road traffic (hatchbacks, sedans, SUVs, autos, KSRTC buses)
 * - Animated Periyar River normal ripples & 3 oncoming AI Alstom Metropolis trains!
 */
export function buildScenery(
  spline: TrackSpline,
  osmData: OsmCorridorData | null,
  geoLayers: LoadedGeoLayers | null = null
): ScenerySystem {
  const group = new THREE.Group();
  group.name = 'scenery-stream';

  const maxChunk = Math.floor(spline.totalLengthM / CHUNK_SIZE_M);
  const loadedChunks = new Map<number, ChunkHandle>();
  let activeRadiusChunks = 3;

  // Pre-bucket unified real buildings (OSM + Microsoft ML) by 500m chunk
  const bldgByChunk = new Map<number, UnifiedBuilding[]>();
  const roadByChunk = new Map<number, OsmCorridorData['roads']>();
  const waterByChunk = new Map<number, OsmCorridorData['waters']>();
  const parkByChunk = new Map<number, OsmCorridorData['parks']>();

  const pushChunk = <T,>(map: Map<number, T[]>, sVal: number, item: T) => {
    const ci = Math.max(0, Math.min(maxChunk, Math.floor(sVal / CHUNK_SIZE_M)));
    let list = map.get(ci);
    if (!list) {
      list = [];
      map.set(ci, list);
    }
    list.push(item);
  };

  if (osmData) {
    for (const [sApprox, h, cidx, flat] of osmData.buildings) {
      const n = flat.length >> 1;
      let minX = 1e9;
      let maxX = -1e9;
      let minZ = 1e9;
      let maxZ = -1e9;
      for (let i = 0; i < n; i++) {
        const x = flat[i * 2];
        const z = flat[i * 2 + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      const areaApprox = (maxX - minX) * (maxZ - minZ);
      const roofStyle = h <= 8.0 && areaApprox >= 30 && areaApprox <= 210 && cidx !== 3 && cidx !== 1 ? 1 : 0;
      pushChunk(bldgByChunk, sApprox, { sApprox, h, cidx, roofStyle, flat });
    }
    for (const r of osmData.roads) pushChunk(roadByChunk, r[0], r);
    for (const w of osmData.waters) pushChunk(waterByChunk, w[0], w);
    for (const pk of osmData.parks) pushChunk(parkByChunk, pk[0], pk);
  }

  if (geoLayers?.msBuildings?.length) {
    for (const [sApprox, h, cidx, roofStyle, flat] of geoLayers.msBuildings) {
      pushChunk(bldgByChunk, sApprox, { sApprox, h, cidx, roofStyle, flat });
    }
  }

  // Paired PBR Material Library
  const asphaltPbr = makeAsphaltPbrSet(256);
  const mainRoadMat = new THREE.MeshStandardMaterial({
    map: asphaltPbr.map,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: asphaltPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const osmMinorRoadMat = new THREE.MeshStandardMaterial({
    color: 0x3b4248,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.9,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const osmMajorRoadMat = new THREE.MeshStandardMaterial({
    color: 0x2c333a,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.84,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const parkMat = new THREE.MeshStandardMaterial({
    color: 0x285b35,
    roughness: 0.96,
    side: THREE.DoubleSide,
  });

  const facadeSets = [
    makeBuildingFacadePbrSet('stucco', 0),
    makeBuildingFacadePbrSet('apartment', 1),
    makeBuildingFacadePbrSet('terracotta', 2),
    makeBuildingFacadePbrSet('glass', 3),
    makeBuildingFacadePbrSet('stucco', 4),
  ];
  const wallTint = [0xf2ebe0, 0xd8e1e4, 0xe8d0b8, 0xb8cdd6, 0xe5d8ce];
  const bldgWallMats = facadeSets.map(
    (s, i) =>
      new THREE.MeshStandardMaterial({
        color: wallTint[i],
        map: s.map,
        normalMap: s.normalMap,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: s.roughnessMap,
        roughness: 1.0,
        metalness: i === 3 ? 0.35 : 0.06,
        emissive: new THREE.Color(0x000000),
        emissiveMap: s.emissiveMap,
        emissiveIntensity: 0,
        side: THREE.DoubleSide,
      })
  );

  const terracePbr = makeTerraceRoofPbrSet(128);
  const roofMat = new THREE.MeshStandardMaterial({
    map: terracePbr.map,
    normalMap: terracePbr.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: terracePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });
  const tilePbr = makeTileRoofPbrSet(128);
  const tileRoofMat = new THREE.MeshStandardMaterial({
    map: tilePbr.map,
    normalMap: tilePbr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: tilePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const parapetMat = new THREE.MeshStandardMaterial({
    color: 0xd0d4d2,
    roughness: 0.88,
    side: THREE.DoubleSide,
  });

  // Rooftop props (Sintex water tanks, stair-head penthouses, AC chillers)
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x161d24, roughness: 0.55, metalness: 0.1 });
  const penthouseMat = new THREE.MeshStandardMaterial({ color: 0xd8d5ce, roughness: 0.86 });
  const acMat = new THREE.MeshStandardMaterial({ color: 0x8e99a2, roughness: 0.45, metalness: 0.55 });
  const tankGeo = new THREE.CylinderGeometry(0.68, 0.68, 1.35, 8);
  tankGeo.translate(0, 0.68, 0);
  const penthouseGeo = new THREE.BoxGeometry(3.2, 2.35, 2.6);
  penthouseGeo.translate(0, 1.18, 0);
  const acGeo = new THREE.BoxGeometry(1.75, 1.1, 1.1);
  acGeo.translate(0, 0.55, 0);

  // Water with animated scrolling normal map!
  const waterNormal = makeWaterNormalMap(256);
  waterNormal.repeat.set(3, 3);
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x156572,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.08,
    metalness: 0.28,
    reflectivity: 1.0,
    clearcoat: 0.85,
    side: THREE.DoubleSide,
  });

  // Detailed vegetation geometries & materials
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6f5137, roughness: 0.94 });
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x2c783c, roughness: 0.68, side: THREE.DoubleSide });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x246233, roughness: 0.82 });
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x225630, roughness: 0.88 });
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.52, metalness: 0.62 });
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff5d6,
    emissive: new THREE.Color(0xffdfa0),
    emissiveIntensity: 0.3,
  });

  const trunkGeo = makeCurvedPalmTrunkGeo();
  const frondGeo = new THREE.ConeGeometry(1.05, 5.2, 4, 2);
  frondGeo.scale(1.0, 1.0, 0.19);
  frondGeo.rotateX(Math.PI * 0.43);
  frondGeo.translate(0, -0.42, 2.45);
  const broadTrunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 4.6, 6);
  broadTrunkGeo.translate(0, 2.3, 0);
  const canopyGeo = makeClusteredCanopyGeo();
  const bushGeo = new THREE.DodecahedronGeometry(2.0, 0);
  bushGeo.scale(1.25, 0.62, 1.25);
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 7.2, 5);
  poleGeo.translate(0, 3.6, 0);
  const bulbGeo = new THREE.SphereGeometry(0.32, 6, 5);

  // Realistic multi-part sculpted Kerala street traffic!
  const vehicleKinds: VehicleKind[] = [
    'hatchback',
    'sedan',
    'auto',
    'suv',
    'hatchback',
    'bus',
    'auto',
    'sedan',
  ];
  const cars: TrafficCar[] = [];
  for (let i = 0; i < 36; i++) {
    const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const kind = vehicleKinds[i % vehicleKinds.length];
    const rig = createProceduralVehicle(kind, i);
    group.add(rig.group);
    const laneOffset =
      dir === 1
        ? kind === 'bus'
          ? 6.6
          : i % 4 === 0
            ? 3.7
            : 6.5
        : kind === 'bus'
          ? -9.8
          : i % 4 === 1
            ? -7.1
            : -9.8;
    cars.push({
      rig,
      s: i * 58,
      laneRightOffset: laneOffset,
      speedMs: kind === 'auto' ? 7.8 + (i % 3) * 1.1 : kind === 'bus' ? 8.2 + (i % 3) : 9.8 + (i % 6) * 2.1,
      dir,
    });
  }

  // Animated oncoming AI Alstom Metropolis Kochi Metro trains
  const aiSideTex = makeAiTrainSideTexture();
  const aiFrontTex = makeAiTrainFrontTexture(false);
  const aiRearTex = makeAiTrainFrontTexture(true);
  const aiSideMat = new THREE.MeshPhysicalMaterial({
    map: aiSideTex,
    roughness: 0.24,
    metalness: 0.28,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
  });
  const aiRoofMat = new THREE.MeshStandardMaterial({ color: 0xd6e0e2, roughness: 0.56, metalness: 0.24 });
  const aiFrontMat = new THREE.MeshBasicMaterial({ map: aiFrontTex });
  const aiRearMat = new THREE.MeshBasicMaterial({ map: aiRearTex });
  const aiTurqMat = new THREE.MeshPhysicalMaterial({
    color: 0x009e9c,
    roughness: 0.26,
    metalness: 0.26,
    clearcoat: 0.7,
  });
  const aiGangwayMat = new THREE.MeshStandardMaterial({ color: 0x99a4aa, roughness: 0.68, metalness: 0.25 });
  const aiBogieMat = new THREE.MeshStandardMaterial({ color: 0x263138, roughness: 0.82, metalness: 0.48 });
  const aiCoachGeo = new THREE.BoxGeometry(2.7, 2.95, 21.25);
  const aiPodGeo = new THREE.BoxGeometry(1.9, 0.32, 4.4);
  const aiNoseGeo = new THREE.BoxGeometry(2.68, 2.86, 0.9);
  const aiBogieGeo = new THREE.BoxGeometry(2.2, 0.65, 2.6);
  const aiGwGeo = new THREE.BoxGeometry(2.58, 2.86, 0.78);
  const aiTrains: AiTrain[] = [];

  const coachMatMid = [aiSideMat, aiSideMat, aiRoofMat, aiBogieMat, aiGangwayMat, aiGangwayMat];
  const coachMatLead = [aiSideMat, aiSideMat, aiRoofMat, aiBogieMat, aiFrontMat, aiGangwayMat];
  const coachMatRear = [aiSideMat, aiSideMat, aiRoofMat, aiBogieMat, aiGangwayMat, aiRearMat];

  for (let ti = 0; ti < 3; ti++) {
    const coaches: THREE.Group[] = [];
    for (let ci = 0; ci < 3; ci++) {
      const c = new THREE.Group();
      const matSet = ci === 0 ? coachMatLead : ci === 2 ? coachMatRear : coachMatMid;
      const b = new THREE.Mesh(aiCoachGeo, matSet);
      b.position.y = 2.4;
      c.add(b);
      for (const rz of [-5.2, 5.2]) {
        const pod = new THREE.Mesh(aiPodGeo, aiRoofMat);
        pod.position.set(0, 3.98, rz);
        c.add(pod);
      }
      for (const bz of [-6.5, 6.5]) {
        const bg = new THREE.Mesh(aiBogieGeo, aiBogieMat);
        bg.position.set(0, 0.56, bz);
        c.add(bg);
      }
      if (ci === 0) {
        const noseCap = new THREE.Mesh(aiNoseGeo, [aiTurqMat, aiTurqMat, aiTurqMat, aiBogieMat, aiFrontMat, aiTurqMat]);
        noseCap.position.set(0, 2.38, 10.65);
        noseCap.rotation.x = -0.06;
        c.add(noseCap);
      }
      if (ci === 2) {
        const tailCap = new THREE.Mesh(aiNoseGeo, [aiTurqMat, aiTurqMat, aiTurqMat, aiBogieMat, aiTurqMat, aiRearMat]);
        tailCap.position.set(0, 2.38, -10.65);
        tailCap.rotation.x = 0.06;
        c.add(tailCap);
      }
      group.add(c);
      coaches.push(c);
    }
    // Detached spline-anchored accordion gangways stay 100% flush-coupled on sharp curves!
    const gangways: THREE.Mesh[] = [];
    for (let gi = 0; gi < 2; gi++) {
      const gw = new THREE.Mesh(aiGwGeo, aiGangwayMat);
      group.add(gw);
      gangways.push(gw);
    }
    aiTrains.push({
      coaches,
      gangways,
      s: ti === 0 ? 1150 : ti === 1 ? 8400 : 17200,
      speedMs: 14.5,
    });
  }

  function createChunk(chunkIdx: number): ChunkHandle {
    const cg = new THREE.Group();
    cg.name = `scenery-chunk-${chunkIdx}`;
    const disposables: THREE.BufferGeometry[] = [];
    const sStart = chunkIdx * CHUNK_SIZE_M;
    const sEnd = Math.min(spline.totalLengthM, sStart + CHUNK_SIZE_M);
    const rand = mulberry32(chunkIdx * 9973 + 17);

    // 1. Corridor arterial road right underneath the viaduct (normal-mapped wet/dry asphalt PBR!)
    const segStep = 25;
    const rPos: number[] = [];
    const rUv: number[] = [];
    const rIdx: number[] = [];
    const steps = Math.max(2, Math.ceil((sEnd - sStart) / segStep) + 1);
    const halfW = 12.6;
    for (let i = 0; i < steps; i++) {
      const s = Math.min(sEnd, sStart + i * segStep);
      const pose = spline.sampleAt(s);
      const cx = pose.x - pose.rx * 1.85;
      const cz = pose.z - pose.rz * 1.85;
      rPos.push(cx - pose.rx * halfW, 0.14, cz - pose.rz * halfW);
      rUv.push(0, (s - sStart) * 0.065);
      rPos.push(cx + pose.rx * halfW, 0.14, cz + pose.rz * halfW);
      rUv.push(1, (s - sStart) * 0.065);
      if (i < steps - 1) {
        const b = i * 2;
        rIdx.push(b, b + 3, b + 2, b, b + 1, b + 3);
      }
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
    roadGeo.setIndex(rIdx);
    roadGeo.computeVertexNormals();
    const roadMesh = new THREE.Mesh(roadGeo, mainRoadMat);
    roadMesh.receiveShadow = true;
    cg.add(roadMesh);
    disposables.push(roadGeo);

    // 2. REAL OpenStreetMap Parks & Greenery
    const cParks = parkByChunk.get(chunkIdx);
    if (cParks?.length) {
      const pGeo = buildFlatPolygons(cParks, 0.06);
      if (pGeo) {
        cg.add(new THREE.Mesh(pGeo, parkMat));
        disposables.push(pGeo);
      }
    }

    // 3. REAL OpenStreetMap Waterways (Periyar River, Edappally/Perandoor/Chambakkara canals w/ animated normal map!)
    const cWaters = waterByChunk.get(chunkIdx);
    if (cWaters?.length) {
      const wGeo = buildFlatPolygons(cWaters, 0.22);
      if (wGeo) {
        cg.add(new THREE.Mesh(wGeo, waterMat));
        disposables.push(wGeo);
      }
    }

    // 4. REAL OpenStreetMap Roads & Cross-Streets
    const cRoads = roadByChunk.get(chunkIdx);
    if (cRoads?.length) {
      const major = cRoads.filter((r) => r[2] === 1);
      const minor = cRoads.filter((r) => r[2] === 0);
      const mGeo = buildOsmRoads(major, 0.11);
      if (mGeo) {
        cg.add(new THREE.Mesh(mGeo, osmMajorRoadMat));
        disposables.push(mGeo);
      }
      const sGeo = buildOsmRoads(minor, 0.08);
      if (sGeo) {
        cg.add(new THREE.Mesh(sGeo, osmMinorRoadMat));
        disposables.push(sGeo);
      }
    }

    // 5. Unified REAL OSM + Microsoft ML Extruded Buildings + Parapets + Mangalore Tile Roofs + Rooftop Props!
    const cBldgs = bldgByChunk.get(chunkIdx);
    if (cBldgs && cBldgs.length > 0) {
      const wallBuckets: GeomBucket[] = bldgWallMats.map(() => ({ pos: [], uv: [], idx: [] }));
      const terraceRoofBucket: GeomBucket = { pos: [], uv: [], idx: [] };
      const tileRoofBucket: GeomBucket = { pos: [], uv: [], idx: [] };
      const parapetBucket: GeomBucket = { pos: [], uv: [], idx: [] };
      const rooftopProps: Array<{ x: number; y: number; z: number; span: number; kind: 'tank' | 'penthouse' | 'ac' }> = [];

      buildProceduralBuildings(cBldgs, wallBuckets, terraceRoofBucket, tileRoofBucket, parapetBucket, rooftopProps);

      const commitBucket = (b: GeomBucket, mat: THREE.Material, cast = false) => {
        if (b.idx.length === 0) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
        g.setIndex(b.idx);
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, mat);
        m.receiveShadow = true;
        m.castShadow = cast;
        cg.add(m);
        disposables.push(g);
      };

      wallBuckets.forEach((wb, mi) => commitBucket(wb, bldgWallMats[mi]));
      commitBucket(terraceRoofBucket, roofMat);
      commitBucket(tileRoofBucket, tileRoofMat);
      commitBucket(parapetBucket, parapetMat);

      const tanks = rooftopProps.filter((p) => p.kind === 'tank');
      const penthouses = rooftopProps.filter((p) => p.kind === 'penthouse');
      const acs = rooftopProps.filter((p) => p.kind === 'ac');
      const dummyProp = new THREE.Object3D();

      if (tanks.length) {
        const inst = new THREE.InstancedMesh(tankGeo, tankMat, tanks.length);
        tanks.forEach((p, idx) => {
          dummyProp.position.set(p.x, p.y, p.z);
          dummyProp.rotation.set(0, 0, 0);
          dummyProp.scale.set(1, 1, 1);
          dummyProp.updateMatrix();
          inst.setMatrixAt(idx, dummyProp.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        cg.add(inst);
      }
      if (penthouses.length) {
        const inst = new THREE.InstancedMesh(penthouseGeo, penthouseMat, penthouses.length);
        penthouses.forEach((p, idx) => {
          dummyProp.position.set(p.x, p.y, p.z);
          dummyProp.rotation.set(0, (idx * 0.7) % Math.PI, 0);
          dummyProp.scale.set(1, 1, 1);
          dummyProp.updateMatrix();
          inst.setMatrixAt(idx, dummyProp.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        cg.add(inst);
      }
      if (acs.length) {
        const inst = new THREE.InstancedMesh(acGeo, acMat, acs.length);
        acs.forEach((p, idx) => {
          dummyProp.position.set(p.x, p.y, p.z);
          dummyProp.rotation.set(0, (idx * 1.1) % Math.PI, 0);
          dummyProp.scale.set(1, 1, 1);
          dummyProp.updateMatrix();
          inst.setMatrixAt(idx, dummyProp.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        cg.add(inst);
      }
    }

    // 6. ESA WorldCover-guided Lush Kerala Vegetation (Curved Coconut Palms + Broadleaf Rain Trees!)
    const isUrbanCore = sStart > 6500 && sStart < 24000;
    const maxPalms = isUrbanCore ? 30 : 50;
    const palmPlacements: Array<{ x: number; z: number; h: number; yaw: number; lean: number }> = [];
    const broadPlacements: Array<{ x: number; z: number; scale: number }> = [];

    for (let attempt = 0; attempt < maxPalms * 3 && palmPlacements.length < maxPalms; attempt++) {
      const s = sStart + rand() * (sEnd - sStart);
      const pose = spline.sampleAt(s);
      const side = rand() > 0.5 ? 1 : -1;
      const dist = 16.5 + rand() * 88;
      const tx = pose.x + pose.rx * (side * dist - 1.85);
      const tz = pose.z + pose.rz * (side * dist - 1.85);

      if (geoLayers) {
        const lc = geoLayers.sampleLandCover(tx, tz);
        // Never plant trees inside permanent water!
        if (lc === 80) continue;
        // Thin out trees inside dense concrete built-up core (keep occasional avenue greenery)
        if (lc === 50 && rand() > 0.32) continue;
        // Cluster lush tropical broadleaf trees where ESA WorldCover detects canopy/mangroves/grass
        if ((lc === 10 || lc === 95 || lc === 30) && broadPlacements.length < 18 && rand() > 0.65) {
          broadPlacements.push({ x: tx, z: tz, scale: 0.85 + rand() * 0.72 });
          continue;
        }
      }
      palmPlacements.push({
        x: tx,
        z: tz,
        h: 8.5 + rand() * 8.5,
        yaw: rand() * Math.PI * 2,
        lean: 0.6 + rand() * 0.65,
      });
    }

    const dummy = new THREE.Object3D();
    const frondObj = new THREE.Object3D();
    if (palmPlacements.length > 0) {
      const frondsPerPalm = 8;
      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPlacements.length);
      const crownInst = new THREE.InstancedMesh(frondGeo, frondMat, palmPlacements.length * frondsPerPalm);
      const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, palmPlacements.length);
      let fIdx = 0;

      palmPlacements.forEach((p, i) => {
        dummy.position.set(p.x, 0, p.z);
        dummy.rotation.set(0, p.yaw, 0);
        dummy.scale.set(p.lean, p.h, p.lean);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x + Math.cos(p.yaw) * 1.4, 0.75, p.z + Math.sin(p.yaw) * 1.4);
        const bs = 0.75 + rand() * 0.85;
        dummy.scale.set(bs, bs, bs);
        dummy.updateMatrix();
        bushInst.setMatrixAt(i, dummy.matrix);

        // Compute top offset matching curved TubeGeometry endpoint (0.22, 1.0, 0.09) rotated by p.yaw
        const lx = 0.22 * p.lean;
        const lz = 0.09 * p.lean;
        const topX = p.x + Math.cos(p.yaw) * lx + Math.sin(p.yaw) * lz;
        const topZ = p.z - Math.sin(p.yaw) * lx + Math.cos(p.yaw) * lz;
        const crownScale = 0.9 + rand() * 0.4;
        for (let f = 0; f < frondsPerPalm; f++) {
          frondObj.position.set(topX, p.h - 0.14, topZ);
          frondObj.rotation.set(0.18 + (f % 2) * 0.18, p.yaw + (f / frondsPerPalm) * Math.PI * 2, 0);
          frondObj.scale.set(crownScale, crownScale, crownScale);
          frondObj.updateMatrix();
          crownInst.setMatrixAt(fIdx++, frondObj.matrix);
        }
      });
      trunkInst.instanceMatrix.needsUpdate = true;
      crownInst.instanceMatrix.needsUpdate = true;
      bushInst.instanceMatrix.needsUpdate = true;
      cg.add(trunkInst, crownInst, bushInst);
    }

    if (broadPlacements.length > 0) {
      const bTrunks = new THREE.InstancedMesh(broadTrunkGeo, trunkMat, broadPlacements.length);
      const bCrowns = new THREE.InstancedMesh(canopyGeo, canopyMat, broadPlacements.length);
      broadPlacements.forEach((b, i) => {
        dummy.position.set(b.x, 0, b.z);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(b.scale, b.scale, b.scale);
        dummy.updateMatrix();
        bTrunks.setMatrixAt(i, dummy.matrix);
        dummy.position.set(b.x, 5.2 * b.scale, b.z);
        dummy.updateMatrix();
        bCrowns.setMatrixAt(i, dummy.matrix);
      });
      bTrunks.instanceMatrix.needsUpdate = true;
      bCrowns.instanceMatrix.needsUpdate = true;
      cg.add(bTrunks, bCrowns);
    }

    // 7. Arterial Streetlights along both curbs
    const lampCount = 20;
    const poleInst = new THREE.InstancedMesh(poleGeo, lampPoleMat, lampCount);
    const bulbInst = new THREE.InstancedMesh(bulbGeo, lampBulbMat, lampCount);
    for (let i = 0; i < lampCount; i++) {
      const s = sStart + (i + 0.5) * (CHUNK_SIZE_M / lampCount);
      const pose = spline.sampleAt(Math.min(sEnd, s));
      const side = i % 2 === 0 ? 1 : -1;
      const lx = pose.x + pose.rx * (side * 12.8 - 1.85);
      const lz = pose.z + pose.rz * (side * 12.8 - 1.85);
      dummy.position.set(lx, 0, lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(lx - pose.rx * side * 0.7, 7.25, lz - pose.rz * side * 0.7);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(i, dummy.matrix);
    }
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    cg.add(poleInst, bulbInst);

    group.add(cg);
    return { index: chunkIdx, group: cg, disposables };
  }

  function update(trainS: number, dt: number, elapsedSec: number, oppIsMainTrack = false): void {
    // Animate Periyar River / Backwater surface ripples seamlessly
    waterNormal.offset.x = (elapsedSec * 0.032) % 1;
    waterNormal.offset.y = (elapsedSec * 0.019) % 1;

    const curChunk = Math.floor(trainS / CHUNK_SIZE_M);
    const minC = Math.max(0, curChunk - activeRadiusChunks);
    const maxC = Math.min(maxChunk, curChunk + activeRadiusChunks);

    for (const [idx, handle] of loadedChunks) {
      if (idx < minC || idx > maxC) {
        group.remove(handle.group);
        handle.disposables.forEach((g) => g.dispose());
        loadedChunks.delete(idx);
      }
    }

    let built = 0;
    for (let c = minC; c <= maxC && built < 2; c++) {
      if (!loadedChunks.has(c)) {
        loadedChunks.set(c, createChunk(c));
        built++;
      }
    }

    // Update multi-part procedural Kerala road traffic + spinning wheels!
    for (const car of cars) {
      car.s += car.dir * car.speedMs * dt;
      if (car.s < trainS - 340) car.s = trainS + 340;
      else if (car.s > trainS + 340) car.s = trainS - 340;
      const clampedS = Math.max(5, Math.min(spline.totalLengthM - 5, car.s));
      const pose = spline.sampleAt(clampedS);
      car.rig.group.position.set(
        pose.x + pose.rx * car.laneRightOffset,
        0.14,
        pose.z + pose.rz * car.laneRightOffset
      );
      car.rig.group.rotation.y = car.dir === 1 ? pose.yaw : pose.yaw + Math.PI;
      const spinDelta = (car.speedMs * dt) / car.rig.wheelRadius;
      for (const w of car.rig.wheels) {
        w.rotation.x += spinDelta;
      }
    }

    for (const ai of aiTrains) {
      ai.s += (oppIsMainTrack ? 1 : -1) * ai.speedMs * dt;
      if (ai.s < 120) ai.s = spline.totalLengthM - 120;
      else if (ai.s > spline.totalLengthM - 120) ai.s = 120;
      const pitch = 21.55;
      ai.coaches.forEach((c, ci) => {
        const cs = Math.max(
          20,
          Math.min(spline.totalLengthM - 20, ai.s + (oppIsMainTrack ? -1 : 1) * ci * pitch)
        );
        const pose = spline.sampleAt(cs);
        const oppShift = oppIsMainTrack ? 0 : -spline.getTrackCentreAt(cs);
        c.position.set(pose.x + pose.rx * oppShift, pose.y, pose.z + pose.rz * oppShift);
        c.rotation.order = 'YXZ';
        c.rotation.y = oppIsMainTrack ? pose.yaw : pose.yaw + Math.PI;
        c.rotation.x = oppIsMainTrack ? -pose.pitch : pose.pitch;
      });
      ai.gangways.forEach((gw, gi) => {
        const gs = Math.max(
          20,
          Math.min(spline.totalLengthM - 20, ai.s + (oppIsMainTrack ? -1 : 1) * (gi + 0.5) * pitch)
        );
        const pose = spline.sampleAt(gs);
        const oppShift = oppIsMainTrack ? 0 : -spline.getTrackCentreAt(gs);
        gw.position.set(pose.x + pose.rx * oppShift, pose.y + 2.38, pose.z + pose.rz * oppShift);
        gw.rotation.order = 'YXZ';
        gw.rotation.y = oppIsMainTrack ? pose.yaw : pose.yaw + Math.PI;
        gw.rotation.x = oppIsMainTrack ? -pose.pitch : pose.pitch;
      });
    }
  }

  function setWeather(mode: WeatherMode): void {
    if (mode === 'night') {
      lampBulbMat.emissiveIntensity = 3.8;
      bldgWallMats.forEach((m) => {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = 0.72;
      });
      aiSideMat.emissive.setHex(0xffe2a8);
      aiSideMat.emissiveIntensity = 0.16;
      mainRoadMat.roughness = 0.56;
      mainRoadMat.metalness = 0.12;
      waterMat.color.setHex(0x0b2a36);
      setTrafficHeadlightIntensity(0.45);
    } else if (mode === 'monsoon') {
      lampBulbMat.emissiveIntensity = 2.2;
      bldgWallMats.forEach((m) => {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = 0.3;
      });
      aiSideMat.emissiveIntensity = 0.08;
      mainRoadMat.roughness = 0.24;
      mainRoadMat.metalness = 0.26;
      waterMat.color.setHex(0x234c58);
      setTrafficHeadlightIntensity(0.32);
    } else {
      lampBulbMat.emissiveIntensity = 0.18;
      bldgWallMats.forEach((m) => {
        m.emissiveIntensity = 0;
      });
      aiSideMat.emissiveIntensity = 0;
      mainRoadMat.roughness = 1.0;
      mainRoadMat.metalness = 0.05;
      waterMat.color.setHex(0x156572);
      setTrafficHeadlightIntensity(0);
    }
  }

  function dispose(): void {
    for (const handle of loadedChunks.values()) {
      handle.disposables.forEach((g) => g.dispose());
    }
    loadedChunks.clear();
    asphaltPbr.dispose();
    mainRoadMat.dispose();
    osmMajorRoadMat.dispose();
    osmMinorRoadMat.dispose();
    parkMat.dispose();
    facadeSets.forEach((s) => s.dispose());
    bldgWallMats.forEach((m) => m.dispose());
    terracePbr.dispose();
    roofMat.dispose();
    tilePbr.dispose();
    tileRoofMat.dispose();
    parapetMat.dispose();
    tankMat.dispose();
    penthouseMat.dispose();
    acMat.dispose();
    tankGeo.dispose();
    penthouseGeo.dispose();
    acGeo.dispose();
    waterNormal.dispose();
    waterMat.dispose();
    trunkMat.dispose();
    frondMat.dispose();
    canopyMat.dispose();
    bushMat.dispose();
    lampPoleMat.dispose();
    lampBulbMat.dispose();
    trunkGeo.dispose();
    frondGeo.dispose();
    broadTrunkGeo.dispose();
    canopyGeo.dispose();
    bushGeo.dispose();
    poleGeo.dispose();
    bulbGeo.dispose();
    disposeSharedVehicleAssets();
    aiSideTex.dispose();
    aiFrontTex.dispose();
    aiRearTex.dispose();
    aiSideMat.dispose();
    aiRoofMat.dispose();
    aiFrontMat.dispose();
    aiRearMat.dispose();
    aiTurqMat.dispose();
    aiGangwayMat.dispose();
    aiBogieMat.dispose();
    aiCoachGeo.dispose();
    aiPodGeo.dispose();
    aiNoseGeo.dispose();
    aiBogieGeo.dispose();
    aiGwGeo.dispose();
  }

  function setChunkRadius(r: number): void {
    activeRadiusChunks = Math.max(2, Math.min(5, Math.round(r)));
  }

  return { group, update, setWeather, setChunkRadius, dispose };
}

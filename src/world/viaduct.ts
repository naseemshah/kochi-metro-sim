// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { TrackSpline } from '../sim/spline';
import type { StationData, WeatherMode } from '../types';
import { makeConcretePbrSet } from './pbrTextures';

export interface ViaductSystem {
  group: THREE.Group;
  setWeather: (mode: WeatherMode) => void;
  updateSignals: (
    trainS: number,
    targetStationIdx: number,
    stations: StationData[],
    holdRedSignal: boolean,
    scoredIndices: Set<number>
  ) => void;
  dispose: () => void;
}

/**
 * Generates a continuous curved ribbon geometry along the spline given a 2D cross-section
 * profile in (rightOffset, upOffset). Outward/upward winding is mathematically verified
 * for our right-handed (+east, +up, +south) frame where `rx = -htz, rz = htx`.
 */
function buildExtrudedRibbon(
  spline: TrackSpline,
  sStart: number,
  sEnd: number,
  stepM: number,
  profile: Array<[number, number]>,
  closed: boolean,
  offsetFn?: (s: number) => number,
  uvLengthScale = 0.08
): THREE.BufferGeometry {
  const count = Math.max(2, Math.ceil((sEnd - sStart) / stepM) + 1);
  const pLen = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const s = Math.min(sEnd, sStart + i * stepM);
    const pose = spline.sampleAt(s);
    const latShift = offsetFn ? offsetFn(s) : 0;
    const bx = pose.x + pose.rx * latShift;
    const by = pose.y;
    const bz = pose.z + pose.rz * latShift;

    for (let j = 0; j < pLen; j++) {
      const [pr, pu] = profile[j];
      positions.push(bx + pose.rx * pr, by + pu, bz + pose.rz * pr);
      uvs.push(j / Math.max(1, pLen - 1), (s - sStart) * uvLengthScale);
    }
  }

  const segs = closed ? pLen : pLen - 1;
  for (let i = 0; i < count - 1; i++) {
    const rowA = i * pLen;
    const rowB = (i + 1) * pLen;
    for (let j = 0; j < segs; j++) {
      const jNext = (j + 1) % pLen;
      const a = rowA + j;
      const b = rowA + jNext;
      const c = rowB + jNext;
      const d = rowB + j;
      indices.push(a, c, d, a, b, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-contrast photorealistic ballastless concrete track slab with crisp precast plinths,
 * dark weathered rail troughs, rusted Pandrol fastening clips, and centre brake-dust tone!
 */
function makeTrackBedTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Smooth concrete deck slab base
  ctx.fillStyle = '#c2bfb6';
  ctx.fillRect(0, 0, w, h);

  let seed = 777;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Concrete grain & brake-dust speckle
  for (let i = 0; i < 2400; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = 135 + Math.floor(rand() * 68);
    ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},0.35)`;
    ctx.fillRect(x, y, 2 + rand() * 5, 2 + rand() * 5);
  }

  // Subtle dark drainage channel straight down the middle of the gauge
  ctx.fillStyle = 'rgba(72, 65, 58, 0.25)';
  ctx.fillRect(w * 0.43, 0, w * 0.14, h);

  // Subtle rust-brown weathering bands right under the two running rails
  const railCenterL = w * 0.23;
  const railCenterR = w * 0.77;
  for (const rc of [railCenterL, railCenterR]) {
    const rg = ctx.createLinearGradient(rc - 36, 0, rc + 36, 0);
    rg.addColorStop(0, 'rgba(90,52,32,0)');
    rg.addColorStop(0.5, 'rgba(92,50,30,0.42)');
    rg.addColorStop(1, 'rgba(90,52,32,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(rc - 36, 0, 72, h);
  }

  // 8 crisp raised concrete sleepers / plinth blocks per tile (~0.625 m spacing!)
  for (let y = 0; y < h; y += 64) {
    // Deep cast shadow behind sleeper
    ctx.fillStyle = 'rgba(42,38,34,0.48)';
    ctx.fillRect(22, y + 36, w - 44, 10);

    // Light precast sleeper top
    ctx.fillStyle = '#dad8d0';
    ctx.fillRect(22, y + 10, w - 44, 27);
    ctx.fillStyle = '#eceae2';
    ctx.fillRect(22, y + 10, w - 44, 4);

    // Twin recessed centre cutout characteristic of Kochi Metro LVT/slab tracks
    ctx.fillStyle = '#8b877d';
    ctx.fillRect(w * 0.36, y + 15, w * 0.28, 17);

    // Heavy rusted steel baseplates + Pandrol e-clips on BOTH rails
    for (const rc of [railCenterL, railCenterR]) {
      ctx.fillStyle = '#382a24';
      ctx.fillRect(rc - 24, y + 13, 48, 22);
      ctx.fillStyle = '#8b4a26';
      ctx.fillRect(rc - 29, y + 17, 7, 13);
      ctx.fillRect(rc + 22, y + 17, 7, 13);
      ctx.fillStyle = '#1f1917';
      ctx.fillRect(rc - 16, y + 18, 6, 10);
      ctx.fillRect(rc + 10, y + 18, 6, 10);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeSpeedSignTexture(limitKmh: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#dc2626';
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 50px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(limitKmh), 64, 67);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface SignalPost {
  s: number;
  greenMesh: THREE.Mesh;
  redMesh: THREE.Mesh;
}

/**
 * Builds the procedural Kochi Metro elevated U-girder viaduct (9.0m wide),
 * twin standard-gauge tracks (1,435mm) with photorealistic concrete slab sleepers,
 * central raised cable trough/walkway, slim yellow 750V DC third rails with insulator brackets
 * (NO overhead wires), instanced 28m concrete piers, and glowing starter signals.
 */
export function buildViaduct(spline: TrackSpline, stations: StationData[] = []): ViaductSystem {
  const group = new THREE.Group();
  group.name = 'viaduct';

  const concretePbr = makeConcretePbrSet(256);
  const trackBedTex = makeTrackBedTexture();
  const concreteMat = new THREE.MeshStandardMaterial({
    map: concretePbr.map,
    normalMap: concretePbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: concretePbr.roughnessMap,
    color: 0xe6e8e6,
    roughness: 1.0,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xebeef0,
    roughness: 0.68,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    map: trackBedTex,
    bumpMap: trackBedTex,
    bumpScale: 0.06,
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const railTopMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.94,
    side: THREE.DoubleSide,
  });
  const railWebMat = new THREE.MeshStandardMaterial({
    color: 0x5c3e2e,
    roughness: 0.72,
    metalness: 0.45,
    side: THREE.DoubleSide,
  });
  const thirdRailMat = new THREE.MeshStandardMaterial({
    color: 0xd8d5cc,
    roughness: 0.48,
    metalness: 0.22,
    side: THREE.DoubleSide,
  });
  const thirdRailBracketMat = new THREE.MeshStandardMaterial({
    color: 0x3b4248,
    roughness: 0.65,
    metalness: 0.62,
  });
  const handrailMat = new THREE.MeshStandardMaterial({
    color: 0x9bb2c2,
    roughness: 0.42,
    metalness: 0.6,
  });
  const cabinetMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f4,
    roughness: 0.52,
    metalness: 0.18,
  });
  const tealTrimMat = new THREE.MeshStandardMaterial({
    color: 0xbfc7cb,
    roughness: 0.68,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const nightLampMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: new THREE.Color(0xffe7a8),
    emissiveIntensity: 0.35,
  });
  const walkwayMat = new THREE.MeshStandardMaterial({
    color: 0xcbd0d2,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const deckCentreOffset = (s: number) => -spline.getTrackCentreAt(s) * 0.5;
  const totalLen = spline.totalLengthM;
  const deckStep = 10;

  // U-shaped girder deck cross-section (9.0m outer width, raised concrete parapets)
  const uGirderProfile: Array<[number, number]> = [
    [-4.55, 1.08],
    [-4.22, 1.08],
    [-4.12, -0.32],
    [4.12, -0.32],
    [4.22, 1.08],
    [4.55, 1.08],
    [4.32, -0.58],
    [3.35, -1.65],
    [-3.35, -1.65],
    [-4.32, -0.58],
  ];

  // Crisp bright coping caps along both parapet tops
  const rightCapProfile: Array<[number, number]> = [
    [4.19, 1.12],
    [4.58, 1.12],
    [4.58, 1.06],
    [4.19, 1.06],
  ];
  const leftCapProfile: Array<[number, number]> = [
    [-4.58, 1.12],
    [-4.19, 1.12],
    [-4.19, 1.06],
    [-4.58, 1.06],
  ];

  const rightTrimProfile: Array<[number, number]> = [
    [4.52, 0.86],
    [4.6, 0.86],
    [4.58, 0.52],
    [4.49, 0.52],
  ];
  const leftTrimProfile: Array<[number, number]> = [
    [-4.49, 0.52],
    [-4.58, 0.52],
    [-4.6, 0.86],
    [-4.52, 0.86],
  ];

  // Central concrete emergency walkway & cable trough dividing the twin tracks
  const walkwayProfile: Array<[number, number]> = [
    [-0.42, 0.24],
    [0.42, 0.24],
    [0.46, -0.25],
    [-0.46, -0.25],
  ];

  const chunkLen = 2000;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [
    concreteMat,
    capMat,
    plinthMat,
    railTopMat,
    railWebMat,
    thirdRailMat,
    thirdRailBracketMat,
    handrailMat,
    cabinetMat,
    tealTrimMat,
    nightLampMat,
    walkwayMat,
  ];
  const trackHalfGauge = 1.435 / 2;

  // Rusted web sides + bright polished metallic running head on every rail!
  const railWebProfile = (centre: number): Array<[number, number]> => [
    [centre - 0.048, 0.045],
    [centre + 0.048, 0.045],
    [centre + 0.068, -0.075],
    [centre - 0.068, -0.075],
  ];
  const railHeadProfile = (centre: number): Array<[number, number]> => [
    [centre - 0.042, 0.062],
    [centre + 0.042, 0.062],
  ];

  // Authentic slim yellow insulated 750V DC third rail beside each track
  const thirdRailProfile = (centre: number): Array<[number, number]> => [
    [centre - 0.065, 0.22],
    [centre + 0.065, 0.22],
    [centre + 0.065, 0.07],
    [centre - 0.065, 0.07],
  ];

  // Flat top ribbon for sleeper/plinth texture (0.20 tiles/m -> ~0.625 m real sleeper pitch!)
  const bedTopProfile = (centre: number): Array<[number, number]> => [
    [centre - 1.32, -0.07],
    [centre + 1.32, -0.07],
  ];

  for (let s0 = 0; s0 < totalLen; s0 += chunkLen) {
    const s1 = Math.min(totalLen, s0 + chunkLen);

    const deckGeo = buildExtrudedRibbon(spline, s0, s1, deckStep, uGirderProfile, true, deckCentreOffset);
    const deckMesh = new THREE.Mesh(deckGeo, concreteMat);
    deckMesh.receiveShadow = true;
    group.add(deckMesh);
    geometries.push(deckGeo);

    for (const prof of [rightCapProfile, leftCapProfile]) {
      const cg = buildExtrudedRibbon(spline, s0, s1, deckStep, prof, true, deckCentreOffset);
      group.add(new THREE.Mesh(cg, capMat));
      geometries.push(cg);
    }

    const trimRGeo = buildExtrudedRibbon(spline, s0, s1, deckStep, rightTrimProfile, true, deckCentreOffset);
    group.add(new THREE.Mesh(trimRGeo, tealTrimMat));
    geometries.push(trimRGeo);

    const trimLGeo = buildExtrudedRibbon(spline, s0, s1, deckStep, leftTrimProfile, true, deckCentreOffset);
    group.add(new THREE.Mesh(trimLGeo, tealTrimMat));
    geometries.push(trimLGeo);

    const walkGeo = buildExtrudedRibbon(spline, s0, s1, deckStep, walkwayProfile, true, deckCentreOffset);
    const walkMesh = new THREE.Mesh(walkGeo, walkwayMat);
    walkMesh.receiveShadow = true;
    group.add(walkMesh);
    geometries.push(walkGeo);

    // Precast concrete slab sleepers & Pandrol clips
    const pMainGeo = buildExtrudedRibbon(spline, s0, s1, deckStep, bedTopProfile(0), false, undefined, 0.2);
    const pMain = new THREE.Mesh(pMainGeo, plinthMat);
    pMain.receiveShadow = true;
    group.add(pMain);
    geometries.push(pMainGeo);

    const pAltGeo = buildExtrudedRibbon(
      spline,
      s0,
      s1,
      deckStep,
      bedTopProfile(0),
      false,
      (s) => -spline.getTrackCentreAt(s),
      0.2
    );
    const pAlt = new THREE.Mesh(pAltGeo, plinthMat);
    pAlt.receiveShadow = true;
    group.add(pAlt);
    geometries.push(pAltGeo);

    // Standard-gauge rails (rusted web + gleaming steel head!)
    for (const rOff of [-trackHalfGauge, trackHalfGauge]) {
      const wGeo = buildExtrudedRibbon(spline, s0, s1, deckStep, railWebProfile(rOff), true);
      group.add(new THREE.Mesh(wGeo, railWebMat));
      geometries.push(wGeo);

      const hGeo = buildExtrudedRibbon(spline, s0, s1, deckStep, railHeadProfile(rOff), false);
      group.add(new THREE.Mesh(hGeo, railTopMat));
      geometries.push(hGeo);

      const wAltGeo = buildExtrudedRibbon(
        spline,
        s0,
        s1,
        deckStep,
        railWebProfile(rOff),
        true,
        (s) => -spline.getTrackCentreAt(s)
      );
      group.add(new THREE.Mesh(wAltGeo, railWebMat));
      geometries.push(wAltGeo);

      const hAltGeo = buildExtrudedRibbon(
        spline,
        s0,
        s1,
        deckStep,
        railHeadProfile(rOff),
        false,
        (s) => -spline.getTrackCentreAt(s)
      );
      group.add(new THREE.Mesh(hAltGeo, railTopMat));
      geometries.push(hAltGeo);
    }

    // 750V DC Third Rail (authentic light-grey/beige composite protective shroud — NO overhead wires)
    const trMainGeo = buildExtrudedRibbon(spline, s0, s1, deckStep, thirdRailProfile(1.08), true);
    group.add(new THREE.Mesh(trMainGeo, thirdRailMat));
    geometries.push(trMainGeo);

    const trAltGeo = buildExtrudedRibbon(
      spline,
      s0,
      s1,
      deckStep,
      thirdRailProfile(-1.08),
      true,
      (s) => -spline.getTrackCentreAt(s)
    );
    group.add(new THREE.Mesh(trAltGeo, thirdRailMat));
    geometries.push(trAltGeo);

    // Sleek galvanized metal safety handrail crowning both outer concrete U-girder parapets
    const railRTop = buildExtrudedRibbon(
      spline,
      s0,
      s1,
      deckStep,
      [
        [4.36, 1.56],
        [4.44, 1.56],
        [4.44, 1.5],
        [4.36, 1.5],
      ],
      true,
      deckCentreOffset
    );
    const railLTop = buildExtrudedRibbon(
      spline,
      s0,
      s1,
      deckStep,
      [
        [-4.44, 1.5],
        [-4.36, 1.5],
        [-4.36, 1.56],
        [-4.44, 1.56],
      ],
      true,
      deckCentreOffset
    );
    group.add(new THREE.Mesh(railRTop, handrailMat), new THREE.Mesh(railLTop, handrailMat));
    geometries.push(railRTop, railLTop);
  }

  // Instanced 28m concrete piers + parapet night reflectors + subtle yellow third-rail insulator brackets
  const pierSpacing = 28;
  const pierPositions: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  for (let s = 14; s < totalLen - 14; s += pierSpacing) {
    const pose = spline.sampleAt(s);
    const shift = deckCentreOffset(s);
    pierPositions.push({
      x: pose.x + pose.rx * shift,
      y: pose.y - 1.65,
      z: pose.z + pose.rz * shift,
      yaw: pose.yaw,
    });
  }

  const pierCount = pierPositions.length;
  const colGeo = new THREE.CylinderGeometry(1.05, 1.18, 1, 12);
  colGeo.translate(0, 0.5, 0);
  const pierCapGeo = new THREE.BoxGeometry(6.8, 1.25, 2.2);
  const baseGeo = new THREE.BoxGeometry(3.8, 0.7, 3.8);
  const bollardGeo = new THREE.BoxGeometry(0.14, 0.08, 0.36);

  const colInst = new THREE.InstancedMesh(colGeo, concreteMat, pierCount);
  const capInst = new THREE.InstancedMesh(pierCapGeo, concreteMat, pierCount);
  const baseInst = new THREE.InstancedMesh(baseGeo, concreteMat, pierCount);
  const reflectorInst = new THREE.InstancedMesh(bollardGeo, nightLampMat, pierCount * 2);
  const railPostGeo = new THREE.BoxGeometry(0.06, 0.48, 0.06);
  const railPostInst = new THREE.InstancedMesh(railPostGeo, handrailMat, pierCount * 8);
  const bracketGeo = new THREE.BoxGeometry(0.28, 0.09, 0.08);
  const bracketInst = new THREE.InstancedMesh(bracketGeo, thirdRailBracketMat, pierCount * 8);
  geometries.push(railPostGeo, bracketGeo);

  colInst.receiveShadow = true;
  capInst.receiveShadow = true;
  baseInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let postIdx = 0;
  let brIdx = 0;
  for (let i = 0; i < pierCount; i++) {
    const p = pierPositions[i];
    const colH = Math.max(4, p.y - 1.1);
    dummy.position.set(p.x, 0, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(1, colH, 1);
    dummy.updateMatrix();
    colInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x, p.y - 0.55, p.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    capInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x, 0.35, p.z);
    dummy.updateMatrix();
    baseInst.setMatrixAt(i, dummy.matrix);

    const s = 14 + i * pierSpacing;
    const pose = spline.sampleAt(s);
    const shift = deckCentreOffset(s);
    dummy.position.set(pose.x + pose.rx * (shift + 4.35), pose.y + 1.16, pose.z + pose.rz * (shift + 4.35));
    dummy.rotation.set(0, pose.yaw, 0);
    dummy.updateMatrix();
    reflectorInst.setMatrixAt(i * 2, dummy.matrix);

    dummy.position.set(pose.x + pose.rx * (shift - 4.35), pose.y + 1.16, pose.z + pose.rz * (shift - 4.35));
    dummy.updateMatrix();
    reflectorInst.setMatrixAt(i * 2 + 1, dummy.matrix);

    // Sub-spaced handrail vertical stanchions & dark steel 750V gooseneck brackets every ~7m
    for (let k = 0; k < 4; k++) {
      const sk = Math.min(totalLen - 10, s + k * 7);
      const pk = spline.sampleAt(sk);
      const sh = deckCentreOffset(sk);
      dummy.rotation.set(0, pk.yaw, 0);
      dummy.position.set(pk.x + pk.rx * (sh + 4.4), pk.y + 1.32, pk.z + pk.rz * (sh + 4.4));
      dummy.updateMatrix();
      railPostInst.setMatrixAt(postIdx++, dummy.matrix);
      dummy.position.set(pk.x + pk.rx * (sh - 4.4), pk.y + 1.32, pk.z + pk.rz * (sh - 4.4));
      dummy.updateMatrix();
      railPostInst.setMatrixAt(postIdx++, dummy.matrix);

      dummy.position.set(pk.x + pk.rx * 0.98, pk.y + 0.08, pk.z + pk.rz * 0.98);
      dummy.updateMatrix();
      bracketInst.setMatrixAt(brIdx++, dummy.matrix);
      const opp = -spline.getTrackCentreAt(sk);
      dummy.position.set(pk.x + pk.rx * (opp - 0.98), pk.y + 0.08, pk.z + pk.rz * (opp - 0.98));
      dummy.updateMatrix();
      bracketInst.setMatrixAt(brIdx++, dummy.matrix);
    }
  }
  colInst.instanceMatrix.needsUpdate = true;
  capInst.instanceMatrix.needsUpdate = true;
  baseInst.instanceMatrix.needsUpdate = true;
  reflectorInst.instanceMatrix.needsUpdate = true;
  railPostInst.instanceMatrix.needsUpdate = true;
  bracketInst.instanceMatrix.needsUpdate = true;
  group.add(colInst, capInst, baseInst, reflectorInst, railPostInst, bracketInst);
  geometries.push(colGeo, pierCapGeo, baseGeo, bollardGeo);

  // Authentic Kochi Metro CBTC Starter Signal mast (black hood, glowing white 'M' box,
  // deep aspect visors, white signal ID plaque, plus trackside white relay cabinets!)
  const signals: SignalPost[] = [];
  const sigPoleGeo = new THREE.CylinderGeometry(0.06, 0.075, 4.1, 8);
  const sigHeadGeo = new THREE.BoxGeometry(0.46, 1.18, 0.3);
  const sigMBoxGeo = new THREE.BoxGeometry(0.46, 0.42, 0.28);
  const sigVisorGeo = new THREE.CylinderGeometry(0.155, 0.155, 0.22, 14, 1, true);
  sigVisorGeo.rotateX(Math.PI / 2);
  const sigLensGeo = new THREE.CircleGeometry(0.135, 14);
  const sigPlaqueGeo = new THREE.PlaneGeometry(0.42, 0.28);
  const sigCabGeo = new THREE.BoxGeometry(0.72, 1.25, 0.56);
  const sigBodyMat = new THREE.MeshStandardMaterial({ color: 0x11161c, roughness: 0.5, metalness: 0.52 });
  const sigOffMat = new THREE.MeshBasicMaterial({ color: 0x181c22 });
  const mCanvas = document.createElement('canvas');
  mCanvas.width = 64;
  mCanvas.height = 64;
  const mCtx = mCanvas.getContext('2d')!;
  mCtx.fillStyle = '#090d12';
  mCtx.fillRect(0, 0, 64, 64);
  mCtx.fillStyle = '#f8fafc';
  mCtx.font = '900 44px Inter, sans-serif';
  mCtx.textAlign = 'center';
  mCtx.textBaseline = 'middle';
  mCtx.fillText('M', 32, 34);
  const mTex = new THREE.CanvasTexture(mCanvas);
  mTex.colorSpace = THREE.SRGBColorSpace;
  const mMat = new THREE.MeshBasicMaterial({ map: mTex });
  geometries.push(sigPoleGeo, sigHeadGeo, sigMBoxGeo, sigVisorGeo, sigLensGeo, sigPlaqueGeo, sigCabGeo);
  materials.push(sigBodyMat, sigOffMat, mMat);

  stations.forEach((st, stIdx) => {
    if (st.isTerminal) return;
    const sigS = Math.min(totalLen - 30, st.s + 18);
    const sp = spline.sampleAt(sigS);
    const sg = new THREE.Group();
    const sigShift = deckCentreOffset(sigS);
    sg.position.set(sp.x + sp.rx * sigShift, sp.y, sp.z + sp.rz * sigShift);
    sg.rotation.y = sp.yaw + Math.PI;

    const pole = new THREE.Mesh(sigPoleGeo, handrailMat);
    pole.position.y = 2.05;
    const head = new THREE.Mesh(sigHeadGeo, sigBodyMat);
    head.position.y = 3.25;
    const mBox = new THREE.Mesh(sigMBoxGeo, [sigBodyMat, sigBodyMat, sigBodyMat, sigBodyMat, mMat, sigBodyMat]);
    mBox.position.y = 4.08;

    const greenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const redMat = new THREE.MeshBasicMaterial({ color: 0x450a0a });
    materials.push(greenMat, redMat);

    const greenMesh = new THREE.Mesh(sigLensGeo, greenMat);
    greenMesh.position.set(0, 3.6, 0.16);
    const midOff = new THREE.Mesh(sigLensGeo, sigOffMat);
    midOff.position.set(0, 3.25, 0.16);
    const redMesh = new THREE.Mesh(sigLensGeo, redMat);
    redMesh.position.set(0, 2.9, 0.16);
    for (const vy of [3.6, 3.25, 2.9]) {
      const visor = new THREE.Mesh(sigVisorGeo, sigBodyMat);
      visor.position.set(0, vy, 0.25);
      sg.add(visor);
    }

    // Crisp white signal ID plaque below housing (e.g. A101 / M3)
    const idC = document.createElement('canvas');
    idC.width = 96;
    idC.height = 64;
    const ictx = idC.getContext('2d')!;
    ictx.fillStyle = '#f1f5f9';
    ictx.fillRect(0, 0, 96, 64);
    ictx.fillStyle = '#0f172a';
    ictx.font = '800 22px Inter, sans-serif';
    ictx.textAlign = 'center';
    ictx.fillText(`S${101 + stIdx}`, 48, 28);
    ictx.font = '700 18px Inter, sans-serif';
    ictx.fillText(`M${(stIdx % 4) + 1}`, 48, 52);
    const idTex = new THREE.CanvasTexture(idC);
    idTex.colorSpace = THREE.SRGBColorSpace;
    const idMat = new THREE.MeshBasicMaterial({ map: idTex });
    materials.push(idMat);
    const plaque = new THREE.Mesh(sigPlaqueGeo, idMat);
    plaque.position.set(0, 2.48, 0.11);

    sg.add(pole, head, mBox, greenMesh, midOff, redMesh, plaque);
    group.add(sg);
    signals.push({ s: sigS, greenMesh, redMesh });

    // White trackside CBTC axle-counter relay cabinet along central inter-track walkway
    const cabS = Math.min(totalLen - 18, st.s + 28);
    const cp = spline.sampleAt(cabS);
    const cShift = deckCentreOffset(cabS);
    const cabMesh = new THREE.Mesh(sigCabGeo, cabinetMat);
    cabMesh.position.set(cp.x + cp.rx * cShift, cp.y + 0.85, cp.z + cp.rz * cShift);
    cabMesh.rotation.y = cp.yaw;
    group.add(cabMesh);
  });

  // Trackside Curve Speed Limit Boards wherever speed limit drops below previous sample
  const signTexCache = new Map<number, THREE.CanvasTexture>();
  const signPoleGeo = new THREE.CylinderGeometry(0.055, 0.055, 2.5, 6);
  const signDiscGeo = new THREE.CircleGeometry(0.54, 20);
  geometries.push(signPoleGeo, signDiscGeo);
  const signPoleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6, metalness: 0.6 });
  materials.push(signPoleMat);

  let prevLimit = 80;
  let lastSignS = -100;
  for (let i = 0; i < spline.samples.length; i++) {
    const sp = spline.samples[i];
    if (sp.limitKmh < prevLimit && sp.limitKmh < 80 && sp.s - lastSignS > 60) {
      let tex = signTexCache.get(sp.limitKmh);
      if (!tex) {
        tex = makeSpeedSignTexture(sp.limitKmh);
        signTexCache.set(sp.limitKmh, tex);
      }
      const signMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
      materials.push(signMat);
      const pose = spline.sampleAt(sp.s);
      const sg = new THREE.Group();
      sg.position.set(pose.x + pose.rx * 2.2, pose.y + 0.9, pose.z + pose.rz * 2.2);
      sg.rotation.y = pose.yaw + Math.PI;
      const pole = new THREE.Mesh(signPoleGeo, signPoleMat);
      pole.position.y = 0.85;
      const disc = new THREE.Mesh(signDiscGeo, signMat);
      disc.position.y = 2.05;
      sg.add(pole, disc);
      group.add(sg);
      lastSignS = sp.s;
    }
    prevLimit = sp.limitKmh;
  }

  // Buffer stops at north and south dead ends
  const bufMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45, metalness: 0.25 });
  const bufGeo = new THREE.BoxGeometry(2.2, 1.35, 0.7);
  geometries.push(bufGeo);
  materials.push(bufMat);
  for (const bs of [4, totalLen - 0.5]) {
    const bp = spline.sampleAt(bs);
    const bm = new THREE.Mesh(bufGeo, bufMat);
    bm.position.set(bp.x, bp.y + 0.65, bp.z);
    bm.rotation.y = bp.yaw;
    group.add(bm);
  }

  function setWeather(mode: WeatherMode): void {
    if (mode === 'night') {
      nightLampMat.emissiveIntensity = 2.8;
      concreteMat.color.setHex(0xb8c0c4);
      concreteMat.roughness = 0.95;
      capMat.color.setHex(0xcbd5e1);
    } else if (mode === 'monsoon') {
      nightLampMat.emissiveIntensity = 1.6;
      concreteMat.color.setHex(0x9ea8ad);
      concreteMat.roughness = 0.48;
      capMat.color.setHex(0xb2bdc2);
    } else {
      nightLampMat.emissiveIntensity = 0.2;
      concreteMat.color.setHex(0xe6e8e6);
      concreteMat.roughness = 1.0;
      capMat.color.setHex(0xebeef0);
    }
  }

  function updateSignals(
    trainS: number,
    targetStationIdx: number,
    stations: StationData[],
    holdRedSignal: boolean,
    scoredIndices: Set<number>
  ): void {
    const targetSt = stations[targetStationIdx];
    for (const sig of signals) {
      // Every station where the train still needs to stop holds its starter signal STRICTLY RED
      // on approach, during stop, while doors are open, and during the 1.4s post-close clearance delay!
      const isTargetStationSignal =
        !!targetSt && !scoredIndices.has(targetSt.index) && Math.abs(sig.s - (targetSt.s + 18)) < 4;
      const isHoldAfterClose = holdRedSignal && sig.s > trainS - 8 && sig.s - trainS < 60;
      const showRed = isTargetStationSignal || isHoldAfterClose;
      (sig.greenMesh.material as THREE.MeshBasicMaterial).color.setHex(showRed ? 0x064e3b : 0x22c55e);
      (sig.redMesh.material as THREE.MeshBasicMaterial).color.setHex(showRed ? 0xff3b30 : 0x450a0a);
    }
  }

  function dispose(): void {
    geometries.forEach((g) => g.dispose());
    concretePbr.dispose();
    trackBedTex.dispose();
    signTexCache.forEach((t) => t.dispose());
    materials.forEach((m) => m.dispose());
  }

  return { group, setWeather, updateSignals, dispose };
}

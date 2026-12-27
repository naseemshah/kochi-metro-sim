// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import { GeoBatch } from './geoKit';

export type VehicleKind = 'hatchback' | 'sedan' | 'suv' | 'auto' | 'bus';

export interface VehicleRig {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  wheelRadius: number;
  headlightBeam: THREE.Mesh;
}

interface SharedVehicleAssets {
  bodyMats: THREE.MeshPhysicalMaterial[];
  autoYellowMat: THREE.MeshPhysicalMaterial;
  autoGreenMat: THREE.MeshStandardMaterial;
  autoCanopyMat: THREE.MeshStandardMaterial;
  busRedMat: THREE.MeshPhysicalMaterial;
  busCreamMat: THREE.MeshStandardMaterial;
  busTealMat: THREE.MeshPhysicalMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  trimDarkMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshBasicMaterial;
  tailMat: THREE.MeshBasicMaterial;
  shadowMat: THREE.MeshBasicMaterial;
  beamMat: THREE.MeshBasicMaterial;
  wheelGeo: THREE.CylinderGeometry;
  rimGeo: THREE.CylinderGeometry;
  shadowGeo: THREE.PlaneGeometry;
  beamGeo: THREE.PlaneGeometry;
  dispose: () => void;
}

let cachedAssets: SharedVehicleAssets | null = null;

function getVehicleAssets(): SharedVehicleAssets {
  if (cachedAssets) return cachedAssets;

  const paintPalette = [0xf8fafc, 0xcbd5e1, 0x1e293b, 0x0284c7, 0xdc2626, 0x0d9488, 0xf59e0b, 0x475569];
  const bodyMats = paintPalette.map(
    (c) =>
      new THREE.MeshPhysicalMaterial({
        color: c,
        roughness: 0.28,
        metalness: 0.42,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
      })
  );

  const autoYellowMat = new THREE.MeshPhysicalMaterial({
    color: 0xfacc15,
    roughness: 0.34,
    metalness: 0.22,
    clearcoat: 0.6,
  });
  const autoGreenMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.42, metalness: 0.18 });
  const autoCanopyMat = new THREE.MeshStandardMaterial({ color: 0x171c22, roughness: 0.88, metalness: 0.05 });

  const busRedMat = new THREE.MeshPhysicalMaterial({
    color: 0xb91c1c,
    roughness: 0.32,
    metalness: 0.25,
    clearcoat: 0.65,
  });
  const busCreamMat = new THREE.MeshStandardMaterial({ color: 0xf5efe6, roughness: 0.45, metalness: 0.1 });
  const busTealMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e7490,
    roughness: 0.3,
    metalness: 0.28,
    clearcoat: 0.65,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c1c28,
    roughness: 0.06,
    metalness: 0.25,
    reflectivity: 1.0,
    clearcoat: 1.0,
  });
  const trimDarkMat = new THREE.MeshStandardMaterial({ color: 0x181e24, roughness: 0.78, metalness: 0.2 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbe4ea, roughness: 0.16, metalness: 0.92 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.92, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.86 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  // Soft elliptical radial contact shadow grounding every vehicle cleanly onto asphalt
  const sc = document.createElement('canvas');
  sc.width = sc.height = 128;
  const sctx = sc.getContext('2d')!;
  const sg = sctx.createRadialGradient(64, 64, 14, 64, 64, 60);
  sg.addColorStop(0, 'rgba(0,0,0,0.65)');
  sg.addColorStop(0.65, 'rgba(0,0,0,0.32)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 128);
  const shadowTex = new THREE.CanvasTexture(sc);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });

  // Soft additive headlight cone glow projected on asphalt at Night & Monsoon
  const bc = document.createElement('canvas');
  bc.width = 64;
  bc.height = 128;
  const bctx = bc.getContext('2d')!;
  const bg = bctx.createLinearGradient(32, 128, 32, 0);
  bg.addColorStop(0, 'rgba(255, 244, 198, 0.55)');
  bg.addColorStop(0.45, 'rgba(255, 240, 190, 0.18)');
  bg.addColorStop(1, 'rgba(255, 240, 190, 0)');
  bctx.fillStyle = bg;
  bctx.beginPath();
  bctx.moveTo(18, 128);
  bctx.lineTo(46, 128);
  bctx.lineTo(64, 0);
  bctx.lineTo(0, 0);
  bctx.closePath();
  bctx.fill();
  const beamTex = new THREE.CanvasTexture(bc);
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.58, 0.58, 1.06, 8);
  rimGeo.rotateZ(Math.PI / 2);
  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  shadowGeo.rotateX(-Math.PI / 2);
  const beamGeo = new THREE.PlaneGeometry(3.2, 8.5);
  beamGeo.rotateX(-Math.PI / 2);

  cachedAssets = {
    bodyMats,
    autoYellowMat,
    autoGreenMat,
    autoCanopyMat,
    busRedMat,
    busCreamMat,
    busTealMat,
    glassMat,
    trimDarkMat,
    chromeMat,
    tireMat,
    rimMat,
    headMat,
    tailMat,
    shadowMat,
    beamMat,
    wheelGeo,
    rimGeo,
    shadowGeo,
    beamGeo,
    dispose: () => {
      bodyMats.forEach((m) => m.dispose());
      autoYellowMat.dispose();
      autoGreenMat.dispose();
      autoCanopyMat.dispose();
      busRedMat.dispose();
      busCreamMat.dispose();
      busTealMat.dispose();
      glassMat.dispose();
      trimDarkMat.dispose();
      chromeMat.dispose();
      tireMat.dispose();
      rimMat.dispose();
      headMat.dispose();
      tailMat.dispose();
      shadowTex.dispose();
      shadowMat.dispose();
      beamTex.dispose();
      beamMat.dispose();
      wheelGeo.dispose();
      rimGeo.dispose();
      shadowGeo.dispose();
      beamGeo.dispose();
      cachedAssets = null;
    },
  };
  return cachedAssets;
}

/** Updates night/monsoon road headlight pools across ALL vehicles in O(1)! */
export function setTrafficHeadlightIntensity(opacity: number): void {
  if (!cachedAssets) return;
  cachedAssets.beamMat.opacity = opacity;
}

export function disposeSharedVehicleAssets(): void {
  cachedAssets?.dispose();
}

function addWheel(
  g: THREE.Group,
  assets: SharedVehicleAssets,
  x: number,
  y: number,
  z: number,
  radius: number,
  width: number
): THREE.Mesh {
  const tire = new THREE.Mesh(assets.wheelGeo, assets.tireMat);
  tire.position.set(x, y, z);
  tire.scale.set(width, radius, radius);
  const rim = new THREE.Mesh(assets.rimGeo, assets.rimMat);
  tire.add(rim);
  g.add(tire);
  return tire;
}

/** Builds sculpted extruded car side profile cleanly along +Z forward direction! */
function makeCarChassis(profilePts: Array<[number, number]>, width: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(profilePts[0][0], profilePts[0][1]);
  for (let i = 1; i < profilePts.length; i++) {
    shape.lineTo(profilePts[i][0], profilePts[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.07,
    bevelSegments: 2,
  });
  // Center along X and orient so shape X maps to local +Z (forward)
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

const paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.18 });
const lampsMat = new THREE.MeshBasicMaterial({ vertexColors: true });

/**
 * A vehicle drawn as one painted mesh plus its lamps, shadow and headlight pool: four draw calls
 * instead of about twenty-five. The wheels are part of the body, as nobody sees them turn from here.
 */
export function createProceduralVehicle(kind: VehicleKind, colorIndex: number): VehicleRig {
  const parts = assembleVehicle(kind, colorIndex);
  const shared = getVehicleAssets();
  parts.group.updateMatrixWorld(true);
  const paint = new GeoBatch();
  const keep: THREE.Mesh[] = [];
  parts.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.material === shared.shadowMat || mesh.material === shared.beamMat) {
      keep.push(mesh);
      return;
    }
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const lamp = mat.type === 'MeshBasicMaterial';
    paint.add(lamp ? 'lamps' : 'paint', mesh.geometry, mesh.matrixWorld, mat.color.getHex());
    if (![shared.wheelGeo, shared.rimGeo].includes(mesh.geometry as THREE.CylinderGeometry)) mesh.geometry.dispose();
  });
  const group = paint.build({ paint: paintMat, lamps: lampsMat }, ['lamps', 'paint']);
  group.matrixAutoUpdate = true;
  group.add(...keep);
  return { group, wheels: [], wheelRadius: parts.wheelRadius, headlightBeam: parts.headlightBeam };
}

/** Vehicles that never move, merged into one painted mesh and one of soft shadows, with lamps off. */
export function buildParkedVehicles(
  list: ReadonlyArray<{ kind: VehicleKind; colour: number; m: THREE.Matrix4 }>
): { group: THREE.Group; dispose: () => void } {
  const shared = getVehicleAssets();
  const batch = new GeoBatch();
  const kinds = new Map<string, Map<string, THREE.BufferGeometry>>();
  for (const v of list) {
    const id = `${v.kind}:${v.colour}`;
    let model = kinds.get(id);
    if (!model) {
      const parts = assembleVehicle(v.kind, v.colour);
      parts.group.updateMatrixWorld(true);
      const one = new GeoBatch();
      parts.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || mesh.material === shared.beamMat) return;
        const shadow = mesh.material === shared.shadowMat;
        const hex = (mesh.material as THREE.MeshStandardMaterial).color.getHex();
        one.add(shadow ? 'shadow' : 'paint', mesh.geometry, mesh.matrixWorld, shadow ? 0xffffff : hex);
        const own = ![shared.wheelGeo, shared.rimGeo, shared.shadowGeo].includes(mesh.geometry as THREE.CylinderGeometry & THREE.PlaneGeometry);
        if (own) mesh.geometry.dispose();
      });
      model = one.geometries(true);
      kinds.set(id, model);
    }
    for (const [key, g] of model) batch.add(key, g, v.m);
  }
  const group = batch.build({ paint: paintMat, shadow: shared.shadowMat }, ['paint', 'shadow']);
  return { group, dispose: () => group.children.forEach((o) => (o as THREE.Mesh).geometry.dispose()) };
}

/**
 * Generates a realistic multi-part procedural vehicle suited for Kochi roads:
 * Hatchback, Sedan, SUV, iconic Kerala Auto-Rickshaw (3-wheeler), or KSRTC/Low-Floor City Bus!
 */
function assembleVehicle(kind: VehicleKind, colorIndex: number): VehicleRig {
  const assets = getVehicleAssets();
  const g = new THREE.Group();
  const wheels: THREE.Mesh[] = [];
  let wheelRadius = 0.31;

  const paintMat = assets.bodyMats[colorIndex % assets.bodyMats.length];

  if (kind === 'hatchback' || kind === 'sedan' || kind === 'suv') {
    const isSuv = kind === 'suv';
    const isSedan = kind === 'sedan';
    wheelRadius = isSuv ? 0.36 : 0.31;
    const width = isSuv ? 1.76 : 1.66;
    const halfLen = isSedan ? 2.25 : isSuv ? 2.2 : 1.9;

    // Beveled sculpted side silhouette (x = forward +Z offset, y = height above asphalt)
    const profile: Array<[number, number]> = isSedan
      ? [
          [-2.18, 0.34],
          [-2.24, 0.78],
          [-1.55, 0.92],
          [-1.08, 1.38],
          [0.35, 1.4],
          [1.08, 0.9],
          [2.05, 0.8],
          [2.22, 0.44],
          [2.12, 0.3],
        ]
      : isSuv
        ? [
            [-2.12, 0.42],
            [-2.18, 1.02],
            [-1.92, 1.66],
            [0.45, 1.68],
            [1.08, 1.05],
            [2.02, 0.98],
            [2.18, 0.56],
            [2.06, 0.36],
          ]
        : [
            [-1.84, 0.34],
            [-1.92, 0.88],
            [-1.54, 1.42],
            [0.24, 1.44],
            [0.98, 0.88],
            [1.76, 0.78],
            [1.88, 0.44],
            [1.78, 0.3],
          ];

    const body = new THREE.Mesh(makeCarChassis(profile, width - 0.14), paintMat);
    g.add(body);

    // Recessed tinted cabin greenhouse wrap (slightly inset height, slightly wider than chamfer top)
    const ghLen = isSuv ? 2.45 : isSedan ? 1.85 : 1.95;
    const ghH = isSuv ? 0.52 : 0.43;
    const gh = new THREE.Mesh(new THREE.BoxGeometry(width - 0.08, ghH, ghLen), assets.glassMat);
    gh.position.set(0, isSuv ? 1.34 : 1.13, isSuv ? -0.62 : isSedan ? -0.35 : -0.58);
    g.add(gh);

    // Front & rear dark bumpers + chrome grille bar
    const fBumper = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.22, 0.18), assets.trimDarkMat);
    fBumper.position.set(0, isSuv ? 0.46 : 0.39, halfLen - 0.04);
    const rBumper = fBumper.clone();
    rBumper.position.set(0, isSuv ? 0.48 : 0.41, -halfLen + 0.04);
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.16, 0.08), assets.chromeMat);
    grille.position.set(0, isSuv ? 0.72 : 0.62, halfLen - 0.03);
    g.add(fBumper, rBumper, grille);

    // Side wing mirrors
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.12), paintMat);
      m.position.set(sx * (width * 0.54), isSuv ? 1.1 : 0.96, 0.65);
      g.add(m);
    }

    // SUV roof rails
    if (isSuv) {
      for (const sx of [-0.66, 0.66]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 1.9), assets.chromeMat);
        rail.position.set(sx, 1.74, -0.7);
        g.add(rail);
      }
    }

    // Sculpted LED Headlights & Taillights
    for (const lx of [-width * 0.36, width * 0.36]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.13, 0.08), assets.headMat);
      hl.position.set(lx, isSuv ? 0.8 : 0.66, halfLen - 0.01);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), assets.tailMat);
      tl.position.set(lx, isSuv ? 0.9 : 0.72, -halfLen + 0.01);
      g.add(hl, tl);
    }

    // 4 wheels with spinning alloy rims
    const wz = isSedan ? 1.38 : isSuv ? 1.35 : 1.18;
    const wx = width * 0.5;
    for (const [x, z] of [
      [-wx, wz],
      [wx, wz],
      [-wx, -wz],
      [wx, -wz],
    ]) {
      wheels.push(addWheel(g, assets, x, wheelRadius, z, wheelRadius, 0.24));
    }

    const sh = new THREE.Mesh(assets.shadowGeo, assets.shadowMat);
    sh.scale.set(width + 0.75, 1, halfLen * 2.28);
    sh.position.y = 0.04;
    g.add(sh);

    const beam = new THREE.Mesh(assets.beamGeo, assets.beamMat);
    beam.position.set(0, 0.06, halfLen + 4.1);
    g.add(beam);
    return { group: g, wheels, wheelRadius, headlightBeam: beam };
  }

  if (kind === 'auto') {
    // Iconic Kerala 3-wheeler auto-rickshaw (yellow/green or yellow/black livery!)
    wheelRadius = 0.23;
    const lowerMat = colorIndex % 2 === 0 ? assets.autoGreenMat : assets.trimDarkMat;
    // Side outlines in [along, up]. The hood closes the back and runs on over the open doorway to the
    // windscreen, so every part rests on another
    const tub: Array<[number, number]> = [
      [-1.2, 0.36], [-1.24, 0.96], [-0.5, 0.96], [-0.44, 0.42], [0.42, 0.42], [0.58, 0.9], [0.9, 0.9], [1.16, 0.62],
      [1.14, 0.52], [0.78, 0.5], [0.72, 0.36],
    ];
    const hood: Array<[number, number]> = [
      [-1.22, 0.98], [-1.18, 1.46], [-0.98, 1.64], [0.5, 1.64], [0.66, 1.57], [0.64, 1.53], [-0.4, 1.53], [-0.56, 0.98],
    ];
    g.add(new THREE.Mesh(makeCarChassis(tub, 1.1), lowerMat), new THREE.Mesh(makeCarChassis(hood, 1.06), assets.autoYellowMat));
    const part = (w: number, h: number, d: number, y: number, z: number, mat: THREE.Material, rx = 0, x = 0): void => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.x = rx;
      g.add(mesh);
    };
    const rake = -0.38;
    part(1.08, 0.66, 0.03, 1.25, 0.8, assets.glassMat, rake);
    for (const px of [-0.57, 0.57]) {
      part(0.07, 0.76, 0.07, 1.25, 0.8, assets.autoYellowMat, rake, px);
      part(0.06, 0.62, 0.06, 1.25, -0.42, assets.trimDarkMat, 0, px);
    }
    part(1.1, 0.3, 0.42, 0.64, -0.26, assets.trimDarkMat);
    part(0.5, 0.34, 0.32, 0.64, 0.2, assets.trimDarkMat);
    part(1.24, 0.07, 0.05, 0.84, -1.31, assets.autoYellowMat);
    part(0.34, 0.06, 0.5, 0.5, 1.12, assets.autoYellowMat);

    // Classic single centered headlamp + twin rear tail lamps
    const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.1, 10), assets.headMat);
    hl.rotation.x = Math.PI / 2;
    hl.position.set(0, 0.7, 1.2);
    g.add(hl);
    for (const lx of [-0.46, 0.46]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.06), assets.tailMat);
      tl.position.set(lx, 0.62, -1.3);
      g.add(tl);
    }

    // 3 wheels (1 front steering, 2 rear)
    wheels.push(addWheel(g, assets, 0, wheelRadius, 1.06, wheelRadius, 0.15));
    wheels.push(addWheel(g, assets, -0.62, wheelRadius, -0.82, wheelRadius, 0.16));
    wheels.push(addWheel(g, assets, 0.62, wheelRadius, -0.82, wheelRadius, 0.16));

    const sh = new THREE.Mesh(assets.shadowGeo, assets.shadowMat);
    sh.scale.set(1.9, 1, 3.2);
    sh.position.y = 0.04;
    g.add(sh);

    const beam = new THREE.Mesh(assets.beamGeo, assets.beamMat);
    beam.scale.set(0.65, 1, 0.7);
    beam.position.set(0, 0.06, 4.4);
    g.add(beam);
    return { group: g, wheels, wheelRadius, headlightBeam: beam };
  }

  // Kerala KSRTC / Kochi Low-Floor City Bus!
  wheelRadius = 0.48;
  const isKsrtc = colorIndex % 2 === 0;
  const primaryMat = isKsrtc ? assets.busRedMat : assets.busTealMat;
  const lower = new THREE.Mesh(new THREE.BoxGeometry(2.42, 1.12, 9.6), primaryMat);
  lower.position.set(0, 0.98, 0);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.34, 9.62), assets.busCreamMat);
  belt.position.set(0, 1.56, 0);
  const glassBand = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.92, 9.4), assets.glassMat);
  glassBand.position.set(0, 2.18, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.34, 9.54), assets.busCreamMat);
  roof.position.set(0, 2.78, 0);
  const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.28, 3.2), assets.busCreamMat);
  acPod.position.set(0, 3.06, 0.6);
  const destLed = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.2, 0.08), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
  destLed.position.set(0, 2.55, 4.78);
  g.add(lower, belt, glassBand, roof, acPod, destLed);

  for (const lx of [-0.88, 0.88]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.08), assets.headMat);
    hl.position.set(lx, 0.78, 4.82);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.08), assets.tailMat);
    tl.position.set(lx, 0.85, -4.82);
    g.add(hl, tl);
  }

  for (const [x, z] of [
    [-1.18, 2.9],
    [1.18, 2.9],
    [-1.18, -2.5],
    [1.18, -2.5],
  ]) {
    wheels.push(addWheel(g, assets, x, wheelRadius, z, wheelRadius, 0.32));
  }

  const sh = new THREE.Mesh(assets.shadowGeo, assets.shadowMat);
  sh.scale.set(3.15, 1, 10.6);
  sh.position.y = 0.04;
  g.add(sh);

  const beam = new THREE.Mesh(assets.beamGeo, assets.beamMat);
  beam.scale.set(1.25, 1, 1.3);
  beam.position.set(0, 0.06, 10.0);
  g.add(beam);
  return { group: g, wheels, wheelRadius, headlightBeam: beam };
}

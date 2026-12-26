// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 siddharth2798 and Kochi Metro Blue Line Simulator contributors
// Procedural 3D architectural landmarks along the Kochi Metro Blue Line (Aluva ↔ Thrippunithura).
// Real-world landmark names are used strictly as nominative geographic references in this
// unofficial fan prototype; no third-party trademark logo assets or copyrighted murals are copied.

import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { TrackSpline } from '../sim/spline';

export interface LandmarkSystem {
  group: THREE.Group;
  exclusionZones: Array<{ x: number; z: number; r: number }>;
  setWeather: (mode: WeatherMode) => void;
  update: (elapsedSec: number) => void;
  dispose: () => void;
}

interface SignOpts {
  bg: string;
  fg: string;
  accent?: string;
  title: string;
  subtitle?: string;
  w?: number;
  h?: number;
  border?: string;
  fontSize?: number;
  subSize?: number;
  bold?: boolean;
}

/** Crisp architectural fascia / rooftop signboard texture (original procedural typography). */
function makeSignTex(opts: SignOpts, textures: THREE.Texture[]): THREE.CanvasTexture {
  const w = opts.w ?? 1024;
  const h = opts.h ?? 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = opts.bg;
  ctx.fillRect(0, 0, w, h);

  if (opts.accent) {
    ctx.fillStyle = opts.accent;
    ctx.fillRect(0, 0, w, Math.round(h * 0.1));
    ctx.fillRect(0, Math.round(h * 0.9), w, Math.round(h * 0.1));
  }
  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = Math.max(4, Math.round(h * 0.04));
    ctx.strokeRect(4, 4, w - 8, h - 8);
  }

  ctx.fillStyle = opts.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const weight = opts.bold === false ? '700' : '900';
  if (opts.subtitle) {
    ctx.font = `${weight} ${opts.fontSize ?? Math.round(h * 0.36)}px Inter, "Noto Sans Malayalam", sans-serif`;
    ctx.fillText(opts.title, w / 2, h * 0.4);
    ctx.font = `700 ${opts.subSize ?? Math.round(h * 0.2)}px Inter, "Noto Sans Malayalam", sans-serif`;
    ctx.globalAlpha = 0.92;
    ctx.fillText(opts.subtitle, w / 2, h * 0.72);
    ctx.globalAlpha = 1;
  } else {
    ctx.font = `${weight} ${opts.fontSize ?? Math.round(h * 0.46)}px Inter, "Noto Sans Malayalam", sans-serif`;
    ctx.fillText(opts.title, w / 2, h / 2 + 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textures.push(tex);
  return tex;
}

/** Procedural curtain-wall glass facade texture with subtle mullions & lit interior floors. */
function makeCurtainWallTex(
  baseHex: string,
  mullionHex: string,
  litHex: string,
  cols: number,
  rows: number,
  seedInit: number,
  textures: THREE.Texture[],
  emissive = false
): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = emissive ? '#000000' : baseHex;
  ctx.fillRect(0, 0, w, h);

  let s = seedInit >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const litRoll = rand();
      if (emissive) {
        if (litRoll > 0.62) {
          ctx.fillStyle = litHex;
          ctx.globalAlpha = 0.55 + rand() * 0.45;
          ctx.fillRect(col * cw + 3, r * rh + 4, cw - 6, rh - 8);
        }
      } else {
        ctx.fillStyle = litRoll > 0.72 ? litHex : baseHex;
        ctx.globalAlpha = litRoll > 0.72 ? 0.28 : 0.9;
        ctx.fillRect(col * cw + 2, r * rh + 3, cw - 4, rh - 6);
        // Subtle vertical sky sheen
        const grad = ctx.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
        grad.addColorStop(0, 'rgba(255,255,255,0.16)');
        grad.addColorStop(1, 'rgba(0,0,0,0.18)');
        ctx.fillStyle = grad;
        ctx.globalAlpha = 1;
        ctx.fillRect(col * cw + 2, r * rh + 3, cw - 4, rh - 6);
      }
    }
  }
  ctx.globalAlpha = 1;
  if (!emissive) {
    ctx.strokeStyle = mullionHex;
    ctx.lineWidth = 3;
    for (let r = 0; r <= rows; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * rh);
      ctx.lineTo(w, r * rh);
      ctx.stroke();
    }
    for (let col = 0; col <= cols; col++) {
      ctx.beginPath();
      ctx.moveTo(col * cw, 0);
      ctx.lineTo(col * cw, h);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textures.push(tex);
  return tex;
}

/** Circular rooftop helipad marking texture. */
function makeHelipadTex(textures: THREE.Texture[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#36414a';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 96, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 118px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 128, 134);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  textures.push(tex);
  return tex;
}

/** Maharaja's College football & athletics ground turf texture. */
function makePitchTex(textures: THREE.Texture[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2f6d34';
  ctx.fillRect(0, 0, 512, 512);
  // Mowed stripes
  for (let i = 0; i < 16; i++) {
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(i * 32, 0, 32, 512);
    }
  }
  // Red mud athletics running track oval around edge
  ctx.strokeStyle = '#a85a38';
  ctx.lineWidth = 34;
  ctx.strokeRect(24, 24, 464, 464);
  // White football pitch markings
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 5;
  ctx.strokeRect(64, 72, 384, 368);
  ctx.beginPath();
  ctx.moveTo(64, 256);
  ctx.lineTo(448, 256);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 256, 48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(176, 72, 160, 62);
  ctx.strokeRect(176, 378, 160, 62);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  textures.push(tex);
  return tex;
}

/** Red-brick colonial facade texture (Maharaja's College / GCDA / heritage Kerala blocks). */
function makeBrickTex(textures: THREE.Texture[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9a4332';
  ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 16; r++) {
    const off = (r % 2) * 16;
    for (let col = -1; col < 9; col++) {
      ctx.fillStyle = (r + col) % 3 === 0 ? '#a94e3b' : '#8d3a2a';
      ctx.fillRect(col * 32 + off + 1, r * 16 + 1, 30, 14);
    }
  }
  // White arched colonial window bays
  ctx.fillStyle = '#f2ede4';
  for (const wx of [44, 128, 212]) {
    for (const wy of [56, 172]) {
      ctx.fillRect(wx - 18, wy - 20, 36, 56);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(wx - 12, wy - 14, 24, 44);
      ctx.fillStyle = '#f2ede4';
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  textures.push(tex);
  return tex;
}

/**
 * Helper: attaches a landmark Group aligned to the track spline at `s`.
 * `rightOffsetM > 0` = WEST / RIGHT side (southbound); `rightOffsetM < 0` = EAST / LEFT side (southbound).
 * Inside the returned group: local `+Z` = track forward (south), local `+X` = EAST (`-rx`), local `-X` = WEST (`+rx`).
 */
function placeAlongSpline(
  spline: TrackSpline,
  s: number,
  rightOffsetM: number,
  y = 0,
  extraYaw = 0
): { g: THREE.Group; x: number; z: number; poseY: number } {
  const pose = spline.sampleAt(s);
  const g = new THREE.Group();
  const x = pose.x + pose.rx * rightOffsetM;
  const z = pose.z + pose.rz * rightOffsetM;
  g.position.set(x, y, z);
  g.rotation.y = pose.yaw + extraYaw;
  return { g, x, z, poseY: pose.y };
}

/** Precomputes exclusion circles before chunked OSM scenery builds so generic boxes don't overlap hero landmarks. */
export function getLandmarkExclusionZones(spline: TrackSpline): Array<{ x: number; z: number; r: number }> {
  const pts: Array<[number, number, number]> = [
    [4420, -78, 92], // Muttom Depot yard
    [7120, -52, 48], // HMT east
    [7180, 48, 48], // Kalamassery industrial west
    [8200, -48, 46], // CUSAT east
    [10815, 92, 92], // LuLu Mall + Marriott
    [12160, 48, 46], // Changampuzha Park
    [14270, -108, 92], // JLN Stadium Kaloor
    [16100, 56, 48], // Lisie Hospital
    [16705, 42, 34], // Seematti Flagship bend
    [17560, -56, 44], // Centre Square Mall
    [17560, 48, 36], // Chennai Silks
    [18125, 86, 86], // Maharaja's College Ground + heritage blocks
    [20440, 72, 62], // GCDA + Rajiv Gandhi Indoor Stadium
    [22580, -82, 74], // Vyttila Mobility Hub + Water Metro
    [27335, -66, 36], // Choice Paradise tower
    [27850, 48, 42], // Tripunithura Railway Station
  ];
  return pts.map(([s, off, r]) => {
    const p = spline.sampleAt(s);
    return { x: p.x + p.rx * off, z: p.z + p.rz * off, r };
  });
}

/**
 * Builds all 22 real-world Kochi Metro Blue Line corridor landmarks from
 * `kochi_metro_scenery_landmarks.pdf`, aligned accurately to the track spline.
 */
export function buildCorridorLandmarks(spline: TrackSpline): LandmarkSystem {
  const group = new THREE.Group();
  group.name = 'kochi-metro-landmarks';
  const exclusionZones = getLandmarkExclusionZones(spline);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  // Dynamic lighting handles updated by setWeather() & update()
  const signMaterials: THREE.MeshStandardMaterial[] = [];
  const glowMaterials: Array<{ mat: THREE.MeshStandardMaterial; day: number; monsoon: number; night: number }> = [];
  const beacons: THREE.MeshBasicMaterial[] = [];
  const floodlightBulbs: THREE.MeshStandardMaterial[] = [];
  const animatedBoats: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];
  let craneArm: THREE.Group | null = null;

  const makeSignMat = (opts: SignOpts, emissiveDay = 0.08, emissiveNight = 1.15): THREE.MeshStandardMaterial => {
    const tex = makeSignTex(opts, textures);
    const m = trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: emissiveDay,
        roughness: 0.35,
        metalness: 0.08,
        side: THREE.DoubleSide,
      })
    );
    signMaterials.push(m);
    glowMaterials.push({ mat: m, day: emissiveDay, monsoon: emissiveNight * 0.65, night: emissiveNight });
    return m;
  };

  // Shared materials
  const concreteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xcbd0d2, roughness: 0.86, metalness: 0.05 }));
  const concreteDarkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7b8387, roughness: 0.9 }));
  const asphaltMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2a2f34, roughness: 0.88 }));
  const steelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.72 }));
  const darkSteelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x28323b, roughness: 0.48, metalness: 0.75 }));
  const railMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc5cfd6, roughness: 0.25, metalness: 0.88 }));
  const redBufMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42 }));
  const yellowBufMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42 }));
  const tileRoofMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x9d422d, roughness: 0.78 }));
  const whiteWallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f7, roughness: 0.68 }));
  const creamWallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6dcc8, roughness: 0.72 }));
  const tealMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x00a1a8, roughness: 0.32, metalness: 0.2 }));
  const ksrtcRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc2272d, roughness: 0.35, metalness: 0.18 }));
  const ksrtcYellowMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.38 }));
  const privGreenMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.36 }));
  const privBlueMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.36 }));
  const irLhbRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.34, metalness: 0.25 }));
  const irSilverMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd8dee3, roughness: 0.28, metalness: 0.45 }));
  const irBlueMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.38, metalness: 0.2 }));
  const glassDarkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0e2a3a, roughness: 0.12, metalness: 0.78 }));
  const goldMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd4a02c, roughness: 0.32, metalness: 0.72 }));
  const brickMat = trackMat(new THREE.MeshStandardMaterial({ map: makeBrickTex(textures), roughness: 0.85 }));
  const helipadMat = trackMat(new THREE.MeshStandardMaterial({ map: makeHelipadTex(textures), roughness: 0.8 }));
  const pitchMat = trackMat(new THREE.MeshStandardMaterial({ map: makePitchTex(textures), roughness: 0.9 }));

  const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff2b2b }));
  beacons.push(beaconMat);
  const floodBulbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xfff7dc),
      emissiveIntensity: 0.25,
    })
  );
  floodlightBulbs.push(floodBulbMat);

  // Reusable small vehicle helpers
  const busBodyGeo = trackGeo(new THREE.BoxGeometry(2.55, 2.75, 10.6));
  const busWinGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.9, 9.2));
  const irCoachGeo = trackGeo(new THREE.BoxGeometry(3.2, 3.45, 21.8));
  const irRoofGeo = trackGeo(new THREE.BoxGeometry(3.0, 0.4, 21.6));
  const irWinGeo = trackGeo(new THREE.BoxGeometry(3.24, 0.72, 18.8));
  const beaconGeo = trackGeo(new THREE.SphereGeometry(0.9, 8, 8));

  const addBus = (parent: THREE.Group, x: number, y: number, z: number, yaw: number, mat: THREE.Material) => {
    const bg = new THREE.Group();
    bg.position.set(x, y, z);
    bg.rotation.y = yaw;
    const b = new THREE.Mesh(busBodyGeo, mat);
    b.position.y = 1.6;
    const w = new THREE.Mesh(busWinGeo, glassDarkMat);
    w.position.y = 2.0;
    bg.add(b, w);
    parent.add(bg);
  };

  const addRailwayCorridor = (
    parent: THREE.Group,
    trackCount: number,
    lengthM: number,
    hasPlatform: boolean,
    stationTitle: string,
    livery: 'lhb' | 'icf' | 'vb',
    trainOffsetZ = 0
  ) => {
    const spacing = 4.9;
    const totalW = trackCount * spacing + (hasPlatform ? 12 : 4);
    const bed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(totalW, 0.35, lengthM)), concreteDarkMat);
    bed.position.y = 0.18;
    parent.add(bed);

    const startX = -((trackCount - 1) * spacing) / 2;
    const railLenGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.14, lengthM));
    for (let i = 0; i < trackCount; i++) {
      const tx = startX + i * spacing;
      for (const dx of [-0.84, 0.84]) {
        const r = new THREE.Mesh(railLenGeo, railMat);
        r.position.set(tx + dx, 0.42, 0);
        parent.add(r);
      }
    }

    // 25 kV Indian Railways OHE steel portals every 42 m (distinct visual contrast vs Kochi Metro third rail!)
    const mastGeo = trackGeo(new THREE.BoxGeometry(0.32, 7.6, 0.32));
    const boomGeo = trackGeo(new THREE.BoxGeometry(totalW - 1, 0.28, 0.28));
    const wireGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.06, lengthM));
    for (let pz = -lengthM / 2 + 12; pz <= lengthM / 2 - 12; pz += 42) {
      const mL = new THREE.Mesh(mastGeo, steelMat);
      mL.position.set(-totalW / 2 + 1.1, 3.8, pz);
      const mR = new THREE.Mesh(mastGeo, steelMat);
      mR.position.set(totalW / 2 - 1.1, 3.8, pz);
      const boom = new THREE.Mesh(boomGeo, steelMat);
      boom.position.set(0, 7.1, pz);
      parent.add(mL, mR, boom);
    }
    for (let i = 0; i < trackCount; i++) {
      const tx = startX + i * spacing;
      const cat = new THREE.Mesh(wireGeo, darkSteelMat);
      cat.position.set(tx, 6.2, 0);
      parent.add(cat);
    }

    if (hasPlatform) {
      const platGeo = trackGeo(new THREE.BoxGeometry(4.4, 1.0, Math.min(lengthM - 16, 150)));
      const roofGeo = trackGeo(new THREE.BoxGeometry(4.8, 0.35, Math.min(lengthM - 30, 118)));
      const signM = makeSignMat({ bg: '#facc15', fg: '#111827', title: stationTitle, w: 768, h: 128, border: '#111827' }, 0.05, 0.65);
      const sGeo = trackGeo(new THREE.PlaneGeometry(8.6, 1.5));
      for (const sx of [-totalW / 2 + 2.4, totalW / 2 - 2.4]) {
        const plat = new THREE.Mesh(platGeo, concreteMat);
        plat.position.set(sx, 0.55, 0);
        const roof = new THREE.Mesh(roofGeo, irBlueMat);
        roof.position.set(sx, 4.35, 0);
        const sign = new THREE.Mesh(sGeo, signM);
        sign.position.set(sx, 2.9, 14);
        sign.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
        parent.add(plat, roof, sign);
      }
    }

    // Parked mainline Indian Railways consist
    const bodyMat = livery === 'lhb' ? irLhbRedMat : livery === 'vb' ? whiteWallMat : irBlueMat;
    const stripeMat = livery === 'lhb' ? irSilverMat : livery === 'vb' ? irBlueMat : irSilverMat;
    const tX = startX + Math.min(1, trackCount - 1) * spacing;
    for (let ci = -2; ci <= 2; ci++) {
      const cz = trainOffsetZ + ci * 22.3;
      const body = new THREE.Mesh(irCoachGeo, bodyMat);
      body.position.set(tX, 2.35, cz);
      const roof = new THREE.Mesh(irRoofGeo, stripeMat);
      roof.position.set(tX, 4.22, cz);
      const win = new THREE.Mesh(irWinGeo, glassDarkMat);
      win.position.set(tX, 2.6, cz);
      parent.add(body, roof, win);
    }
  };

  // Helper: 4-lane concrete highway flyover passing cleanly beneath the metro viaduct
  const addFlyoverUnder = (sCenter: number, lengthM: number, label: string, widthM = 17.5) => {
    const pose = spline.sampleAt(sCenter);
    const deckY = Math.min(4.4, pose.y - 4.3);
    const { g } = placeAlongSpline(spline, sCenter, -1.85, 0);
    const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(widthM, 0.9, lengthM)), concreteMat);
    deck.position.y = deckY;
    const road = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(widthM - 1.6, 0.12, lengthM)), asphaltMat);
    road.position.y = deckY + 0.5;
    g.add(deck, road);

    // Parapet barriers + piers
    const barGeo = trackGeo(new THREE.BoxGeometry(0.55, 1.05, lengthM));
    const pierGeo = trackGeo(new THREE.BoxGeometry(1.9, Math.max(0.5, deckY), 2.2));
    for (const bx of [-widthM / 2 + 0.3, widthM / 2 - 0.3]) {
      const b = new THREE.Mesh(barGeo, concreteMat);
      b.position.set(bx, deckY + 0.95, 0);
      g.add(b);
    }
    for (let pz = -lengthM / 2 + 18; pz <= lengthM / 2 - 18; pz += 36) {
      for (const px of [-widthM * 0.28, widthM * 0.28]) {
        const p = new THREE.Mesh(pierGeo, concreteDarkMat);
        p.position.set(px, deckY * 0.5, pz);
        g.add(p);
      }
    }
    // Green NH highway overhead gantry board
    const gSign = makeSignMat({ bg: '#0b6623', fg: '#ffffff', title: label, w: 768, h: 128, border: '#f8fafc' }, 0.08, 0.85);
    const gBoard = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(11.5, 1.9)), gSign);
    gBoard.position.set(0, deckY + 4.0, -lengthM / 2 + 14);
    gBoard.rotation.y = Math.PI;
    g.add(gBoard);
    group.add(g);
  };

  // Helper: end-of-line hydraulic red-and-yellow buffer stops on both tracks
  const addTerminusBuffers = (sPos: number, dirSign: 1 | -1) => {
    const pose = spline.sampleAt(sPos);
    const tc = spline.getTrackCentreAt(sPos);
    const bg = new THREE.Group();
    bg.position.set(pose.x, pose.y, pose.z);
    bg.rotation.y = pose.yaw;

    const frameGeo = trackGeo(new THREE.BoxGeometry(2.2, 1.15, 0.8));
    const ramGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 1.2, 8));
    ramGeo.rotateX(Math.PI / 2);
    const stripeGeo = trackGeo(new THREE.BoxGeometry(2.24, 0.35, 0.84));
    const stopLampMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: new THREE.Color(0xff1111), emissiveIntensity: 1.6 })
    );
    glowMaterials.push({ mat: stopLampMat, day: 1.4, monsoon: 2.8, night: 4.5 });
    const lampGeo = trackGeo(new THREE.SphereGeometry(0.24, 8, 8));

    for (const tx of [0, -tc]) {
      const f = new THREE.Mesh(frameGeo, redBufMat);
      f.position.set(tx, 0.72, 0);
      const st = new THREE.Mesh(stripeGeo, yellowBufMat);
      st.position.set(tx, 0.9, 0);
      const r1 = new THREE.Mesh(ramGeo, steelMat);
      r1.position.set(tx - 0.6, 0.88, dirSign * 0.65);
      const r2 = new THREE.Mesh(ramGeo, steelMat);
      r2.position.set(tx + 0.6, 0.88, dirSign * 0.65);
      const lamp = new THREE.Mesh(lampGeo, stopLampMat);
      lamp.position.set(tx, 1.55, dirSign * 0.25);
      bg.add(f, st, r1, r2, lamp);
    }
    // Concrete abutment block
    const abut = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.0, 2.2, 1.3)), concreteMat);
    abut.position.set(-tc * 0.5, 0.95, -dirSign * 1.1);
    bg.add(abut);
    group.add(bg);
  };

  // =========================================================================
  // #1 Aluva Northern Terminus Buffer & Stub Track (s = 3m)
  // =========================================================================
  addTerminusBuffers(3.5, 1);

  // =========================================================================
  // #2 Aluva Flyover & Private Bus Stand (s = 220m)
  // =========================================================================
  {
    addFlyoverUnder(260, 140, 'NH 544  ↑ ANGAMALY  ·  ALUVA BYPASS');
    const { g } = placeAlongSpline(spline, 240, -34, 0);
    const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(26, 0.5, 58)), tealMat);
    roof.position.y = 5.4;
    const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, 0.3, 62)), asphaltMat);
    base.position.y = 0.15;
    const sMat = makeSignMat({ bg: '#0c363e', fg: '#ffffff', accent: '#00a8a8', title: 'ALUVA BUS STAND', subtitle: 'ആലുവാ ബസ് സ്റ്റാൻഡ്', w: 768, h: 160 });
    const sign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(18, 3.2)), sMat);
    sign.position.set(-13.2, 5.2, 0);
    sign.rotation.y = -Math.PI / 2;
    g.add(base, roof, sign);
    for (let bi = -2; bi <= 2; bi++) {
      addBus(g, -4 + (bi % 2) * 8, 0.25, bi * 11, 0.2, bi % 2 === 0 ? ksrtcRedMat : privGreenMat);
    }
    group.add(g);
  }

  // #3 Muttom Yard & Depot is built by src/world/depot.ts (mounted in main.ts)

  // =========================================================================
  // #4 Kalamassery Industrial Corridor & HMT Stretch (s = 7070m)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 7120, -48, 0);
    const hmtShed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(44, 11.5, 96)), concreteMat);
    hmtShed.position.y = 5.75;
    const sawGeo = trackGeo(new THREE.CylinderGeometry(7, 7, 44, 3));
    sawGeo.rotateZ(Math.PI / 2);
    for (let sz = -32; sz <= 32; sz += 18) {
      const saw = new THREE.Mesh(sawGeo, steelMat);
      saw.position.set(0, 12.6, sz);
      g.add(saw);
    }
    const chimney = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.1, 2.2, 34, 10)), concreteDarkMat);
    chimney.position.set(14, 17, 36);
    const sMat = makeSignMat({ bg: '#1e3a5f', fg: '#ffffff', accent: '#f59e0b', title: 'HMT MACHINE TOOLS', subtitle: 'KALAMASSERY INDUSTRIAL ESTATE', w: 1024, h: 192 });
    const sign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(24, 4.2)), sMat);
    sign.position.set(-22.2, 8.6, 0);
    sign.rotation.y = -Math.PI / 2;
    g.add(hmtShed, chimney, sign);
    group.add(g);

    const { g: gw } = placeAlongSpline(spline, 7180, 48, 0);
    const wh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 9.5, 78)), steelMat);
    wh.position.y = 4.75;
    gw.add(wh);
    const contMat1 = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.6 }));
    const contMat2 = trackMat(new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.6 }));
    const contGeo = trackGeo(new THREE.BoxGeometry(2.6, 2.8, 12));
    for (let ci = 0; ci < 4; ci++) {
      const cm = new THREE.Mesh(contGeo, ci % 2 === 0 ? contMat1 : contMat2);
      cm.position.set(-21, 1.4, -22 + ci * 14);
      gw.add(cm);
    }
    group.add(gw);
  }

  // =========================================================================
  // #5 CUSAT Campus Gate & Academic Blocks (s = 8200m, east/left)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 8200, -40, 0);
    // Grand entrance arch
    const colGeo = trackGeo(new THREE.BoxGeometry(2.2, 10.5, 2.2));
    const c1 = new THREE.Mesh(colGeo, creamWallMat);
    c1.position.set(-16, 5.25, -10);
    const c2 = new THREE.Mesh(colGeo, creamWallMat);
    c2.position.set(-16, 5.25, 10);
    const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 3.4, 24)), whiteWallMat);
    beam.position.set(-16, 10.4, 0);
    const cusatSign = makeSignMat({ bg: '#0e3766', fg: '#facc15', title: 'CUSAT', subtitle: 'COCHIN UNIVERSITY OF SCIENCE & TECHNOLOGY', w: 1024, h: 176, border: '#facc15' });
    const sFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(21, 3.4)), cusatSign);
    sFace.position.set(-17.5, 10.4, 0);
    sFace.rotation.y = -Math.PI / 2;
    // Academic heritage block behind gate with sloped Kerala tile roof
    const bldg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(26, 14, 52)), creamWallMat);
    bldg.position.set(8, 7, 0);
    const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(28, 6.2, 4)), tileRoofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(0.75, 1, 1.48);
    roof.position.set(8, 17, 0);
    g.add(c1, c2, beam, sFace, bldg, roof);
    group.add(g);
  }

  // =========================================================================
  // #6 LuLu International Shopping Mall, Skywalk & Kochi Marriott (s = 10815m, west/right — HERO!)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 10815, 86, 0);
    const luluGlassTex = makeCurtainWallTex('#2a6c94', '#16384d', '#fef08a', 12, 8, 606, textures, false);
    const luluGlassEmit = makeCurtainWallTex('#000000', '#000000', '#fef08a', 12, 8, 606, textures, true);
    const luluGlassMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: luluGlassTex,
        emissiveMap: luluGlassEmit,
        emissive: new THREE.Color(0xfff1c1),
        emissiveIntensity: 0.14,
        roughness: 0.14,
        metalness: 0.72,
      })
    );
    glowMaterials.push({ mat: luluGlassMat, day: 0.12, monsoon: 0.65, night: 1.35 });
    const luluTanMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd6bfa2, roughness: 0.62 }));
    const luluNavyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x0b2e59, roughness: 0.35, metalness: 0.35 }));

    // Mega-mall footprint: tan sandstone fins + massive curved blue-glass atrium
    const mallBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(84, 27, 138)), luluTanMat);
    mallBody.position.set(0, 13.5, 0);
    const atrium = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6, 23, 86)), luluGlassMat);
    atrium.position.set(42.2, 12.2, 0);
    const crownBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(86, 3.6, 140)), luluNavyMat);
    crownBand.position.set(0, 26.2, 0);
    // Horizontal architectural sunshade louvers
    for (const ly of [7, 14, 21]) {
      const fin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(86.2, 0.85, 136)), whiteWallMat);
      fin.position.set(0, ly, 0);
      g.add(fin);
    }
    const luluSign = makeSignMat({ bg: '#0b2e59', fg: '#f8fafc', accent: '#facc15', title: 'LuLu Mall', subtitle: 'KOCHI · INTERNATIONAL SHOPPING MALL', w: 1024, h: 200 });
    const lSign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(46, 8.8)), luluSign);
    lSign.position.set(43.4, 29.8, 0);
    lSign.rotation.y = Math.PI / 2;
    const lSignSide = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(34, 6.8)), luluSign);
    lSignSide.position.set(16, 29.5, -70.4);
    lSignSide.rotation.y = Math.PI;
    g.add(mallBody, atrium, crownBand, lSign, lSignSide);

    // Enclosed glass pedestrian skywalk linking LuLu Mall 2nd floor straight to Edappally Metro west side!
    // (In local yardGroup coords: mall east edge is +42, track west edge is +86-8 = +78 -> span = 36m!)
    const walkDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 0.65, 5.2)), concreteMat);
    walkDeck.position.set(60, 12.1, -6);
    const walkGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 3.2, 4.9)), luluGlassMat);
    walkGlass.position.set(60, 13.9, -6);
    const walkRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36.4, 0.5, 5.6)), luluNavyMat);
    walkRoof.position.set(60, 15.65, -6);
    g.add(walkDeck, walkGlass, walkRoof);

    // Adjacent 84 m Kochi Marriott Hotel Tower + rooftop helipad!
    const marGlassTex = makeCurtainWallTex('#203140', '#94a3b8', '#ffe4b5', 8, 22, 707, textures, false);
    const marGlassEmit = makeCurtainWallTex('#000000', '#000000', '#ffe4b5', 8, 22, 707, textures, true);
    const marMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: marGlassTex,
        emissiveMap: marGlassEmit,
        emissive: new THREE.Color(0xffdca0),
        emissiveIntensity: 0.14,
        roughness: 0.16,
        metalness: 0.72,
      })
    );
    glowMaterials.push({ mat: marMat, day: 0.12, monsoon: 0.75, night: 1.5 });
    const marTower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, 84, 24)), marMat);
    marTower.position.set(-14, 42, -92);
    const marPodium = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(38, 12, 34)), luluTanMat);
    marPodium.position.set(-14, 6, -92);
    const marSign = makeSignMat({ bg: '#1a1f26', fg: '#ffffff', accent: '#b91c1c', title: 'MARRIOTT', subtitle: 'KOCHI', w: 768, h: 160 });
    const mSign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(22, 4.6)), marSign);
    mSign.position.set(0.4, 79, -92);
    mSign.rotation.y = Math.PI / 2;
    const mHeli = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(8.5, 8.5, 0.4, 20)), helipadMat);
    mHeli.position.set(-14, 84.3, -92);
    const mBeacon = new THREE.Mesh(beaconGeo, beaconMat);
    mBeacon.position.set(-2.5, 85.4, -82);
    g.add(marTower, marPodium, mSign, mHeli, mBeacon);
    group.add(g);
  }

  // =========================================================================
  // #7 Edappally Flyover & NH 66 / NH 544 Interchange (s = 10920m)
  // =========================================================================
  addFlyoverUnder(10960, 190, 'NH 66 / NH 544  EDAPPALLY JUNCTION');

  // =========================================================================
  // #8 Changampuzha Park & Cultural Complex (s = 12160m, west/right)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 12160, 46, 0);
    const lawn = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(54, 88)), pitchMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.y = 0.08;
    // Traditional Kerala octagonal terracotta pavilion
    const stageBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(8, 8.8, 1.3, 8)), creamWallMat);
    stageBase.position.set(0, 0.65, 0);
    const stageRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(11.5, 4.8, 8)), tileRoofMat);
    stageRoof.position.set(0, 7.6, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const pil = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 4.4, 8)), whiteWallMat);
      pil.position.set(Math.cos(a) * 6.5, 3.3, Math.sin(a) * 6.5);
      g.add(pil);
    }
    // Stepped open-air amphitheater rings
    for (let r = 0; r < 3; r++) {
      const step = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(14 + r * 3.2, 14 + r * 3.2, 0.65 + r * 0.65, 16, 1, false, Math.PI * 0.15, Math.PI * 0.7)),
        concreteMat
      );
      step.position.set(0, 0.32 + r * 0.32, 0);
      g.add(step);
    }
    const cSign = makeSignMat({ bg: '#4a1d1f', fg: '#fde68a', title: 'CHANGAMPUZHA PARK', subtitle: 'ചങ്ങമ്പുഴ സാംസ്കാരിക കേന്ദ്രം', w: 768, h: 150, border: '#f59e0b' });
    const cs = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(14, 2.7)), cSign);
    cs.position.set(18, 4.2, 0);
    cs.rotation.y = Math.PI / 2;
    g.add(lawn, stageBase, stageRoof, cs);
    group.add(g);
  }

  // =========================================================================
  // #9 Palarivattom Flyover & Phase 2 Pink Line Junction (s = 13000m..13171m)
  // =========================================================================
  {
    addFlyoverUnder(12960, 175, 'NH 66  PALARIVATTOM FLYOVER');
    // Under-construction Pink Line branch curving EAST (-rx) toward Kakkanad!
    const { g } = placeAlongSpline(spline, 13171, -18, 0);
    const barMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55 }));
    const pinkSign = makeSignMat({ bg: '#db2777', fg: '#ffffff', title: 'PHASE II · PINK LINE', subtitle: 'TO KAKKANAD / INFOPARK', w: 768, h: 140 });
    const rebarGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 2.8, 6));
    for (let i = 0; i < 6; i++) {
      const px = i * 24;
      const pz = i * i * 1.1;
      const pier = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.15, 1.35, 9.2, 12)), concreteDarkMat);
      pier.position.set(px, 4.6, pz);
      g.add(pier);
      // Exposed rebar crown on unfinished piers
      for (let rb = 0; rb < 6; rb++) {
        const ra = (rb / 6) * Math.PI * 2;
        const bar = new THREE.Mesh(rebarGeo, darkSteelMat);
        bar.position.set(px + Math.cos(ra) * 0.72, 10.2, pz + Math.sin(ra) * 0.72);
        g.add(bar);
      }
      // Orange safety barricade at pier base
      const barr = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 1.1, 4.2)), barMat);
      barr.position.set(px, 0.55, pz);
      g.add(barr);
      // Launch 2 concrete U-girders between the first 3 piers
      if (i < 2) {
        const gdr = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(25, 1.65, 8.2)), concreteMat);
        gdr.position.set(px + 12, 9.6, pz + 1.5);
        gdr.rotation.y = -0.12;
        g.add(gdr);
      }
    }
    const pBanner = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(14, 2.6)), pinkSign);
    pBanner.position.set(16, 4.4, 2);
    pBanner.rotation.y = -Math.PI / 2;
    g.add(pBanner);

    // Towering orange construction crane rotating smoothly overhead!
    const mast = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 34, 1.8)), barMat);
    mast.position.set(42, 17, -14);
    craneArm = new THREE.Group();
    craneArm.position.set(42, 34, -14);
    const jib = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 1.3, 1.2)), barMat);
    jib.position.x = 8;
    const cw = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.5, 2.2, 2.4)), concreteDarkMat);
    cw.position.x = -10;
    const cBeac = new THREE.Mesh(beaconGeo, beaconMat);
    cBeac.position.set(25, 1.4, 0);
    craneArm.add(jib, cw, cBeac);
    g.add(mast, craneArm);
    group.add(g);
  }

  // =========================================================================
  // #10 Jawaharlal Nehru International Stadium (Kaloor) (s = 14270m, east/left — HERO!)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 14270, -108, 0);
    const bowlOuter = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(72, 62, 21, 28, 1, true)), concreteMat);
    bowlOuter.position.y = 10.5;
    bowlOuter.material = trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e7ea, roughness: 0.78, side: THREE.DoubleSide }));
    // Iconic angular light-blue & crisp white cantilevered stadium roof overhang
    const roofRim = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(48, 76, 28)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x5ab4e5, roughness: 0.38, metalness: 0.25, side: THREE.DoubleSide }))
    );
    roofRim.rotation.x = -Math.PI / 2;
    roofRim.position.y = 21.8;
    // Inner colorful seating tiers visible above the bowl rim
    const tiers = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(64, 42, 16, 28, 1, true)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.75, side: THREE.DoubleSide }))
    );
    tiers.position.y = 10;
    const turf = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(46, 28)), pitchMat);
    turf.rotation.x = -Math.PI / 2;
    turf.position.y = 0.25;
    // 4 towering iconic floodlight pylons leaning slightly inward!
    const pylonGeo = trackGeo(new THREE.CylinderGeometry(0.9, 1.5, 52, 8));
    const headGeo = trackGeo(new THREE.BoxGeometry(10.5, 6.2, 1.6));
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * 0.25 + (i * Math.PI) / 2;
      const px = Math.cos(a) * 68;
      const pz = Math.sin(a) * 68;
      const py = new THREE.Mesh(pylonGeo, steelMat);
      py.position.set(px, 26, pz);
      py.lookAt(0, 0, 0);
      const head = new THREE.Mesh(headGeo, floodBulbMat);
      head.position.set(px * 0.96, 52, pz * 0.96);
      head.lookAt(0, 0, 0);
      g.add(py, head);
    }
    const jlnSign = makeSignMat({ bg: '#0c3b6e', fg: '#ffffff', accent: '#38bdf8', title: 'JLN INTERNATIONAL STADIUM', subtitle: 'KALOOR · KOCHI', w: 1024, h: 192 });
    const js = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(42, 7.6)), jlnSign);
    js.position.set(-73.2, 15.5, 0);
    js.rotation.y = -Math.PI / 2;
    g.add(bowlOuter, roofRim, tiers, turf, js);
    group.add(g);
  }

  // =========================================================================
  // #11 Ernakulam Town (North) Railway Station & North Overbridge (s = 15630m)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 15630, 12, 0, 1.18);
    addRailwayCorridor(g, 3, 220, true, 'ERNAKULAM TOWN  ·  ERN', 'icf', 26);
    group.add(g);
  }

  // =========================================================================
  // #12 Lisie Hospital Campus (s = 16100m, west/right off Banerji Road)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 16100, 56, 0);
    const hGlass = makeCurtainWallTex('#d8e6ef', '#7ba4bd', '#ffffff', 10, 8, 808, textures, false);
    const hMat = trackMat(new THREE.MeshStandardMaterial({ map: hGlass, roughness: 0.4 }));
    const mainW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 36, 62)), hMat);
    mainW.position.y = 18;
    const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(26, 26, 24)), whiteWallMat);
    wing.position.set(16, 13, 18);
    const hSign = makeSignMat({ bg: '#ffffff', fg: '#0c4a6e', accent: '#dc2626', title: '✚  LISIE HOSPITAL', subtitle: 'ERNAKULAM · KOCHI', w: 1024, h: 192, border: '#0c4a6e' }, 0.14, 1.25);
    const hs = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(24, 4.4)), hSign);
    hs.position.set(18.3, 33, 0);
    hs.rotation.y = Math.PI / 2;
    g.add(mainW, wing, hs);
    group.add(g);
  }

  // =========================================================================
  // #13 Seematti Textiles Flagship Building (s = 16705m, sharp Banerji Rd-MG Rd bend — HERO!)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 16705, 42, 0);
    const darkPanelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1b1e24, roughness: 0.25, metalness: 0.62 }));
    const redAccentMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc8102e, emissive: new THREE.Color(0xc8102e), emissiveIntensity: 0.25, roughness: 0.3 })
    );
    glowMaterials.push({ mat: redAccentMat, day: 0.22, monsoon: 0.75, night: 1.4 });
    const winTex = makeCurtainWallTex('#202630', '#475569', '#fde68a', 6, 5, 909, textures, false);
    const winEmit = makeCurtainWallTex('#000000', '#000000', '#fde68a', 6, 5, 909, textures, true);
    const winMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: winTex,
        emissiveMap: winEmit,
        emissive: new THREE.Color(0xffe7a8),
        emissiveIntensity: 0.25,
        roughness: 0.12,
        metalness: 0.72,
      })
    );
    glowMaterials.push({ mat: winMat, day: 0.25, monsoon: 0.95, night: 1.85 });

    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(28, 28, 52)), darkPanelMat);
    body.position.y = 14;
    const glassFront = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 20, 44)), winMat);
    glassFront.position.set(14.1, 12.5, 0);
    const glassNorth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(22, 20, 0.6)), winMat);
    glassNorth.position.set(0, 12.5, -26.1);
    const edgeV1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 28.4, 1.1)), redAccentMat);
    edgeV1.position.set(14.1, 14.2, -26.1);
    const edgeV2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 28.4, 1.1)), redAccentMat);
    edgeV2.position.set(14.1, 14.2, 26.1);
    const sSign = makeSignMat({ bg: '#c8102e', fg: '#ffffff', title: 'SEEMATTI', subtitle: 'SILKS & TEXTILES · MG ROAD', w: 1024, h: 210, border: '#ffffff' }, 0.28, 1.8);
    const sf1 = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(34, 6.8)), sSign);
    sf1.position.set(14.6, 24.5, 0);
    sf1.rotation.y = Math.PI / 2;
    const sf2 = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(24, 5.2)), sSign);
    sf2.position.set(0, 24.5, -26.6);
    sf2.rotation.y = Math.PI;
    g.add(body, glassFront, glassNorth, edgeV1, edgeV2, sf1, sf2);
    group.add(g);
  }

  // =========================================================================
  // #14 MG Road — Centre Square Mall (east) & The Chennai Silks (west) (s = 17560m)
  // =========================================================================
  {
    // Centre Square Mall (east/left)
    const { g } = placeAlongSpline(spline, 17560, -54, 0);
    const cGlass = makeCurtainWallTex('#254b6e', '#e2e8f0', '#e0f2fe', 8, 7, 1010, textures, false);
    const cMat = trackMat(new THREE.MeshStandardMaterial({ map: cGlass, roughness: 0.16, metalness: 0.65 }));
    const mall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(42, 32, 72)), whiteWallMat);
    mall.position.y = 16;
    const glass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.2, 26, 62)), cMat);
    glass.position.set(-21.2, 15, 0);
    const csSign = makeSignMat({ bg: '#0f172a', fg: '#ffffff', accent: '#38bdf8', title: 'CENTRE SQUARE MALL', subtitle: 'MG ROAD · KOCHI', w: 1024, h: 180 }, 0.24, 1.5);
    const csFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(34, 5.8)), csSign);
    csFace.position.set(-21.9, 28, 0);
    csFace.rotation.y = -Math.PI / 2;
    g.add(mall, glass, csFace);
    group.add(g);

    // The Chennai Silks (west/right) + glass skybridge edge
    const { g: gw } = placeAlongSpline(spline, 17560, 46, 0);
    const silks = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(30, 26, 54)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xfde2e4, roughness: 0.45 }))
    );
    silks.position.y = 13;
    const goldBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(30.6, 2.2, 54.6)), goldMat);
    goldBand.position.y = 24.5;
    const tcsSign = makeSignMat({ bg: '#831843', fg: '#fde047', title: 'THE CHENNAI SILKS', subtitle: 'MG ROAD FLAGSHIP', w: 1024, h: 180, border: '#fde047' }, 0.24, 1.5);
    const tf = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(28, 5.2)), tcsSign);
    tf.position.set(15.4, 21.5, 0);
    tf.rotation.y = Math.PI / 2;
    const bridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16, 2.8, 4.2)), cMat);
    bridge.position.set(22, 13.6, 0);
    gw.add(silks, goldBand, tf, bridge);
    group.add(gw);
  }

  // =========================================================================
  // #15 Maharaja's College Ground & Heritage Campus (s = 18125m, west/right)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 18125, 86, 0);
    const field = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(110, 128)), pitchMat);
    field.rotation.x = -Math.PI / 2;
    field.position.y = 0.09;
    // Colonial red-brick heritage academic blocks with terracotta hip roofs along back edge
    for (const bz of [-42, 42]) {
      const hall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(22, 11.5, 42)), brickMat);
      hall.position.set(-40, 5.75, bz);
      const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(24, 5.6, 4)), tileRoofMat);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(0.75, 1, 1.4);
      roof.position.set(-40, 14.2, bz);
      g.add(hall, roof);
    }
    const mhSign = makeSignMat({ bg: '#7c2d12', fg: '#fef3c7', title: "MAHARAJA'S COLLEGE", subtitle: 'HERITAGE CAMPUS · EST. 1875', w: 1024, h: 176, border: '#fde68a' });
    const ms = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(24, 4.1)), mhSign);
    ms.position.set(50, 5.2, 0);
    ms.rotation.y = Math.PI / 2;
    g.add(field, ms);
    group.add(g);
  }

  // =========================================================================
  // #16 Ernakulam Junction (South) Railway Station & Cantilever Bridge (s = 19185m)
  // =========================================================================
  {
    // 6 electrified broad-gauge tracks crossing diagonally underneath high-span balanced cantilever bridge
    const { g } = placeAlongSpline(spline, 19185, 8, 0, 1.24);
    addRailwayCorridor(g, 6, 260, true, 'ERNAKULAM JN (SOUTH) · ERS', 'lhb', -10);
    group.add(g);

    // Balanced cantilever bridge arch/portal framing the metro viaduct over the railway lines
    const { g: cg, poseY } = placeAlongSpline(spline, 19185, -1.85, 0);
    const portalGeo = trackGeo(new THREE.BoxGeometry(1.5, poseY + 11.5, 2.2));
    for (const px of [-6.8, 6.8]) {
      for (const pz of [-26, 26]) {
        const leg = new THREE.Mesh(portalGeo, concreteMat);
        leg.position.set(px, (poseY + 11.5) * 0.5, pz);
        cg.add(leg);
      }
      // Sculpted steel-blue cantilever tie chord running along both viaduct flanks!
      const chord = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.2, 2.4, 58)), steelMat);
      chord.position.set(px, poseY + 9.2, 0);
      cg.add(chord);
    }
    for (const pz of [-26, 26]) {
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(15.2, 2.2, 2.4)), tealMat);
      cap.position.set(0, poseY + 10.6, pz);
      cg.add(cap);
    }
    group.add(cg);

    // ERS classic heritage station building beside metro right flank
    const { g: sb } = placeAlongSpline(spline, 19150, 62, 0);
    const ersBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(24, 12, 56)), creamWallMat);
    ersBody.position.y = 6;
    const ersRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(28, 6.5, 4)), tileRoofMat);
    ersRoof.rotation.y = Math.PI / 4;
    ersRoof.scale.set(0.68, 1, 1.5);
    ersRoof.position.set(0, 15.2, 0);
    const ersSign = makeSignMat({ bg: '#991b1b', fg: '#facc15', title: 'ERNAKULAM JUNCTION', subtitle: 'SOUTH RAILWAY STATION · ERS', w: 1024, h: 176 });
    const es = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(24, 4.2)), ersSign);
    es.position.set(12.3, 10.2, 0);
    es.rotation.y = Math.PI / 2;
    sb.add(ersBody, ersRoof, es);
    group.add(sb);
  }

  // =========================================================================
  // #17 GCDA Complex & Rajiv Gandhi Indoor Stadium (Kadavanthra, s = 20440m, south/right)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 20440, 72, 0);
    const gcda = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(34, 18, 48)), brickMat);
    gcda.position.set(-14, 9, -30);
    const gSign = makeSignMat({ bg: '#7f1d1d', fg: '#ffffff', title: 'GCDA COMPLEX', subtitle: 'KADAVANTHRA · SA ROAD', w: 768, h: 150 });
    const gs = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(20, 3.6)), gSign);
    gs.position.set(3.4, 15.5, -30);
    gs.rotation.y = Math.PI / 2;

    // Curved-roof Rajiv Gandhi Indoor Stadium arena
    const arenaBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(46, 12, 62)), concreteMat);
    arenaBase.position.set(4, 6, 30);
    const arenaDome = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(24, 24, 62, 16, 1, false, 0, Math.PI)), whiteWallMat);
    arenaDome.rotation.z = Math.PI / 2;
    arenaDome.rotation.y = Math.PI / 2;
    arenaDome.scale.set(0.45, 1, 1);
    arenaDome.position.set(4, 12, 30);
    const rSign = makeSignMat({ bg: '#0f766e', fg: '#ffffff', title: 'RAJIV GANDHI', subtitle: 'INDOOR STADIUM', w: 768, h: 150 });
    const rs = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(22, 4.0)), rSign);
    rs.position.set(27.3, 9.5, 30);
    rs.rotation.y = Math.PI / 2;
    g.add(gcda, gs, arenaBase, arenaDome, rs);
    group.add(g);
  }

  // =========================================================================
  // #18 Vyttila Mobility Hub, Water Metro Jetty & Vyttila Flyover (s = 22580m, east/left — HERO!)
  // =========================================================================
  {
    addFlyoverUnder(22760, 210, 'NH 66  VYTTILA FLYOVER  (717 m)');
    const { g } = placeAlongSpline(spline, 22580, -82, 0);
    const pad = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(92, 128)), asphaltMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.14;
    // Arched wave-roof bus terminal bays
    const hubHall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 9, 98)), concreteMat);
    hubHall.position.set(16, 4.5, 0);
    const archRoof = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(20, 20, 104, 18, 1, false, 0, Math.PI)), steelMat);
    archRoof.rotation.z = Math.PI / 2;
    archRoof.rotation.y = Math.PI / 2;
    archRoof.scale.set(0.32, 1, 1);
    archRoof.position.set(16, 9.4, 0);
    const hSign = makeSignMat({ bg: '#0c4a6e', fg: '#ffffff', accent: '#10b981', title: 'VYTTILA MOBILITY HUB', subtitle: 'വൈറ്റില മൊബിലിറ്റി ഹബ്', w: 1024, h: 192 });
    const hs = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(34, 6.2)), hSign);
    hs.position.set(-2.4, 8.8, 0);
    hs.rotation.y = -Math.PI / 2;
    g.add(pad, hubHall, archRoof, hs);

    // 14 parked red/yellow KSRTC & green/blue private buses!
    for (let i = 0; i < 14; i++) {
      const col = i < 7 ? -22 : -8;
      const row = -48 + (i % 7) * 16;
      const mat = i % 3 === 0 ? ksrtcRedMat : i % 3 === 1 ? ksrtcYellowMat : i % 2 === 0 ? privGreenMat : privBlueMat;
      addBus(g, col, 0.18, row, 0.48, mat);
    }

    // Water Metro Jetty & 2 docked electric teal/white Water Metro catamarans on adjacent canal!
    const jettyDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(20, 1.4, 34)), concreteMat);
    jettyDeck.position.set(22, 1.1, -68);
    const jettyCanopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(22, 0.65, 36)), tealMat);
    jettyCanopy.position.set(22, 6.6, -68);
    const wmSign = makeSignMat({ bg: '#006f78', fg: '#ffffff', title: 'KOCHI WATER METRO', subtitle: 'VYTTILA TERMINAL', w: 768, h: 150 });
    const ws = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(18, 3.2)), wmSign);
    ws.position.set(10.8, 6.5, -68);
    ws.rotation.y = -Math.PI / 2;
    g.add(jettyDeck, jettyCanopy, ws);

    for (let bi = 0; bi < 2; bi++) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 1.4, 16.5)), whiteWallMat);
      hull.position.y = 0.7;
      const cabin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.4, 1.9, 11.2)), tealMat);
      cabin.position.y = 2.05;
      const bw = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.5, 0.85, 9.8)), glassDarkMat);
      bw.position.y = 2.25;
      boat.add(hull, cabin, bw);
      boat.position.set(36 + bi * 11, 0.25, -68 + bi * 14);
      g.add(boat);
      animatedBoats.push({ obj: boat, baseY: 0.25, phase: bi * 1.9 });
    }
    group.add(g);
  }

  // =========================================================================
  // #19 Kaniyampuzha River Bridge & Pettah Crossing (s = 24840m)
  // =========================================================================
  {
    const { g, poseY } = placeAlongSpline(spline, 24840, -1.85, 0);
    // Flanking riverfront parapet trim & pier abutments framing the backwater view
    const abGeo = trackGeo(new THREE.BoxGeometry(11.8, Math.max(1, poseY), 4.2));
    for (const pz of [-46, 46]) {
      const ab = new THREE.Mesh(abGeo, concreteMat);
      ab.position.set(0, poseY * 0.5, pz);
      g.add(ab);
    }
    const rSign = makeSignMat({ bg: '#0f4c5c', fg: '#e0f2fe', title: 'KANIYAMPUZHA RIVER', subtitle: 'കണിയാമ്പുഴ പുഴ', w: 768, h: 140 });
    const rs = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(10, 1.8)), rSign);
    rs.position.set(-6.2, poseY - 0.6, 0);
    rs.rotation.y = -Math.PI / 2;
    // Parallel steel truss suburban railway bridge beside the metro viaduct
    const rTruss = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 5.2, 92)), steelMat);
    rTruss.position.set(36, 4.2, 0);
    const rDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.6, 1.1, 96)), concreteDarkMat);
    rDeck.position.set(36, 1.6, 0);
    g.add(rs, rTruss, rDeck);
    group.add(g);
  }

  // =========================================================================
  // #20 Choice Paradise (Choice Towers) — 40-Story 137 m Skyscraper (s = 27335m, NE/left — HERO!)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 27335, -66, 0);
    const cpTex = makeCurtainWallTex('#d8e1e8', '#7e90a0', '#fff7d6', 6, 30, 1212, textures, false);
    const cpEmit = makeCurtainWallTex('#000000', '#000000', '#fff7d6', 6, 30, 1212, textures, true);
    const cpMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: cpTex,
        emissiveMap: cpEmit,
        emissive: new THREE.Color(0xffe9b0),
        emissiveIntensity: 0.14,
        roughness: 0.2,
        metalness: 0.56,
      })
    );
    glowMaterials.push({ mat: cpMat, day: 0.12, monsoon: 0.72, night: 1.55 });

    const podium = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 12, 32)), whiteWallMat);
    podium.position.y = 6;
    const shaft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(27, 118, 24)), cpMat);
    shaft.position.y = 71;
    // Distinctive stepped crown reaching 137 m!
    const crown1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(21, 5.5, 19)), whiteWallMat);
    crown1.position.y = 132.5;
    const crown2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(14, 3.2, 13)), tealMat);
    crown2.position.y = 136.5;
    const heli = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.2, 7.2, 0.35, 18)), helipadMat);
    heli.position.y = 138.3;
    const cpBeacon = new THREE.Mesh(beaconGeo, beaconMat);
    cpBeacon.position.set(0, 140.2, 0);
    const cpSign = makeSignMat({ bg: '#0b2545', fg: '#ffffff', accent: '#38bdf8', title: 'CHOICE PARADISE', subtitle: '40 FLOORS · 137 m', w: 768, h: 160 }, 0.25, 1.65);
    const cps = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(24, 4.8)), cpSign);
    cps.position.set(-13.8, 126, 0);
    cps.rotation.y = -Math.PI / 2;
    g.add(podium, shaft, crown1, crown2, heli, cpBeacon, cps);
    group.add(g);
  }

  // =========================================================================
  // #21 Tripunithura Railway Station (parallel, s = 27850m, west/right)
  // =========================================================================
  {
    const { g } = placeAlongSpline(spline, 27850, 48, 0);
    addRailwayCorridor(g, 2, 195, true, 'TRIPUNITHURA  ·  TRTR', 'vb', 0);
    group.add(g);
  }

  // =========================================================================
  // #22 Tripunithura Terminal — Kerala Heritage Roof & Southern Buffer (s = 27918m)
  // =========================================================================
  {
    addTerminusBuffers(spline.totalLengthM - 1.5, -1);
    const { g, poseY } = placeAlongSpline(spline, 27908, -1.85, 0);
    // Iconic sloped terracotta Kerala royal-heritage roof flanks flanking the terminus station
    for (const sx of [-11.5, 11.5]) {
      const wing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.5, 6.2, 68)), creamWallMat);
      wing.position.set(sx, poseY - 1.5, -14);
      const slope = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(10, 4.6, 4)), tileRoofMat);
      slope.rotation.y = Math.PI / 4;
      slope.scale.set(0.7, 1, 5.2);
      slope.position.set(sx, poseY + 4.1, -14);
      const goldBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.55, 68.4)), goldMat);
      goldBand.position.set(sx, poseY + 1.55, -14);
      g.add(wing, slope, goldBand);
    }
    const tSign = makeSignMat(
      { bg: '#6b1d28', fg: '#fde68a', title: 'TRIPUNITHURA TERMINAL', subtitle: 'തൃപ്പൂണിത്തുറ ടെർമിനൽ · ROYAL HERITAGE', w: 1024, h: 192, border: '#f59e0b' },
      0.16,
      1.35
    );
    const ts = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(18, 3.3)), tSign);
    ts.position.set(0, poseY + 6.4, 18);
    ts.rotation.y = Math.PI;
    g.add(ts);
    group.add(g);
  }

  function setWeather(mode: WeatherMode): void {
    for (const g of glowMaterials) {
      g.mat.emissiveIntensity = mode === 'night' ? g.night : mode === 'monsoon' ? g.monsoon : g.day;
    }
    for (const fb of floodlightBulbs) {
      fb.emissiveIntensity = mode === 'night' ? 4.8 : mode === 'monsoon' ? 2.4 : 0.25;
    }
  }

  function update(elapsedSec: number): void {
    // Aviation red obstruction beacon pulse
    const pulse = 0.55 + 0.45 * Math.sin(elapsedSec * 4.2);
    beaconMat.color.setRGB(pulse > 0.7 ? 1 : 0.35, 0.08, 0.08);
    // Gentle Water Metro catamaran bobbing
    for (const b of animatedBoats) {
      b.obj.position.y = b.baseY + Math.sin(elapsedSec * 1.4 + b.phase) * 0.14;
    }
    // Slow Phase 2 Pink Line tower crane jib swing
    if (craneArm) {
      craneArm.rotation.y = Math.sin(elapsedSec * 0.18) * 0.55;
    }
  }

  function dispose(): void {
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  }

  return { group, exclusionZones, setWeather, update, dispose };
}

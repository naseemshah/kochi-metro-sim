// SPDX-License-Identifier: GPL-3.0-or-later
import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { TrackSpline } from '../sim/spline';
import { buildSculptedCoachGeos, makeRealKochiCoachSideTex } from './metroCoachGeometry';

export interface DepotSystem {
  group: THREE.Group;
  setWeather: (mode: WeatherMode) => void;
  dispose: () => void;
}

function makeBallastTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6f6c66';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 2026;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const v = 78 + Math.floor(rand() * 64);
    ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
    ctx.fillRect(rand() * 256, rand() * 256, 2 + rand() * 3, 2 + rand() * 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 40);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShedSignTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#09343b';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = '#00a8a8';
  ctx.fillRect(0, 0, 1024, 16);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 118, 1024, 10);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 44px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MUTTOM DEPOT  ·  മുട്ടം ഡിപ്പോ', 512, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeYardSolarTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f274c';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#93c5fd';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeParkedFrontTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#00a3ad';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#080e12';
  ctx.beginPath();
  ctx.moveTo(20, 12);
  ctx.quadraticCurveTo(64, 4, 108, 12);
  ctx.quadraticCurveTo(116, 48, 98, 78);
  ctx.quadraticCurveTo(64, 100, 30, 78);
  ctx.quadraticCurveTo(12, 48, 20, 12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#18323e';
  ctx.fillRect(28, 24, 72, 34);
  ctx.fillStyle = '#f8fbff';
  ctx.fillRect(14, 88, 16, 12);
  ctx.fillRect(98, 88, 16, 12);
  ctx.fillStyle = '#11161b';
  ctx.fillRect(0, 108, 128, 20);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the real-world Ambattukavu -> Muttom Maintenance Depot, descending ramp viaduct,
 * fenced 10-track stabling yard, massive solar-roofed inspection workshop shed,
 * Operations Control Center (OCC), floodlight towers, and 5 parked spare Kochi Metro trainsets!
 */
export function buildMuttomDepot(spline: TrackSpline): DepotSystem {
  const group = new THREE.Group();
  group.name = 'muttom-ambattukavu-depot';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const ballastTex = makeBallastTexture();
  const signTex = makeShedSignTexture();
  const solarTex = makeYardSolarTexture();
  const frontTex = makeParkedFrontTex();
  textures.push(ballastTex, signTex, solarTex, frontTex);

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xcbd0d2, roughness: 0.85, side: THREE.DoubleSide });
  const ballastMat = new THREE.MeshStandardMaterial({ map: ballastTex, roughness: 0.96, side: THREE.DoubleSide });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xc9d3da, roughness: 0.25, metalness: 0.88 });
  const thirdRailMat = new THREE.MeshStandardMaterial({ color: 0xd6d2c8, roughness: 0.5, metalness: 0.2 });
  const shedWallMat = new THREE.MeshStandardMaterial({ color: 0xe6ecee, roughness: 0.62, metalness: 0.14 });
  const shedRoofMat = new THREE.MeshStandardMaterial({ color: 0xc8d2d6, roughness: 0.52, metalness: 0.28 });
  const shedTealMat = new THREE.MeshStandardMaterial({ color: 0x009ea3, roughness: 0.36, metalness: 0.18 });
  const solarMat = new THREE.MeshStandardMaterial({ map: solarTex, roughness: 0.26, metalness: 0.62 });
  const bayDarkMat = new THREE.MeshBasicMaterial({ color: 0x091015 });
  const occGlassMat = new THREE.MeshStandardMaterial({
    color: 0x164e5a,
    roughness: 0.14,
    metalness: 0.68,
    emissive: new THREE.Color(0x0b4b54),
    emissiveIntensity: 0.15,
  });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd5dad8, roughness: 0.9 });
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.65 });
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: new THREE.Color(0xffe0a3),
    emissiveIntensity: 0.2,
  });
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, side: THREE.DoubleSide });

  // Parked fleet materials
  const fleetBodyMat = new THREE.MeshStandardMaterial({ color: 0xe6ecef, roughness: 0.28, metalness: 0.28 });
  const fleetGlassMat = new THREE.MeshStandardMaterial({ color: 0x0f1f26, roughness: 0.16, metalness: 0.65 });
  const fleetBellowsMat = new THREE.MeshStandardMaterial({ color: 0x9aa4aa, roughness: 0.65, metalness: 0.2 });
  const fleetFrontMat = new THREE.MeshBasicMaterial({ map: frontTex });
  const fleetRoofPodMat = new THREE.MeshStandardMaterial({ color: 0xd3dce0, roughness: 0.55 });
  const bufMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 });

  materials.push(
    concreteMat,
    ballastMat,
    railMat,
    thirdRailMat,
    shedWallMat,
    shedRoofMat,
    shedTealMat,
    solarMat,
    bayDarkMat,
    occGlassMat,
    wallMat,
    lampPoleMat,
    lampBulbMat,
    signMat,
    fleetBodyMat,
    fleetGlassMat,
    fleetBellowsMat,
    fleetFrontMat,
    fleetRoofPodMat,
    bufMat
  );

  // Anchor the descending branch viaduct & yard strictly EAST (-rx, southbound left!)
  // right south of Ambattukavu (s = 3858m -> Muttom 4789m)!
  const rampStartS = 3920;
  const rampEndS = 4340;
  const rampSteps = 28;

  // Build smooth curved descending ramp deck curving from the Blue Line east flank down into yard ground!
  const rampPos: number[] = [];
  const rampIdx: number[] = [];
  const halfDeck = 4.0;
  const pierGeo = new THREE.CylinderGeometry(0.65, 0.78, 1, 10);
  pierGeo.translate(0, 0.5, 0);
  const railBarGeo = new THREE.BoxGeometry(0.12, 0.12, 1);
  geometries.push(pierGeo, railBarGeo);

  for (let i = 0; i <= rampSteps; i++) {
    const t = i / rampSteps;
    const s = rampStartS + (rampEndS - rampStartS) * t;
    const pose = spline.sampleAt(s);
    // Smooth S-curve diverging eastward (-rx) away from the Blue Line viaduct
    const ease = t * t * (3 - 2 * t);
    const latOffset = -5.8 - ease * 64.0;
    const deckY = pose.y * (1 - ease) + 0.35 * ease;

    const cx = pose.x + pose.rx * latOffset;
    const cz = pose.z + pose.rz * latOffset;
    rampPos.push(cx - pose.rx * halfDeck, deckY, cz - pose.rz * halfDeck);
    rampPos.push(cx + pose.rx * halfDeck, deckY, cz + pose.rz * halfDeck);
    if (i < rampSteps) {
      const b = i * 2;
      rampIdx.push(b, b + 3, b + 2, b, b + 1, b + 3);
    }

    // Supporting concrete piers tapering neatly to ground along elevated portion
    if (i % 2 === 0 && deckY > 1.4) {
      const pier = new THREE.Mesh(pierGeo, concreteMat);
      pier.position.set(cx, 0, cz);
      pier.scale.set(1, deckY, 1);
      group.add(pier);
    }
  }
  const rampGeo = new THREE.BufferGeometry();
  rampGeo.setAttribute('position', new THREE.Float32BufferAttribute(rampPos, 3));
  rampGeo.setIndex(rampIdx);
  rampGeo.computeVertexNormals();
  const rampMesh = new THREE.Mesh(rampGeo, concreteMat);
  rampMesh.receiveShadow = true;
  group.add(rampMesh);
  geometries.push(rampGeo);

  // Add subtle ramp side rails & dual track ribbons running straight down the ramp
  for (const rOff of [-2.4, -1.0, 1.0, 2.4]) {
    const rp: number[] = [];
    const ri: number[] = [];
    for (let i = 0; i <= rampSteps; i++) {
      const t = i / rampSteps;
      const s = rampStartS + (rampEndS - rampStartS) * t;
      const pose = spline.sampleAt(s);
      const ease = t * t * (3 - 2 * t);
      const latOffset = -6.2 - ease * 64.0 + rOff;
      const deckY = pose.y * (1 - ease) + 0.35 * ease + 0.12;
      const cx = pose.x + pose.rx * latOffset;
      const cz = pose.z + pose.rz * latOffset;
      rp.push(cx - pose.rx * 0.08, deckY, cz - pose.rz * 0.08);
      rp.push(cx + pose.rx * 0.08, deckY, cz + pose.rz * 0.08);
      if (i < rampSteps) {
        const b = i * 2;
        ri.push(b, b + 3, b + 2, b, b + 1, b + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    g.setIndex(ri);
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, railMat));
    geometries.push(g);
  }

  // Main Muttom / Ambattukavu Maintenance Depot Yard Group anchored parallel to s = 4420m, east side!
  const yardPose = spline.sampleAt(4420);
  const yardGroup = new THREE.Group();
  yardGroup.name = 'muttom-yard-complex';
  yardGroup.position.set(yardPose.x - yardPose.rx * 78, 0, yardPose.z - yardPose.rz * 78);
  yardGroup.rotation.y = yardPose.yaw;

  const yardW = 104;
  const yardL = 420;
  const padGeo = new THREE.PlaneGeometry(yardW, yardL);
  padGeo.rotateX(-Math.PI / 2);
  const pad = new THREE.Mesh(padGeo, ballastMat);
  pad.position.y = 0.22;
  pad.receiveShadow = true;
  yardGroup.add(pad);
  geometries.push(padGeo);

  // Perimeter low concrete yard boundary wall
  const sideWallGeo = new THREE.BoxGeometry(0.6, 2.4, yardL);
  const endWallGeo = new THREE.BoxGeometry(yardW, 2.4, 0.6);
  const wLeft = new THREE.Mesh(sideWallGeo, wallMat);
  wLeft.position.set(-yardW / 2, 1.2, 0);
  const wRight = new THREE.Mesh(sideWallGeo, wallMat);
  wRight.position.set(yardW / 2, 1.2, 0);
  const wSouth = new THREE.Mesh(endWallGeo, wallMat);
  wSouth.position.set(0, 1.2, yardL / 2);
  yardGroup.add(wLeft, wRight, wSouth);
  geometries.push(sideWallGeo, endWallGeo);

  // 10 parallel standard-gauge stabling & inspection tracks + rails + red buffer stops
  const trackCount = 10;
  const trackSpacing = 7.4;
  const trackStartX = -((trackCount - 1) * trackSpacing) * 0.5;
  const railLongGeo = new THREE.BoxGeometry(0.11, 0.14, yardL - 34);
  const trLongGeo = new THREE.BoxGeometry(0.14, 0.18, yardL - 38);
  const bufGeo = new THREE.BoxGeometry(2.3, 1.2, 0.7);
  geometries.push(railLongGeo, trLongGeo, bufGeo);

  for (let i = 0; i < trackCount; i++) {
    const tx = trackStartX + i * trackSpacing;
    for (const dx of [-0.718, 0.718]) {
      const r = new THREE.Mesh(railLongGeo, railMat);
      r.position.set(tx + dx, 0.3, 6);
      yardGroup.add(r);
    }
    const tr = new THREE.Mesh(trLongGeo, thirdRailMat);
    tr.position.set(tx + 1.05, 0.36, 8);
    yardGroup.add(tr);

    const buf = new THREE.Mesh(bufGeo, bufMat);
    buf.position.set(tx, 0.85, yardL / 2 - 14);
    yardGroup.add(buf);
  }

  // Massive Muttom Depot Solar-Roofed Maintenance Workshop & Inspection Shed (spanning tracks 0..5!)
  const shedW = 48;
  const shedL = 148;
  const shedH = 10.6;
  const shedX = trackStartX + 2.5 * trackSpacing;
  const shedZ = 78;

  const shedBodyGeo = new THREE.BoxGeometry(shedW, shedH, shedL);
  const shedBody = new THREE.Mesh(shedBodyGeo, shedWallMat);
  shedBody.position.set(shedX, shedH * 0.5 + 0.2, shedZ);
  shedBody.receiveShadow = true;
  yardGroup.add(shedBody);

  const shedTealBandGeo = new THREE.BoxGeometry(shedW + 0.4, 1.4, shedL + 0.4);
  const shedBand = new THREE.Mesh(shedTealBandGeo, shedTealMat);
  shedBand.position.set(shedX, shedH - 1.1, shedZ);
  yardGroup.add(shedBand);

  const shedRoofGeo = new THREE.BoxGeometry(shedW + 2.6, 0.7, shedL + 2.6);
  const shedRoof = new THREE.Mesh(shedRoofGeo, shedRoofMat);
  shedRoof.position.set(shedX, shedH + 0.5, shedZ);
  yardGroup.add(shedRoof);

  // Iconic massive Muttom Depot rooftop solar PV plant covering the shed roof!
  const shedSolarGeo = new THREE.PlaneGeometry(shedW - 4, shedL - 8);
  shedSolarGeo.rotateX(-Math.PI / 2);
  const shedSolar = new THREE.Mesh(shedSolarGeo, solarMat);
  shedSolar.position.set(shedX, shedH + 0.92, shedZ);
  yardGroup.add(shedSolar);

  // 6 open dark inspection bay doors facing the incoming Ambattukavu ramp!
  const bayGeo = new THREE.PlaneGeometry(4.6, 5.4);
  for (let b = 0; b < 6; b++) {
    const bx = trackStartX + b * trackSpacing;
    const bay = new THREE.Mesh(bayGeo, bayDarkMat);
    bay.position.set(bx, 2.95, shedZ - shedL / 2 - 0.12);
    bay.rotation.y = Math.PI;
    yardGroup.add(bay);
  }

  // Prominent bilingual `MUTTOM DEPOT · മുട്ടം ഡിപ്പോ` fascia banner facing the main Blue Line (west)!
  const shedSignGeo = new THREE.PlaneGeometry(34, 4.2);
  const shedSign = new THREE.Mesh(shedSignGeo, signMat);
  shedSign.position.set(shedX, shedH - 1.1, shedZ - shedL / 2 - 0.32);
  shedSign.rotation.y = Math.PI;
  const shedSignWest = new THREE.Mesh(shedSignGeo, signMat);
  shedSignWest.position.set(shedX - shedW / 2 - 0.32, shedH - 1.1, shedZ);
  shedSignWest.rotation.y = -Math.PI / 2;
  yardGroup.add(shedSign, shedSignWest);

  geometries.push(shedBodyGeo, shedTealBandGeo, shedRoofGeo, shedSolarGeo, bayGeo, shedSignGeo);

  // Operations Control Center (OCC) & Admin Building along the east perimeter (+X inside yardGroup)
  const occGeo = new THREE.BoxGeometry(16, 13.5, 42);
  const occ = new THREE.Mesh(occGeo, shedWallMat);
  occ.position.set(yardW / 2 - 12, 6.75, 22);
  const occGlassGeo = new THREE.BoxGeometry(16.3, 8.2, 36);
  const occGlass = new THREE.Mesh(occGlassGeo, occGlassMat);
  occGlass.position.set(yardW / 2 - 12, 7.6, 22);
  yardGroup.add(occ, occGlass);
  geometries.push(occGeo, occGlassGeo);

  // 5 Parked Spare 3-Coach Alstom Metropolis Trainsets (matching sculpted brushed stainless coaches!)
  const pSculpt = buildSculptedCoachGeos(20.4);
  const pSideTex = makeRealKochiCoachSideTex('A102', 'A002 · DEPOT', false);
  textures.push(pSideTex);
  const pSideMat = new THREE.MeshPhysicalMaterial({
    map: pSideTex,
    roughness: 0.25,
    metalness: 0.56,
    clearcoat: 0.45,
  });
  const pShellMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8dfe2,
    roughness: 0.28,
    metalness: 0.54,
  });
  materials.push(pSideMat, pShellMat);
  geometries.push(
    pSculpt.shellGeo,
    pSculpt.sidePanelGeo,
    pSculpt.skirtGeo,
    pSculpt.noseGeo,
    pSculpt.noseFaceGeo,
    pSculpt.roofPodGeo,
    pSculpt.bellowsGeo
  );

  const parkedConfigs: Array<{ trackIdx: number; zCenter: number }> = [
    { trackIdx: 6, zCenter: -68 },
    { trackIdx: 7, zCenter: -22 },
    { trackIdx: 8, zCenter: 18 },
    { trackIdx: 9, zCenter: -50 },
    { trackIdx: 2, zCenter: -26 }, // peeking right out toward the inspection shed!
  ];
  for (const cfg of parkedConfigs) {
    const tx = trackStartX + cfg.trackIdx * trackSpacing;
    const tg = new THREE.Group();
    tg.position.set(tx, 0.3, cfg.zCenter);
    for (let ci = -1; ci <= 1; ci++) {
      const cz = ci * 21.8;
      const cg = new THREE.Group();
      cg.position.set(0, 0, cz);
      const shell = new THREE.Mesh(pSculpt.shellGeo, pShellMat);
      const flank = new THREE.Mesh(pSculpt.sidePanelGeo, pSideMat);
      const skirt = new THREE.Mesh(pSculpt.skirtGeo, bayDarkMat);
      skirt.position.y = 0.86;
      cg.add(shell, flank, skirt);
      for (const pz of [-5.2, 5.2]) {
        const pod = new THREE.Mesh(pSculpt.roofPodGeo, fleetRoofPodMat);
        pod.position.set(0, 3.88, pz);
        cg.add(pod);
      }
      if (ci === 1 || ci === -1) {
        const cab = new THREE.Group();
        cab.position.set(0, 0, ci === 1 ? 10.0 : -10.0);
        if (ci === -1) cab.rotation.y = Math.PI;
        cab.add(
          new THREE.Mesh(pSculpt.noseGeo, shedTealMat),
          new THREE.Mesh(pSculpt.noseFaceGeo, fleetFrontMat)
        );
        cg.add(cab);
      }
      tg.add(cg);
      if (ci < 1) {
        const bel = new THREE.Mesh(pSculpt.bellowsGeo, fleetBellowsMat);
        bel.position.set(0, 0, cz + 10.9);
        tg.add(bel);
      }
    }
    yardGroup.add(tg);
  }

  // 6 High-Mast Yard Floodlight Towers illuminating Muttom Depot at Night & Monsoon!
  const mastGeo = new THREE.CylinderGeometry(0.2, 0.36, 19, 8);
  mastGeo.translate(0, 9.5, 0);
  const floodGeo = new THREE.BoxGeometry(2.6, 0.65, 0.9);
  geometries.push(mastGeo, floodGeo);
  for (const [mx, mz] of [
    [yardW / 2 - 4, -120],
    [yardW / 2 - 4, -20],
    [yardW / 2 - 4, 95],
    [-yardW / 2 + 4, -120],
    [-yardW / 2 + 4, 80],
    [0, -165],
  ]) {
    const mast = new THREE.Mesh(mastGeo, lampPoleMat);
    mast.position.set(mx, 0.2, mz);
    const bulb = new THREE.Mesh(floodGeo, lampBulbMat);
    bulb.position.set(mx, 19.1, mz);
    yardGroup.add(mast, bulb);
  }

  group.add(yardGroup);

  function setWeather(mode: WeatherMode): void {
    if (mode === 'night') {
      lampBulbMat.emissiveIntensity = 4.2;
      occGlassMat.emissiveIntensity = 1.1;
    } else if (mode === 'monsoon') {
      lampBulbMat.emissiveIntensity = 2.4;
      occGlassMat.emissiveIntensity = 0.55;
    } else {
      lampBulbMat.emissiveIntensity = 0.2;
      occGlassMat.emissiveIntensity = 0.14;
    }
  }

  function dispose(): void {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  }

  return { group, setWeather, dispose };
}

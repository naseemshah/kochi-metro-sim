// SPDX-License-Identifier: GPL-3.0-or-later
// Procedural sculpted Alstom Metropolis coach shell, rounded cantrail roof, and aerodynamic curved nose
// modeled closely after real Kochi Metro rolling stock proportions (no sharp box silhouettes).

import * as THREE from 'three';

export interface SculptedCoachGeos {
  shellGeo: THREE.BufferGeometry; // full side/roof curved body (clean brushed stainless + UVs)
  sidePanelGeo: THREE.BufferGeometry; // slightly proud curved flank panels for crisp door/window livery
  skirtGeo: THREE.BufferGeometry; // dark recessed underframe chassis skirt
  noseGeo: THREE.BufferGeometry; // lofted aerodynamic curved turquoise fiberglass nose shell
  noseFaceGeo: THREE.BufferGeometry; // curved contoured front mask receiving front texture UVs 0..1
  roofPodGeo: THREE.BufferGeometry; // beveled low-profile aerodynamic HVAC pod
  bellowsGeo: THREE.BufferGeometry; // sculpted rounded-corner accordion gangway
}

/**
 * Evaluates a point on the rounded Alstom Metropolis cross-section (centered on X = 0).
 * Bottom starts at y = 0.96, max width = 2.70 (±1.35), smooth arched roof crowns at y = 3.92.
 */
function sampleProfile(u: number): [number, number] {
  // u in [0, 1] around right-side skirt -> right wall -> cantrail -> roof arch -> left wall -> left skirt
  const halfW = 1.35;
  const pts: Array<[number, number]> = [
    [1.24, 0.96],
    [1.33, 1.28],
    [halfW, 1.56],
    [halfW, 2.35],
    [halfW, 3.12],
    [1.32, 3.36],
    [1.24, 3.55],
    [1.06, 3.72],
    [0.74, 3.84],
    [0.36, 3.90],
    [0.0, 3.92],
    [-0.36, 3.90],
    [-0.74, 3.84],
    [-1.06, 3.72],
    [-1.24, 3.55],
    [-1.32, 3.36],
    [-halfW, 3.12],
    [-halfW, 2.35],
    [-halfW, 1.56],
    [-1.33, 1.28],
    [-1.24, 0.96],
  ];
  const idx = u * (pts.length - 1);
  const i0 = Math.min(pts.length - 2, Math.floor(idx));
  const f = idx - i0;
  return [pts[i0][0] + (pts[i0 + 1][0] - pts[i0][0]) * f, pts[i0][1] + (pts[i0 + 1][1] - pts[i0][1]) * f];
}

function createExtrudedProfile(lengthM: number, scaleXZ = 1, yOffset = 0, profilePts = 21): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const zSegs = 2;
  const halfL = lengthM * 0.5;

  for (let iz = 0; iz <= zSegs; iz++) {
    const fz = iz / zSegs;
    const z = -halfL + fz * lengthM;
    for (let ip = 0; ip < profilePts; ip++) {
      const u = ip / (profilePts - 1);
      const [px, py] = sampleProfile(u);
      pos.push(px * scaleXZ, py + yOffset, z);
      // Map vertical coordinate cleanly bottom->top for livery projection
      uv.push(fz, (py - 0.96) / (3.92 - 0.96));
    }
  }
  for (let iz = 0; iz < zSegs; iz++) {
    const rowA = iz * profilePts;
    const rowB = (iz + 1) * profilePts;
    for (let ip = 0; ip < profilePts - 1; ip++) {
      const a = rowA + ip;
      const b = rowA + ip + 1;
      const c = rowB + ip + 1;
      const d = rowB + ip;
      idx.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates clean left+right rounded side flank panels with exact 0..1 UVs running front-to-back
 * and bottom-to-cantrail so door/window livery maps crisp and distortion-free on BOTH sides!
 */
function createCoachSideLiveryGeo(lengthM: number): THREE.BufferGeometry {
  const halfL = lengthM * 0.5;
  // Side flank spans y = 1.00 .. 3.55, subtly bowing inward at lower skirt & upper cantrail
  const flankPts: Array<[number, number, number]> = [
    [1.255, 1.00, 0.0],
    [1.340, 1.30, 0.10],
    [1.356, 1.58, 0.20],
    [1.356, 2.38, 0.49],
    [1.356, 3.12, 0.77],
    [1.326, 3.36, 0.89],
    [1.246, 3.56, 1.00],
  ];
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (const side of [1, -1]) {
    const base = pos.length / 3;
    const zSteps = 2;
    for (let iz = 0; iz <= zSteps; iz++) {
      const fz = iz / zSteps;
      const z = -halfL + fz * lengthM;
      for (const [ax, ay, v] of flankPts) {
        pos.push(side * ax, ay, z);
        uv.push(side === 1 ? 1 - fz : fz, v);
      }
    }
    const pLen = flankPts.length;
    for (let iz = 0; iz < zSteps; iz++) {
      const rA = base + iz * pLen;
      const rB = base + (iz + 1) * pLen;
      for (let ip = 0; ip < pLen - 1; ip++) {
        const a = rA + ip;
        const b = rA + ip + 1;
        const c = rB + ip + 1;
        const d = rB + ip;
        if (side === 1) idx.push(a, b, c, a, c, d);
        else idx.push(a, c, b, a, d, c);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Multi-station lofted aerodynamic curved fiberglass nose (matching kmrl_hero.webp & kmrl_shutter.jpg!):
 * - Smoothly joins coach rounded cross-section at z = 0
 * - Curves cheeks gracefully inward & sweeps crown smoothly back-and-down
 * - Soft forward belly bulge for curved laminated panoramic windshield look
 */
function createAerodynamicNoseShell(lengthM = 1.65): THREE.BufferGeometry {
  const rings = 10;
  const profilePts = 21;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let ir = 0; ir <= rings; ir++) {
    const t = ir / rings; // 0 = flush at coach end, 1 = nose tip plane
    // Smooth cosine taper for voluptuous rounded cheeks & roof brow (zero sharp edges!)
    const ease = 1 - Math.cos(t * Math.PI * 0.5);
    const widthScale = 1 - 0.14 * Math.pow(t, 1.55);
    const topDrop = 0.24 * Math.pow(t, 1.75);
    const botLift = 0.08 * Math.pow(t, 1.4);

    for (let ip = 0; ip < profilePts; ip++) {
      const u = ip / (profilePts - 1);
      const [bx, by] = sampleProfile(u);
      const yNorm = (by - 0.96) / (3.92 - 0.96); // 0 bottom .. 1 crown
      const xAbs = Math.abs(bx) / 1.35;

      // Raked forehead: upper nose slopes gracefully backward like Alstom Metropolis cab
      const rakeZ = -0.52 * Math.pow(Math.max(0, yNorm - 0.18), 1.45) * ease;
      // Subtle convex front nose bulge (keeps cheeks rounded into front face)
      const bulgeZ = 0.22 * (1 - xAbs * xAbs) * Math.sin(t * Math.PI * 0.72);
      const z = t * lengthM + rakeZ + bulgeZ;

      const x = bx * widthScale * (1 - 0.08 * Math.pow(yNorm, 3) * t);
      const y = by - topDrop * yNorm + botLift * (1 - yNorm);
      pos.push(x, y, z);
      uv.push(u, t);
    }
  }
  for (let ir = 0; ir < rings; ir++) {
    const rA = ir * profilePts;
    const rB = (ir + 1) * profilePts;
    for (let ip = 0; ip < profilePts - 1; ip++) {
      const a = rA + ip;
      const b = rA + ip + 1;
      const c = rB + ip + 1;
      const d = rB + ip;
      idx.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Curved contoured front mask sitting seamlessly across the lofted nose front ring (`t = 1`),
 * receiving exact `0..1` UVs for the glossy black U-bezel, amber LED display, river name, and teardrop chevron lights!
 */
function createCurvedNoseFaceGeo(lengthM = 1.65): THREE.BufferGeometry {
  const cols = 14;
  const rows = 14;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let iy = 0; iy <= rows; iy++) {
    const v = iy / rows; // 0 bottom (1.04) .. 1 top (3.68)
    const y = 1.04 + v * 2.64;
    // Match exact rounded crown pinch of sampleProfile(u) * 0.86 at nose tip
    const topPinch = v > 0.72 ? 1 - 0.56 * Math.pow((v - 0.72) / 0.28, 1.8) : 1;
    const botPinch = v < 0.14 ? 0.9 + 0.1 * (v / 0.14) : 1;
    const halfSpan = 1.155 * topPinch * botPinch;

    const ease = 1;
    const yNorm = (y - 0.96) / (3.92 - 0.96);
    const rakeZ = -0.52 * Math.pow(Math.max(0, yNorm - 0.18), 1.45) * ease;

    for (let ix = 0; ix <= cols; ix++) {
      const u = ix / cols;
      const xn = (u - 0.5) * 2; // -1 .. +1
      const x = xn * halfSpan;
      // Convex dome bulge wraps around the nose cheeks seamlessly!
      const bulgeZ = 0.24 * (1 - xn * xn * 0.92);
      const z = lengthM + rakeZ + bulgeZ + 0.015;
      pos.push(x, y, z);
      uv.push(u, v);
    }
  }
  const stride = cols + 1;
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      idx.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Low-profile chamfered aerodynamic HVAC roof pod (replaces boxy roof bricks). */
function createRoundedPodGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const hw = 0.96;
  const h = 0.28;
  s.moveTo(-hw, 0);
  s.lineTo(-hw * 0.78, h);
  s.quadraticCurveTo(0, h + 0.1, hw * 0.78, h);
  s.lineTo(hw, 0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 4.5,
    bevelEnabled: true,
    bevelSize: 0.08,
    bevelThickness: 0.16,
    bevelSegments: 2,
  });
  g.translate(0, 0, -2.25);
  return g;
}

/** Rounded-shoulder accordion gangway bellows matching the curved coach cross-section. */
function createSculptedBellowsGeo(depthM = 1.05): THREE.BufferGeometry {
  const geo = createExtrudedProfile(depthM, 0.955, -0.02);
  // Subtle darker rubber corrugation feel comes from bellows material
  return geo;
}

export function buildSculptedCoachGeos(bodyLengthM = 20.6): SculptedCoachGeos {
  return {
    shellGeo: createExtrudedProfile(bodyLengthM, 1.0, 0),
    sidePanelGeo: createCoachSideLiveryGeo(bodyLengthM),
    skirtGeo: new THREE.BoxGeometry(2.38, 0.34, bodyLengthM - 0.6),
    noseGeo: createAerodynamicNoseShell(1.62),
    noseFaceGeo: createCurvedNoseFaceGeo(1.62),
    roofPodGeo: createRoundedPodGeo(),
    bellowsGeo: createSculptedBellowsGeo(1.18),
  };
}

/**
 * Photo-accurate brushed stainless steel Kochi Metro Alstom Metropolis flank texture
 * matching kmrl_hero.webp, kmrl_shutter.jpg & ie_kochi_coach.jpg:
 * - Satin brushed aluminium/stainless steel body (NO heavy turquoise or yellow side stripes!)
 * - Glossy black top cantrail header bar with crisp white coach number (`A109`/`B109`/`C109`)
 * - 3 full-height stainless double sliding door bays with narrow vertical rounded windows
 * - 2 wide discrete dark-tinted rounded passenger windows BETWEEN doors with black gaskets
 * - Subtle brushed horizontal weld seams & tiny lower car stencil (`A009 · PERIYAR`)
 */
export function makeRealKochiCoachSideTex(
  coachCode: string,
  carLabel: string,
  isNightLit = false
): THREE.CanvasTexture {
  const w = 1024;
  const h = 384;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Satin brushed stainless steel metallic vertical gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#eef2f3');
  grad.addColorStop(0.14, '#dfe4e7');
  grad.addColorStop(0.45, '#cfd6da');
  grad.addColorStop(0.75, '#c1c8cc');
  grad.addColorStop(1, '#a9b1b6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal brushed stainless grain
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  for (let y = 0; y < h; y += 3) {
    if ((y * 7) % 5 === 0) ctx.fillRect(0, y, w, 1);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.04)';
  for (let y = 2; y < h; y += 6) {
    ctx.fillRect(0, y, w, 1);
  }

  // Glossy black cantrail header stripe running flush along top curve (kmrl_shutter.jpg `C109`!)
  ctx.fillStyle = '#11161c';
  ctx.fillRect(0, 0, w, 58);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 30px Inter, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(coachCode, 28, 30);
  ctx.textAlign = 'right';
  ctx.fillText(coachCode, w - 28, 30);

  // Thin crisp brushed trim strip below cantrail
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 58, w, 5);

  // Helper: realistic dark-tinted rounded passenger window with interior glow at night
  const drawWindow = (x: number, y: number, ww: number, wh: number) => {
    ctx.fillStyle = '#1a222a';
    ctx.beginPath();
    ctx.roundRect(x - 4, y - 4, ww + 8, wh + 8, 12);
    ctx.fill();
    const wg = ctx.createLinearGradient(x, y, x, y + wh);
    if (isNightLit) {
      wg.addColorStop(0, '#ffe8b5');
      wg.addColorStop(0.55, '#ffd480');
      wg.addColorStop(1, '#d1a45b');
    } else {
      wg.addColorStop(0, '#1f3644');
      wg.addColorStop(0.35, '#0f1f28');
      wg.addColorStop(1, '#081117');
    }
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.roundRect(x, y, ww, wh, 9);
    ctx.fill();
    // Subtle sky sheen stripe on glass
    if (!isNightLit) {
      ctx.fillStyle = 'rgba(200,235,255,0.12)';
      ctx.fillRect(x + 8, y + 6, ww - 16, 18);
    }
  };

  // 3 pairs of tall flush stainless sliding double doors (positions evenly match real DMC/TC layout!)
  const doorCenters = [192, 512, 832];
  for (const dc of doorCenters) {
    const dw = 124;
    const dx = dc - dw / 2;
    const dy = 74;
    const dh = 286;

    // Slight flush door recess frame
    ctx.fillStyle = '#b4bcc2';
    ctx.fillRect(dx - 3, dy - 3, dw + 6, dh + 6);
    ctx.fillStyle = '#d7dde1';
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(dx, dy, dw, dh);

    // Tall vertical black rubber center seam
    ctx.fillStyle = '#111820';
    ctx.fillRect(dc - 3, dy, 6, dh);

    // Two narrow vertical door glass panels
    drawWindow(dx + 12, dy + 22, 38, 128);
    drawWindow(dc + 12, dy + 22, 38, 128);
  }

  // Discrete wide dark-tinted passenger windows strictly BETWEEN doors (exact ie_kochi_coach.jpg look!)
  drawWindow(32, 98, 72, 118); // end bay left
  drawWindow(286, 98, 134, 118); // bay 1
  drawWindow(604, 98, 134, 118); // bay 2
  drawWindow(920, 98, 72, 118); // end bay right

  // Small crisp dark stencil car number & river name on clean lower brushed stainless flank!
  ctx.fillStyle = '#1e293b';
  ctx.font = '800 21px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(carLabel, 353, 272);
  ctx.textAlign = 'center';
  ctx.font = '700 18px Inter, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(coachCode, 671, 272);

  // Subtle lower stainless rub rail & dark underframe skirt shadow line
  ctx.fillStyle = '#273138';
  ctx.fillRect(0, h - 22, w, 22);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

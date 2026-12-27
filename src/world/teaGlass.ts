// SPDX-License-Identifier: GPL-3.0-or-later
//
// A glass of chaya on a steel saucer, for the cab desk. The surface leans with the train, touches the
// rim when it spills, and what is lost runs down the outside and stays on the saucer.
import * as THREE from 'three';
import { canvasTexture, seededRandom } from './geoKit';

export interface TeaGlassState {
  /** Per cent left. */
  tea: number;
  /** Tilt in radians: back towards the driver, and to the left. */
  along: number;
  across: number;
  spilling: boolean;
  /** 1 just poured, 0 cold. */
  heat: number;
}

export interface TeaGlass {
  /** Its origin is the middle of the saucer's foot, +Z towards the driver. */
  group: THREE.Group;
  update: (st: TeaGlassState, dt: number) => void;
  dispose: () => void;
}

const H = 0.125;
const BASE = 0.012;
const FLOOR_Y = BASE + 0.009;
const RIM_Y = BASE + H;
/** Height of a full glass: a finger's breadth is missing at the top. */
const FULL_Y = RIM_Y - 0.009;
const radiusAt = (y: number): number => 0.033 + 0.012 * ((y - BASE) / H);
const SEG = 40;
/** The tilt that really spills is only a few millimetres, so it is drawn larger than it is. */
const SHOW = 2.3;
const DROPS = 28;
const PUFFS = 9;

export function buildTeaGlass(std: (p: THREE.MeshStandardMaterialParameters) => THREE.MeshStandardMaterial): TeaGlass {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const add = (g: THREE.BufferGeometry, m: THREE.Material, order = 0): THREE.Mesh => {
    geos.push(g);
    const o = new THREE.Mesh(g, m);
    o.renderOrder = order;
    group.add(o);
    return o;
  };
  const lathe = (pts: Array<[number, number]>): THREE.LatheGeometry => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), SEG);

  // Rubber mat, then the saucer
  add(new THREE.CylinderGeometry(0.083, 0.083, 0.003, SEG), std({ color: 0x16191b, roughness: 0.95 })).position.y = 0.0015;
  add(
    lathe([[0, 0.006], [0.044, 0.006], [0.05, 0.007], [0.07, 0.0125], [0.076, 0.0165], [0.0775, 0.0158], [0.071, 0.0105], [0.05, 0.004], [0, 0.003]]),
    std({ color: 0xd3d8da, roughness: 0.24, metalness: 0.85, side: THREE.DoubleSide })
  );
  const teaColor = 0xb06a34;
  const puddle = add(new THREE.CircleGeometry(1, SEG).rotateX(-Math.PI / 2), std({ color: 0x9c5a2a, roughness: 0.12 }));

  // The tea: a side wall and a top, both reshaped every frame
  const RINGS = 4;
  const body = new THREE.BufferGeometry();
  const bodyPos = new THREE.BufferAttribute(new Float32Array((SEG + 1) * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const bodyNor = new Float32Array((SEG + 1) * 2 * 3);
  const top = new THREE.BufferGeometry();
  const topPos = new THREE.BufferAttribute(new Float32Array((1 + SEG * RINGS) * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const topNor = new THREE.BufferAttribute(new Float32Array((1 + SEG * RINGS) * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const topCol = new Float32Array((1 + SEG * RINGS) * 3);
  const bodyIdx: number[] = [];
  const topIdx: number[] = [];
  const cos = Array.from({ length: SEG + 1 }, (_, i) => Math.cos((i / SEG) * Math.PI * 2));
  const sin = Array.from({ length: SEG + 1 }, (_, i) => Math.sin((i / SEG) * Math.PI * 2));
  for (let i = 0; i <= SEG; i++) {
    for (const k of [0, 1]) bodyNor.set([cos[i], 0, sin[i]], (i * 2 + k) * 3);
    if (i < SEG) bodyIdx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  // Froth gathers at the edge; the middle is darker
  const froth = new THREE.Color(0xe0b083);
  const deep = new THREE.Color(teaColor);
  const c = new THREE.Color();
  const rnd = seededRandom(5);
  topCol.set(deep.toArray(), 0);
  for (let r = 0; r < RINGS; r++) {
    for (let i = 0; i < SEG; i++) {
      c.copy(deep).lerp(froth, Math.min(1, [0.1, 0.3, 0.75, 1][r] * (0.75 + rnd() * 0.5)));
      topCol.set(c.toArray(), (1 + r * SEG + i) * 3);
      const j = (i + 1) % SEG;
      if (r === 0) topIdx.push(0, 1 + j, 1 + i);
      else {
        const a = 1 + (r - 1) * SEG;
        topIdx.push(a + i, a + j, a + SEG + i, a + j, a + SEG + j, a + SEG + i);
      }
    }
  }
  body.setAttribute('position', bodyPos);
  body.setAttribute('normal', new THREE.BufferAttribute(bodyNor, 3));
  body.setIndex(bodyIdx);
  top.setAttribute('position', topPos);
  top.setAttribute('normal', topNor);
  top.setAttribute('color', new THREE.BufferAttribute(topCol, 3));
  top.setIndex(topIdx);
  const bodyMesh = add(body, std({ color: teaColor, roughness: 0.35, side: THREE.DoubleSide }));
  const topMesh = add(top, std({ vertexColors: true, roughness: 0.4, side: THREE.DoubleSide }));
  bodyMesh.frustumCulled = topMesh.frustumCulled = false;

  // The glass round it, thick at the foot. Drawn after the windscreen, which is behind it.
  const glassMat = std({ color: 0xe8f6f4, transparent: true, opacity: 0.2, roughness: 0.04, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 });
  add(lathe([[0, BASE], [radiusAt(BASE) + 0.002, BASE], [radiusAt(RIM_Y) + 0.002, RIM_Y]]), glassMat, 7);
  add(new THREE.CylinderGeometry(radiusAt(FLOOR_Y), radiusAt(BASE), FLOOR_Y - BASE, SEG).translate(0, (FLOOR_Y + BASE) / 2, 0), glassMat, 7);
  add(
    new THREE.TorusGeometry(radiusAt(RIM_Y) + 0.001, 0.0013, 8, SEG).rotateX(Math.PI / 2).translate(0, RIM_Y, 0),
    std({ color: 0xf2fbfa, transparent: true, opacity: 0.75, roughness: 0.05, depthWrite: false }),
    8
  );
  // Vertical glints that show the round shape against a dark cab
  const glint = canvasTexture(256, 8, (g) => {
    g.clearRect(0, 0, 256, 8);
    for (const [x, w, a] of [[52, 7, 0.75], [66, 2, 0.4], [150, 3, 0.3], [206, 5, 0.5]]) {
      g.fillStyle = `rgba(255,255,255,${a})`;
      g.fillRect(x, 0, w, 8);
    }
  });
  const runs = canvasTexture(512, 128, (g) => {
    const r = seededRandom(23);
    for (let i = 0; i < 26; i++) {
      const x = r() * 512;
      const len = 30 + r() * 98;
      const w = 3 + r() * 7;
      g.fillStyle = `rgba(150,86,40,${0.4 + r() * 0.45})`;
      g.beginPath();
      g.roundRect(x, -8, w, len, w / 2);
      g.fill();
      g.beginPath();
      g.arc(x + w / 2, len - 8, w * 0.8, 0, 7);
      g.fill();
    }
  });
  texs.push(glint, runs);
  const wrap = (lift: number): THREE.CylinderGeometry =>
    new THREE.CylinderGeometry(radiusAt(RIM_Y) + lift, radiusAt(BASE) + lift, H, SEG, 1, true).translate(0, BASE + H / 2, 0);
  add(wrap(0.0024), std({ map: glint, transparent: true, opacity: 0.55, roughness: 0.1, depthWrite: false }), 9);
  const runMat = std({ map: runs, transparent: true, opacity: 0, roughness: 0.15, depthWrite: false });
  add(wrap(0.0028), runMat, 9);

  // Drops over the rim
  const dropGeo = new THREE.SphereGeometry(0.0026, 8, 6);
  geos.push(dropGeo);
  const drops = new THREE.InstancedMesh(dropGeo, std({ color: teaColor, roughness: 0.15 }), DROPS);
  drops.frustumCulled = false;
  group.add(drops);
  const drop = Array.from({ length: DROPS }, () => ({ p: new THREE.Vector3(0, -9, 0), v: new THREE.Vector3(), on: false }));
  let nextDrop = 0;
  let sinceDrop = 0;

  // Steam
  const soft = canvasTexture(64, 64, (g) => {
    const s = g.createRadialGradient(32, 32, 1, 32, 32, 31);
    s.addColorStop(0, 'rgba(255,255,255,0.8)');
    s.addColorStop(0.5, 'rgba(255,255,255,0.28)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, 64, 64);
  });
  texs.push(soft);
  const puffGeo = new THREE.PlaneGeometry(1, 1);
  const puffs = Array.from({ length: PUFFS }, (_, i) => {
    const m = new THREE.MeshBasicMaterial({ map: soft, transparent: true, opacity: 0, depthWrite: false, color: 0xf3f6f6 });
    mats.push(m);
    return { mesh: add(puffGeo, m, 10), at: i / PUFFS, turn: i * 2.4 };
  });

  const mat4 = new THREE.Matrix4();
  const n = new THREE.Vector3();
  let time = 0;
  let shownLoss = 0;

  function update(st: TeaGlassState, dt: number): void {
    time += dt;
    const level = FLOOR_Y + (FULL_Y - FLOOR_Y) * (st.tea / 100);
    // The surface is high towards the driver under power, and on the left in a right-hand curve
    const sx = -Math.tan(Math.max(-0.4, Math.min(0.4, st.across * SHOW)));
    const sz = Math.tan(Math.max(-0.4, Math.min(0.4, st.along * SHOW)));
    const full = st.tea > 0.5;
    bodyMesh.visible = topMesh.visible = full;
    if (full) {
      const at = (x: number, z: number): number => Math.max(FLOOR_Y + 0.0005, Math.min(RIM_Y + 0.0006, level + x * sx + z * sz));
      n.set(-sx, 1, -sz).normalize();
      for (let i = 0; i <= SEG; i++) {
        const r0 = radiusAt(FLOOR_Y) - 0.0006;
        const guess = radiusAt(level) - 0.0006;
        const y = at(cos[i] * guess, sin[i] * guess);
        const r = radiusAt(y) - 0.0006;
        bodyPos.setXYZ(i * 2, cos[i] * r0, FLOOR_Y, sin[i] * r0);
        bodyPos.setXYZ(i * 2 + 1, cos[i] * r, y, sin[i] * r);
        if (i === SEG) continue;
        for (let k = 0; k < RINGS; k++) {
          const q = (r * (k + 1)) / RINGS;
          topPos.setXYZ(1 + k * SEG + i, cos[i] * q, at(cos[i] * q, sin[i] * q), sin[i] * q);
          topNor.setXYZ(1 + k * SEG + i, n.x, n.y, n.z);
        }
      }
      topPos.setXYZ(0, 0, at(0, 0), 0);
      topNor.setXYZ(0, n.x, n.y, n.z);
      bodyPos.needsUpdate = topPos.needsUpdate = topNor.needsUpdate = true;
    }

    // What has gone is on the outside of the glass and in the saucer; a new try starts clean
    const lost = 100 - st.tea;
    shownLoss = lost < shownLoss - 0.5 ? lost : shownLoss + (lost - shownLoss) * Math.min(1, dt * 1.5);
    runMat.opacity = Math.min(0.95, shownLoss / 14);
    const pool = Math.min(1, Math.sqrt(shownLoss / 35));
    puddle.visible = shownLoss > 0.3;
    puddle.scale.setScalar(0.034 + 0.035 * pool);
    puddle.position.y = 0.0075 + 0.0045 * pool;

    sinceDrop += dt;
    const dir = Math.atan2(sz, sx);
    if (st.spilling && sinceDrop > 0.045) {
      sinceDrop = 0;
      const d = drop[nextDrop++ % DROPS];
      const a = dir + (Math.random() - 0.5) * 0.9;
      const r = radiusAt(RIM_Y) + 0.004;
      d.p.set(Math.cos(a) * r, RIM_Y, Math.sin(a) * r);
      d.v.set(Math.cos(a) * 0.06, 0.05 + Math.random() * 0.1, Math.sin(a) * 0.06);
      d.on = true;
    }
    drop.forEach((d, i) => {
      if (d.on) {
        d.v.y -= 2.4 * dt; // slower than real, so that it can be seen
        d.p.addScaledVector(d.v, dt);
        if (d.p.y < 0.012) d.on = false;
      }
      mat4.makeScale(d.on ? 1 : 0, d.on ? 1.5 : 0, d.on ? 1 : 0).setPosition(d.p);
      drops.setMatrixAt(i, mat4);
    });
    drops.instanceMatrix.needsUpdate = true;

    for (const p of puffs) {
      const t = (p.at + time * 0.23) % 1;
      const w = 0.03 + 0.055 * t;
      p.mesh.position.set(Math.sin(time * 0.9 + p.turn) * 0.012 * (0.4 + t) + st.across * -0.12 * t, level + 0.008 + t * 0.15, 0.004 + Math.cos(p.turn) * 0.01);
      p.mesh.scale.set(w, w * 1.7, 1);
      p.mesh.rotation.z = p.turn + time * 0.2;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = full ? 0.5 * st.heat * Math.sin(Math.PI * t) ** 1.2 : 0;
    }
  }

  return {
    group,
    update,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
      drops.dispose();
    },
  };
}

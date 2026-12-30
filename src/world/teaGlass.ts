// SPDX-License-Identifier: GPL-3.0-or-later
//
// A glass of chaya on a steel saucer, for the cab desk. The surface is the one the rules work out: tea goes
// over where it stands above the rim. A little clings to the glass and runs down that side of it; thrown hard, it
// pours over as a sheet that thins and tears on its way to the saucer.
import * as THREE from 'three';
import { GLASS, SLOSH, glassRadius as radiusAt, teaLevel } from '../sim/teaSlosh';
import { canvasTexture, seededRandom } from './geoKit';

export interface TeaGlassState {
  /** Per cent left. */
  tea: number;
  /** Slope of the surface: up towards the driver, and up towards the left. */
  along: number;
  across: number;
  /** Per cent of the glass going over the rim each second. */
  flow: number;
  /** 1 just poured, 0 cold. */
  heat: number;
}

export interface TeaGlass {
  /** Its origin is the middle of the saucer's foot, +Z towards the driver. */
  group: THREE.Group;
  update: (st: TeaGlassState, dt: number) => void;
  dispose: () => void;
}

const { footY: BASE, floorY: FLOOR_Y, rimY: RIM_Y } = GLASS;
const H = RIM_Y - BASE;
const SEG = 40;
/** Steps down the outside of the glass, for tea on its way to the saucer. */
const DOWN = 12;
const DROPS = 48;
/** The pouring sheet: rows from the rim to the saucer, and how often what leaves the rim is noted, per second. */
const FALL_ROWS = 18;
const STRIPS = 96;
const FALL_RATE = 60;
/** Tea standing higher than this over the rim, m, lets go of the glass instead of clinging to it. */
const CLINGS = 0.0011;
/** Size of the saucer against the one drawn below: wide enough to catch what a wide rim pours. */
const SAUCER = 1.05;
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
  add(new THREE.CylinderGeometry(0.083 * SAUCER, 0.083 * SAUCER, 0.003, SEG), std({ color: 0x16191b, roughness: 0.95 })).position.y = 0.0015;
  add(
    lathe([[0, 0.006], [0.044, 0.006], [0.05, 0.007], [0.07, 0.0125], [0.076, 0.0165], [0.0775, 0.0158], [0.071, 0.0105], [0.05, 0.004], [0, 0.003]]).scale(SAUCER, 1, SAUCER),
    std({ color: 0xd3d8da, roughness: 0.24, metalness: 0.85, side: THREE.DoubleSide })
  );
  const teaColor = 0xb06a34;
  const puddle = add(new THREE.CircleGeometry(1, SEG).rotateX(-Math.PI / 2), std({ color: 0x9c5a2a, roughness: 0.12 }));

  // The tea: a side wall and a top, both reshaped every frame
  const RINGS = 8;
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
      c.copy(deep).lerp(froth, Math.min(1, (0.08 + 0.92 * ((r + 1) / RINGS) ** 2.4) * (0.75 + rnd() * 0.5)));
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
  const wrap = (lift: number, down = 1): THREE.CylinderGeometry =>
    new THREE.CylinderGeometry(radiusAt(RIM_Y) + lift, radiusAt(BASE) + lift, H, SEG, down, true).translate(0, BASE + H / 2, 0);
  add(wrap(0.0024), std({ map: glint, transparent: true, opacity: 0.55, roughness: 0.1, depthWrite: false }), 9);
  // Each strip of the outside is wet as far down as the tea has run there
  const runGeo = wrap(0.0028, DOWN);
  const runPos = runGeo.getAttribute('position');
  const runCol = new THREE.BufferAttribute(new Float32Array(runPos.count * 4).fill(1), 4).setUsage(THREE.DynamicDrawUsage);
  runGeo.setAttribute('color', runCol);
  const runOf = Array.from({ length: runPos.count }, (_, i) => ({
    strip: Math.round((Math.atan2(runPos.getZ(i), runPos.getX(i)) / (Math.PI * 2)) * SEG + SEG) % SEG,
    down: (RIM_Y - runPos.getY(i)) / H,
  }));
  add(runGeo, std({ map: runs, vertexColors: true, transparent: true, roughness: 0.15, depthWrite: false }), 9);
  /** For each strip: how much tea went over there, 0 to 1, and how far down it has come. */
  const wet = new Float32Array(SEG);
  const front = new Float32Array(SEG);

  // The pouring sheet. Each row shows what left the rim that long ago, so it falls away when the flow stops.
  const stripX = Array.from({ length: STRIPS }, (_, i) => Math.cos((i / STRIPS) * Math.PI * 2));
  const stripZ = Array.from({ length: STRIPS }, (_, i) => Math.sin((i / STRIPS) * Math.PI * 2));
  const fallSec = Math.sqrt((2 * (RIM_Y - 0.011)) / SLOSH.gravity);
  const NOTES = Math.ceil(fallSec * FALL_RATE) + 3;
  const depthNote = new Float32Array(NOTES * STRIPS);
  const speedNote = new Float32Array(NOTES * STRIPS).fill(0.04);
  let noteAt = 0;
  let noteDue = 0;
  let falling = 0;
  const sheet = new THREE.BufferGeometry();
  const sheetPos = new THREE.BufferAttribute(new Float32Array(STRIPS * FALL_ROWS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const sheetCol = new THREE.BufferAttribute(new Float32Array(STRIPS * FALL_ROWS * 4).fill(1), 4).setUsage(THREE.DynamicDrawUsage);
  const sheetIdx: number[] = [];
  for (let k = 0; k < FALL_ROWS - 1; k++) {
    for (let i = 0; i < STRIPS; i++) {
      const j = (i + 1) % STRIPS;
      const [a, b] = [k * STRIPS, (k + 1) * STRIPS];
      sheetIdx.push(a + i, a + j, b + i, a + j, b + j, b + i);
    }
  }
  sheet.setAttribute('position', sheetPos);
  sheet.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(STRIPS * FALL_ROWS * 3), 3));
  sheet.setAttribute('color', sheetCol);
  sheet.setIndex(sheetIdx);
  const sheetMesh = add(sheet, std({ color: 0xb8713a, vertexColors: true, transparent: true, roughness: 0.18, side: THREE.DoubleSide, depthWrite: false }), 9);
  sheetMesh.frustumCulled = false;
  sheetMesh.visible = false;

  // Drops over the rim
  const dropGeo = new THREE.SphereGeometry(0.0022, 8, 6);
  geos.push(dropGeo);
  const drops = new THREE.InstancedMesh(dropGeo, std({ color: teaColor, roughness: 0.15 }), DROPS);
  drops.frustumCulled = false;
  group.add(drops);
  const drop = Array.from({ length: DROPS }, () => ({ p: new THREE.Vector3(0, -9, 0), v: new THREE.Vector3(), size: 1, on: false }));
  let nextDrop = 0;
  let dropsDue = 0;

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
  let lastLost = 0;
  let runsDrawn = true;
  /** Unrest of the surface, 0 to 1: how fast it has been moving. */
  let chop = 0;
  let wasX = 0;
  let wasZ = 0;

  function update(st: TeaGlassState, dt: number): void {
    time += dt;
    const level = teaLevel(st.tea);
    // The surface is high towards the driver under power, and on the left in a right-hand curve
    const sx = -st.across;
    const sz = st.along;
    if (dt > 0) {
      const moving = Math.min(1, Math.hypot(sx - wasX, sz - wasZ) / dt / 1.2);
      chop += (moving - chop) * Math.min(1, dt * (moving > chop ? 8 : 1.6));
      [wasX, wasZ] = [sx, sz];
    }
    const full = st.tea > 0.5;
    bodyMesh.visible = topMesh.visible = full;
    if (full) {
      for (let i = 0; i <= SEG; i++) {
        const r0 = radiusAt(FLOOR_Y) - 0.0006;
        const lean = cos[i] * sx + sin[i] * sz;
        // Where the leaning surface meets the wall, which widens upwards
        let y = level;
        for (let k = 0; k < 4; k++) y = level + lean * radiusAt(Math.min(RIM_Y, y));
        const over = Math.max(0, y - RIM_Y);
        y = Math.max(FLOOR_Y + 0.0005, Math.min(RIM_Y, y));
        const wall = radiusAt(y) - 0.0006;
        bodyPos.setXYZ(i * 2, cos[i] * r0, FLOOR_Y, sin[i] * r0);
        bodyPos.setXYZ(i * 2 + 1, cos[i] * wall, y, sin[i] * wall);
        if (i === SEG) continue;
        // Over the rim it bulges and laps across the edge, to where it runs down
        const lap = Math.min(1, over / 0.0012);
        for (let k = 0; k < RINGS; k++) {
          const q = (k + 1) / RINGS;
          const edge = k === RINGS - 1 ? lap : 0;
          const r = wall * q + edge * 0.0036;
          // Steeper in the middle and flatter at the wall, as a swinging surface is
          const bend = 1.25 - 0.25 * q * q;
          const h = level + lean * wall * q * bend;
          const at = 1 + k * SEG + i;
          topPos.setXYZ(at, cos[i] * r, Math.max(FLOOR_Y + 0.0005, Math.min(RIM_Y + 0.0018 * lap * q, h)), sin[i] * r);
          // Small waves are only seen in how the light falls on them
          const wave = chop * 0.16 * (Math.sin(q * 9 - time * 15 + 2 * Math.sin(i * 0.47)) + 0.6 * Math.sin(q * 5 + time * 11 + i * 0.314));
          const out = -0.5 * q * q * lean + wave;
          n.set(-sx * bend - cos[i] * out, 1, -sz * bend - sin[i] * out).normalize();
          topNor.setXYZ(at, n.x, n.y, n.z);
        }
      }
      topPos.setXYZ(0, 0, level, 0);
      n.set(-sx * 1.25, 1, -sz * 1.25).normalize();
      topNor.setXYZ(0, n.x, n.y, n.z);
      bodyPos.needsUpdate = topPos.needsUpdate = topNor.needsUpdate = true;
    }

    // What has gone is on the outside of the glass and in the saucer; a new try starts clean
    const lost = 100 - st.tea;
    if (lost < lastLost - 0.05) {
      wet.fill(0);
      front.fill(0);
      shownLoss = lastLost = 0;
      drop.forEach((d) => (d.on = false));
      depthNote.fill(0);
    }
    // Lost while nobody was looking: before a checkpoint, or on a leg left out
    if (lost > lastLost + 0.5 && !st.flow) {
      for (let i = 0; i < SEG; i++) {
        wet[i] = Math.max(wet[i], Math.min(1, lost / 6) * (0.5 + 0.5 * Math.sin(i * 1.7)));
        front[i] = 1;
      }
    }
    lastLost = lost;
    const gap = RIM_Y - level;
    let anyWet = false;
    for (let i = 0; i < SEG; i++) {
      const over = st.flow > 0 ? (cos[i] * sx + sin[i] * sz) * GLASS.rimR - gap : 0;
      if (over > 0) wet[i] = Math.min(1, wet[i] + (0.25 + over * 900) * dt * 6);
      // It runs down in a moment, and leaves a film that dries very slowly
      else if (wet[i] > 0.3) wet[i] -= dt * 0.05;
      if (wet[i] > 0) {
        front[i] = Math.min(1, front[i] + dt * (0.7 + 1.4 * wet[i]));
        anyWet = true;
      }
    }
    if (anyWet || runsDrawn) {
      runsDrawn = anyWet;
      runOf.forEach(({ strip, down }, i) => {
        const w = (wet[(strip + SEG - 1) % SEG] + 2 * wet[strip] + wet[(strip + 1) % SEG]) / 4;
        runCol.setW(i, w * Math.max(0, Math.min(1, (front[strip] * 1.15 - down) * 7)));
      });
      runCol.needsUpdate = true;
    }
    // The saucer fills when it gets there
    shownLoss += (lost - shownLoss) * Math.min(1, dt * 1.8);
    const pool = Math.min(1, Math.sqrt(shownLoss / 9));
    puddle.visible = shownLoss > 0.05;
    puddle.scale.setScalar((0.034 + 0.035 * pool) * SAUCER);
    puddle.position.y = 0.0075 + 0.0045 * pool;

    // What lets go of the rim, noted at an even rate
    const steep = Math.hypot(sx, sz);
    const most = st.flow > 0 ? steep * GLASS.rimR - gap : 0;
    for (noteDue += dt * FALL_RATE; noteDue >= 1; noteDue--) {
      noteAt = (noteAt + 1) % NOTES;
      for (let i = 0; i < STRIPS; i++) {
        const over = most > CLINGS ? Math.max(0, (stripX[i] * sx + stripZ[i] * sz) * GLASS.rimR - gap - CLINGS * 0.5) : 0;
        depthNote[noteAt * STRIPS + i] = over;
        if (over > 0) speedNote[noteAt * STRIPS + i] = Math.min(0.11, 0.02 + 0.5 * Math.sqrt(2 * SLOSH.gravity * over));
        else speedNote[noteAt * STRIPS + i] = 0.03;
      }
      falling = most > CLINGS ? NOTES : falling - 1;
    }
    sheetMesh.visible = falling > 0;
    if (falling > 0) {
      for (let k = 0; k < FALL_ROWS; k++) {
        // Even steps down rather than in time, which would leave the lower half coarse
        const age = fallSec * Math.sqrt(k / (FALL_ROWS - 1));
        const back = Math.min(NOTES - 2, age * FALL_RATE + noteDue);
        const whole = Math.floor(back);
        const part = back - whole;
        const now = ((noteAt - whole + NOTES) % NOTES) * STRIPS;
        const before = ((noteAt - whole - 1 + NOTES) % NOTES) * STRIPS;
        const down = k / (FALL_ROWS - 1);
        const left = (time - age) * 9;
        for (let i = 0; i < STRIPS; i++) {
          const deep = depthNote[now + i] * (1 - part) + depthNote[before + i] * part;
          const speed = speedNote[now + i] * (1 - part) + speedNote[before + i] * part;
          // Leaning inwards at first, along the wall it has just left
          const r = GLASS.rimR + 0.003 + speed * age - 0.0022 * Math.sin(Math.min(1, down * 2.2) * Math.PI);
          sheetPos.setXYZ(k * STRIPS + i, stripX[i] * r, RIM_Y + 0.0012 - 0.5 * SLOSH.gravity * age * age, stripZ[i] * r);
          // It gathers into strands as it falls, thick in the middle and gone between them
          const turn = (i / STRIPS) * Math.PI * 2;
          const strand = 0.6 * Math.sin(turn * 11 + left * 0.35) + 0.4 * Math.sin(turn * 19 - left * 0.6);
          const thick = deep > 0 ? deep / 0.0022 + strand * (0.12 + 0.85 * Math.sqrt(down)) - 0.25 * down : 0;
          const a = Math.max(0, Math.min(1, (thick - 0.1) / 0.2));
          const shade = 0.8 + 0.28 * Math.max(0, Math.min(1, thick * 0.8));
          sheetCol.setXYZW(k * STRIPS + i, shade, shade, shade, 0.94 * a);
        }
      }
      sheetPos.needsUpdate = sheetCol.needsUpdate = true;
      sheet.computeVertexNormals();
    }

    // Drops: one now and then from a trickle, more off a sheet, and splashes where that lands
    if (st.flow > 0.02 && dt > 0) {
      const pours = most > CLINGS;
      dropsDue += dt * (pours ? Math.min(45, 8 + st.flow * 5) : 2.5);
      // Only the arc that stands above the rim
      const arc = Math.acos(Math.min(1, gap / Math.max(gap, steep * GLASS.rimR)));
      for (; dropsDue >= 1; dropsDue--) {
        const d = drop[nextDrop++ % DROPS];
        const a = Math.atan2(sz, sx) + (Math.random() * 2 - 1) * arc;
        const splash = pours && falling === NOTES && Math.random() < 0.6;
        const away = 0.02 + 0.05 * Math.random() + 0.04 * chop;
        const r = GLASS.rimR + (splash ? 0.004 + 0.014 * Math.random() : 0.004);
        d.p.set(Math.cos(a) * r, splash ? 0.014 : RIM_Y + 0.001, Math.sin(a) * r);
        d.v.set(Math.cos(a) * away, splash ? 0.14 + 0.2 * Math.random() : 0.05 * chop * Math.random(), Math.sin(a) * away);
        d.size = splash ? 0.25 + Math.random() * 0.4 : 0.45 + Math.random() * 0.75;
        d.on = true;
      }
    }
    drop.forEach((d, i) => {
      if (d.on) {
        d.v.y -= SLOSH.gravity * dt;
        d.p.addScaledVector(d.v, dt);
        if (d.p.y < 0.012 && d.v.y < 0) d.on = false;
      }
      const k = d.on ? d.size : 0;
      // Falling draws a drop out
      mat4.makeScale(k, k * (1 + Math.min(1.6, Math.abs(d.v.y) * 2.2)), k).setPosition(d.p);
      drops.setMatrixAt(i, mat4);
    });
    drops.instanceMatrix.needsUpdate = true;

    for (const p of puffs) {
      const t = (p.at + time * 0.23) % 1;
      const w = 0.03 + 0.055 * t;
      p.mesh.position.set(Math.sin(time * 0.9 + p.turn) * 0.012 * (0.4 + t) + st.across * -0.05 * t, level + 0.008 + t * 0.15, 0.004 + Math.cos(p.turn) * 0.01);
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

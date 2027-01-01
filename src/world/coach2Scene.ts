// SPDX-License-Identifier: GPL-3.0-or-later
//
// Coach 2 Calling: the people who wait on the platforms with a trolley, a ramp or an extinguisher, those they
// help, and the platform camera that follows them. Where everybody is at any moment comes from helperMoves.ts.
import * as THREE from 'three';
import type { Coach2Rules, Team, TeamKind } from '../challenges/rules/coach2';
import { platformEnds } from '../sim/berth';
import type { TrackSpline } from '../sim/spline';
import type { StationData } from '../types';
import { COACH_LAYOUT, PLATFORM_TOP_M, platformEdgeAt } from './corridor';
import { GeoBatch, at, canvasTexture, disposeGroup } from './geoKit';
import { teamAt, type Hold, type Role, type Spot } from './helperMoves';
import { FLOOR } from './metroTrain';
import type { Figure, KeepClear, MakeFigure } from './passengers';
import { platformAccess } from './stationAccess';
import { BAY_M } from './stations';

/** The door of the coach each team waits at, counted from the front. The ramp and the girl share a platform, and a camera. */
const DOOR: Record<TeamKind, number> = { medical: 1, security: 1, ramp: 3, staff: 0, crew: 1 };
const SEEN_M = 420;
const NEAR_M = 30;
/** Where the platform camera hangs: past the door, in from the edge, and up. Below the boards that tell the next train. */
const CAMERA = { along: 5.2, over: 2.5, up: 1.72, fov: 41 };

type Wear = 'medical' | 'staff' | 'security' | 'plain';
const CAST: Record<Exclude<Role, 'trolley' | 'plate'>, { who: string; dye: number | null; wear: Wear; size?: number }> = {
  nurse: { who: 'walk_kurta', dye: 0xf4f7f8, wear: 'medical' },
  bearer: { who: 'walk_man', dye: 0xdfe9ee, wear: 'medical' },
  guard1: { who: 'walk_man', dye: 0xa9c6e2, wear: 'security' },
  guard2: { who: 'walk_man', dye: 0xa9c6e2, wear: 'security' },
  man1: { who: 'walk_student', dye: 0xc96a5a, wear: 'plain' },
  man2: { who: 'walk_man', dye: 0x5f7f5c, wear: 'plain' },
  rampman: { who: 'walk_man', dye: 0x8fa5bd, wear: 'staff' },
  pusher: { who: 'walk_kurta', dye: 0x7fa3cc, wear: 'staff' },
  chair: { who: 'sit_man', dye: 0xd9a441, wear: 'plain' },
  woman: { who: 'walk_kurta', dye: 0x9cc0a5, wear: 'staff' },
  girl: { who: 'walk_jeans', dye: 0xe59ab5, wear: 'plain', size: 0.74 },
  crew1: { who: 'walk_man', dye: 0x8fa5bd, wear: 'staff' },
  crew2: { who: 'walk_man', dye: 0xb9a98c, wear: 'staff' },
};

interface Mover {
  root: THREE.Object3D;
  figure?: Figure;
  heading: number;
  s: number;
  d: number;
  phase: number;
  walk: number;
  seen: boolean;
}
interface Party {
  team: Team;
  movers: Partial<Record<Role, Mover>>;
  /** Seconds at work; goes on after the rules have stopped counting. */
  h: number;
  t: number;
}

export interface Coach2Scene {
  group: THREE.Group;
  /** `noseS` is the front of the train; null rules put everything away. */
  update: (rules: Coach2Rules | null, noseS: number, doorProgress: number, dt: number, eye: THREE.Vector3) => void;
  /** What the platform camera looks at while somebody is helped; null when it has nothing of this to show. */
  camera: () => { from: THREE.Vector3; look: THREE.Vector3; title: string; fov: number } | null;
  dispose: () => void;
}

export function buildCoach2Scene(
  spline: TrackSpline, stations: readonly StationData[], figures: () => MakeFigure | null, setKeepClear: (z: KeepClear[]) => void
): Coach2Scene {
  const group = new THREE.Group();
  group.name = 'coach-2-calling';
  const mats: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const keep = <M extends THREE.Material>(m: M): M => (mats.push(m), m);
  const paint = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.03 }));
  const steel = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.75 }));
  const sheet = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  const kit = { paint, steel, sheet };

  /** What GeoBatch builds stays where it is put; this can be moved. */
  const made = (b: GeoBatch, more: Record<string, THREE.Material> = {}): THREE.Group => {
    const g = new THREE.Group();
    g.add(b.build({ ...kit, ...more }, Object.keys(more)));
    return g;
  };

  // --- What people wear and carry ---------------------------------------------------------------------
  const badge = (words: string, ground: string, ink: string, cross: boolean): THREE.MeshStandardMaterial => {
    const map = canvasTexture(256, 256, (g) => {
      g.fillStyle = ground;
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = ink;
      if (cross) {
        g.fillRect(106, 28, 44, 132);
        g.fillRect(62, 72, 132, 44);
      }
      g.font = '900 54px Inter, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(words, 128, cross ? 208 : 128, 236);
    });
    textures.push(map);
    return keep(new THREE.MeshStandardMaterial({ map, roughness: 0.8, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12 }));
  };
  const LOOKS = {
    medical: { cloth: 0x0b7a53, band: 0xf1f5f9, badge: badge('MEDICAL', '#0b7a53', '#ffffff', true) },
    security: { cloth: 0x14264a, band: 0xdfe5ec, badge: badge('SECURITY', '#14264a', '#ffffff', false) },
    staff: { cloth: 0xd7e021, band: 0xf8fafc, badge: badge('STAFF', '#d7e021', '#14213d', false) },
  };
  /** A sleeveless vest, a shell round the chest. */
  function vest(look: keyof typeof LOOKS, woman: boolean): THREE.Group {
    const { cloth, band } = LOOKS[look];
    const b = new GeoBatch();
    // Radius up the body, from the hem over the waist to the shoulders and in to the neck
    const cut: Array<[number, number]> = [[0.196, 0.9], [0.183, 1.02], [0.186, 1.14], [0.196, 1.26], [0.19, 1.35], [0.155, 1.405], [0.1, 1.43]];
    const wrap = (from: number, to: number, out: number): THREE.BufferGeometry => {
      const at01 = (y: number): number => {
        const i = Math.max(1, cut.findIndex((c) => c[1] >= y));
        const [[r0, y0], [r1, y1]] = [cut[i - 1], cut[i]];
        return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
      };
      const ys = [from, ...cut.map((c) => c[1]).filter((y) => y > from && y < to), to];
      return new THREE.LatheGeometry(ys.map((y) => new THREE.Vector2(at01(y) + out, y)), 26).scale(1.1, 1, 0.78);
    };
    b.add('sheet', wrap(0.9, 1.43, 0), at(0, 0, -0.014), cloth);
    for (const y of [0.98, 1.1]) b.add('sheet', wrap(y, y + 0.04, 0.0015), at(0, 0, -0.014), band);
    b.add('badge', new THREE.PlaneGeometry(0.19, 0.19), at(0, 1.25, -0.172, 0.03, Math.PI, 0));
    b.add('badge', new THREE.PlaneGeometry(0.08, 0.08), at(0.075, 1.27, 0.141, -0.03, 0, 0));
    const g = made(b, { badge: LOOKS[look].badge });
    if (woman) g.scale.set(0.84, 0.925, 0.92);
    return g;
  }
  const HEAD_TOP = 1.665;
  /** A peaked cap, for a head as the sculpted men have it. */
  function cap(): THREE.Group {
    const b = new GeoBatch();
    b.add('paint', new THREE.CylinderGeometry(0.105, 0.1, 0.05, 24).scale(0.94, 1, 1.12), at(0, 0, 0), 0x101c38);
    b.add('paint', new THREE.CylinderGeometry(0.13, 0.106, 0.045, 24).scale(0.94, 1, 1.1), at(0, 0.046, 0.004, -0.07, 0, 0), 0x14264a);
    b.add('paint', new THREE.CylinderGeometry(0.1, 0.115, 0.012, 24, 1, false, -1.05, 2.1).scale(0.95, 1, 0.9), at(0, -0.024, 0.062, 0.3, 0, 0), 0x0b0e14);
    b.box('steel', 0.035, 0.034, 0.008, at(0, 0.03, 0.124, -0.25, 0, 0), 0xe2c25a);
    return made(b);
  }
  const wheel = (b: GeoBatch, r: number, w: number, m: THREE.Matrix4): void => {
    b.add('paint', new THREE.TorusGeometry(r, w, 8, 22), m.clone().multiply(at(0, 0, 0, 0, Math.PI / 2, 0)), 0x15181b);
    b.add('steel', new THREE.CylinderGeometry(w * 1.3, w * 1.3, w * 3.2, 10), m.clone().multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), 0xb6bec5);
  };
  const tube = (b: GeoBatch, from: [number, number, number], to: [number, number, number], w = 0.028, color = 0xc4ccd2): void =>
    void b.beam('steel', new THREE.Vector3(...from), new THREE.Vector3(...to), w, w, color);

  const BED = 0.8;
  function trolley(): { root: THREE.Group; patient: THREE.Group } {
    const b = new GeoBatch();
    for (const x of [-0.27, 0.27]) {
      tube(b, [x, BED - 0.06, -1.0], [x, BED - 0.06, 1.0], 0.034);
      tube(b, [x, 0.17, -0.72], [x, 0.17, 0.72]);
      // Crossed legs
      tube(b, [x, 0.17, -0.7], [x, BED - 0.07, 0.55]);
      tube(b, [x, 0.17, 0.7], [x, BED - 0.07, -0.55]);
      tube(b, [x, BED + 0.17, -0.5], [x, BED + 0.17, 0.35], 0.024);
      for (const z of [-0.5, -0.08, 0.35]) tube(b, [x, BED - 0.06, z], [x, BED + 0.17, z], 0.02);
      for (const z of [-0.72, 0.72]) wheel(b, 0.075, 0.022, at(x, 0.095, z));
    }
    for (const z of [-1.0, 1.0]) tube(b, [-0.27, BED - 0.06, z], [0.27, BED - 0.06, z], 0.034);
    for (const z of [-0.72, 0.72]) tube(b, [-0.27, 0.17, z], [0.27, 0.17, z]);
    b.box('paint', 0.52, 0.09, 1.86, at(0, BED, 0), 0x1f3f63);
    b.box('sheet', 0.5, 0.014, 1.84, at(0, BED + 0.052, 0), 0xf3f6f8);
    b.box('sheet', 0.38, 0.075, 0.26, at(0, BED + 0.095, -0.74), 0xffffff);
    // The bag with what the nurse needs, and a bottle of oxygen under the bed
    b.box('paint', 0.34, 0.2, 0.42, at(0, 0.3, 0.3), 0xc62828);
    b.box('paint', 0.035, 0.012, 0.13, at(0, 0.406, 0.3), 0xffffff);
    b.box('paint', 0.13, 0.012, 0.035, at(0, 0.406, 0.3), 0xffffff);
    b.add('paint', new THREE.CylinderGeometry(0.055, 0.055, 0.46, 14), at(0.02, 0.26, -0.32, Math.PI / 2, 0, 0), 0x101417);
    b.add('paint', new THREE.CylinderGeometry(0.056, 0.03, 0.08, 14), at(0.02, 0.26, -0.58, -Math.PI / 2, 0, 0), 0xf2f4f5);
    const root = new THREE.Group();
    root.add(made(b));
    // Lying on his back with his head on the pillow, under a blanket
    const patient = new THREE.Group();
    const man = figures()!('man_mundu', 0xe9e4d8);
    man.root.children.slice(1).forEach((shadow) => (shadow.visible = false));
    man.root.rotation.x = -Math.PI / 2;
    man.root.position.set(0, BED + 0.19, 0.86);
    man.detail(true);
    patient.add(man.root);
    const c = new GeoBatch();
    const over = new THREE.CylinderGeometry(0.265, 0.27, 1.16, 22, 6, true, -Math.PI / 2, Math.PI);
    const p = over.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // Flat on the man, falling to the bed at his sides, with folds across
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      p.setXYZ(i, x * 1.0, y, Math.pow(z / 0.27, 0.6) * (0.245 + 0.012 * Math.sin(y * 13 + x * 9)));
    }
    over.computeVertexNormals();
    c.add('sheet', over, at(0, BED + 0.05, 0.34, -Math.PI / 2, 0, 0), 0x5b8fb0);
    for (const z of [-0.06, 0.5]) c.box('paint', 0.03, 0.012, 0.055, at(0, BED + 0.302, z), 0xc4ccd2);
    patient.add(made(c));
    root.add(patient);
    return { root, patient };
  }
  function wheelchair(): THREE.Group {
    const b = new GeoBatch();
    for (const x of [-0.29, 0.29]) {
      wheel(b, 0.29, 0.018, at(x, 0.305, -0.14));
      b.add('steel', new THREE.TorusGeometry(0.245, 0.009, 6, 24), at(x * 1.13, 0.305, -0.14, 0, Math.PI / 2, 0), 0xd5dbe0);
      wheel(b, 0.075, 0.02, at(x * 0.86, 0.09, 0.34));
      tube(b, [x * 0.86, 0.47, -0.24], [x * 0.86, 0.47, 0.3]);
      tube(b, [x * 0.86, 0.16, 0.34], [x * 0.86, 0.47, 0.3]);
      tube(b, [x * 0.86, 0.3, -0.24], [x * 0.86, 0.95, -0.3]);
      tube(b, [x * 0.86, 0.95, -0.3], [x * 0.86, 0.97, -0.44], 0.03, 0x1d2226);
      tube(b, [x * 0.86, 0.47, 0.3], [x * 0.6, 0.14, 0.52], 0.024);
      b.box('paint', 0.045, 0.03, 0.3, at(x * 0.93, 0.7, 0.0), 0x1d2226);
      tube(b, [x * 0.93, 0.47, 0.12], [x * 0.93, 0.69, 0.12], 0.022);
      b.box('paint', 0.15, 0.014, 0.16, at(x * 0.45, 0.13, 0.55), 0x2b3238);
    }
    b.box('paint', 0.46, 0.05, 0.46, at(0, 0.475, 0.02), 0x1b2a3a);
    b.box('paint', 0.46, 0.44, 0.03, at(0, 0.73, -0.265, -0.09, 0, 0), 0x1b2a3a);
    return made(b);
  }
  /** Carried upright, and laid over the gap: folds down from its lower edge. */
  function plate(): THREE.Group {
    const b = new GeoBatch();
    b.box('steel', 0.86, 0.022, 1.1, at(0, 0, 0.55), 0xcdd4d9);
    for (let z = 0.1; z < 1.05; z += 0.13) b.box('steel', 0.8, 0.008, 0.02, at(0, 0.014, z), 0x9aa5ad);
    for (const x of [-0.43, 0.43]) {
      b.box('steel', 0.025, 0.06, 1.1, at(x, 0.02, 0.55), 0xb5bec5);
      b.box('paint', 0.03, 0.008, 1.1, at(x * 0.93, 0.016, 0.55), 0xf5c518);
    }
    for (const z of [0.03, 1.07]) b.box('paint', 0.8, 0.008, 0.05, at(0, 0.016, z), 0xf5c518);
    return made(b);
  }
  function extinguisher(): THREE.Group {
    const b = new GeoBatch();
    b.add('paint', new THREE.CylinderGeometry(0.075, 0.075, 0.42, 18), at(0, 0, 0), 0xc81e1e);
    b.add('paint', new THREE.SphereGeometry(0.075, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), at(0, 0.21, 0), 0xc81e1e);
    b.add('paint', new THREE.CylinderGeometry(0.0765, 0.0765, 0.12, 18), at(0, 0.02, 0), 0xf5f5f4);
    b.box('paint', 0.03, 0.07, 0.03, at(0, 0.31, 0), 0x15181b);
    b.box('paint', 0.025, 0.02, 0.15, at(0, 0.36, 0.03), 0x15181b);
    b.beam('paint', new THREE.Vector3(0, 0.31, 0.02), new THREE.Vector3(0.05, 0.08, 0.1), 0.02, 0.02, 0x15181b);
    return made(b);
  }

  // --- Smoke out of the last coach ----------------------------------------------------------------------
  const puffMap = canvasTexture(128, 128, (g) => {
    for (const [x, y, r] of [[64, 64, 60], [46, 56, 34], [82, 60, 34], [62, 84, 34], [66, 42, 32]]) {
      const soft = g.createRadialGradient(x, y, 0, x, y, r);
      soft.addColorStop(0, 'rgba(255,255,255,0.34)');
      soft.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = soft;
      g.fillRect(0, 0, 128, 128);
    }
  });
  textures.push(puffMap);
  const puffs = Array.from({ length: 26 }, (_, i) => {
    const m = keep(new THREE.SpriteMaterial({ map: puffMap, color: 0x4d5154, transparent: true, depthWrite: false, rotation: i * 2.4 }));
    const p = new THREE.Sprite(m);
    p.visible = false;
    group.add(p);
    return p;
  });

  // --- Places -----------------------------------------------------------------------------------------
  const byCode = new Map(stations.map((st) => [st.code, st]));
  const doorBehind = (t: Team): number => COACH_LAYOUT[t.coach - 1].centre - COACH_LAYOUT[t.coach - 1].doors[DOOR[t.kind]];
  const liftAt = (st: StationData): number => {
    const { from, to } = platformEnds(st);
    return platformAccess(from, to, Math.max(1, Math.round((to - from) / BAY_M)), -1, false).liftS;
  };
  const place = (out: THREE.Vector3, s: number, d: number, up = PLATFORM_TOP_M): THREE.Vector3 => {
    const p = spline.sampleAt(s);
    const left = platformEdgeAt(spline, s) + d;
    return out.set(p.x - p.rx * left, p.y + up, p.z - p.rz * left);
  };
  const headingOf = (s: number, [ds, dd]: [number, number]): number => {
    const p = spline.sampleAt(s);
    return Math.atan2(p.tx * ds - p.rx * dd, p.tz * ds - p.rz * dd);
  };

  // --- People -----------------------------------------------------------------------------------------
  const patients = new Map<Mover, THREE.Group>();
  function makeMover(role: Role): Mover {
    const mover = (root: THREE.Object3D, figure?: Figure): Mover => {
      root.visible = false;
      group.add(root);
      return { root, figure, heading: NaN, s: 0, d: 0, phase: role.length, walk: 0, seen: false };
    };
    if (role === 'trolley') {
      const t = trolley();
      const m = mover(t.root);
      patients.set(m, t.patient);
      return m;
    }
    if (role === 'plate') return mover(plate());
    const { who, dye, wear, size } = CAST[role];
    const f = figures()!(who, dye);
    if (size) f.root.scale.setScalar(size);
    if (wear !== 'plain') f.bones.root.add(vest(wear, who === 'walk_kurta'));
    if (wear === 'security') {
      const c = cap();
      c.position.set(0, HEAD_TOP, 0.005);
      f.bones.root.add(c);
    }
    if (role === 'crew1' || role === 'crew2') {
      const e = extinguisher();
      e.position.set(0.3, 0.63, 0.06);
      f.bones.root.add(e);
    }
    if (role !== 'chair') return mover(f.root, f);
    const chair = wheelchair();
    // The sculpted people sit with their feet on the floor of a coach; here they rest on the plates
    f.root.position.set(0, -0.26, -0.03);
    f.root.children.slice(1).forEach((shadow) => (shadow.visible = false));
    chair.add(f.root);
    return mover(chair);
  }
  const ARMS: Record<Hold, { arm: [number, number]; fore: [number, number]; swing: boolean }> = {
    // Upper arm and elbow, left and right; forward is below zero
    push: { arm: [-0.62, -0.62], fore: [-0.5, -0.5], swing: false },
    pull: { arm: [0, 0.5], fore: [0, -0.1], swing: true },
    hand: { arm: [-0.1, -0.1], fore: [-0.18, -0.18], swing: false },
    carry: { arm: [-0.08, 0], fore: [-0.28, 0], swing: true },
    grip: { arm: [-1.05, 0], fore: [-0.35, 0], swing: true },
  };
  function hold(f: Figure, how: Hold | undefined): void {
    if (!how) return;
    const a = ARMS[how];
    (['L', 'R'] as const).forEach((side, i) => {
      if (a.swing && !a.arm[i] && !a.fore[i]) return;
      f.bones[`arm${side}`].rotation.x = a.arm[i];
      f.bones[`fore${side}`].rotation.x = a.fore[i];
    });
  }

  const v = new THREE.Vector3();
  function move(m: Mover, spot: Spot, doorS: number, dt: number, eye: THREE.Vector3): void {
    const s = doorS + spot.s;
    const fresh = !m.seen;
    const gone = fresh ? 0 : Math.hypot(spot.s - m.s, spot.d - m.d);
    [m.s, m.d, m.seen] = [spot.s, spot.d, true];
    place(m.root.position, s, spot.d, PLATFORM_TOP_M + (FLOOR - PLATFORM_TOP_M) * Math.min(1, Math.max(0, 0.5 - spot.d * 3)));
    const want = headingOf(s, spot.face ?? [0, 1]);
    const turn = fresh ? 0 : Math.atan2(Math.sin(want - m.heading), Math.cos(want - m.heading));
    m.heading = fresh ? want : m.heading + turn * (m.figure ? Math.min(1, dt * 7) : 1);
    m.root.rotation.y = m.heading;
    m.root.visible = true;
    if (!m.figure) return;
    const moving = dt > 0 && gone > dt * 0.2;
    m.walk += ((moving ? 1 : 0) - m.walk) * Math.min(1, dt * 7);
    m.phase += (gone / (m.root.scale.x || 1)) * 4.7;
    m.figure.stride(m.phase, m.walk);
    hold(m.figure, spot.hold);
    m.figure.detail(v.copy(m.root.position).distanceTo(eye) < NEAR_M);
  }

  const parties = new Map<number, Party>();
  const drop = (k: number): void => {
    const p = parties.get(k)!;
    for (const m of Object.values(p.movers)) {
      patients.delete(m);
      m.root.removeFromParent();
    }
    parties.delete(k);
  };
  let zonesFor = '';
  function clearGround(list: Party[]): void {
    const key = list.map((p) => `${p.team.kind}${p.team.at}`).join();
    if (key === zonesFor) return;
    zonesFor = key;
    setKeepClear(list.flatMap(({ team }) => {
      const st = byCode.get(team.at)!;
      const door = st.s - doorBehind(team);
      const lane = [door, liftAt(st)].map((s) => place(new THREE.Vector3(), s, 2.1));
      return [
        { a: lane[0], b: lane[1], r: 0.75 },
        { a: place(new THREE.Vector3(), door - (team.kind === 'medical' ? 3.2 : 1.3), 1.7), b: place(new THREE.Vector3(), door + 1.3, 1.7), r: 1.1, doors: true },
        // Nor does anybody stand in front of the camera
        { a: place(new THREE.Vector3(), door, 1.3), b: place(new THREE.Vector3(), door + CAMERA.along + 1, 1.7), r: 1.15, doors: true },
      ];
    }));
  }

  let smokeAge = -1;
  let shot: { from: THREE.Vector3; look: THREE.Vector3; title: string; fov: number } | null = null;
  const from = new THREE.Vector3();
  const look = new THREE.Vector3();

  return {
    group,
    update: (rules, noseS, doorProgress, dt, eye) => {
      shot = null;
      group.visible = !!rules;
      const ready = !!figures();
      const teams = rules && ready ? rules.teams : [];
      for (const k of [...parties.keys()]) {
        const team = teams.find((t) => t.call === k);
        const was = parties.get(k)!;
        // Asked for anew after a checkpoint, perhaps somewhere else
        if (!team || team.at !== was.team.at || team.hands < was.team.hands) drop(k);
      }
      const here: Party[] = [];
      for (const team of teams) {
        const st = byCode.get(team.at)!;
        if (Math.abs(st.s - noseS) > SEEN_M) {
          if (parties.has(team.call)) drop(team.call);
          continue;
        }
        let p = parties.get(team.call);
        if (!p) parties.set(team.call, (p = { team, movers: {}, h: team.served ? 200 : team.hands, t: 0 }));
        p.team = team;
        p.h = team.served ? p.h + dt : team.hands;
        p.t = team.left > 0 ? -team.left : Math.max(0, p.t) + dt;
        here.push(p);
        const atStop = Math.abs(st.s - noseS) < 12 && doorProgress > 0;
        const door = (atStop ? noseS : st.s) - doorBehind(team);
        const aboardDoor = noseS - doorBehind(team);
        const spots = teamAt(team.kind, p.t, p.h, liftAt(st) - door);
        for (const role of Object.keys(p.movers) as Role[]) {
          if (!spots[role]) Object.assign(p.movers[role]!, { seen: false }).root.visible = false;
        }
        for (const [role, spot] of Object.entries(spots) as Array<[Role, Spot]>) {
          const m = (p.movers[role] ??= makeMover(role));
          // Once the train has gone, whoever was still inside has gone with it
          move(m, spot, spot.aboard ? aboardDoor : door, dt, eye);
          patients.get(m)?.traverse((o) => (o.visible = o.userData.never ? false : !!spot.loaded));
          if (role === 'plate') layPlate(m, spot, door);
        }
        if (team.kind === 'crew') smoke(doorProgress > 0.2 && atStop, door, dt);
      }
      if (!teams.some((t) => t.kind === 'crew') && smokeAge >= 0) smoke(false, 0, 99);
      clearGround(here);

      // The camera stands along the platform from the doors, and stays until they have gone
      const watched = here.filter((p) => noseS > byCode.get(p.team.at)!.s - 55 && noseS < byCode.get(p.team.at)!.s + 6 && p.h < 24);
      if (!watched.length) return;
      const st = byCode.get(watched[0].team.at)!;
      const doors = watched.map((p) => st.s - doorBehind(p.team));
      const [near, far] = [Math.max(...doors), Math.min(...doors)];
      place(from, near + CAMERA.along, CAMERA.over, PLATFORM_TOP_M + CAMERA.up);
      place(look, (near + far) / 2 - 1.2, 0.95, PLATFORM_TOP_M + 0.75);
      const coaches = [...new Set(watched.map((p) => p.team.coach))].sort();
      shot = { from, look, title: `${st.name}, coach ${coaches.join(' and ')}`, fov: CAMERA.fov };
    },
    camera: () => shot,
    dispose: () => {
      for (const k of [...parties.keys()]) drop(k);
      setKeepClear([]);
      disposeGroup(group);
      group.removeFromParent();
      mats.forEach((m) => m.dispose());
      textures.forEach((x) => x.dispose());
    },
  };

  /** From upright beside the man who carries it to flat over the gap. */
  function layPlate(m: Mover, spot: Spot, doorS: number): void {
    const k = spot.down ?? 0;
    const ease = k * k * (3 - 2 * k);
    // Its hinge edge: by the man's hand, then on the platform in front of the door
    const standing = place(new THREE.Vector3(), doorS + spot.s + 0.42, spot.d - 0.02, PLATFORM_TOP_M + 0.06);
    const lying = place(new THREE.Vector3(), doorS, 0.74, PLATFORM_TOP_M + 0.02);
    m.root.position.lerpVectors(standing, lying, ease);
    const toTrain = headingOf(doorS, [0, -1]);
    const own = k > 0 ? toTrain : m.heading;
    m.root.rotation.set(-(1 - ease) * 1.5 + ease * 0.012, own, 0, 'YXZ');
  }

  function smoke(on: boolean, door: number, dt: number): void {
    if (on && smokeAge < 0) smokeAge = 0;
    if (smokeAge < 0) return;
    smokeAge += dt;
    if (smokeAge > 40) smokeAge = -1;
    puffs.forEach((p, i) => {
      const age = smokeAge - i * 0.2;
      const life = smokeAge < 0 || age < 0 ? 1 : (age % 5.2) / 5.2;
      // Thinner and thinner once the crew is at it
      const thick = Math.max(0, 1 - Math.max(0, smokeAge - 5) / 16);
      p.visible = life < 1 && smokeAge >= 0 && thick > 0;
      if (!p.visible) return;
      place(p.position, door + Math.sin(i * 2.7) * 0.45, -0.5 + life * 2.1, FLOOR + 1.35 + life * 1.5 + (i % 3) * 0.12);
      p.scale.setScalar(0.8 + life * 1.9);
      p.material.opacity = Math.min(1, life * 6) * Math.min(1, (1 - life) * 1.6) * thick;
    });
  }
}

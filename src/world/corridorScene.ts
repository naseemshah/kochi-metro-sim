// SPDX-License-Identifier: GPL-3.0-or-later
//
// Green Corridor: water on the five slopes, people working beside the track, those who stand too near the
// edge of three platforms until they hear the horn, the crew at Town Hall, and the box on its seat.
// Places are metres along the return line.
import * as THREE from 'three';
import { CROWDED, WET, WORK, type CorridorRules } from '../challenges/rules/corridor';
import { platformEnds } from '../sim/berth';
import type { TrackSpline } from '../sim/spline';
import type { StationData } from '../types';
import { PLATFORM_TOP_M, platformEdgeAt } from './corridor';
import { GeoBatch, at, canvasTexture, disposeGroup, frameAt, ribbonSteps, seededRandom } from './geoKit';
import { FLOOR, type RiderSpot } from './metroTrain';
import { DECK_TOP, HALF_GAUGE, plinthAt } from './trackShapes';

export interface CorridorScene {
  group: THREE.Group;
  /** `rules` is null in the story, where everything stands as it does at the start. */
  update: (on: boolean, rules: CorridorRules | null, dt: number, elapsedSec: number) => void;
  /** Where the middle of the box is in the world. */
  boxAt: (out: THREE.Vector3) => THREE.Vector3;
  /** Turns a place in the coach with the box into one in the world: metres to its left, up from the rail, forward. */
  inCoach: (out: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

type People = { make: (spots: RiderSpot[], seed: number) => THREE.BufferGeometry; material: THREE.Material } | null;

/** People stand this far behind the edge, and step back to the second. */
const EDGE_M = { near: 0.3, back: 1.55 };
const STEP_BACK_SEC = 1.7;
/** The free seats at one window of the middle coach. */
const SEAT = { x: -1.05, y: FLOOR + 0.47, z: 0.1 };

export function buildCorridorScene(
  spline: TrackSpline, stations: readonly StationData[], people: People, coach: THREE.Object3D
): CorridorScene {
  const group = new THREE.Group();
  group.name = 'green-corridor';
  group.visible = false;
  const mats: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const keep = <M extends THREE.Material>(m: M): M => (mats.push(m), m);
  const std = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => keep(new THREE.MeshStandardMaterial(o));

  // --- Water on the slopes ------------------------------------------------------------------------
  // Pools with dry patches between them, so that it reads as a wet deck and not as glass
  const pools = canvasTexture(128, 512, (g) => {
    const r = seededRandom(41);
    g.fillStyle = '#b4b4b4';
    g.fillRect(0, 0, 128, 512);
    for (let i = 0; i < 90; i++) {
      const [x, y, w, h] = [r() * 128, r() * 512, 8 + r() * 30, 20 + r() * 80];
      const v = r() < 0.62 ? 255 : 70;
      for (const dy of [-512, 0, 512]) {
        const soft = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        soft.addColorStop(0, `rgba(${v},${v},${v},0.75)`);
        soft.addColorStop(1, `rgba(${v},${v},${v},0)`);
        g.save();
        g.translate(x, y + dy);
        g.scale(w, h);
        g.fillStyle = soft;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
      }
    }
  }, true);
  pools.colorSpace = THREE.NoColorSpace;
  textures.push(pools);
  const film = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 } as const;
  const water = std({ ...film, color: 0x3c4a52, roughness: 0.04, metalness: 0.35, alphaMap: pools, opacity: 0.92, envMapIntensity: 1.6 });
  const wetRail = std({ ...film, color: 0xf2f8fb, roughness: 0.03, metalness: 0.9, opacity: 0.95, envMapIntensity: 1.9 });
  for (const w of WET) {
    const b = new GeoBatch();
    const steps = ribbonSteps(spline, w.from, w.to);
    const uv: [number, number] = [0.25, 0.045];
    b.ribbon('water', spline, steps, [[-2.2, DECK_TOP + 0.012], [1.4, DECK_TOP + 0.012]], { uv });
    for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
      const [[l, top], [rr]] = plinthAt(r);
      b.ribbon('water', spline, steps, [[l, top + 0.006], [rr, top + 0.006]], { uv });
      b.ribbon('rail', spline, steps, [[r - 0.034, 0.066], [r + 0.034, 0.066]]);
    }
    group.add(b.build({ water, rail: wetRail }, ['water', 'rail']));
  }

  // --- The work zone --------------------------------------------------------------------------------
  const sign = (draw: (g: CanvasRenderingContext2D) => void): THREE.MeshBasicMaterial => {
    const map = canvasTexture(256, 256, draw);
    textures.push(map);
    return keep(new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.4 }));
  };
  const disc = (top: string, bottom: string, fill: string, ink: string) => (g: CanvasRenderingContext2D): void => {
    g.clearRect(0, 0, 256, 256);
    g.fillStyle = fill;
    g.fillRect(6, 6, 244, 244);
    g.strokeStyle = ink;
    g.lineWidth = 12;
    g.strokeRect(14, 14, 228, 228);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 128px Inter, sans-serif';
    g.fillText(top, 128, 108);
    g.font = '800 42px Inter, sans-serif';
    g.fillText(bottom, 128, 206, 216);
  };
  const boardMats = {
    ahead: sign(disc('30', 'IN 300 m', '#fbbf24', '#111827')),
    start: sign(disc('30', 'WORK ZONE', '#fbbf24', '#111827')),
    end: sign(disc('80', 'END', '#f8fafc', '#111827')),
  };
  const work = new GeoBatch();
  const paint = std({ vertexColors: true, roughness: 0.65 });
  const lampMat = keep(new THREE.MeshBasicMaterial({ color: 0xffa51f }));
  const board = (key: keyof typeof boardMats, s: number): void => {
    work.box('paint', 0.07, 2.2, 0.07, frameAt(spline, s, -2.2, 0.6), 0x6b7280);
    work.add(key, new THREE.PlaneGeometry(0.85, 0.85), frameAt(spline, s, -2.2, 1.95).multiply(at(0, 0, 0.05)));
  };
  board('ahead', WORK.from - 300);
  board('start', WORK.from);
  board('end', WORK.to);
  const other = (s: number): number => spline.getTrackCentreAt(s);
  const lampGeo = new THREE.SphereGeometry(0.075, 12, 8);
  const cone = new THREE.ConeGeometry(0.15, 0.5, 14);
  const lamps: Array<{ m: THREE.Matrix4; i: number }> = [];
  for (let s = WORK.from, i = 0; s <= WORK.to; s += 12.5, i++) {
    // On the covered cable trough between the tracks, with a tape from lamp to lamp
    const m = frameAt(spline, s, other(s) / 2, -0.08);
    work.box('paint', 0.06, 0.95, 0.06, m.clone().multiply(at(0, 0.47, 0)), 0x374151);
    lamps.push({ m: m.clone().multiply(at(0, 1.02, 0)), i });
    if (s + 12.5 <= WORK.to) {
      const a = new THREE.Vector3(0, 0.82, 0).applyMatrix4(m);
      const c = new THREE.Vector3(0, 0.82, 0).applyMatrix4(frameAt(spline, s + 12.5, other(s + 12.5) / 2, -0.08));
      for (let k = 0; k < 10; k++) work.beam('paint', a.clone().lerp(c, k / 10), a.clone().lerp(c, (k + 1) / 10), 0.012, 0.075, k % 2 ? 0xffffff : 0xdc2626);
    }
    if (i % 2) work.add('paint', cone, frameAt(spline, s, other(s) - 1.1, DECK_TOP + 0.25), 0xf97316);
  }
  // A trolley on the closed track, with tools and lengths of rail
  const trolley = (s: number, x: number, y: number, z: number, w: number, h: number, d: number, color: number): void =>
    void work.box('paint', w, h, d, frameAt(spline, s, other(s) - x, y).multiply(at(0, 0, z)), color);
  for (const s of [9948, 10042]) {
    trolley(s, 0, 0.42, 0, 1.7, 0.1, 3.2, 0xf59e0b);
    for (const x of [-0.75, 0.75]) for (const z of [-1.1, 1.1]) trolley(s, x, 0.2, z, 0.12, 0.34, 0.34, 0x1f2937);
    trolley(s, -0.45, 0.62, 0.8, 0.55, 0.3, 0.8, 0xb91c1c);
    trolley(s, 0.4, 0.58, -0.5, 0.6, 0.22, 1.5, 0x9ca3af);
    trolley(s, 0.45, 0.53, 0.9, 0.12, 0.12, 1.1, 0x6b4a34);
  }
  group.add(work.build({ paint, ...boardMats }, Object.keys(boardMats)));
  const blinkers = new THREE.InstancedMesh(lampGeo, lampMat, lamps.length);
  lamps.forEach(({ m, i }) => blinkers.setMatrixAt(i, m));
  blinkers.setColorAt(0, new THREE.Color(1, 1, 1));
  group.add(blinkers);
  cone.dispose();

  // --- People ----------------------------------------------------------------------------------------
  const facing = (s: number, right: number, up: number, yaw: number): THREE.Matrix4 => frameAt(spline, s, right, up, yaw);
  const crowds: Array<{ root: THREE.Group; away: THREE.Vector3; k: number }> = [];
  if (people) {
    const r = seededRandom(907);
    // Orange vests are a second, slightly larger shell over the chest
    const crew: RiderSpot[] = [];
    const vests = new GeoBatch();
    const vest = new THREE.CylinderGeometry(0.2, 0.215, 0.5, 14, 1, true).scale(1.15, 1, 0.82);
    for (const [s, x, yaw] of [[9925, 0.55, 0.4], [9944, 1.15, 2.6], [9952, -0.2, 0.2], [9990, 0.7, 1.9], [9992, -0.6, -1.2], [10038, 1.1, 2.9], [10046, 1.05, 0.3], [10080, 0.4, 1.2]]) {
      const m = facing(s, other(s) - x, DECK_TOP + 0.02, -yaw);
      crew.push({ matrix: m, seated: false });
      vests.add('vest', vest, m.clone().multiply(at(0, 1.2, 0)), 0xff7a1a);
      vests.box('band', 0.475, 0.05, 0.36, m.clone().multiply(at(0, 1.12, 0)), 0xf4f7d0);
    }
    vest.dispose();
    const crewMesh = new THREE.Mesh(people.make(crew, 311), people.material);
    group.add(crewMesh);
    group.add(vests.build({
      vest: std({ color: 0xff7a1a, roughness: 0.8, emissive: 0xff5a00, emissiveIntensity: 0.18, side: THREE.DoubleSide }),
      band: std({ color: 0xf4f7d0, roughness: 0.35, emissive: 0xf4f7d0, emissiveIntensity: 0.15 }),
    }, ['vest', 'band']));

    CROWDED.forEach((code, i) => {
      const { from, to } = platformEnds(stations.find((st) => st.code === code)!);
      const spots: RiderSpot[] = [];
      for (let s = from + 6; s < to - 8; s += 3 + r() * 4.5) {
        const m = facing(s, -(platformEdgeAt(spline, s) + EDGE_M.near + r() * 0.12), PLATFORM_TOP_M, Math.PI / 2 + (r() - 0.5) * 1.1);
        spots.push({ matrix: m, seated: false });
      }
      const root = new THREE.Group();
      root.add(new THREE.Mesh(people.make(spots, 500 + i), people.material));
      const mid = spline.sampleAt((from + to) / 2);
      crowds.push({ root, away: new THREE.Vector3(-mid.rx, 0, -mid.rz), k: 0 });
      group.add(root);
    });

    // The ambulance crew, by the door of the middle coach, with a trolley
    const end = stations.find((st) => st.code === 'LSSE')!.s - 33;
    const edge = platformEdgeAt(spline, end) + 1.5;
    const waiting = [[end - 1.5, 0.2], [end + 1.4, 0.35]].map(([s, x]) => ({ matrix: facing(s, -(edge + x), PLATFORM_TOP_M, Math.PI / 2), seated: false }));
    group.add(new THREE.Mesh(people.make(waiting, 77), people.material));
    const cot = new GeoBatch();
    const c = facing(end, -(edge + 0.7), PLATFORM_TOP_M, 0);
    cot.box('paint', 0.6, 0.09, 1.8, c.clone().multiply(at(0, 0.82, 0)), 0xf1f5f9);
    cot.box('paint', 0.62, 0.04, 1.82, c.clone().multiply(at(0, 0.75, 0)), 0xdc2626);
    for (const x of [-0.25, 0.25]) for (const z of [-0.75, 0.75]) cot.box('paint', 0.035, 0.74, 0.035, c.clone().multiply(at(x, 0.37, z)), 0x94a3b8);
    group.add(cot.build({ paint }));
  }

  // --- The box, in the middle coach --------------------------------------------------------------------
  const seat = new THREE.Group();
  const label = canvasTexture(512, 320, (g) => {
    g.fillStyle = '#f8fafc';
    g.fillRect(0, 0, 512, 320);
    g.fillStyle = '#b91c1c';
    g.fillRect(0, 0, 512, 84);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 54px Inter, sans-serif';
    g.fillText('HUMAN ORGAN', 256, 44, 480);
    g.fillStyle = '#0f172a';
    g.font = '800 44px Inter, sans-serif';
    g.fillText('FOR TRANSPLANT', 256, 136, 470);
    g.font = '600 32px Inter, sans-serif';
    g.fillText('Keep level. Do not shake.', 256, 206, 470);
    g.fillText('Do not open.', 256, 256, 470);
  });
  textures.push(label);
  const box = new GeoBatch();
  const o = (x: number, y: number, z: number): THREE.Matrix4 => at(SEAT.x + x, SEAT.y + y, SEAT.z + z);
  box.box('shell', 0.36, 0.3, 0.46, o(0, 0.16, 0), 0xf1f5f7);
  box.box('shell', 0.38, 0.075, 0.48, o(0, 0.345, 0), 0x1d5fa8);
  box.box('shell', 0.04, 0.03, 0.2, o(0.02, 0.43, 0), 0x1f2937);
  for (const z of [-0.09, 0.09]) box.box('shell', 0.03, 0.05, 0.02, o(0.02, 0.405, z), 0x1f2937);
  for (const z of [-0.15, 0.15]) {
    // Straps down to the seat, with a buckle in front
    box.box('shell', 0.4, 0.006, 0.036, o(0, 0.387, z), 0x111827);
    box.box('shell', 0.006, 0.39, 0.036, o(0.194, 0.195, z), 0x111827);
    box.box('shell', 0.014, 0.05, 0.05, o(0.199, 0.33, z), 0xcbd5e1);
  }
  box.add('label', new THREE.PlaneGeometry(0.25, 0.156), o(0.1825, 0.165, 0).multiply(at(0, 0, 0, 0, Math.PI / 2, 0)));
  seat.add(box.build({ shell: std({ vertexColors: true, roughness: 0.45 }), label: std({ map: label, roughness: 0.6 }) }, ['label']));
  if (people) {
    // A doctor beside it, facing the aisle like the seats
    seat.add(new THREE.Mesh(people.make([{ matrix: at(-1.03, FLOOR, SEAT.z + 0.62, 0, Math.PI / 2), seated: true }], 12), people.material));
  }
  seat.visible = false;
  coach.add(seat);

  const lampColor = new THREE.Color();
  return {
    group,
    update: (on, rules, dt, t) => {
      group.visible = seat.visible = on;
      if (!on) return;
      crowds.forEach((c, i) => {
        c.k = rules?.cleared[i] ? Math.min(1, c.k + dt / STEP_BACK_SEC) : 0;
        const k = c.k * c.k * (3 - 2 * c.k);
        c.root.position.copy(c.away).multiplyScalar((EDGE_M.back - EDGE_M.near) * k);
        c.root.position.y = c.k > 0 && c.k < 1 ? Math.abs(Math.sin(t * 8)) * 0.025 : 0;
      });
      // The lamps run along the zone, one after another
      for (let i = 0; i < lamps.length; i++) blinkers.setColorAt(i, lampColor.setScalar((t * 1.4 - i * 0.12) % 1 < 0.45 ? 1 : 0.22));
      blinkers.instanceColor!.needsUpdate = true;
    },
    boxAt: (out) => coach.localToWorld(out.set(SEAT.x, SEAT.y + 0.2, SEAT.z)),
    inCoach: (out) => coach.localToWorld(out),
    dispose: () => {
      disposeGroup(group);
      disposeGroup(seat);
      seat.removeFromParent();
      group.removeFromParent();
      mats.forEach((m) => m.dispose());
      textures.forEach((x) => x.dispose());
    },
  };
}

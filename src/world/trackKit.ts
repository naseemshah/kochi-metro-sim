// SPDX-License-Identifier: GPL-3.0-or-later
//
// What lies about on the decks of all lines and of the yard's ramp besides the rails, after photographs taken from the ends of its
// platforms: ties and orange conduits between the plinths, a walkway of loose slabs over the cables along
// each wall, transponders, gates at the platform ends, and the cabinets, machines and check rails of the
// points. All of it is small, so it only exists near the train, in short pieces of a few draw calls each.
import * as THREE from 'three';
import type { Zone } from './corridor';
import { GeoBatch, at, canvasTexture, disposeGroup, frameAt, seededRandom, type PathLike, type Profile } from './geoKit';
import { DECK_TOP, HALF_GAUGE, THIRD_RAIL_M, railTop, railWeb, tube } from './trackShapes';

export interface KitPoints extends Zone {
  path: PathLike;
}

export interface TrackKitOptions {
  /** The surveyed track, followed by forward chainage, from and to where the deck runs. */
  line: PathLike;
  from: number;
  to: number;
  /** From the surveyed track to the middle of the deck, and to the other track. */
  centre: (s: number) => number;
  opposite: (s: number) => number;
  /** Is there an edge wall on this side here? */
  wallAt: (side: 1 | -1, s: number) => boolean;
  /** Does another track leave over this side of the deck here? */
  leaving: (side: 1 | -1, s: number) => boolean;
  /** Steel bridges carry none of this. */
  bare: (s: number) => boolean;
  platforms: readonly Zone[];
  points: readonly KitPoints[];
  /** Chainages of the signals that stand between the tracks. */
  signals: readonly number[];
  /** Where only one track of two is meant: 1 is the surveyed one, with the wall to its right. */
  sides?: readonly (1 | -1)[];
  /** From the middle of the deck to the face of a wall, where that changes along the way. */
  wall?: (side: 1 | -1, s: number) => number;
  /** From the surveyed track to the third rail of a track, or null where it has none; inside both tracks if not given. */
  third?: (side: 1 | -1, s: number) => number | null;
  /** The joints between the spans, where they are not at regular distances. */
  joints?: readonly number[];
  /** Places where a track that is not in `points` leaves one of these: the tip of its blades. */
  turnouts?: readonly Turnout[];
  /** How the walls stand, where that is not as on the Blue Line. */
  deck?: Partial<DeckShape>;
  /** `slab` is concrete and `paint` plain, both with vertex colours. */
  materials: { slab: THREE.Material; paint: THREE.Material; railWeb: THREE.Material; railHead: THREE.Material };
}

export interface Turnout {
  s: number;
  side: 1 | -1;
  /** 1 if the other track leaves forwards, -1 if backwards. */
  way: 1 | -1;
}

export interface DeckShape {
  /** From the middle of the deck to the face of its wall. */
  wallM: number;
  /** Top of the walkway, and middle of the cables on the wall above it. */
  walkTop: number;
  cablesUp: number;
  /** Where the camera poles stand on the wall: metres from the middle, and its top. */
  pole: { at: number; up: number };
  /** Chainage of one of the joints between the spans. */
  jointS: number;
  /** There is room for cabinets between the two tracks. */
  cabinets: boolean;
}

export interface TrackKit {
  group: THREE.Group;
  /** Builds what is near the viewpoint a little at a time, or all of it at once. */
  update: (s: number, atOnce?: boolean) => void;
  setOn: (on: boolean) => void;
  dispose: () => void;
}

const PIECE_M = 100;
export const KIT_RANGE_M = 260;

const WALL_M = 4.24;
const BLUE_DECK: DeckShape = { wallM: WALL_M, walkTop: 0.24, cablesUp: 0.5, pole: { at: 4.37, up: 1.02 }, jointS: 12, cabinets: true };
/** From the face of the wall back to both edges of the walkway. */
const WALKWAY_BACK_M = { from: 0.62, to: 0.02 } as const;
const SLAB_M = 1;
const PLATFORM_TOP = 1.1;
/** Half the width of the cabinets between the tracks; the trains leave 0.4 m on either side of the middle. */
export const CABINET_HALF_M = 0.24;

const C = {
  tie: 0x7d786e, steel: 0x6f777a, galv: 0x9aa2a4, dark: 0x25282a, black: 0x17191a, conduit: 0xc4512a, yellow: 0xd9a31e,
  cabinet: 0xdcd9ca, cabinetEdge: 0xb9b6a8, label: 0xf2f0e8, sticker: 0xe0801c, red: 0xb3221d, gate: 0x5b574d, joint: 0x2c2b28,
};

/** Where a cabinet can stand beside points, the nearest place first that a signal does not take. */
export function cabinetSpots(p: Zone, taken: readonly number[], platforms: readonly Zone[]): number[] {
  const free = (s: number): boolean =>
    taken.every((t) => Math.abs(t - s) > 1.6) && platforms.every((z) => s < z.from - 1 || s > z.to + 1);
  const pick = (end: number, way: 1 | -1): number[] => {
    const s = [4, 5.5, 7, 9, 11].map((d) => end + way * d).find(free);
    return s === undefined ? [] : [s];
  };
  return [...pick(p.from, -1), ...pick(p.to, 1)];
}

export function buildTrackKit(o: TrackKitOptions): TrackKit {
  const group = new THREE.Group();
  group.name = 'track-kit';
  const { line, centre, opposite } = o;
  const shape: DeckShape = { ...BLUE_DECK, ...o.deck };
  const sides = o.sides ?? ([1, -1] as const);
  const TOP = shape.walkTop;
  const wallM = (side: 1 | -1, s: number): number => o.wall?.(side, s) ?? shape.wallM;
  const WIDTH = WALKWAY_BACK_M.from - WALKWAY_BACK_M.to;
  /** Inner edge and middle of the walkway, from the middle of the deck. */
  const walkFrom = (side: 1 | -1, s: number): number => wallM(side, s) - WALKWAY_BACK_M.from;
  const walkMid = (side: 1 | -1, s: number): number => walkFrom(side, s) + WIDTH / 2;
  const mats: Record<string, THREE.Material> = { ...o.materials, tall: o.materials.paint };
  const pipe = new THREE.CylinderGeometry(0.06, 0.06, 1, 7, 1, true).rotateZ(Math.PI / 2);
  const onPoints = (s: number, margin = 0): KitPoints | undefined => o.points.find((p) => s > p.from - margin && s < p.to + margin);
  const inPlatform = (s: number): boolean => o.platforms.some((z) => s > z.from && s < z.to);
  /** The track on this side of the deck. */
  const trackAt = (side: 1 | -1, s: number): number => (side === 1 ? 0 : opposite(s));
  const spot = (s: number, side: 1 | -1, fromMiddle: number, up: number): THREE.Matrix4 =>
    frameAt(line, s, centre(s) + side * fromMiddle, up);
  const walk = (side: 1 | -1, s: number): boolean => o.wallAt(side, s) && !o.leaving(side, s) && !o.bare(s);
  /** Multiples of `step` in a stretch, so that pieces join up. */
  const every = (from: number, to: number, step: number, phase = 0): number[] => {
    const out: number[] = [];
    for (let k = Math.ceil((from - phase) / step); k * step + phase < to; k++) out.push(k * step + phase);
    return out;
  };

  // --- Between and beside the rails -----------------------------------------------------------------
  function addTrackBed(b: GeoBatch, from: number, to: number): void {
    const gap = 2 * (HALF_GAUGE - 0.3);
    for (const side of sides) {
      for (const s of every(from, to, 2.5)) {
        if (o.bare(s) || onPoints(s, 3) || o.leaving(side, s)) continue;
        b.box('slab', gap, 0.15, 0.24, frameAt(line, s, trackAt(side, s), -0.235), C.tie);
      }
      for (const s of every(from, to, 10, side === 1 ? 3.6 : 6.2)) {
        if (o.bare(s) || onPoints(s, 3) || o.leaving(side, s)) continue;
        for (const dz of [-0.13, 0.13]) b.add('paint', pipe, frameAt(line, s + dz, trackAt(side, s), -0.33).scale(new THREE.Vector3(gap, 1, 1)), C.conduit);
      }
      // A transponder on its stand, which trains read as they pass
      const ahead = o.points.map((p) => (side === 1 ? p.to + 14 : p.from - 14)).filter((s) => s >= from && s < to);
      for (const s of [...every(from, to, 125, side === 1 ? 60 : 22), ...ahead]) {
        if (o.bare(s) || onPoints(s, 3) || o.leaving(side, s)) continue;
        const m = frameAt(line, s, trackAt(side, s), 0);
        b.box('paint', 0.56, 0.045, 0.3, m.clone().multiply(at(0, -0.02, 0)), C.yellow);
        for (const x of [-0.2, 0.2]) b.box('paint', 0.06, 0.38, 0.2, m.clone().multiply(at(x, -0.23, 0)), C.black);
      }
      // Sleeves where two lengths of the third rail's cover meet
      for (const s of every(from, to, 10.5, 4)) {
        if (o.bare(s) || onPoints(s)) continue;
        const third = o.third ? o.third(side, s) : trackAt(side, s) - side * THIRD_RAIL_M;
        if (third !== null) b.box('paint', 0.215, 0.07, 0.34, frameAt(line, s, third, 0.212), C.label);
      }
    }
    // Joints between the spans
    for (const s of o.joints?.filter((j) => j >= from && j < to) ?? every(from, to, 25, shape.jointS)) {
      if (o.bare(s) || inPlatform(s)) continue;
      const [l, r] = [-wallM(-1, s), wallM(1, s)];
      b.box('paint', r - l, 0.016, 0.16, spot(s, 1, (l + r) / 2, DECK_TOP + 0.004), C.joint);
    }
  }

  // --- Along the walls ------------------------------------------------------------------------------
  function addWallSide(b: GeoBatch, from: number, to: number, side: 1 | -1): void {
    const rand = seededRandom(Math.round(from) * 2 + side + 7);
    for (const s of every(from, to, SLAB_M, SLAB_M / 2)) {
      if (!walk(side, s - SLAB_M / 2) || !walk(side, s + SLAB_M / 2)) continue;
      // Loose slabs, no two of them quite level
      const shade = Math.round(150 + rand() * 62);
      const m = spot(s, side, walkMid(side, s) + (rand() - 0.5) * 0.025, TOP - 0.04 + (rand() - 0.5) * 0.014);
      b.box('slab', WIDTH, 0.075, SLAB_M - 0.025, m.multiply(at(0, 0, 0, (rand() - 0.5) * 0.012, 0, (rand() - 0.5) * 0.02)), (shade << 16) | ((shade - 3) << 8) | (shade - 11));
    }
    for (const s of every(from, to, 2)) {
      if (!walk(side, s - 0.5) || !walk(side, s + 0.5)) continue;
      const leg = TOP - 0.08 - DECK_TOP;
      b.box('paint', 0.07, leg, 0.07, spot(s, side, walkFrom(side, s) + 0.06, DECK_TOP + leg / 2), C.steel);
      b.box('paint', WIDTH, 0.05, 0.05, spot(s, side, walkMid(side, s), Math.max(DECK_TOP + 0.04, TOP - 0.38)), C.steel);
    }
    // Cleats that hold the three cables on the wall, and a box that they pass through now and then
    for (const s of every(from, to, 1.5, 0.4)) {
      if (walk(side, s)) b.box('paint', 0.1, 0.44, 0.045, spot(s, side, wallM(side, s) - 0.05, shape.cablesUp), C.galv);
    }
    for (const s of every(from, to, 50, side === 1 ? 17 : 41)) {
      if (!walk(side, s - 1) || !walk(side, s + 1)) continue;
      b.box('paint', 0.17, 0.5, 0.36, spot(s, side, wallM(side, s) - 0.085, shape.cablesUp + 0.02), C.cabinet);
      b.box('paint', 0.01, 0.1, 0.14, spot(s, side, wallM(side, s) - 0.176, shape.cablesUp + 0.12), C.sticker);
    }
    // The cables under the walkway were only laid down, not fixed
    let run: number[] = [];
    const lay = (): void => {
      if (run.length > 1) {
        for (const [k, color] of [C.black, C.dark, 0x676c6e, C.black].entries()) {
          const wave = (s: number): Profile => tube(
            side * (walkFrom(side, s) + 0.05 + k * 0.1 + 0.045 * Math.sin(s * 0.83 + k * 2.1) + 0.03 * Math.sin(s * 2.17 + k)),
            TOP - 0.325 + 0.03 * Math.sin(s * 1.31 + k * 1.7), 0.045
          );
          b.ribbon('paint', line, run, wave, { closed: true, offset: centre, color });
        }
      }
      run = [];
    };
    const steps = [from, ...every(from + 0.01, to - 0.01, 0.9), to];
    for (const s of steps) {
      if (walk(side, s)) run.push(s);
      else lay();
    }
    lay();
  }

  // --- The ends of the platforms --------------------------------------------------------------------
  function addGates(b: GeoBatch, from: number, to: number): void {
    for (const z of o.platforms) {
      for (const [s, way] of [[z.from, -1], [z.to, 1]] as const) {
        if (s < from || s >= to) continue;
        for (const side of sides) {
          if (![0.5, 2, 3.5].every((d) => walk(side, s + way * d))) continue;
          const mid = walkMid(side, s);
          const wide = WIDTH;
          // Steps down to the walkway
          for (let k = 0; PLATFORM_TOP - 0.04 - k * 0.22 > TOP + 0.2; k++) {
            const top = PLATFORM_TOP - 0.04 - k * 0.22;
            b.box('slab', wide, top - DECK_TOP, 0.3, spot(s + way * (0.17 + k * 0.3), side, mid, (top + DECK_TOP) / 2), 0xaaa79d);
          }
          const m = spot(s + way * 0.07, side, mid, PLATFORM_TOP);
          const bar = (x: number, y: number, w: number, h: number, color = C.gate, d = 0.04): void =>
            void b.box('tall', w, h, d, m.clone().multiply(at(x, y, 0)), color);
          for (const x of [-wide / 2, wide / 2]) bar(x, 0.64, 0.07, 1.28, C.gate, 0.07);
          for (const y of [0.1, 0.66, 1.22]) bar(0, y, wide, 0.045);
          for (let k = 1; k < 5; k++) bar(-wide / 2 + (wide * k) / 5, 0.66, 0.022, 1.12, C.gate, 0.022);
          bar(0, 0.86, 0.4, 0.27, C.red, 0.05);
          for (const [y, w, h] of [[0.94, 0.3, 0.045], [0.865, 0.24, 0.018], [0.825, 0.27, 0.018], [0.785, 0.2, 0.018]]) bar(0, y, w, h, C.label, 0.056);
          // A camera on a pole, on the wall at the end that trains leave by
          if (side !== -way) continue;
          const pole = spot(s + way * 2.1, side, shape.pole.at, shape.pole.up);
          b.box('tall', 0.1, 3.1, 0.1, pole.clone().multiply(at(0, 1.55, 0)), C.galv);
          b.box('tall', 0.24, 0.42, 0.18, pole.clone().multiply(at(0, 1.3, 0)), C.cabinetEdge);
          b.box('tall', 0.5, 0.05, 0.05, pole.clone().multiply(at(-side * 0.25, 3.05, 0)), C.galv);
          b.box('tall', 0.13, 0.13, 0.36, pole.clone().multiply(at(-side * 0.45, 2.95, 0, way * 0.25)), C.label);
        }
      }
    }
  }

  // --- Points ---------------------------------------------------------------------------------------
  /** How far the crossing track is from the surveyed one, to its right. */
  const across = (p: KitPoints, s: number): number => {
    const [q, c] = [p.path.sampleAt(s), line.sampleAt(s)];
    return (q.x - c.x) * c.rx + (q.z - c.z) * c.rz;
  };

  function addCabinet(b: GeoBatch, s: number, towards: 1 | -1): void {
    const m = spot(s, 1, 0, 0);
    const put = (w: number, h: number, d: number, x: number, y: number, z: number, color: number): void =>
      void b.box('tall', w, h, d, m.clone().multiply(at(x, y, z)), color);
    const W = CABINET_HALF_M * 2;
    put(W + 0.02, 0.2, 0.8, 0, DECK_TOP + 0.42, 0, C.tie);
    put(W, 1.25, 0.72, 0, 0.72, 0, C.cabinet);
    put(W + 0.05, 0.05, 0.79, 0, 1.37, 0, C.label);
    for (const z of [0.362, -0.362]) {
      put(W - 0.07, 1.1, 0.006, 0, 0.72, z, C.label);
      put(0.24, 0.24, 0.014, 0.02, 0.86, z, C.dark);
      put(0.15, 0.1, 0.014, 0.1, 1.2, z, C.black);
      put(0.09, 0.05, 0.02, 0.1, 1.21, z, C.red);
      put(0.1, 0.08, 0.014, -0.12, 1.2, z, C.sticker);
      put(0.15, 0.12, 0.014, 0, 0.5, z, 0xffffff);
      put(0.02, 0.14, 0.04, -0.17, 0.78, z, C.steel);
    }
    // Louvres on the sides that face the tracks
    for (const x of [-W / 2 - 0.003, W / 2 + 0.003]) for (let k = 0; k < 4; k++) put(0.008, 0.02, 0.4, x, 0.3 + k * 0.06, 0, C.cabinetEdge);
    // Its cables come up out of the deck in loops, on the side of the points
    for (let k = 0; k < 7; k++) {
      const x = -0.19 + k * 0.063;
      const red = k > 2;
      const pts = Array.from({ length: 7 }, (_, i) => {
        const t = i / 6;
        return new THREE.Vector3(x * (1 + t * 0.5), 0.06 - 0.44 * t * t + 0.2 * Math.sin(Math.PI * t), -towards * (0.38 + t * (0.55 + (k % 3) * 0.16))).applyMatrix4(m);
      });
      for (let i = 1; i < pts.length; i++) b.beam('tall', pts[i - 1], pts[i], 0.034, 0.034, red ? C.red : C.black);
    }
  }

  /** The machine beside the tips of the blades, with its rods; `outward` is 1 if the points lie ahead of it. */
  function addMachine(b: GeoBatch, s: number, side: 1 | -1, outward: 1 | -1): void {
    const m = frameAt(line, s, trackAt(side, s), 0);
    b.box('tall', 0.42, 0.24, 1.15, m.clone().multiply(at(side * (HALF_GAUGE + 0.62), -0.27, 0)), C.steel);
    b.box('tall', 0.36, 0.05, 0.6, m.clone().multiply(at(side * (HALF_GAUGE + 0.62), -0.125, 0.18)), C.galv);
    for (const dz of [-0.28, 0.1]) b.box('paint', 2.1, 0.045, 0.06, m.clone().multiply(at(side * 0.3, -0.06, outward * dz)), C.galv);
    b.box('paint', 1.05, 0.05, 0.2, m.clone().multiply(at(0, -0.1, -outward * 3.2)), C.yellow);
  }

  function addPoints(b: GeoBatch, p: KitPoints, from: number, to: number): void {
    const here = (s: number): boolean => s >= from && s < to;
    for (const s of shape.cabinets ? cabinetSpots(p, o.signals, o.platforms) : []) if (here(s)) addCabinet(b, s, s < p.from ? 1 : -1);

    for (const [s, outward] of [[p.from + 1.6, 1], [p.to - 1.6, -1]] as const) {
      if (!here(s)) continue;
      const side: 1 | -1 = Math.abs(across(p, s)) < 0.5 * Math.abs(opposite(s)) ? 1 : -1;
      addMachine(b, s, side, outward);
    }

    // Plates under the rails of the crossing track; wide ones where two rails lie side by side
    for (const s of every(Math.max(from, p.from), Math.min(to, p.to), 0.65)) {
      const d = across(p, s);
      for (const r of [-HALF_GAUGE, HALF_GAUGE]) {
        const beside = Math.min(...[0, opposite(s)].flatMap((t) => [-HALF_GAUGE, HALF_GAUGE].map((q) => Math.abs(t + q - d - r))));
        const wide = beside < 0.44 ? 0.4 + 2 * beside : 0.38;
        b.box('paint', wide, 0.024, 0.18, frameAt(line, s, d + r, -0.108), C.dark);
        for (const x of [-0.12, 0.12]) b.box('paint', 0.06, 0.06, 0.1, frameAt(line, s, d + r + Math.sign(x) * (wide / 2 - 0.05), -0.085), C.black);
      }
    }

    // Check rails across from the two places where the crossing track cuts through a rail
    for (const side of [1, -1] as const) {
      const off = (s: number): number => across(p, s) - trackAt(side, s);
      let cut: number | null = null;
      for (let s = p.from; s < p.to && cut === null; s += 0.25) {
        if ((Math.abs(off(s)) - 2 * HALF_GAUGE) * (Math.abs(off(s + 0.25)) - 2 * HALF_GAUGE) <= 0) cut = s;
      }
      if (cut === null || !here(cut)) continue;
      const hand = Math.sign(off(cut));
      const steps = [-2.2, -1.1, 0, 1.1, 2.2].map((d) => cut! + d);
      const rail = (offset: (s: number) => number): void => {
        b.ribbon('railWeb', line, steps, railWeb(0), { closed: true, caps: true, offset });
        b.ribbon('railHead', line, steps, railTop(0), { offset });
      };
      // The flangeway is wider than the real 42 mm, which could not be told from the cab
      rail((s) => trackAt(side, s) - hand * (HALF_GAUGE - 0.13));
      rail((s) => across(p, s) + hand * (HALF_GAUGE - 0.13));
    }
  }

  function* buildSteps(from: number, to: number): Generator<void, THREE.Group> {
    const b = new GeoBatch();
    addTrackBed(b, from, to);
    yield;
    for (const side of sides) {
      addWallSide(b, from, to, side);
      yield;
    }
    addGates(b, from, to);
    for (const t of o.turnouts ?? []) {
      const s = t.s + t.way * 1.6;
      if (s >= from && s < to) addMachine(b, s, t.side, t.way);
    }
    for (const p of o.points) {
      if (p.to + 20 < from || p.from - 20 > to) continue;
      addPoints(b, p, from, to);
      yield;
    }
    return b.build(mats, ['paint', 'railWeb', 'railHead']);
  }

  // --- Near the train -------------------------------------------------------------------------------
  const pieces: Array<{ from: number; to: number; built: THREE.Group | null }> = [];
  for (let s = o.from; s < o.to - 0.1; ) {
    const to = Math.min(o.to, (Math.floor(s / PIECE_M) + 1) * PIECE_M);
    pieces.push({ from: s, to, built: null });
    s = to;
  }
  let job: { piece: (typeof pieces)[number]; work: Generator<void, THREE.Group> } | null = null;
  let on = true;

  function drop(p: (typeof pieces)[number]): void {
    if (!p.built) return;
    group.remove(p.built);
    disposeGroup(p.built);
    p.built = null;
  }

  function update(s0: number, atOnce = false): void {
    if (!on) return;
    const far = (p: Zone): number => Math.max(0, p.from - s0, s0 - p.to);
    for (const p of pieces) if (p.built && far(p) > KIT_RANGE_M + 60) drop(p);
    if (job && far(job.piece) > KIT_RANGE_M + 60) job = null;
    const deadline = performance.now() + 1.2;
    do {
      if (!job) {
        let next: (typeof pieces)[number] | null = null;
        for (const p of pieces) if (!p.built && far(p) < KIT_RANGE_M && (!next || far(p) < far(next))) next = p;
        if (!next) return;
        job = { piece: next, work: buildSteps(next.from, next.to) };
      }
      const r = job.work.next();
      if (r.done) {
        job.piece.built = r.value;
        group.add(r.value);
        job = null;
      }
    } while (atOnce || performance.now() < deadline);
  }

  return {
    group,
    update,
    setOn: (v) => {
      on = v;
      group.visible = v;
      if (v) return;
      job = null;
      pieces.forEach(drop);
    },
    dispose: () => {
      pieces.forEach(drop);
      pipe.dispose();
    },
  };
}

// --- The deck itself ----------------------------------------------------------------------------------

/** One tile of the deck: its full width between the walls, and this long. */
export const BED_TILE_M = 16;
const BED_W = 256;
const BED_H = 512;

/** Smooth noise from 0 to 1 that joins up along the track, `cells` of them in a tile. */
function noise(seed: number, across: number, cells: number): (x: number, y: number) => number {
  const rand = seededRandom(seed);
  const grid = Array.from({ length: (across + 2) * cells }, rand);
  return (x, y) => {
    const [fx, fy] = [x * across, y * cells];
    const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
    const [ax, ay] = [fx - ix, fy - iy].map((t) => t * t * (3 - 2 * t));
    const g = (i: number, j: number): number => grid[(j % cells) * (across + 2) + i];
    return (g(ix, iy) * (1 - ax) + g(ix + 1, iy) * ax) * (1 - ay) + (g(ix, iy + 1) * (1 - ax) + g(ix + 1, iy + 1) * ax) * ay;
  };
}

const ease = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The deck after some monsoons, seen from above: grey going to black with brake dust, algae along the
 * walls, and water standing where the plinths keep it from running off. `water` is 0 to 1.
 */
export function bedAt(trackCentreM: number): (x: number, y: number) => { rgb: [number, number, number]; water: number } {
  const [broad, patch, grain, low, edge] = [noise(5, 4, 5), noise(6, 14, 26), noise(7, 90, 190), noise(8, 9, 13), noise(9, 40, 84)];
  return (x, y) => {
    const fromMiddle = Math.abs(x - 0.5) * 2 * WALL_M;
    const fromTrack = Math.abs(fromMiddle - trackCentreM / 2);
    const fromRail = Math.abs(fromTrack - HALF_GAUGE);
    // Water only stands between the plinths of a track and beside them, not along the trough in the middle
    const bay = fromMiddle < trackCentreM / 2 - HALF_GAUGE ? 0 : ease(0.3, 0.42, fromRail);
    const depth = low(x, y) + 0.16 * (edge(x, y) - 0.5) + 0.2 * (broad(x, y) - 0.5);
    const water = bay * ease(0.6, 0.635, depth);
    const damp = bay * ease(0.46, 0.6, depth);
    let v = 92 + 46 * (broad(x, y) - 0.5) + 24 * (patch(x, y) - 0.5) + 22 * (edge(x, y) - 0.5) + 30 * (grain(x, y) - 0.5);
    v *= 1 - 0.34 * damp - 0.3 * (1 - ease(0.1, 0.75, fromRail));
    const algae = ease(0.9, 0, WALL_M - fromMiddle) * ease(0.35, 0.7, patch(x, y));
    const rust = 1 - ease(0.05, 0.6, fromRail);
    const dry = [v * (1 - 0.3 * algae) + 7 * rust, v * 0.975 * (1 - 0.16 * algae), v * 0.91 * (1 - 0.42 * algae) - 7 * rust];
    const wet = [46, 51, 53];
    return { rgb: dry.map((c, i) => Math.max(0, Math.min(255, c * (1 - water) + wet[i] * water))) as [number, number, number], water };
  };
}

/** Its colours, and how rough it is, so that the pools shine and the rest does not. */
export function makeBedTextures(trackCentreM: number): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const look = bedAt(trackCentreM);
  const pixels = Array.from({ length: BED_W * BED_H }, (_, i) => look(((i % BED_W) + 0.5) / BED_W, (Math.floor(i / BED_W) + 0.5) / BED_H));
  const paint = (at: (p: (typeof pixels)[number]) => readonly number[]): THREE.CanvasTexture =>
    canvasTexture(BED_W, BED_H, (ctx) => {
      const img = ctx.createImageData(BED_W, BED_H);
      pixels.forEach((p, i) => img.data.set([...at(p), 255], i * 4));
      ctx.putImageData(img, 0, 0);
    }, true);
  const map = paint((p) => p.rgb);
  // Not quite a mirror: rain and trains keep the water moving, and the sun would glare in it. Its edge is
  // sharp, as anything halfway between the two would light up as an outline beside a lit train
  const roughnessMap = paint((p) => Array<number>(3).fill(p.water > 0.5 ? 130 : 255));
  roughnessMap.colorSpace = THREE.NoColorSpace;
  return { map, roughnessMap };
}

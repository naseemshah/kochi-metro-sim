// SPDX-License-Identifier: GPL-3.0-or-later
//
// Starter signals, signals ahead of points, and speed boards along a line, shared by the Blue Line and the pink line.
import * as THREE from 'three';
import { starterSignalS } from '../sim/berth';
import { TRAIN_CONSTANTS } from '../sim/physics';
import type { SlowZone, TrackSpline } from '../sim/spline';
import { homeIsRed, type HomeSignal } from '../sim/stationPoints';
import type { StationData } from '../types';
import { platformZone } from './corridor';
import type { WallOpening } from './wallCables';
import { GeoBatch, at, canvasTexture, frameAt } from './geoKit';
import { dirtyPaint, paintGrime } from './grime';

/** What a signal shows: amber only counts down to the start of a race. */
export interface SignalLights {
  red: boolean;
  amber: boolean;
  green: boolean;
}

export interface LineSigns {
  group: THREE.Group;
  update: (
    worldS: number,
    targetStationIdx: number,
    holdRedSignal: boolean,
    scoredIndices: ReadonlySet<number>,
    reversed: boolean,
    held?: ReadonlySet<string>,
    race?: SignalLights
  ) => void;
  /** Puts up the boards of a limit that holds for the first drive only, or hides them. */
  setLesson: (zone: SlowZone | null) => void;
  /** Moves boards off the stretches where the edge wall makes way for another track, to the wall ahead of them. */
  clearOpenings: (openings: ReadonlyArray<Pick<WallOpening, 'side' | 'from' | 'to'>>) => void;
  /** Holds the signal ahead of points at this chainage at red for the train, or none of them. On a non-stop run they all stay green. */
  holdHome: (s: number | null, allGreen: boolean) => void;
  /** The lights of the signal at the head of a station's platform. */
  lightsOf: (stationIdx: number, reversed: boolean) => THREE.Object3D[];
  dispose: () => void;
}

/** Where a speed board is fixed: from the middle of the deck to the driver's left, and above the rails. */
export interface BoardMount {
  lateralM: number;
  /** Middle of the disc, and foot of its pole. */
  upM: number;
  footM: number;
}

export const BOARD_RADIUS_M = 0.42;
/** A board is this far ahead of an opening in the wall: another track is still well to the side there. */
const AHEAD_OF_OPENING_M = 8;
/** On top of the edge wall, with the disc above the handrail: as far from the train as the deck allows. */
export const ON_WALL: BoardMount = { lateralM: 4.37, upM: 2.36, footM: 1.02 };

export interface LineSignOptions {
  /** How the speed boards are fixed along the line; on the edge wall if not given. */
  boardMount?: (s: number) => BoardMount;
  /** Chainage where the line's own speed boards begin. */
  boardsFrom?: number;
  /** Also signal the departure beyond the last station, for trains that turn back there. */
  turnback?: boolean;
  /** Signals ahead of points, besides the starters. */
  homes?: readonly HomeSignal[];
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
  paintGrime(ctx, { seed: limitKmh, amount: 0.75 });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface Board {
  s: number;
  reversed: boolean;
  group: THREE.Group;
}

interface LineSignal {
  s: number;
  /** Station whose platform it stands at the head of; -1 for one ahead of points. */
  stationIdx: number;
  home: HomeSignal | null;
  reversed: boolean;
  green: THREE.MeshBasicMaterial;
  red: THREE.MeshBasicMaterial;
  amber: THREE.MeshBasicMaterial;
  group: THREE.Group;
  /** Where it stands, and where it stands for a race: further on, so that a waiting driver sees all of it. */
  place: THREE.Vector3;
  raceAt: THREE.Vector3;
}

/** How much further on the start signal of a race stands. */
const RACE_FURTHER_M = 8;

export function buildLineSigns(
  spline: TrackSpline,
  stations: StationData[],
  galv: THREE.Material,
  { boardMount = () => ON_WALL, boardsFrom = 0, turnback = false, homes = [] }: LineSignOptions = {}
): LineSigns {
  const group = new THREE.Group();
  // All boards share one disc: opening the edge wall beside one of them would cut a piece out of every one
  group.userData.keepWhole = true;
  const centre = (s: number) => -spline.getTrackCentreAt(s) * 0.5;
  const platforms = stations.map((st) => platformZone(st, spline));
  const geometries: THREE.BufferGeometry[] = [];
  // --- Starter signals, one per direction at each station -----------------------------------------
  const signals: LineSignal[] = [];
  const sigMats: THREE.Material[] = [];
  // Dust is paler than the black paint, so the paint is in the picture too
  const bodyTex = dirtyPaint('#11161c', 41, 256, 2);
  const sigBody = new THREE.MeshStandardMaterial({ map: bodyTex, roughness: 0.5, metalness: 0.5 });
  const mTex = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#090d12';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 44px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('M', 32, 34);
    paintGrime(ctx, { seed: 42, amount: 0.8 });
  });
  const mMat = new THREE.MeshBasicMaterial({ map: mTex });
  sigMats.push(sigBody, mMat);
  const lensGeo = new THREE.CircleGeometry(0.13, 18);
  geometries.push(lensGeo);
  // The glow of the start signal in a race, moved to the signal the train waits at
  const haloTex = canvasTexture(64, 64, (ctx) => {
    const blur = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
    blur.addColorStop(0, 'rgba(255,255,255,.8)');
    blur.addColorStop(0.35, 'rgba(255,255,255,.25)');
    blur.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.clearRect(0, 0, 64, 64);
    ctx.fillStyle = blur;
    ctx.fillRect(0, 0, 64, 64);
  });
  const haloGeo = new THREE.PlaneGeometry(1.1, 1.1);
  geometries.push(haloGeo);
  const halos = ([['green', 3.62, 0x2bff8a], ['amber', 3.25, 0xffb020], ['red', 2.88, 0xff3626]] as const).map(([key, y, color]) => {
    const mat = new THREE.MeshBasicMaterial({ map: haloTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    sigMats.push(mat);
    const mesh = new THREE.Mesh(haloGeo, mat);
    mesh.position.set(0, y, 0.36);
    mesh.visible = false;
    return { key, mesh };
  });
  const textures: THREE.Texture[] = [bodyTex, mTex, haloTex];
  const sigShell = (() => {
    const b = new GeoBatch();
    b.box('galv', 0.12, 4.0, 0.12, at(0, 1.6, 0));
    b.box('body', 0.44, 1.2, 0.26, at(0, 3.25, 0));
    b.box('body', 0.44, 0.42, 0.24, at(0, 4.1, 0));
    const visor = new THREE.CylinderGeometry(0.15, 0.15, 0.2, 16, 1, true, -Math.PI * 0.62, Math.PI * 1.24);
    visor.rotateX(Math.PI / 2);
    for (const y of [3.62, 3.25, 2.88]) b.add('body', visor, at(0, y, 0.23));
    b.add('m', new THREE.PlaneGeometry(0.36, 0.34), at(0, 4.1, 0.125));
    visor.dispose();
    return b.geometries();
  })();
  sigShell.forEach((g) => geometries.push(g));
  function addSignal(s: number, reversed: boolean, stationIdx: number, home: HomeSignal | null): void {
    const g = new THREE.Group();
    g.applyMatrix4(frameAt(spline, s, centre(s), -0.1, reversed ? Math.PI : 0));
    for (const [key, geo] of sigShell) {
      g.add(new THREE.Mesh(geo, key === 'galv' ? galv : key === 'm' ? mMat : sigBody));
    }
    const green = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const red = new THREE.MeshBasicMaterial({ color: 0x450a0a });
    const amber = new THREE.MeshBasicMaterial({ color: 0x2a1c04 });
    sigMats.push(green, red, amber);
    const gl = new THREE.Mesh(lensGeo, green);
    gl.position.set(0, 3.62, 0.14);
    const rl = new THREE.Mesh(lensGeo, red);
    rl.position.set(0, 2.88, 0.14);
    const al = new THREE.Mesh(lensGeo, amber);
    al.position.set(0, 3.25, 0.14);
    g.add(gl, rl, al);
    group.add(g);
    const on = s + (reversed ? -1 : 1) * RACE_FURTHER_M;
    const raceAt = new THREE.Vector3().setFromMatrixPosition(frameAt(spline, on, centre(on), -0.1, 0));
    signals.push({ s, stationIdx, home, reversed, green, red, amber, group: g, place: g.position.clone(), raceAt });
  }
  stations.forEach((st, i) => {
    for (const reversed of [false, true]) {
      if (i === (reversed ? 0 : stations.length - 1) && !(turnback && !reversed)) continue;
      addSignal(starterSignalS(st, reversed), reversed, i, null);
    }
  });
  for (const home of homes) addSignal(home.s, home.reversed, -1, home);

  // --- Speed boards where a lower limit starts, for both directions ---------------------------------
  const boardGeo = new THREE.CircleGeometry(BOARD_RADIUS_M, 28);
  const boardPole = new THREE.BoxGeometry(0.07, 1, 0.07);
  geometries.push(boardGeo, boardPole);
  const boardMats = new Map<number, THREE.MeshBasicMaterial>();
  const boards: Board[] = [];
  /** Boards of the first drive, which has a low limit of its own; put up when it is first needed. */
  let lesson: Board[] | null = null;
  let lessonOn = false;
  function standAt(board: Board, s: number): void {
    const { lateralM } = boardMount(s);
    board.s = s;
    frameAt(spline, s, centre(s) + (board.reversed ? lateralM : -lateralM), 0, board.reversed ? Math.PI : 0)
      .decompose(board.group.position, board.group.quaternion, board.group.scale);
  }
  function clearOpenings(openings: ReadonlyArray<Pick<WallOpening, 'side' | 'from' | 'to'>>): void {
    for (const board of boards) {
      const o = openings.find((q) => q.side === (board.reversed ? 1 : -1) && board.s > q.from - AHEAD_OF_OPENING_M && board.s < q.to + AHEAD_OF_OPENING_M);
      if (o) standAt(board, board.reversed ? o.to + AHEAD_OF_OPENING_M : o.from - AHEAD_OF_OPENING_M);
    }
  }
  function addBoard(s: number, limit: number, reversed: boolean): Board {
    const z = platforms.find((p) => s > p.from - 3 && s < p.to + 3);
    if (z) s = reversed ? z.to + 4 : z.from - 4;
    let m = boardMats.get(limit);
    if (!m) {
      const tex = makeSpeedSignTexture(limit);
      textures.push(tex);
      m = new THREE.MeshBasicMaterial({ map: tex });
      boardMats.set(limit, m);
      sigMats.push(m);
    }
    const mount = boardMount(s);
    const g = new THREE.Group();
    const board: Board = { s, reversed, group: g };
    standAt(board, s);
    const pole = new THREE.Mesh(boardPole, galv);
    // Up behind the disc, not past it
    const poleM = mount.upM - 0.27 - mount.footM;
    pole.scale.y = poleM;
    pole.position.set(0, mount.footM + poleM / 2, -0.05);
    const disc = new THREE.Mesh(boardGeo, m);
    disc.position.y = mount.upM;
    g.add(pole, disc);
    group.add(g);
    boards.push(board);
    return board;
  }
  function setLesson(zone: SlowZone | null): void {
    lessonOn = !!zone;
    if (zone && !lesson) lesson = [addBoard(zone.from, zone.kmh, false), addBoard(zone.to, spline.limitAt(zone.to + 10), false)];
  }
  for (let i = 1; i < spline.samples.length; i++) {
    const a = spline.samples[i - 1];
    const b = spline.samples[i];
    if (a.s < boardsFrom) continue;
    if (b.limitKmh < a.limitKmh) addBoard(b.s, b.limitKmh, false);
    if (a.limitKmh < b.limitKmh) addBoard(a.s, a.limitKmh, true);
  }

  let heldHomeS: number | null = null;
  let homesGreen = false;
  function holdHome(s: number | null, allGreen: boolean): void {
    heldHomeS = s;
    homesGreen = allGreen;
  }

  function light(sig: LineSignal, red: boolean, amber = false, green = !red): void {
    sig.green.color.setHex(green ? 0x2bff8a : 0x05281a);
    sig.amber.color.setHex(amber ? 0xffb020 : 0x2a1c04);
    sig.red.color.setHex(red ? 0xff3626 : 0x2a0606);
  }

  function update(
    worldS: number,
    targetStationIdx: number,
    holdRedSignal: boolean,
    scoredIndices: ReadonlySet<number>,
    reversed: boolean,
    /** For a train on neither line's timetable: the stations whose signal in its direction is red. */
    held?: ReadonlySet<string>,
    /** In a race the signal ahead of the train shows these, and the rest are green. */
    race?: SignalLights
  ): void {
    const n = stations.length;
    for (const { mesh } of halos) mesh.visible = false;
    for (const sig of signals) {
      const near = Math.abs(sig.s - worldS) < 1500;
      sig.group.visible = near;
      if (!near) continue;
      sig.group.position.copy(race && !sig.home && sig.reversed === reversed ? sig.raceAt : sig.place);
      if (sig.home) {
        sig.group.visible = !held || sig.reversed === reversed;
        light(sig, !homesGreen && sig.reversed === reversed && (sig.s === heldHomeS || homeIsRed(sig.home, worldS, TRAIN_CONSTANTS.lengthM)));
        continue;
      }
      // The yard run has its own signal at Muttom, drawn with the depot
      if (targetStationIdx < 0 && sig.reversed && stations[sig.stationIdx].name === 'Muttom') sig.group.visible = false;
      // Those for the other direction would only mislead a driver who has the line to themself
      if (held && sig.reversed !== reversed) sig.group.visible = false;
      let showAmber = false;
      let showGreen: boolean | null = null;
      let showRed = !!held?.has(stations[sig.stationIdx].code);
      if (!held && sig.reversed === reversed) {
        // Red on the approach to a booked stop, while berthed, and until the route is set again
        const idx = reversed ? n - 1 - sig.stationIdx : sig.stationIdx;
        const ahead = reversed ? worldS - sig.s : sig.s - worldS;
        showRed =
          (idx === targetStationIdx && !scoredIndices.has(idx)) ||
          (holdRedSignal && ahead > -8 && ahead < 80);
        if (race) {
          const mine = ahead > -8 && ahead < 80 && !holdRedSignal;
          showRed = mine ? race.red : holdRedSignal && ahead > -8 && ahead < 80;
          showAmber = mine && race.amber;
          showGreen = mine ? race.green : !showRed;
          if (mine) {
            for (const { key, mesh } of halos) {
              if (mesh.parent !== sig.group) sig.group.add(mesh);
              mesh.visible = race[key];
            }
          }
        }
      }
      light(sig, showRed, showAmber, showGreen ?? !showRed);
    }
    for (const b of boards) b.group.visible = Math.abs(b.s - worldS) < 700 && (lessonOn || !lesson?.includes(b));
  }

  function dispose(): void {
    geometries.forEach((g) => g.dispose());
    textures.forEach((t) => t.dispose());
    sigMats.forEach((m) => m.dispose());
  }

  const lightsOf = (stationIdx: number, reversed: boolean): THREE.Object3D[] =>
    signals.find((sig) => sig.stationIdx === stationIdx && sig.reversed === reversed)?.group.children.slice(-3) ?? [];

  return { group, update, setLesson, clearOpenings, holdHome, lightsOf, dispose };
}

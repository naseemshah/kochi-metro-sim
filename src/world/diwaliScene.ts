// SPDX-License-Identifier: GPL-3.0-or-later
//
// Diwali Sky in the world: the show, the lamps, the light of the bursts on the city and the water,
// and the four places to watch from.
import * as THREE from 'three';
import { DroneFleet } from '../sim/droneShow';
import { FireworkShow, MOMENTS, momentAt, type Moment, type Shell, type ShowSpot, type Vec3 } from '../sim/fireworkShow';
import type { TrackSpline } from '../sim/spline';
import type { GraphicsSettings, StationData } from '../types';
import type { FireworkSound } from '../audio/fireworkSound';
import { platformZone } from './corridor';
import { buildDroneLights } from './droneLights';
import { buildFestiveLights, type FestiveLights, type FestiveSources } from './festiveLights';
import { SHELL_SLOTS, buildFireworks } from './fireworks';
import { buildLampBalcony, type LampBalcony } from './lampBalcony';
import { buildNightGlow } from './nightGlow';
import type { SceneRig } from './scene';
import { buildWaterShine } from './waterShine';

export const VIEWS = ['window', 'cab', 'roof', 'drone'] as const;
export type DiwaliView = (typeof VIEWS)[number];

export interface DiwaliSource {
  rig: SceneRig;
  spline: TrackSpline;
  stations: StationData[];
  houses: { mapped: FestiveSources['mapped']; infill: FestiveSources['infill'] };
  jetty: { group: THREE.Group; water: THREE.MeshStandardMaterial };
  river: THREE.MeshStandardMaterial;
  people: FestiveSources['people'];
  /** Front to back, each with +Z towards the front and +X to the left. */
  coaches: readonly THREE.Group[];
  sound: FireworkSound;
  /** The windows of the houses, the lights in the coaches and the lamps over the platforms: 1 as usual. */
  dimLights: (windows: number, coaches: number, platforms: number) => void;
  reducedMotion: () => boolean;
}

export interface DiwaliScene {
  /** A new night: an empty sky. */
  begin: () => void;
  /** Dark houses and an ordinary night again. */
  end: () => void;
  setQuality: (g: GraphicsSettings) => void;
  /** Lights the balcony lamps from the start. */
  story: (on: boolean) => void;
  update: (dt: number, frameMs: number, trainS: number, view: DiwaliView | null, showing: boolean) => void;
  /** Places the camera; not for the cab, which has its own. */
  placeCamera: (view: DiwaliView, dt: number) => void;
  /** Drag to look around, in radians. */
  look: (dYaw: number, dPitch: number) => void;
  lookAhead: () => void;
  /** Sends up a firework of one's own where the picture was touched, from -1 to 1. */
  launch: (x: number, y: number) => 'up' | 'wait' | 'ground';
  /** Call where a frame is drawn. */
  draw: () => void;
  readonly moment: Moment | null;
  readonly quality: { sparks: number; water: number; glow: boolean };
}

/** How far up to look from the window: to the sky, to the water or to the lamps. */
const GAZE: Record<Moment['id'], number> = { tower: 0.27, fleet: 0.24, river: 0.1, jetty: 0.12, stadium: 0.22, houses: 0.2, finale: 0.24 };
/** Without a place to look at, the eye rests on the sky. */
const GAZE_BETWEEN = 0.22;
/** Where the drones fly from each place to watch, in radians to the right of straight ahead. */
const FLEET_AT: Record<DiwaliView, number> = { window: 1.42, cab: 0.5, roof: 0.36, drone: 0.72 };
const FLEET_AWAY = 235;
/** How high, and the most that half of a picture measures. The driver sees less of the sky. */
const FLEET_UP: Record<DiwaliView, number> = { window: 98, cab: 74, roof: 98, drone: 98 };
const FLEET_WIDE: Record<DiwaliView, number> = { window: 64, cab: 42, roof: 64, drone: 64 };
/** What can be seen past the frame of the window, in the same way. */
const PANE = [0.84, 1.98] as const;
/** At full strength the lamps make the white walls beside the window bright enough to glow, and the platform is lost in it. */
const PLATFORM_LAMPS = 0.25;
const RIVER_Y = 0.22;
const CANAL_Y = 0.42;
const LEVELS = {
  performance: { sparks: 110, water: 0, glow: false },
  balanced: { sparks: 230, water: 0.3, glow: true },
  ultra: { sparks: 360, water: 0.5, glow: true },
};

export function buildDiwaliScene(src: DiwaliSource): DiwaliScene {
  const { rig, spline, coaches, sound } = src;
  const group = new THREE.Group();
  group.name = 'diwali';
  group.visible = false;
  rig.scene.add(group);
  const fire = buildFireworks();
  const glow = buildNightGlow();
  const water = buildWaterShine([src.river, src.jetty.water]);
  group.add(fire.group);
  const fleet = new DroneFleet();
  const drones = buildDroneLights(fleet);
  group.add(drones.points);

  src.jetty.group.updateWorldMatrix(true, false);
  const jettyFrame = src.jetty.group.matrixWorld.clone();
  const lights: FestiveLights = buildFestiveLights({
    spline, stations: src.stations, mapped: src.houses.mapped, infill: src.houses.infill, jetty: jettyFrame, people: src.people,
    crowds: [[20330, -34, 34, 46], [20390, -30, 22, 30], [22560, -48, 22, 40], [19150, 20, 18, 34], [27760, -24, 14, 24]],
  });
  group.add(lights.group);
  let balcony: LampBalcony | null = null;

  // The fountains stand in a row on the quay, given here as places in the world
  const quay = Array.from({ length: 6 }, (_, i) => new THREE.Vector3(36 + i * 6.2, 1, -54.5).applyMatrix4(jettyFrame));
  const onQuay = new Map<string, Vec3>();
  const jettyMoment = MOMENTS.find((m) => m.id === 'jetty')!;
  jettyMoment.fountains = quay.map((p, i) => {
    onQuay.set(`q${i}`, [p.x, p.y, p.z]);
    return [-1 - i, 0, 0] as ShowSpot;
  });
  const place = ([s, right, up]: ShowSpot): Vec3 => {
    if (s < 0) return onQuay.get(`q${-1 - s}`)!;
    const p = spline.sampleAt(Math.max(0, Math.min(spline.totalLengthM, s)));
    return [p.x + p.rx * right, up, p.z + p.rz * right];
  };

  let show: FireworkShow | null = null;
  let now = 0;
  let festive = false;
  let telling = false;
  let level = { ...LEVELS.balanced };
  let slowFor = 0;
  let cap = 60;
  let moment: Moment | null = null;
  const eye: Vec3 = [0, 0, 0];
  const buffer = new THREE.Vector2();
  let waterNear = false;
  /** The glow would wash out the screens on the driver's desk. */
  let atDesk = false;

  const roofs = src.stations.map((st) => {
    const { from, to } = platformZone(st, spline);
    const p = spline.sampleAt((from + to) / 2);
    return { x: p.x, z: p.z, half: (to - from) / 2 };
  });
  /** 0 under the roof of a station. The light of a burst would go through it and leave a white patch on the polished floor. */
  function openSky(): number {
    let open = 1;
    for (const r of roofs) open = Math.min(open, THREE.MathUtils.smoothstep(Math.hypot(eye[0] - r.x, eye[2] - r.z), r.half - 6, r.half + 14));
    return open;
  }

  function useLevel(): void {
    fire.setSparks(level.sparks);
    fire.setGlow(level.glow && !atDesk ? 0.75 : 1.25);
    water.setScale(level.water);
  }

  /** Frames that stay slow cost sparks first, then the water, then the glow. Never the lamps. */
  function easeOff(frameMs: number, dt: number): void {
    const target = 1000 / cap;
    if (cap < 50 || dt <= 0) return;
    slowFor = frameMs > target * 1.28 ? slowFor + dt : Math.max(0, slowFor - dt * 2);
    if (slowFor < 2.5) return;
    slowFor = 0;
    if (level.sparks > 110) level.sparks = Math.max(110, Math.round(level.sparks * 0.7));
    else if (level.water > 0) level.water = level.water > 0.2 ? 0.2 : 0;
    else level.glow = false;
    useLevel();
  }

  // ---- which way the train goes, for all that has to be in view ------------------------------
  /** Straight ahead on the level, and how fast. */
  const ahead = new THREE.Vector3(0, 0, 1);
  let speed = 0;
  let lastS = NaN;
  let watching: DiwaliView | null = null;
  const facing = new THREE.Vector3();

  function follow(trainS: number, dt: number): void {
    if (dt <= 0) return;
    const p = spline.sampleAt(trainS);
    // It runs against the line. The way ahead turns slowly, so that the drones do not swing in a bend
    const hop = !(Math.abs(trainS - lastS) < 60);
    const k = hop ? 1 : 1 - Math.exp(-dt * 0.6);
    const flat = Math.hypot(p.tx, p.tz) || 1;
    ahead.set(ahead.x + (-p.tx / flat - ahead.x) * k, 0, ahead.z + (-p.tz / flat - ahead.z) * k).normalize();
    speed += hop ? -speed : (Math.max(0, Math.min(30, (lastS - trainS) / dt)) - speed) * (1 - Math.exp(-dt * 2));
    lastS = trainS;
  }

  /** The direction so many radians to the right of straight ahead. */
  const bearing = (a: number): [number, number] => [ahead.x * Math.cos(a) - ahead.z * Math.sin(a), ahead.z * Math.cos(a) + ahead.x * Math.sin(a)];

  /** A place for a burst in the sky that is in view. */
  function inView(u: number, v: number, away: number, leadSec: number): Vec3 | null {
    if (!watching) return null;
    const { camera } = rig;
    camera.getWorldDirection(facing);
    const mid = Math.atan2(facing.z * ahead.x - facing.x * ahead.z, facing.x * ahead.x + facing.z * ahead.z);
    const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) * 0.74;
    let [from, to] = [mid - half, mid + half];
    if (watching === 'window' && from < PANE[1] - 0.3 && to > PANE[0] + 0.3) [from, to] = [Math.max(from, PANE[0]), Math.min(to, PANE[1])];
    const way = from + ((u + 1) / 2) * (to - from);
    const [dx, dz] = bearing(way);
    // High enough to clear the roofs, and low enough for a whole burst to fit under the edge of the picture
    const high = Math.max(0.2, Math.min(0.42, Math.asin(facing.y) + (camera.fov * Math.PI) / 360 - 0.2));
    const low = Math.min(0.17, high - 0.07);
    // The same height looks higher towards the corners
    const up = Math.tan(low + Math.max(0, Math.min(1, v)) * (high - low)) * Math.cos(way - mid) * away;
    return [eye[0] + dx * away + ahead.x * speed * leadSec, Math.max(62, Math.min(235, eye[1] + up)), eye[2] + dz * away + ahead.z * speed * leadSec];
  }

  /** The drones keep up with the train, at the side it is watched from. */
  function flyDrones(trainS: number, view: DiwaliView | null, m: Moment | null, was: Moment | null): void {
    if (m !== was) {
      if (m?.drones) fleet.begin(m.drones, now);
      else fleet.leave(now);
    }
    fleet.update(now);
    if (!fleet.flying) return;
    const p = spline.sampleAt(trainS);
    const from = view ?? 'drone';
    const [dx, dz] = bearing(FLEET_AT[from]);
    const { camera } = rig;
    // On a narrow screen the picture is smaller, so that all of it can be seen
    const wide = Math.min(FLEET_WIDE[from], FLEET_AWAY * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect * 0.72);
    drones.points.position.set(p.x + dx * FLEET_AWAY, FLEET_UP[from], p.z + dz * FLEET_AWAY);
    drones.points.rotation.set(0, Math.atan2(-dx, -dz), 0);
    drones.points.scale.setScalar(wide);
  }

  function sendUp(shells: Shell[]): void {
    for (const sh of shells) {
      fire.add(sh);
      sound.shell(sh, now, eye);
    }
  }

  // ---- where to watch from ------------------------------------------------------------------
  const goal = { yaw: 0, pitch: 0 };
  const head = { yaw: 0, pitch: 0 };
  const REST: Record<DiwaliView, { yaw: number; pitch: number; fov: number }> = {
    // From the right-hand seats, a little towards the front
    window: { yaw: Math.PI / 2 + 0.34, pitch: 0, fov: 66 },
    cab: { yaw: 0, pitch: 0, fov: 60 },
    roof: { yaw: Math.PI - 0.34, pitch: 0.13, fov: 62 },
    drone: { yaw: Math.PI - 0.72, pitch: 0.03, fov: 58 },
  };
  let gazeUp = 0.16;
  /** From the air: ahead and to the right, and for the finale well to the side. */
  let airYaw = 0;
  let lastView: DiwaliView | null = null;
  const at = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const gaze = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const smoothAt = new THREE.Vector3();
  const smoothTurn = new THREE.Quaternion();
  const ray = new THREE.Raycaster();

  function placeCamera(view: DiwaliView, dt: number): void {
    const { camera } = rig;
    const rest = REST[view];
    const fresh = view !== lastView;
    if (fresh) {
      lastView = view;
      goal.yaw = goal.pitch = head.yaw = head.pitch = 0;
    }
    // The eye drifts to what there is to see
    gazeUp += ((moment ? GAZE[moment.id] : GAZE_BETWEEN) - gazeUp) * (1 - Math.exp(-dt * 0.5));
    airYaw += ((moment?.id === 'finale' ? -0.4 : 0) - airYaw) * (1 - Math.exp(-dt * 0.5));
    const k = 1 - Math.exp(-dt * 12);
    head.yaw += (goal.yaw - head.yaw) * k;
    head.pitch += (goal.pitch - head.pitch) * k;
    const coach = coaches[view === 'roof' ? 2 : 1];
    coach.updateWorldMatrix(true, false);
    const sway = src.reducedMotion() ? 0 : 1;
    if (view === 'window') at.set(-0.85, 2.34 + Math.sin(now * 5.3) * 0.0035 * sway, 0.36);
    else if (view === 'roof') at.set(1.2, 6.9, -19);
    else at.set(34 + Math.sin(now * 0.05) * 18 * sway, 40 + Math.sin(now * 0.037) * 7 * sway, -66 + Math.sin(now * 0.043) * 14 * sway);
    coach.localToWorld(at);
    coach.getWorldQuaternion(turn);
    // Outside, the camera is not tied to the train and follows it gently
    const calm = view === 'window' ? 1 : 1 - Math.exp(-dt * (view === 'roof' ? 5 : 1.6));
    if (fresh || smoothAt.distanceTo(at) > 120) {
      smoothAt.copy(at);
      smoothTurn.copy(turn);
    } else {
      // Keep up with the train itself, and only smooth its turns
      smoothAt.copy(at);
      smoothTurn.slerp(turn, calm);
    }
    camera.position.copy(smoothAt);
    euler.set(Math.max(-0.9, Math.min(1.35, (view === 'window' ? gazeUp : rest.pitch) + head.pitch)), rest.yaw + head.yaw + (view === 'drone' ? airYaw : 0), 0);
    gaze.setFromEuler(euler);
    camera.quaternion.copy(smoothTurn).multiply(gaze);
    if (camera.fov !== rest.fov) {
      camera.fov = rest.fov;
      camera.updateProjectionMatrix();
    }
  }

  return {
    get moment() { return moment; },
    get quality() { return level; },
    begin: () => {
      festive = true;
      now = 0;
      slowFor = 0;
      group.visible = true;
      fire.clear();
      fleet.clear();
      lastS = NaN;
      rig.setNewMoon(true);
      src.dimLights(0.15, 0.09, PLATFORM_LAMPS);
      show = new FireworkShow({ seed: Math.floor(Math.random() * 1e9), place, calm: src.reducedMotion(), most: SHELL_SLOTS - 4, sky: inView });
      moment = null;
    },
    end: () => {
      if (!festive) return;
      festive = false;
      telling = false;
      group.visible = false;
      fire.clear();
      fleet.clear();
      water.dark();
      sound.stop();
      rig.setNewMoon(false);
      src.dimLights(1, 1, 1);
      show = null;
      moment = null;
      lastView = null;
    },
    setQuality: (g) => {
      level = { ...LEVELS[g.powerSaver ? 'performance' : g.quality] };
      cap = g.powerSaver ? 30 : g.maxFps > 0 ? Math.min(60, g.maxFps) : 60;
      useLevel();
    },
    story: (on) => {
      if (on && !balcony) {
        balcony = buildLampBalcony(spline, src.people);
        group.add(balcony.group);
      }
      if (balcony) balcony.group.visible = on;
      if (on) {
        balcony!.reset();
        // From outside, a train at night is a row of lit windows
        src.dimLights(0.15, 1, PLATFORM_LAMPS);
      }
      telling = on;
    },
    update: (dt, frameMs, trainS, view, showing) => {
      if (!festive || !show) return;
      now += dt;
      if (atDesk !== (view === 'cab')) {
        atDesk = !atDesk;
        useLevel();
      }
      const { camera } = rig;
      camera.position.toArray(eye);
      const before = moment;
      moment = telling || !showing ? null : momentAt(trainS);
      watching = telling || !showing ? null : view;
      follow(trainS, dt);
      flyDrones(trainS, view, moment, before);
      if (dt > 0) sendUp(show.update(now, telling ? 22100 : trainS));
      const h = rig.renderer.getDrawingBufferSize(buffer).y;
      fire.update(now, camera, h);
      drones.update(camera, h);
      lights.update(now, camera, h);
      if (telling) balcony!.update(dt, now, camera, h);
      rig.lightFromBursts(fire.lights, view === 'drone' ? 1 : openSky());
      const byRiver = Math.abs(trainS - 24830) < 620;
      const byCanal = Math.abs(trainS - 22560) < 620;
      waterNear = byRiver || byCanal;
      if (waterNear) fire.setWaterLevel(byRiver ? RIVER_Y : CANAL_Y);
      const inside = view === 'window' || view === 'cab';
      sound.place(inside, moment?.id === 'tower' || moment?.id === 'finale' ? 0.7 : 0.1, showing ? Math.max(0, 1 - Math.abs(trainS - 20340) / 420) : 0);
      easeOff(frameMs, dt);
    },
    placeCamera,
    look: (dYaw, dPitch) => {
      goal.yaw += dYaw;
      goal.pitch = Math.max(-1, Math.min(1.1, goal.pitch + dPitch));
    },
    lookAhead: () => { goal.yaw = goal.pitch = 0; },
    launch: (x, y) => {
      if (!show) return 'ground';
      ray.setFromCamera(new THREE.Vector2(x, y), rig.camera);
      const { origin: o, direction: d } = ray.ray;
      if (d.y < 0.03) return 'ground';
      const away = Math.max(90, Math.min(270, (190 - o.y) / d.y));
      const to: Vec3 = [o.x + d.x * away, Math.max(48, o.y + d.y * away), o.z + d.z * away];
      const sh = show.own(now, to, 1);
      if (!sh) return 'wait';
      sendUp([sh]);
      return 'up';
    },
    draw: () => {
      if (festive && waterNear) water.draw(rig.renderer, fire.mirrored, rig.camera);
      else water.dark();
      rig.draw();
      if (festive && level.glow && !atDesk) glow.draw(rig.renderer);
    },
  };
}

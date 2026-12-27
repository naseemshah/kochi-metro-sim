// SPDX-License-Identifier: GPL-3.0-or-later
//
// The Night Race as it is seen: the other train on the other track, sparks, and a train that leans
// and shakes.
import * as THREE from 'three';
import type { GhostPose } from '../challenges/ghost';
import { GHOST_CHECK, GHOST_SLIDING } from '../challenges/ghost';
import type { RaceFeel } from '../challenges/rules/race';
import type { BendProfile } from '../sim/bends';
import { WEAR } from '../sim/wear';
import type { TrackSpline } from '../sim/spline';
import type { TrainsetInfo } from '../types';
import type { MetroTrainKit } from './metroTrain';
import { buildRailSparks, type SparkSource } from './railSparks';

/** How far a coach leans out on its springs, radians for each m/s² of push. */
const LEAN = 0.021;

export interface RaceScene {
  group: THREE.Group;
  update: (dt: number, now: { feel: RaceFeel; playerS: number; speedMs: number; ghost: GhostPose | null } | null) => void;
  /** The other train takes a name of its own. */
  setRival: (info: TrainsetInfo) => void;
  /** Shakes the picture, after the camera has been placed. */
  shakeCamera: (camera: THREE.PerspectiveCamera, inCab: boolean) => void;
  /** Nearness of the other train, 0 to 1. */
  rivalNear: () => number;
  /** Side push on the other train as a share of what lifts new wheels. */
  rivalStrain: () => number;
}

export function buildRaceScene(opts: {
  kit: MetroTrainKit;
  spline: TrackSpline;
  bends: BendProfile;
  rival: TrainsetInfo;
  coaches: readonly THREE.Group[];
  reducedMotion: () => boolean;
}): RaceScene {
  const { kit, spline, bends, coaches } = opts;
  const group = new THREE.Group();
  const train = kit.createTrain(opts.rival, 'VYTL');
  train.setOccupied(false);
  const sparks = buildRailSparks();
  // Tail and head light, so that the other train is found in the dark
  const glow = new THREE.PointLight(0xffe2b0, 0, 34, 1.6);
  group.add(train.group, sparks.object, glow);
  group.visible = false;

  const other = (s: number): number => -spline.getTrackCentreAt(s);
  let shake = 0;
  let clock = 0;
  let near = 0;
  let strain = 0;
  let on = false;

  /** A slow roll from side to side, passed back along the train. */
  const sway = (coach: number): number => Math.sin(clock * 8.2 - coach * 1.1);
  const wobble = (hz: number, phase: number): number =>
    Math.sin(clock * hz + phase) * 0.6 + Math.sin(clock * hz * 1.73 + phase * 2.1) * 0.4;

  return {
    group,
    rivalNear: () => near,
    rivalStrain: () => strain,
    setRival: (info) => train.setIdentity(info, 'VYTL'),
    update: (dt, now) => {
      if (!now) {
        if (!on) return;
        on = false;
        group.visible = false;
        sparks.clear();
        shake = near = 0;
        for (const c of coaches) c.rotation.z = 0;
        return;
      }
      on = true;
      group.visible = true;
      clock += dt;
      shake += (now.feel.shake - shake) * Math.min(1, dt * 7);
      // Positive push is to the left, which is a coach's own +X. The cab camera leans with its coach.
      const calm = opts.reducedMotion();
      coaches.forEach((c, i) => {
        const push = bends.pushAt(now.playerS - [11.1, 33.28, 55.45][i], now.speedMs);
        c.rotation.z = -Math.max(-4, Math.min(4, push)) * LEAN * (calm ? 0.35 : 1) - (calm ? 0 : wobble(38, i) * shake * 0.006 + sway(i) * now.feel.sway * 0.05);
      });

      const sources: SparkSource[] = [];
      const add = (list: readonly THREE.Object3D[], speedMs: number, push: number, sliding: boolean, other = false): void => {
        const grind = Math.max(0, Math.abs(push) - 0.95) / 1.4;
        if (grind > 0) sources.push({ coaches: list, speedMs, side: push > 0 ? 1 : -1, amount: Math.min(1, grind), other });
        if (sliding) sources.push({ coaches: list, speedMs, side: 0, amount: 0.8, other });
      };
      add(coaches, now.speedMs, now.feel.push, now.feel.sliding);

      const g = now.ghost;
      train.group.visible = !!g && Math.abs(g.s - now.playerS) < 1500;
      glow.intensity = 0;
      near = 0;
      if (g && train.group.visible) {
        const s = Math.max(70, Math.min(spline.totalLengthM - 5, g.s));
        train.place(spline, s, 1, other);
        const gap = Math.abs(s - now.playerS);
        train.setNear(gap < 260);
        train.coaches.forEach((c, i) => {
          c.rotation.z = -Math.max(-4, Math.min(4, bends.pushAt(s - [11.1, 33.28, 55.45][i], g.speedMs))) * LEAN;
        });
        const tail = spline.sampleOffset(s - (s > now.playerS ? 66 : -2), other(s));
        glow.position.set(tail.x, tail.y + 1.6, tail.z);
        glow.color.setHex(s > now.playerS ? 0xff5a3c : 0xffe2b0);
        glow.intensity = 26;
        if (gap < 500) add(train.coaches, g.speedMs, bends.onTrain(s, g.speedMs), !!(g.flags & (GHOST_SLIDING | GHOST_CHECK)) && g.speedMs > 2, true);
        strain = g.flags & GHOST_SLIDING ? 1 : Math.abs(bends.onTrain(s, g.speedMs)) / WEAR.liftMs2;
        near = Math.max(0, 1 - Math.max(0, gap - 60) / 90) * Math.min(1, g.speedMs / 12);
      }
      sparks.update(Math.min(0.05, dt), sources);
    },
    shakeCamera: (camera, inCab) => {
      if (!on || shake < 0.002 || opts.reducedMotion()) return;
      const k = shake * (inCab ? 1 : 0.6);
      camera.rotateX(wobble(47, 0.4) * k * 0.012);
      camera.rotateY(wobble(41, 1.9) * k * 0.009);
      camera.rotateZ(wobble(53, 3.1) * k * 0.014);
      camera.updateMatrixWorld(true);
    },
  };
}

// SPDX-License-Identifier: GPL-3.0-or-later
//
// What hard driving costs a train without speed protection: worn wheels, flat spots, hot brakes,
// and at last the wheels on the inside of a bend coming off the rail. Worn wheels also sway on the straight: real trains call it hunting.
import { TRAIN_CONSTANTS, tractionLimitMs2 } from './physics';

export const WEAR = {
  /** An empty test train with its motors opened up: share of the usual power. */
  power: 1.4,
  /** Push to the outside, m/s², that the wheels take without wear: about what a train at the board feels. */
  freeMs2: 0.6,
  /** Wheel wear for each metre, times the square of the push over that. */
  wheelRate: 0.0022,
  /** Share of power and of braking that is gone with wheels worn right through. */
  powerLost: 0.6,
  brakeLost: 0.5,
  /** A coach leans out on its springs, so the inner wheels lift well before the whole train would tip. */
  liftMs2: 2.6,
  /** Worn wheels climb sooner. */
  liftLost: 0.9,
  /** Seconds of lifting before the train stops itself, and seconds it is held to be looked over. */
  liftSec: 0.3,
  checkSec: 6,
  /** Braking and side push share the grip between wheel and rail, m/s². */
  gripMs2: 1.75,
  /** Flat spots for each second of sliding at 20 m/s. */
  flatRate: 0.6,
  /** Resistance of wheels that are flat right round, m/s². */
  flatDrag: 0.18,
  /** Heat for each unit of friction braking, and how fast it goes. Fading starts at `fadeAt`. */
  heatRate: 0.018,
  coolRate: 0.022,
  fadeAt: 0.4,
  fadeLost: 0.6,
  /** Above this speed, m/s, a train sways from rail to rail and does not settle by itself; worn wheels bring it down. */
  swayMs: 24.2,
  swayLost: 8,
  /** How fast swaying grows for each m/s too much, how fast it dies away below, and its push at the most, m/s². */
  swayGrow: 0.14,
  swayCalm: 0.45,
  swayPush: 1.5,
};

export interface WearState {
  /** 0 as new, 1 worn right through. */
  wheels: number;
  flats: number;
  heat: number;
  /** Swaying from rail to rail, 0 to 1. */
  sway: number;
  /** Seconds the wheels have been off the rail. */
  lifted: number;
  /** The train is stopping itself, or being looked over; seconds left once it stands. */
  check: number | null;
  /** How often that has happened. */
  trips: number;
  /** Push at this moment, m/s², positive to the left. */
  push: number;
  sliding: boolean;
}

export const freshWear = (): WearState => ({ wheels: 0, flats: 0, heat: 0, sway: 0, lifted: 0, check: null, trips: 0, push: 0, sliding: false });

/** The push at which the inner wheels leave the rail. */
export const liftAt = (w: Readonly<WearState>): number => WEAR.liftMs2 - WEAR.liftLost * w.wheels;

/** The speed above which the train starts to sway, m/s. */
export const swayAt = (w: Readonly<WearState>): number => WEAR.swayMs - WEAR.swayLost * w.wheels;

/** What the damage does to the train's power, brakes and rolling. */
export function wearEffects(w: Readonly<WearState>): { tractionShare: number; brakeFactor: number; dragMs2: number } {
  const fade = Math.max(0, (w.heat - WEAR.fadeAt) / (1 - WEAR.fadeAt));
  return {
    tractionShare: WEAR.power * (1 - WEAR.powerLost * w.wheels),
    brakeFactor: (1 - WEAR.brakeLost * w.wheels) * (1 - WEAR.fadeLost * fade),
    dragMs2: WEAR.flatDrag * w.flats,
  };
}

/** One step of wear. `push` is the side push on the worst-placed coach, `brakeMs2` what the brakes are asked for. */
export function stepWear(w: WearState, push: number, speedMs: number, brakeMs2: number, emergency: boolean, dt: number): void {
  // The faster a train goes over its steady speed, the quicker it starts to sway; only slowing down calms it
  const fast = speedMs - swayAt(w);
  w.sway = Math.max(0, Math.min(1, w.sway + (fast > 0 ? WEAR.swayGrow * fast : -WEAR.swayCalm) * dt));
  w.push = push + (push < 0 ? -1 : 1) * w.sway * w.sway * WEAR.swayPush;
  const p = Math.abs(w.push);
  const over = Math.max(0, p - WEAR.freeMs2);
  w.wheels = Math.min(1, w.wheels + WEAR.wheelRate * over * over * speedMs * dt);

  // The emergency brake locks wheels at speed. So does full braking with a bend pushing sideways.
  const locked = emergency && w.check === null && speedMs > 3;
  w.sliding = speedMs > 3 && (locked || (brakeMs2 > 0.4 && Math.hypot(brakeMs2, p) > WEAR.gripMs2));
  // A train that stops itself lets its wheels turn, so the stop is the only price
  if (w.sliding && w.check === null) w.flats = Math.min(1, w.flats + (WEAR.flatRate * speedMs * dt) / 20);

  // Above 38 km/h the motors cannot do all the braking, and the discs take the rest
  const discs = Math.max(0, brakeMs2 - tractionLimitMs2(speedMs) * 0.9);
  w.heat = Math.max(0, Math.min(1, w.heat + (WEAR.heatRate * discs * speedMs - WEAR.coolRate * w.heat) * dt));

  if (w.check !== null) {
    if (speedMs < 0.05) w.check -= dt;
    if (w.check <= 0) w.check = null;
    w.lifted = 0;
    return;
  }
  w.lifted = p > liftAt(w) ? w.lifted + dt : Math.max(0, w.lifted - dt * 2);
  if (w.lifted > WEAR.liftSec) {
    w.check = WEAR.checkSec;
    w.trips++;
    w.lifted = 0;
  }
}

/** Shaking of the coach, 0 to 1: flat spots and worn wheels at speed, swaying, and wheels about to lift. */
export function shaking(w: Readonly<WearState>, speedMs: number): number {
  const fast = Math.min(1, speedMs / (TRAIN_CONSTANTS.designSpeedKmh / 3.6));
  const near = Math.max(0, Math.abs(w.push) / liftAt(w) - 0.5) / 0.5;
  return Math.min(1, (w.flats * 0.9 + w.wheels * 0.45) * fast + near * near * 0.9 + w.sway * 0.8);
}

// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { AtoController } from '../ato';
import { CbtcController } from '../cbtc';
import {
  FIXED_DT,
  TRAIN_CONSTANTS,
  createInitialPhysicsState,
  setDoorCommand,
  stepPhysics,
  stoppingDistanceM,
  toggleDirection,
} from '../physics';
import { scoreStationStop } from '../scoring';
import { TrackSpline } from '../spline';
import type { TrackData, TrackSample } from '../../types';

function makeStraightTrack(lengthM = 3000, limitKmh = 80): TrackSpline {
  const stepM = 5;
  const samples: TrackSample[] = [];
  for (let s = 0; s <= lengthM; s += stepM) {
    samples.push({
      s,
      x: 0,
      y: 12.5,
      z: s,
      tx: 0,
      ty: 0,
      tz: 1,
      radius: 10000,
      grade: 0,
      limitKmh,
    });
  }
  const data: TrackData = {
    meta: {
      name: 'Test Track',
      osmRelation: 0,
      attribution: 'test',
      stepM,
      totalLengthM: lengthM,
      sampleCount: samples.length,
      stationCount: 2,
      aluvaOrigin: { lat: 10.11, lon: 76.349 },
    },
    samples,
  };
  return new TrackSpline(data);
}

describe('Kochi Metro Physics, CBTC & ATO', () => {
  it('braking distance from 80 km/h at 1.1 m/s² is ~225 m (±15 m)', () => {
    const v0 = 80 / 3.6;
    const theoretical = stoppingDistanceM(v0, TRAIN_CONSTANTS.maxServiceBrakeMs2);
    expect(theoretical).toBeGreaterThanOrEqual(210);
    expect(theoretical).toBeLessThanOrEqual(240);

    // Also verify simulated full service brake stop (with jerk limit & passive drag)
    const state = createInitialPhysicsState(100);
    state.speedMs = v0;
    state.holdingBrakeActive = false;
    state.accelMs2 = -TRAIN_CONSTANTS.maxServiceBrakeMs2; // established braking
    const startS = state.s;
    for (let i = 0; i < 60 * 40 && state.speedMs > 0; i++) {
      stepPhysics(state, {
        notch: -3,
        grade: 0,
        atpIntervention: false,
        monsoon: false,
        maxS: 3000,
      });
    }
    const simDist = state.s - startS;
    expect(simDist).toBeGreaterThanOrEqual(210);
    expect(simDist).toBeLessThanOrEqual(240);
  });

  it('door traction interlock prevents acceleration when doorsOpen === true', () => {
    const state = createInitialPhysicsState(50);
    expect(setDoorCommand(state, true)).toBe(true);
    // Open doors completely
    for (let i = 0; i < 120; i++) {
      stepPhysics(state, {
        notch: 0,
        grade: 0,
        atpIntervention: false,
        monsoon: false,
        maxS: 3000,
      });
    }
    expect(state.doorsOpen).toBe(true);

    // Command full traction P3 while doors are open
    for (let i = 0; i < 120; i++) {
      stepPhysics(state, {
        notch: 3,
        grade: 0,
        atpIntervention: false,
        monsoon: false,
        maxS: 3000,
      });
    }
    expect(state.speedMs).toBe(0);
    expect(state.s).toBe(50);
  });

  it('ATP triggers automatic braking when speed > permittedSpeed + 6 km/h', () => {
    const spline = makeStraightTrack(2000, 45);
    const cbtc = new CbtcController();

    // At 50 km/h (permitted + 5 km/h), no intervention yet
    const s1 = cbtc.update(200, 50 / 3.6, 1800, spline, false);
    expect(s1.interventionActive).toBe(false);
    expect(s1.overspeedWarning).toBe(true);

    // At 52 km/h (permitted + 7 km/h), ATP triggers automatic intervention
    const s2 = cbtc.update(210, 52 / 3.6, 1800, spline, false);
    expect(s2.interventionActive).toBe(true);
    expect(cbtc.interventionCount).toBe(1);

    // Confirm physics applies braking even while player demands P3
    const state = createInitialPhysicsState(210);
    state.speedMs = 52 / 3.6;
    state.holdingBrakeActive = false;
    const before = state.speedMs;
    for (let i = 0; i < 60; i++) {
      stepPhysics(state, {
        notch: 3,
        grade: 0,
        atpIntervention: true,
        monsoon: false,
        maxS: 2000,
      });
    }
    expect(state.speedMs).toBeLessThan(before);
    expect(state.atpBrakeActive).toBe(true);
  });

  it('monsoon braking reduces deceleration effectiveness to 0.78×', () => {
    const v0 = 70 / 3.6;
    const dry = createInitialPhysicsState(100);
    dry.speedMs = v0;
    dry.holdingBrakeActive = false;
    const wet = createInitialPhysicsState(100);
    wet.speedMs = v0;
    wet.holdingBrakeActive = false;

    for (let i = 0; i < 60 * 30 && (dry.speedMs > 0 || wet.speedMs > 0); i++) {
      stepPhysics(dry, { notch: -3, grade: 0, atpIntervention: false, monsoon: false, maxS: 3000 });
      stepPhysics(wet, { notch: -3, grade: 0, atpIntervention: false, monsoon: true, maxS: 3000 });
    }
    expect(wet.s).toBeGreaterThan(dry.s + 30);
  });

  it('ATO stops cleanly at 3C STOP marker without triggering ATP', () => {
    const spline = makeStraightTrack(2000, 80);
    const cbtc = new CbtcController();
    const ato = new AtoController();
    const state = createInitialPhysicsState(100);
    const targetS = 1100;

    let phase = 'cruising';
    for (let tick = 0; tick < 60 * 140; tick++) {
      const cb = cbtc.update(state.s, state.speedMs, targetS, spline, false);
      const out = ato.update(FIXED_DT, state, cb, 1, targetS, 10, true);
      phase = out.phase;
      if (out.requestDoorsOpen) setDoorCommand(state, true);
      if (out.requestDoorsClose) setDoorCommand(state, false);
      stepPhysics(state, {
        notch: out.notch,
        demandMs2: out.demandMs2,
        grade: 0,
        atpIntervention: cb.interventionActive,
        monsoon: false,
        maxS: spline.totalLengthM,
      });
      if (phase === 'complete') break;
    }
    expect(phase).toBe('complete');
    expect(Math.abs(state.s - targetS)).toBeLessThan(1.5);
    expect(cbtc.interventionCount).toBe(0);
  });

  it('coasts smoothly from 80 km/h with realistic low steel-wheel drag', () => {
    const state = createInitialPhysicsState(100);
    state.speedMs = 80 / 3.6;
    state.holdingBrakeActive = false;
    // 10 seconds of coasting on level track should lose < 2 km/h (smooth glide)
    for (let i = 0; i < 60 * 10; i++) {
      stepPhysics(state, { notch: 0, grade: 0, atpIntervention: false, monsoon: false, maxS: 3000 });
    }
    const lostKmh = 80 - state.speedMs * 3.6;
    expect(lostKmh).toBeLessThan(2.0);
    expect(lostKmh).toBeGreaterThan(0.2);
  });

  it('reverse (set-back) direction toggles only when stopped and moves backward capped at 25 km/h', () => {
    const state = createInitialPhysicsState(200);
    // Cannot flip direction while moving
    state.speedMs = 5;
    expect(toggleDirection(state)).toBe(false);
    expect(state.direction).toBe(1);

    // Stop cleanly and flip to reverse
    state.speedMs = 0;
    expect(toggleDirection(state)).toBe(true);
    expect(state.direction).toBe(-1);

    // Accelerate in reverse — moves backward (decreasing s) and caps at 25 km/h
    for (let i = 0; i < 60 * 15; i++) {
      stepPhysics(state, { notch: 3, grade: 0, atpIntervention: false, monsoon: false, maxS: 3000 });
    }
    expect(state.s).toBeLessThan(200);
    expect(state.speedMs * 3.6).toBeLessThanOrEqual(25.1);
  });

  it('scores accurate on-time stop as 100/100', () => {
    const score = scoreStationStop({
      station: {
        index: 1,
        name: 'Pulinchodu',
        nameMl: 'പുളിഞ്ചോട്',
        nameHi: 'पुलिंचोडु',
        code: 'PNCU',
        s: 1800,
        x: 0,
        y: 12.5,
        z: 1800,
        tx: 0,
        tz: 1,
        platformSide: 'both',
        hasIsland: false,
        schedSec: 120,
        isDemoEnd: false,
        isTerminal: false,
        lat: 10.095,
        lon: 76.346,
      },
      stopPosM: 1800.3,
      arrivalSec: 123,
      peakAbsJerkMs3: 0.75,
      atpInterventionsThisSeg: 0,
      ebCountThisSeg: 0,
    });
    expect(score.totalPts).toBe(100);
    expect(score.stopPts).toBe(25);
    expect(score.punctualityPts).toBe(25);
  });
});

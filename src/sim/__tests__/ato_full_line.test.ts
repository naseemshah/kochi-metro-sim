// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AtoController } from '../ato';
import { CbtcController } from '../cbtc';
import { FIXED_DT, createInitialPhysicsState, setDoorCommand, stepPhysics } from '../physics';
import { scoreStationStop } from '../scoring';
import { TrackSpline } from '../spline';
import type { StationData, StationScore, TrackData } from '../../types';

function runFullLineAto(monsoon: boolean): { scores: StationScore[]; atpTrips: number; elapsedSec: number } {
  const root = process.cwd();
  const trackData = JSON.parse(
    fs.readFileSync(path.join(root, 'data/processed/track_blue_line.json'), 'utf8')
  ) as TrackData;
  const stations = JSON.parse(
    fs.readFileSync(path.join(root, 'data/processed/stations.json'), 'utf8')
  ) as StationData[];

  const spline = new TrackSpline(trackData);
  const cbtc = new CbtcController();
  const ato = new AtoController();
  const sim = createInitialPhysicsState(stations[0].s);

  let targetIdx = 1;
  const scored = new Set<number>();
  const scores: StationScore[] = [];
  let segAtpStart = 0;
  let segEbStart = 0;

  const maxTicks = 60 * 60 * 80; // 80 sim minutes safety cap
  for (let tick = 0; tick < maxTicks; tick++) {
    const st = stations[targetIdx];
    const under = spline.profileUnderTrain(sim.s, 66.55);
    const cb = cbtc.update(sim.s, sim.speedMs, st.s, spline, monsoon);
    const out = ato.update(
      FIXED_DT,
      sim,
      cb,
      st.index,
      st.s,
      30,
      targetIdx >= stations.length - 1
    );

    if (out.requestDoorsOpen && sim.doorTarget === 0) {
      if (setDoorCommand(sim, true) && Math.abs(sim.s - st.s) <= 45 && !scored.has(st.index)) {
        scored.add(st.index);
        scores.push(
          scoreStationStop({
            station: st,
            stopPosM: sim.s,
            arrivalSec: sim.elapsedSec,
            peakAbsJerkMs3: sim.peakAbsJerkMs3,
            atpInterventionsThisSeg: Math.max(0, cbtc.interventionCount - segAtpStart),
            ebCountThisSeg: Math.max(0, sim.ebCount - segEbStart),
          })
        );
      }
    }
    if (out.requestDoorsClose && sim.doorTarget === 1) {
      setDoorCommand(sim, false);
      if (targetIdx < stations.length - 1 && scored.has(st.index)) {
        targetIdx += 1;
        sim.peakAbsJerkMs3 = 0;
        segAtpStart = cbtc.interventionCount;
        segEbStart = sim.ebCount;
      }
    }

    stepPhysics(sim, {
      notch: out.notch,
      demandMs2: out.demandMs2,
      grade: under.grade,
      radiusM: under.radius,
      atpIntervention: cb.interventionActive,
      monsoon,
      maxS: spline.totalLengthM,
    });

    if (scored.has(stations[stations.length - 1].index) && sim.doorsOpen) {
      break;
    }
  }

  return { scores, atpTrips: cbtc.interventionCount, elapsedSec: sim.elapsedSec };
}

describe('Full 25-station Blue Line ATO verification', () => {
  it('completes Aluva -> Thrippunithura Terminal (24 stops after origin) in Day mode', () => {
    const res = runFullLineAto(false);
    const maxErr = Math.max(...res.scores.map((s) => Math.abs(s.stopErrorM)));
    const avgErr = res.scores.reduce((a, s) => a + Math.abs(s.stopErrorM), 0) / res.scores.length;
    console.log(
      `[DRY] Scored=${res.scores.length}/24, avgStopErr=${avgErr.toFixed(2)}m, maxStopErr=${maxErr.toFixed(2)}m, ATP trips=${res.atpTrips}, time=${(res.elapsedSec / 60).toFixed(1)}min`
    );
    if (res.atpTrips > 0 || maxErr > 2.5) {
      for (const s of res.scores) {
        if (s.atpInterventions > 0 || Math.abs(s.stopErrorM) > 1.5) {
          console.log(`  [DRY] ${s.stationCode} ${s.stationName}: err=${s.stopErrorM}m, atp=${s.atpInterventions}, schedDelta=${s.scheduleDeltaSec}s`);
        }
      }
    }
    expect(res.scores.length).toBe(24);
    expect(avgErr).toBeLessThan(2.5);
    expect(res.atpTrips).toBe(0);
  });

  it('completes Aluva -> Thrippunithura Terminal cleanly in Monsoon mode', () => {
    const res = runFullLineAto(true);
    const maxErr = Math.max(...res.scores.map((s) => Math.abs(s.stopErrorM)));
    const avgErr = res.scores.reduce((a, s) => a + Math.abs(s.stopErrorM), 0) / res.scores.length;
    console.log(
      `[MONSOON] Scored=${res.scores.length}/24, avgStopErr=${avgErr.toFixed(2)}m, maxStopErr=${maxErr.toFixed(2)}m, ATP trips=${res.atpTrips}, time=${(res.elapsedSec / 60).toFixed(1)}min`
    );
    if (res.atpTrips > 0 || maxErr > 2.5) {
      for (const s of res.scores) {
        if (s.atpInterventions > 0 || Math.abs(s.stopErrorM) > 1.5) {
          console.log(`  [MONSOON] ${s.stationCode} ${s.stationName}: err=${s.stopErrorM}m, atp=${s.atpInterventions}, schedDelta=${s.scheduleDeltaSec}s`);
        }
      }
    }
    expect(res.scores.length).toBe(24);
    expect(avgErr).toBeLessThan(3.0);
    expect(res.atpTrips).toBe(0);
  });
});

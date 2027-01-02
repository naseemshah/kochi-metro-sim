// SPDX-License-Identifier: GPL-3.0-or-later
import type { GameMode, RouteScope, RunSummary, StationData, StationScore, WeatherMode } from '../types';

export interface ScoreStopInput {
  station: StationData;
  stopPosM: number;
  arrivalSec: number;
  peakAbsJerkMs3: number;
  atpInterventionsThisSeg: number;
  ebCountThisSeg: number;
}

/** Metres from the 3C board, and what a stop within them is worth. */
const STOP_BANDS = [[0.5, 25], [1, 23], [2, 20], [4, 16], [7, 11], [12, 6], [20, 2]];
export const stopPoints = (absErrM: number): number => STOP_BANDS.find(([m]) => absErrM <= m)?.[1] ?? 0;

/**
 * 4-part Kochi Metro scoring (100 points per station):
 * - Stop Accuracy (25 pts): distance from 3C STOP marker
 * - Punctuality (25 pts): schedule deviation
 * - Comfort (25 pts): peak longitudinal jerk
 * - Safety (25 pts): CBTC/ATP compliance & emergency brake discipline
 */
export function scoreStationStop(input: ScoreStopInput): StationScore {
  const stopErrorM = input.stopPosM - input.station.s; // + = overshot, - = short
  const absErr = Math.abs(stopErrorM);

  const stopPts = stopPoints(absErr);

  const scheduleDeltaSec = Math.round(input.arrivalSec - input.station.schedSec);
  const absLate = Math.abs(scheduleDeltaSec);
  let punctualityPts = 25;
  if (absLate <= 12) punctualityPts = 25;
  else if (absLate <= 25) punctualityPts = 22;
  else if (absLate <= 45) punctualityPts = 18;
  else if (absLate <= 75) punctualityPts = 13;
  else if (absLate <= 120) punctualityPts = 7;
  else punctualityPts = 3;

  // Comfort: smooth driving stays <= 0.85 m/s³
  const j = input.peakAbsJerkMs3;
  let comfortPts = 25;
  if (j <= 0.82) comfortPts = 25;
  else if (j <= 1.05) comfortPts = 22;
  else if (j <= 1.35) comfortPts = 18;
  else if (j <= 1.8) comfortPts = 13;
  else comfortPts = 8;

  // Safety: penalize ATP overspeed interventions & EB activations
  let safetyPts = 25;
  safetyPts -= input.atpInterventionsThisSeg * 7;
  safetyPts -= input.ebCountThisSeg * 5;
  if (absErr > 15) safetyPts -= 4;
  safetyPts = Math.max(0, safetyPts);

  const totalPts = stopPts + punctualityPts + comfortPts + safetyPts;

  return {
    stationIndex: input.station.index,
    stationName: input.station.name,
    stationNameMl: input.station.nameMl,
    stationCode: input.station.code,
    stopErrorM: Math.round(stopErrorM * 100) / 100,
    scheduleDeltaSec,
    stopPts,
    punctualityPts,
    comfortPts,
    safetyPts,
    totalPts,
    arrivalSec: Math.round(input.arrivalSec),
    schedSec: input.station.schedSec,
    atpInterventions: input.atpInterventionsThisSeg,
    emergencyBrakes: input.ebCountThisSeg,
  };
}

/** A station the train ran through without opening its doors scores nothing. */
export function scoreMissedStop(station: StationData, passedSec: number): StationScore {
  return {
    stationIndex: station.index,
    stationName: station.name,
    stationNameMl: station.nameMl,
    stationCode: station.code,
    stopErrorM: 0,
    scheduleDeltaSec: Math.round(passedSec - station.schedSec),
    stopPts: 0,
    punctualityPts: 0,
    comfortPts: 0,
    safetyPts: 0,
    totalPts: 0,
    arrivalSec: Math.round(passedSec),
    schedSec: station.schedSec,
    atpInterventions: 0,
    emergencyBrakes: 0,
    missed: true,
  };
}

export function buildRunSummary(
  stationScores: StationScore[],
  totalTimeSec: number,
  totalAtpInterventions: number,
  totalEbCount: number,
  mode: GameMode,
  routeScope: RouteScope,
  trainset: string,
  weather: WeatherMode
): RunSummary {
  const totalScore = stationScores.reduce((acc, s) => acc + s.totalPts, 0);
  const maxScore = Math.max(100, stationScores.length * 100);
  const pct = Math.round((totalScore / maxScore) * 100);
  const made = stationScores.filter((s) => !s.missed);
  const avgStopErrorM =
    made.length > 0
      ? Math.round(
          (made.reduce((acc, s) => acc + Math.abs(s.stopErrorM), 0) / made.length) * 100
        ) / 100
      : 0;

  let grade: RunSummary['grade'] = 'D';
  if (pct >= 94) grade = 'S';
  else if (pct >= 84) grade = 'A';
  else if (pct >= 72) grade = 'B';
  else if (pct >= 58) grade = 'C';

  return {
    totalScore,
    maxScore,
    pct,
    grade,
    stationsScored: stationScores.length,
    avgStopErrorM,
    totalTimeSec: Math.round(totalTimeSec),
    totalAtpInterventions,
    totalEbCount,
    mode,
    routeScope,
    trainset,
    weather,
    stationScores,
  };
}

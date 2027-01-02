// SPDX-License-Identifier: GPL-3.0-or-later
export type WeatherMode = 'day' | 'night' | 'day-rain' | 'night-rain';
export type CameraMode = 'cab' | 'chase' | 'trackside';
export type GameMode = 'drive' | 'ato';
export type RouteScope = 'demo' | 'full' | 'return' | 'yard' | 'yardOut' | 'rescue' | 'pink' | 'pinkReturn' | 'airport' | 'airportReturn';
export type GraphicsQuality = 'performance' | 'balanced' | 'ultra';

export interface GraphicsSettings {
  quality: GraphicsQuality;
  powerSaver: boolean;
  maxFps: 30 | 45 | 60 | 90 | 120 | 0; // 0 = Unlimited
  detailPct: number; // 50..150
  shadows: boolean;
  /** Fewer pixels while the game runs slowly. */
  autoResolution: boolean;
}

/** Master controller notch: -4=EB, -3=B3, -2=B2, -1=B1, 0=N, 1=P1, 2=P2, 3=P3 */
export type Notch = -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3;

export const NOTCH_LABELS: Record<Notch, string> = {
  [-4]: 'EB',
  [-3]: 'B3',
  [-2]: 'B2',
  [-1]: 'B1',
  [0]: 'N',
  [1]: 'P1',
  [2]: 'P2',
  [3]: 'P3',
};

export interface TrackSample {
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  radius: number;
  grade: number;
  limitKmh: number;
}

export interface TrackMeta {
  name: string;
  osmRelation: number;
  attribution: string;
  stepM: number;
  totalLengthM: number;
  sampleCount: number;
  stationCount: number;
  aluvaOrigin: { lat: number; lon: number };
}

export interface TrackData {
  meta: TrackMeta;
  samples: TrackSample[];
}

export interface StationData {
  index: number;
  name: string;
  nameMl: string;
  nameHi: string;
  code: string;
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  platformSide: 'left' | 'right' | 'both';
  hasIsland: boolean;
  schedSec: number;
  isDemoEnd: boolean;
  isTerminal: boolean;
  lat: number;
  lon: number;
  /** Depot stabling position: no platform, so the train is secured instead of opening doors. */
  isYard?: boolean;
  /** Stopping point beyond the last station where the driver changes cabs. */
  isTurnback?: boolean;
}

export interface TrainsetInfo {
  id: string;
  name: string;
  nameMl: string;
  accent: string;
  default?: boolean;
}

export interface SplinePose {
  s: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number; // right vector X (perpendicular to tangent in XZ)
  rz: number; // right vector Z
  yaw: number;
  pitch: number;
  radius: number;
  grade: number;
  limitKmh: number;
}

export interface StationScore {
  stationIndex: number;
  stationName: string;
  stationNameMl: string;
  stationCode: string;
  stopErrorM: number;
  scheduleDeltaSec: number;
  stopPts: number;
  punctualityPts: number;
  comfortPts: number;
  safetyPts: number;
  totalPts: number;
  arrivalSec: number;
  departureSec?: number;
  schedSec: number;
  /** Times the train braked itself on the way here. */
  atpInterventions: number;
  /** Times the driver used the emergency brake on the way here. */
  emergencyBrakes: number;
  /** The train ran through without stopping. */
  missed?: boolean;
}

export interface RunSummary {
  totalScore: number;
  maxScore: number;
  pct: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  stationsScored: number;
  avgStopErrorM: number;
  totalTimeSec: number;
  totalAtpInterventions: number;
  totalEbCount: number;
  mode: GameMode;
  routeScope: RouteScope;
  trainset: string;
  weather: WeatherMode;
  stationScores: StationScore[];
  /** First and last station, when the trip is not one of the standard routes. */
  title?: string;
}

// SPDX-License-Identifier: GPL-3.0-or-later
//
// Where the outside views go when the line is below the street. In the open a camera can stand on a
// straight line from the train; in the tunnel that would take it through the walls on every curve and
// slope, so there it is placed along the track bed and across it, between the walls and the train.
import * as THREE from 'three';
import type { AirportLine } from '../sim/airportLine';
import { TRAIN_CONSTANTS } from '../sim/physics';
import type { TrackSpline } from '../sim/spline';
import { smooth01 } from '../sim/yardRoute';

/** The part of a trip that runs below the street. `s` is measured along the trip. */
export interface TunnelTrack {
  /** Is the rail lower than the street there? */
  below: (s: number) => boolean;
  /** 0 in the open to 1 where the walls of the cutting stand higher than the camera. */
  depthAt: (s: number) => number;
  /** 0 where the chase view stands beside the track to 1 where it has moved over it, out of the way of buildings. */
  overAt: (s: number) => number;
  /** How far right of the middle of the deck the train runs. */
  offsetAt: (s: number) => number;
  /** A point `right` of the middle of the deck and `up` from the rails, seen the way the train goes. */
  pointAt: (s: number, right: number, up: number) => THREE.Vector3;
  /** Where the track ends. */
  endS: number;
}

export interface Shot {
  from: THREE.Vector3;
  look: THREE.Vector3;
}

const BELOW_M = -0.75;
/** The rail's height over the street where the chase view starts to come down, and where it is down. */
const COME_DOWN_M = { from: 1.5, to: -2 };
/** Before that it moves over the track: on the ramp houses stand close by, and it is no longer above their roofs. */
const MOVE_OVER_M = { from: 9, to: 5.5 };
/** Straight behind the train: boards hang 1.6 m to one side of it and the signals stand as close on the other. */
const CHASE_UP_M = 3.9;
/** The trackside camera stands over the other track, clear of the coaches. */
const TRACKSIDE = { beside: 3.4, up: 3 };
const LOOK_UP_M = 2;
/** It stands nearer than in the open, or the curves would hide the train. */
const AHEAD_M = { running: 60, standing: 30 };
const BUFFER_ROOM_M = 6;

export function airportTunnel(line: AirportLine, spline: TrackSpline, cAt: (s: number) => number, toAirport: boolean): TunnelTrack {
  const way = toAirport ? 1 : -1;
  const railAt = (s: number): number => line.railAt(cAt(s));
  return {
    below: (s) => railAt(s) < BELOW_M,
    depthAt: (s) => smooth01((COME_DOWN_M.from - railAt(s)) / (COME_DOWN_M.from - COME_DOWN_M.to)),
    overAt: (s) => smooth01((MOVE_OVER_M.from - railAt(s)) / (MOVE_OVER_M.from - MOVE_OVER_M.to)),
    offsetAt: (s) => {
      const p = spline.sampleAt(s);
      const m = line.pointAt(cAt(s));
      return ((p.x - m.x) * m.rx + (p.z - m.z) * m.rz) * way;
    },
    pointAt: (s, right, up) => {
      const c = cAt(s);
      const p = line.pointAt(c, right * way);
      return new THREE.Vector3(p.x, line.railAt(c) + up, p.z);
    },
    endS: spline.totalLengthM,
  };
}

/** From behind the train, at `cameraS`, over the middle of its track. */
export function chaseInTunnel(t: TunnelTrack, cameraS: number, leadS: number): Shot {
  const lookS = leadS - 16;
  return { from: t.pointAt(cameraS, t.offsetAt(cameraS), CHASE_UP_M), look: t.pointAt(lookS, t.offsetAt(lookS), LOOK_UP_M) };
}

/** Where the trackside camera waits for a train with its nose at `leadS`. */
export const tunnelAnchor = (t: TunnelTrack, leadS: number, running: boolean): number =>
  Math.min(leadS + (running ? AHEAD_M.running : AHEAD_M.standing), t.endS - BUFFER_ROOM_M);

export function tracksideInTunnel(t: TunnelTrack, anchorS: number): THREE.Vector3 {
  const own = t.offsetAt(anchorS);
  return t.pointAt(anchorS, own - (own < 0 ? -1 : 1) * TRACKSIDE.beside, TRACKSIDE.up);
}

/** It follows the nose as the train comes, then the length of the train as it goes by, then the tail. */
export function tracksideLook(t: TunnelTrack, anchorS: number, leadS: number): THREE.Vector3 {
  const L = TRAIN_CONSTANTS.lengthM;
  const s = leadS - L * smooth01((leadS - anchorS + 30) / (L + 60));
  return t.pointAt(s, t.offsetAt(s), LOOK_UP_M);
}

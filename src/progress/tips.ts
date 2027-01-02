// SPDX-License-Identifier: GPL-3.0-or-later
//
// What Latha says after a trip: one good thing, and the one thing to work on.
import type { StationScore } from '../types';

/** The stop with the most points, if it was a good one. */
export function bestStop(stops: readonly StationScore[]): StationScore | null {
  const made = stops.filter((s) => !s.missed);
  if (!made.length) return null;
  const best = made.reduce((a, b) => (b.totalPts > a.totalPts ? b : a));
  return best.totalPts >= 60 ? best : null;
}

function advice(s: StationScore): string {
  const at = s.stationName;
  if (s.missed) return `We ran past ${at}. Start braking when the board says 300 m.`;
  if (s.atpInterventions > 0) return `Near ${at} the train had to brake itself. Keep an eye on the speed limit.`;
  if (s.emergencyBrakes > 0) return `Near ${at} you used the emergency brake. B3 is enough for a normal stop.`;
  if (s.stopPts < 20) return s.stopErrorM < 0 ? `At ${at}, let the train roll a little further.` : `At ${at}, start braking a little earlier.`;
  if (s.punctualityPts < 22) return s.scheduleDeltaSec > 0 ? `We were late at ${at}. Hold more speed between stations.` : `We were early at ${at}. There is no need to rush.`;
  if (s.comfortPts < 22) return `At ${at}, move the lever one step at a time. It is kinder to people standing.`;
  return '';
}

export function tipFor(stops: readonly StationScore[], auto = false): string {
  if (auto) return 'The autopilot did the driving this time. Take the lever yourself to earn points.';
  if (!stops.length) return 'Let us try that again.';
  const best = bestStop(stops);
  const missed = stops.find((s) => s.missed);
  const worst = missed ?? stops.reduce((a, b) => (b.totalPts < a.totalPts ? b : a));
  const work = advice(worst);
  if (!work) return stops.length > 1 ? 'Every stop was a good one. I have nothing to add.' : `That was a lovely stop at ${stops[0].stationName}.`;
  return best && best !== worst ? `Lovely stop at ${best.stationName}. ${work}` : work;
}

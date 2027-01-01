// SPDX-License-Identifier: GPL-3.0-or-later
//
// The one thing a phone driver is told or asked to do next. Only one is shown at a time.
import { phoneWords } from '../phone';
import type { HudUpdateData } from './hud';
import type { RouteCardState } from './routeCard';

export interface TouchData extends HudUpdateData {
  /** The doors are being called or are on their way shut. */
  doorsClosing: boolean;
  route: RouteCardState | null;
  /** A challenge is on: it keeps its own score and has no autopilot. */
  challenge: boolean;
  finished: boolean;
}

export type TouchNeed = 'brake' | 'power' | 'direction' | 'horn' | 'emergency';

export interface TouchPrompt {
  text?: string;
  /** The button in the middle. `doors` opens, closes or secures, as the label says. */
  action?: { do: 'doors' | 'drive' | 'key'; label: string; icon?: 'open' | 'shut' | 'key'; main?: boolean; fillPct?: number };
  limit?: { kmh: number; inM: number };
  /** Metres to the stop board, for the stopping bar. */
  barM?: number;
  /** The control to light up. */
  need?: TouchNeed;
}

/** Further past the board than this, going back is worth it. */
const TOO_FAR_M = 2.5;

export function touchPrompt(d: TouchData, tip = ''): TouchPrompt {
  const m = d.distToStopM;
  const stopped = d.speedKmh < 0.7;
  const back = d.direction === -1;
  const over = Math.abs(m).toFixed(1);
  if (d.finished) return {};
  if (d.switchedOff) return { text: tip || 'The train is switched off', action: { do: 'key', label: 'Turn the key', icon: 'key', main: true } };
  if (d.interventionActive) return { text: 'The train is braking itself' };
  if (d.overspeedWarning) {
    return { text: `Brake to ${Math.round(d.permittedKmh)}`, need: d.notch > -3 && !d.atoEnabled ? 'brake' : undefined };
  }
  const closeDoors =
    d.doorsOpen && !d.doorsClosing
      ? ({ do: 'doors', label: 'Close doors', icon: 'shut', fillPct: d.boardingPct ?? undefined } as const)
      : undefined;
  if (tip) return { text: tip, action: closeDoors };
  if (d.doorsClosing) return { text: 'Doors closing' };
  if (closeDoors) return { action: closeDoors };
  if (d.signalState === 'red') return { text: 'Wait for the green signal' };
  if (d.redAheadM != null) {
    if (stopped) return { text: 'Wait for the green signal' };
    const late = d.brakeSoon && d.notch >= 0 && !d.atoEnabled;
    return { text: late ? 'Red signal. Brake now' : 'Red signal ahead', need: late ? 'brake' : undefined };
  }
  if (d.hint !== undefined) {
    const text = phoneWords(d.hint);
    return { text, need: /horn/i.test(text) ? 'horn' : /reverse/i.test(text) ? 'direction' : undefined };
  }

  if (stopped && !d.atoEnabled) {
    if (d.nextStation.isYard) {
      if (d.stoppedCleanly && m < 20) {
        return { action: { do: 'doors', label: d.nextStation.isTurnback ? 'Change cabs' : 'Secure train', main: true } };
      }
    } else {
      const open = { do: 'doors', label: 'Open doors', icon: 'open' } as const;
      if (m < -TOO_FAR_M && m > -45) {
        if (d.notch === -4) {
          return { text: 'Release the emergency brake', need: 'emergency', action: d.stoppedCleanly ? open : undefined };
        }
        return {
          text: back ? `Tap Power to go back ${over} m` : `${over} m too far. Switch to Reverse`,
          need: back ? (d.notch > 0 ? undefined : 'power') : 'direction',
          action: d.stoppedCleanly ? open : undefined,
        };
      }
      if (d.stoppedCleanly) {
        return back
          ? { text: 'Switch to Forward', need: 'direction', action: open }
          : { action: { ...open, main: true } };
      }
    }
    if (d.notch === -4) return { text: 'Release the emergency brake', need: 'emergency' };
    if (back) return { text: 'Switch to Forward', need: 'direction' };
    if (d.notch <= 0) return { text: 'Tap Power to drive' };
  }
  if (back) {
    return m < -TOO_FAR_M ? { text: `Back ${over} m` } : { text: 'Stop here', need: d.notch >= 0 ? 'brake' : undefined };
  }
  if (d.atoEnabled) return { action: { do: 'drive', label: 'Drive it yourself' } };
  if (d.brakeSoon && d.notch >= 0) return { text: 'Brake now', need: 'brake' };
  if (m < -TOO_FAR_M && m > -45) return { text: 'Past the stop', need: d.notch >= 0 ? 'brake' : undefined };
  if (m <= 180 && m > -45 && !d.boardHidden) {
    return { text: d.nextStation.isTurnback ? 'Stop past the crossover' : 'Stop at the 3C board', barM: m <= 60 ? m : undefined };
  }
  if (d.nextRestriction && d.nextRestriction.limitKmh < 80) {
    return { limit: { kmh: d.nextRestriction.limitKmh, inM: Math.max(10, Math.round(d.nextRestriction.distM / 10) * 10) } };
  }
  return {};
}

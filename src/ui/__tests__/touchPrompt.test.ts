import { describe, expect, it } from 'vitest';
import type { TrackSpline } from '../../sim/spline';
import type { StationData } from '../../types';
import { touchPrompt, type TouchData } from '../touchPrompt';

const station = (overrides: Partial<StationData> = {}): StationData => ({
  index: 1,
  code: 'PULN',
  name: 'Pulinchodu',
  nameMl: 'പുളിഞ്ചോട്',
  nameHi: 'पुलिंचोडु',
  s: 1600,
  x: 0,
  y: 12,
  z: 0,
  tx: 0,
  tz: 1,
  platformSide: 'right',
  hasIsland: false,
  schedSec: 120,
  isDemoEnd: false,
  isTerminal: false,
  lat: 10.1,
  lon: 76.3,
  ...overrides,
});

const base = (overrides: Partial<TouchData> = {}): TouchData => ({
  speedKmh: 0,
  permittedKmh: 80,
  staticLimitKmh: 80,
  overspeedWarning: false,
  brakeSoon: false,
  interventionActive: false,
  direction: 1,
  nextRestriction: null,
  notch: 0,
  atoEnabled: false,
  doorsOpen: false,
  canOpenDoors: false,
  trainS: 100,
  nextStation: station(),
  stations: [station()],
  distToStopM: 500,
  routeProgress: 0.1,
  stationIdx: 1,
  totalStations: 22,
  scoreTotal: 0,
  scheduleDeltaSec: 0,
  runElapsedSec: 12,
  signalState: 'green',
  cameraMode: 'cab',
  facingDesk: false,
  muted: false,
  gameSpeed: 1,
  chosenSpeed: 1,
  speedLock: null,
  line: 'Blue Line',
  gradePct: 0,
  weather: 'day',
  mode: 'drive',
  dwellRemainingSec: null,
  boardingPct: null,
  stoppedCleanly: false,
  spline: {} as TrackSpline,
  osmData: null,
  doorsClosing: false,
  route: null,
  challenge: false,
  finished: false,
  ...overrides,
});

describe('touchPrompt', () => {
  it('returns empty prompt once the trip has finished', () => {
    expect(touchPrompt(base({ finished: true, overspeedWarning: true }), 'Close the doors first')).toEqual({});
  });

  it('gives safety warnings priority over reminders', () => {
    expect(touchPrompt(base({ interventionActive: true, speedKmh: 50 }), 'Keep holding for the emergency brake')).toEqual({
      text: 'The train is braking itself',
    });
    expect(touchPrompt(base({ overspeedWarning: true, permittedKmh: 40, speedKmh: 43, notch: 1 }), 'Keep holding for the emergency brake')).toEqual({
      text: 'Brake to 40',
      need: 'brake',
    });
    expect(touchPrompt(base({ overspeedWarning: true, permittedKmh: 40, speedKmh: 43, notch: -3 }))).toEqual({
      text: 'Brake to 40',
      need: undefined,
    });
  });

  it('keeps the Close doors button visible while a reminder is shown', () => {
    expect(touchPrompt(base({ doorsOpen: true, boardingPct: 65 }), 'Close the doors first')).toEqual({
      text: 'Close the doors first',
      action: { do: 'doors', label: 'Close doors', icon: 'shut', fillPct: 65 },
    });
    expect(touchPrompt(base({ doorsOpen: true, doorsClosing: true }), 'Close the doors first')).toEqual({
      text: 'Close the doors first',
      action: undefined,
    });
  });

  it('shows door closing, open doors, red signal, and challenge hints in order', () => {
    expect(touchPrompt(base({ doorsOpen: true, doorsClosing: true }))).toEqual({ text: 'Doors closing' });
    expect(touchPrompt(base({ doorsOpen: true, boardingPct: 100 }))).toEqual({
      action: { do: 'doors', label: 'Close doors', icon: 'shut', fillPct: 100 },
    });
    expect(touchPrompt(base({ signalState: 'red' }))).toEqual({ text: 'Wait for the green signal' });
    expect(touchPrompt(base({ hint: 'Sound the horn (H)' }))).toEqual({
      text: 'Sound the horn',
      need: 'horn',
    });
  });

  it('tells the driver to release the emergency brake when stopped with it applied', () => {
    expect(touchPrompt(base({ notch: -4 }))).toEqual({
      text: 'Release the emergency brake',
      need: 'emergency',
    });
    expect(touchPrompt(base({ notch: -4, direction: -1, distToStopM: 50 }))).toEqual({
      text: 'Release the emergency brake',
      need: 'emergency',
    });
    expect(touchPrompt(base({ notch: -4, distToStopM: -4.2, stoppedCleanly: true }))).toEqual({
      text: 'Release the emergency brake',
      need: 'emergency',
      action: { do: 'doors', label: 'Open doors', icon: 'open' },
    });
    // A clean stop at the platform still offers Open doors even if EB was used to stop
    expect(touchPrompt(base({ notch: -4, distToStopM: 0.4, stoppedCleanly: true }))).toEqual({
      action: { do: 'doors', label: 'Open doors', icon: 'open', main: true },
    });
  });

  it('handles platform stops, yard stops, overshoots, and reversing', () => {
    expect(touchPrompt(base({ distToStopM: 0.8, stoppedCleanly: true }))).toEqual({
      action: { do: 'doors', label: 'Open doors', icon: 'open', main: true },
    });
    expect(touchPrompt(base({ nextStation: station({ isYard: true }), distToStopM: 1.5, stoppedCleanly: true }))).toEqual({
      action: { do: 'doors', label: 'Secure train', main: true },
    });
    expect(touchPrompt(base({ nextStation: station({ isYard: true, isTurnback: true }), distToStopM: 1.5, stoppedCleanly: true }))).toEqual({
      action: { do: 'doors', label: 'Change cabs', main: true },
    });

    // Stopped too far past the board -> switch to Reverse (with Open doors kept if allowed)
    expect(touchPrompt(base({ distToStopM: -4.1, stoppedCleanly: true }))).toEqual({
      text: '4.1 m too far. Switch to Reverse',
      need: 'direction',
      action: { do: 'doors', label: 'Open doors', icon: 'open' },
    });
    // Reversed and stopped past the board -> tap Power to go back
    expect(touchPrompt(base({ distToStopM: -4.1, direction: -1 }))).toEqual({
      text: 'Tap Power to go back 4.1 m',
      need: 'power',
      action: undefined,
    });
    // Moving backwards past board vs back inside stop zone
    expect(touchPrompt(base({ speedKmh: 6, distToStopM: -4.1, direction: -1 }))).toEqual({
      text: 'Back 4.1 m',
    });
    expect(touchPrompt(base({ speedKmh: 4, distToStopM: -1.0, direction: -1, notch: 1 }))).toEqual({
      text: 'Stop here',
      need: 'brake',
    });
    // Reversed back into the stop zone and stopped -> switch back to Forward (still allowing Open doors)
    expect(touchPrompt(base({ distToStopM: 0.5, direction: -1, stoppedCleanly: true }))).toEqual({
      text: 'Switch to Forward',
      need: 'direction',
      action: { do: 'doors', label: 'Open doors', icon: 'open' },
    });
    expect(touchPrompt(base({ distToStopM: 100, direction: -1 }))).toEqual({
      text: 'Switch to Forward',
      need: 'direction',
    });
    // Ready to depart
    expect(touchPrompt(base({ notch: 0 }))).toEqual({ text: 'Tap Power to drive' });
  });

  it('warns of a red signal between stations before anything about the stop', () => {
    expect(touchPrompt(base({ speedKmh: 45, redAheadM: 300 }))).toEqual({ text: 'Red signal ahead' });
    expect(touchPrompt(base({ speedKmh: 45, redAheadM: 300, brakeSoon: true, notch: 1 }))).toEqual({ text: 'Red signal. Brake now', need: 'brake' });
    expect(touchPrompt(base({ speedKmh: 0, redAheadM: 20 }))).toEqual({ text: 'Wait for the green signal' });
  });

  it('handles driving prompts: ATO, brake now, past stop, stopping bar, and speed limits', () => {
    expect(touchPrompt(base({ speedKmh: 30, atoEnabled: true }))).toEqual({
      action: { do: 'drive', label: 'Drive it yourself' },
    });
    expect(touchPrompt(base({ speedKmh: 45, brakeSoon: true, notch: 1 }))).toEqual({
      text: 'Brake now',
      need: 'brake',
    });
    expect(touchPrompt(base({ speedKmh: 12, distToStopM: -5, notch: 0 }))).toEqual({
      text: 'Past the stop',
      need: 'brake',
    });
    expect(touchPrompt(base({ speedKmh: 20, distToStopM: 45 }))).toEqual({
      text: 'Stop at the 3C board',
      barM: 45,
    });
    expect(touchPrompt(base({ speedKmh: 20, distToStopM: 120, nextStation: station({ isTurnback: true }) }))).toEqual({
      text: 'Stop past the crossover',
      barM: undefined,
    });
    expect(touchPrompt(base({ speedKmh: 65, nextRestriction: { distM: 243, limitKmh: 45 } }))).toEqual({
      limit: { kmh: 45, inM: 240 },
    });
    expect(touchPrompt(base({ speedKmh: 65, nextRestriction: { distM: 4, limitKmh: 60 } }))).toEqual({
      limit: { kmh: 60, inM: 10 },
    });
  });

  it('lights up Horn or Reverse on First Train Out hints', () => {
    expect(touchPrompt(base({ hint: 'Press H to report & clear' }))).toEqual({
      text: 'Tap Horn to report & clear',
      need: 'horn',
    });
    expect(touchPrompt(base({ hint: 'Reverse at least 5 m short' }))).toEqual({
      text: 'Reverse at least 5 m short',
      need: 'direction',
    });
  });

  it('asks for the key before anything else, and keeps its button while it says why', () => {
    const action = { do: 'key', label: 'Turn the key', icon: 'key', main: true };
    expect(touchPrompt(base({ switchedOff: true, signalState: 'red' }))).toEqual({ text: 'The train is switched off', action });
    expect(touchPrompt(base({ switchedOff: true }), 'Turn the key first')).toEqual({ text: 'Turn the key first', action });
  });
});

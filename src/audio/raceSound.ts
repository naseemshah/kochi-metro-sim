// SPDX-License-Identifier: GPL-3.0-or-later
//
// Wheels, rails and brakes under strain: flanges that screech in a bend and grind on the rail, wheels
// that slide or lift, hot brakes, a coach that sways, flat spots, and the other train going past.

export interface RaceSoundState {
  speedMs: number;
  /** Side push as a share of what lifts the wheels, positive to the left. */
  push: number;
  sliding: boolean;
  lifting: boolean;
  /** The train is stopping itself. */
  stopping: boolean;
  flats: number;
  heat: number;
  sway: number;
  /** Braking asked for, 0 to 1. */
  brake: number;
  /** How near the other train is, 0 to 1, and how hard its wheels work. */
  rival: number;
  rivalStrain: number;
}

export interface RaceMix {
  screech: number;
  grind: number;
  slide: number;
  groan: number;
  brakes: number;
  wind: number;
  rival: number;
  rivalScreech: number;
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const SILENT: RaceMix = { screech: 0, grind: 0, slide: 0, groan: 0, brakes: 0, wind: 0, rival: 0, rivalScreech: 0 };

/** How loud each part is, 0 to 1. */
export function raceMix(st: RaceSoundState): RaceMix {
  const moving = clamp01((st.speedMs - 0.3) / 6);
  const push = Math.abs(st.push);
  return {
    screech: clamp01((push - 0.2) / 0.6) ** 1.3 * moving,
    grind: clamp01((push - 0.5) / 0.45) * moving,
    slide: st.sliding ? moving : 0,
    groan: Math.max(st.lifting ? 1 : 0, clamp01((push - 0.8) / 0.2) * 0.7) * moving,
    // Pads squeal as the train slows to a stand, and at any speed once they are hot
    brakes: st.brake * Math.max(clamp01((9 - st.speedMs) / 7) * 0.5, clamp01((st.heat - 0.15) / 0.4)) * clamp01(st.speedMs / 0.8),
    wind: clamp01(st.speedMs / 27) ** 2.2,
    rival: st.rival,
    rivalScreech: st.rival * clamp01((st.rivalStrain - 0.2) / 0.6),
  };
}

export interface RaceSound {
  update: (st: RaceSoundState | null) => void;
  /** One beat of the start signal; the last one is the green. */
  beat: (go: boolean) => void;
}

const WHEEL_ROUND_M = Math.PI * 0.86;
/** Seconds between the knocks of a swaying coach: half of its slow roll. */
const SWAY_SEC = Math.PI / 8.2;

export function createRaceSound(mixer: () => { ctx: AudioContext; out: AudioNode } | null): RaceSound {
  let made: ReturnType<typeof build> | null = null;
  let nextKnock = 0;
  let nextSway = 0;
  let side = 1;
  let was = { lifting: false, stopping: false, sliding: false };

  function build(ctx: AudioContext, out: AudioNode) {
    // One limiter for all of it, so that a slide in a bend is wild but never clips
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -16;
    limit.ratio.value = 8;
    limit.attack.value = 0.004;
    limit.release.value = 0.16;
    const bus = ctx.createGain();
    bus.gain.value = 0.9;
    const loud = ctx.createGain();
    loud.gain.value = 1.6;
    bus.connect(limit).connect(loud).connect(out);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // A slow, uneven wander from -1 to 1: steel sticks and slips, and never holds one note
    const wander = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const w = wander.getChannelData(0);
    const step = Math.round(ctx.sampleRate / 24);
    let from = 0;
    let to = 0;
    for (let i = 0; i < w.length; i++) {
      const k = (i % step) / step;
      if (k === 0) [from, to] = [to, i + step >= w.length ? 0 : Math.random() * 2 - 1];
      w[i] = from + (to - from) * k * k * (3 - 2 * k);
    }
    const loop = (buffer: AudioBuffer, rate = 1): AudioBufferSourceNode => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = rate;
      src.start(0, Math.random() * buffer.duration);
      return src;
    };
    const gainOf = (value: number, to: AudioNode | AudioParam): GainNode => {
      const g = ctx.createGain();
      g.gain.value = value;
      if (to instanceof AudioNode) g.connect(to);
      else g.connect(to);
      return g;
    };
    const drive = ctx.createWaveShaper();
    drive.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.6));
    const air = (to: AudioNode, type: BiquadFilterType, hz: number, q: number, level: number): BiquadFilterNode => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      loop(noise, 0.94 + Math.random() * 0.12).connect(f).connect(gainOf(level, to));
      return f;
    };
    /** Notes that wander in pitch and swell in and out. */
    const steel = (to: AudioNode, notes: Array<[hz: number, level: number]>, type: OscillatorType, wobble: number, swell: number): OscillatorNode[] =>
      notes.map(([hz, level], i) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = hz;
        loop(wander, 0.8 + i * 0.37).connect(gainOf(hz * wobble, osc.frequency));
        const g = gainOf(level, to);
        loop(wander, 1.3 + i * 0.51).connect(gainOf(level * swell, g.gain));
        osc.connect(g);
        osc.start();
        return osc;
      });

    const pan = ctx.createStereoPanner();
    pan.connect(bus);
    const screech = gainOf(0, pan);
    const rasp = ctx.createWaveShaper();
    rasp.curve = drive.curve;
    rasp.connect(gainOf(0.42, screech));
    // The ringing notes of a wheel are not in tune with each other
    const SCREECH: Array<[number, number]> = [[1480, 0.4], [2210, 0.5], [3170, 0.3], [4390, 0.12]];
    const screechNotes = steel(rasp, SCREECH, 'sine', 0.018, 0.9);
    air(screech, 'bandpass', 2900, 5, 0.7);

    const grind = gainOf(0, pan);
    const teeth = gainOf(0.7, grind);
    const turn = ctx.createOscillator();
    turn.connect(gainOf(0.3, teeth.gain));
    turn.start();
    air(teeth, 'bandpass', 430, 0.9, 1.1);
    air(teeth, 'bandpass', 1250, 2.2, 0.7);

    const slide = gainOf(0, bus);
    const slideRasp = ctx.createWaveShaper();
    slideRasp.curve = drive.curve;
    slideRasp.connect(gainOf(0.3, slide));
    const slideNotes = steel(slideRasp, [[920, 0.5], [1370, 0.4], [1910, 0.25]], 'sawtooth', 0.035, 0.7);
    air(slide, 'bandpass', 1750, 1.6, 0.9);

    const groan = gainOf(0, pan);
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 520;
    dull.Q.value = 4;
    dull.connect(groan);
    steel(dull, [[58, 0.6], [87, 0.5], [139, 0.3]], 'sawtooth', 0.12, 0.8);

    const brakes = gainOf(0, bus);
    const brakeNotes = steel(brakes, [[2620, 0.26], [2655, 0.22], [3940, 0.08]], 'triangle', 0.006, 0.5);
    air(brakes, 'bandpass', 3300, 2.4, 0.4);

    const wind = gainOf(0, bus);
    const gust = air(wind, 'bandpass', 500, 0.5, 0.8);

    // The other train runs on the left-hand track
    const across = ctx.createStereoPanner();
    across.pan.value = -0.65;
    across.connect(bus);
    const rival = gainOf(0, across);
    air(rival, 'bandpass', 700, 0.7, 0.8);
    const rivalScreech = gainOf(0, across);
    steel(rivalScreech, [[1690, 0.3], [2540, 0.3], [3560, 0.15]], 'sine', 0.02, 0.9);

    return {
      ctx, bus, noise, pan, turn, gust, SCREECH, screechNotes, slideNotes, brakeNotes,
      parts: { screech, grind, slide, groan, brakes, wind, rival, rivalScreech },
    };
  }

  const FULL: RaceMix = { screech: 0.62, grind: 0.6, slide: 0.75, groan: 0.7, brakes: 0.5, wind: 0.22, rival: 0.34, rivalScreech: 0.3 };

  /** Something heavy, `hz` falling to a third of that. */
  function thump(at: number, level: number, hz = 130, sec = 0.08, pan = 0): void {
    const { ctx, bus } = made!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(hz, at);
    osc.frequency.exponentialRampToValueAtTime(hz * 0.36, at + sec * 0.75);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + sec);
    osc.connect(g).connect(p).connect(bus);
    osc.start(at);
    osc.stop(at + sec + 0.02);
  }

  /** A burst of noise: steel on steel, or the air let out of the brakes. */
  function burst(at: number, level: number, hz: number, q: number, sec: number): void {
    const { ctx, bus, noise } = made!;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = hz;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + sec);
    src.connect(f).connect(g).connect(bus);
    src.start(at, Math.random());
    src.stop(at + sec + 0.05);
  }

  const ready = (): boolean => {
    if (!made) {
      const m = mixer();
      if (m) made = build(m.ctx, m.out);
    }
    return !!made;
  };

  return {
    beat: (go) => {
      if (!ready()) return;
      const { ctx, bus } = made!;
      const at = ctx.currentTime + 0.01;
      const sec = go ? 0.75 : 0.2;
      for (const hz of go ? [880, 1320] : [440]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = hz;
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.16, at + 0.01);
        g.gain.setValueAtTime(0.16, at + sec * 0.6);
        g.gain.exponentialRampToValueAtTime(0.0001, at + sec);
        osc.connect(g).connect(bus);
        osc.start(at);
        osc.stop(at + sec + 0.02);
      }
    },
    update: (st) => {
      if (!made && (!st || !ready())) return;
      const { ctx, parts, pan, turn, gust, SCREECH, screechNotes, slideNotes, brakeNotes } = made!;
      const t = ctx.currentTime;
      const mix = st ? raceMix(st) : SILENT;
      for (const k of Object.keys(parts) as Array<keyof RaceMix>) {
        parts[k].gain.setTargetAtTime(mix[k] * FULL[k], t, k === 'slide' ? 0.03 : 0.07);
      }
      if (!st) {
        nextKnock = nextSway = 0;
        was = { lifting: false, stopping: false, sliding: false };
        return;
      }
      // The outer wheels do the screeching, and they climb in pitch as the push grows
      pan.pan.setTargetAtTime(Math.max(-0.5, Math.min(0.5, -st.push * 0.5)), t, 0.1);
      const pitch = 0.92 + Math.min(1.2, Math.abs(st.push)) * 0.16;
      screechNotes.forEach((o, i) => o.frequency.setTargetAtTime(SCREECH[i][0] * pitch, t, 0.08));
      slideNotes.forEach((o, i) => o.frequency.setTargetAtTime([920, 1370, 1910][i] * (0.7 + Math.min(1, st.speedMs / 24) * 0.45), t, 0.06));
      brakeNotes.forEach((o, i) => o.frequency.setTargetAtTime([2620, 2655, 3940][i] * (0.9 + Math.min(1, st.speedMs / 12) * 0.14), t, 0.1));
      turn.frequency.setTargetAtTime(Math.max(0.5, st.speedMs / WHEEL_ROUND_M), t, 0.1);
      gust.frequency.setTargetAtTime(320 + st.speedMs * 26, t, 0.2);

      if (st.sliding && !was.sliding) burst(t, 0.5, 2300, 2, 0.22);
      if (st.lifting && !was.lifting) burst(t, 0.6, 620, 1.5, 0.3);
      // The wheels drop back on the rail
      if (!st.lifting && was.lifting) thump(t, 0.9, 110, 0.22);
      if (st.stopping && !was.stopping) {
        thump(t, 1, 90, 0.35);
        burst(t + 0.05, 0.8, 1500, 0.5, 1.4);
      }
      was = { lifting: st.lifting, stopping: st.stopping, sliding: st.sliding };

      // Knocks are planned a little ahead, so a slow frame does not make them stumble
      if (st.flats < 0.03 || st.speedMs < 2) nextKnock = 0;
      else {
        if (nextKnock < t) nextKnock = t + 0.01;
        while (nextKnock < t + 0.12) {
          thump(nextKnock, Math.min(0.7, 0.12 + st.flats * 0.7));
          nextKnock += WHEEL_ROUND_M / st.speedMs;
        }
      }
      if (st.sway < 0.08 || st.speedMs < 4) nextSway = 0;
      else {
        if (nextSway < t) nextSway = t + 0.01;
        while (nextSway < t + 0.12) {
          thump(nextSway, 0.25 + st.sway * 0.7, 84, 0.16, side * 0.6);
          burst(nextSway, 0.1 + st.sway * 0.35, 1800, 1.2, 0.12);
          side = -side;
          nextSway += SWAY_SEC;
        }
      }
    },
  };
}

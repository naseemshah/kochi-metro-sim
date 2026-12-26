// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The two sounds people use on a metro: the driver's horn and the guard's whistle.
 *
 * The horn follows EN 15153-2, the standard for metro and urban trains: a low note of about 370 Hz
 * and a high note of about 660 Hz sounded together. The whistle is a pea whistle, a tone near 2.9 kHz
 * chopped some thirty times a second by the pea. Everything is synthesised, so both hold for as
 * long as needed and nothing has to be downloaded.
 */

export const HORN_LOW_HZ = 370;
export const HORN_HIGH_HZ = 660;
export const WHISTLE_HZ = 2900;
export const WHISTLE_PEA_HZ = 33;

/** Overtone levels of a diaphragm horn: the second to fifth carry most of the bite. */
const HORN_PARTIALS = [0, 0.78, 1, 0.74, 0.6, 0.42, 0.3, 0.19, 0.13, 0.08, 0.055, 0.035, 0.02];

function noiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** Decaying stereo noise: enough of an echo to place a sound outdoors or under a station roof. */
export function makeEcho(ctx: BaseAudioContext, seconds: number, brightness: number): ConvolverNode {
  const n = Math.ceil(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      low += ((Math.random() * 2 - 1) - low) * brightness;
      d[i] = low * Math.exp((-5.2 * i) / n) * (i < ctx.sampleRate * 0.012 ? 0 : 1);
    }
  }
  const conv = ctx.createConvolver();
  conv.buffer = buf;
  return conv;
}

export interface HeldHorn {
  release: (at?: number) => void;
}

export function startHorn(ctx: BaseAudioContext, out: AudioNode, when = ctx.currentTime, level = 0.5): HeldHorn {
  const imag = new Float32Array(HORN_PARTIALS);
  const wave = ctx.createPeriodicWave(new Float32Array(imag.length), imag);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(level * 0.8, when + 0.045);
  env.gain.linearRampToValueAtTime(level, when + 0.16);

  // The bell of the horn favours the upper middle and lets little out below its own note
  const bell = ctx.createBiquadFilter();
  bell.type = 'peaking';
  bell.frequency.value = 1450;
  bell.Q.value = 0.8;
  bell.gain.value = 5;
  const top = ctx.createBiquadFilter();
  top.type = 'lowpass';
  top.frequency.setValueAtTime(1500, when);
  top.frequency.exponentialRampToValueAtTime(4600, when + 0.12);
  bell.connect(top);
  top.connect(env);
  env.connect(out);

  const sources: AudioScheduledSourceNode[] = [];
  const pitches: AudioParam[] = [];
  for (const [hz, gain] of [[HORN_LOW_HZ, 0.3], [HORN_HIGH_HZ, 0.26]]) {
    // Two slightly unequal voices per note give the sound its body
    for (const cents of [-3, 3.5]) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.detune.value = cents;
      // The diaphragm speaks a little flat until the air is up to pressure
      osc.frequency.setValueAtTime(hz * 0.955, when);
      osc.frequency.exponentialRampToValueAtTime(hz, when + 0.09);
      const g = ctx.createGain();
      g.gain.value = gain / 2;
      osc.connect(g);
      g.connect(bell);
      osc.start(when);
      sources.push(osc);
      pitches.push(osc.frequency);
    }
  }
  const air = ctx.createBufferSource();
  air.buffer = noiseBuffer(ctx, 1);
  air.loop = true;
  const airBand = ctx.createBiquadFilter();
  airBand.type = 'bandpass';
  airBand.frequency.value = 2300;
  airBand.Q.value = 0.7;
  const airGain = ctx.createGain();
  airGain.gain.setValueAtTime(0.09, when);
  airGain.gain.exponentialRampToValueAtTime(0.02, when + 0.14);
  air.connect(airBand);
  airBand.connect(airGain);
  airGain.connect(bell);
  air.start(when);
  sources.push(air);

  let released = false;
  return {
    release(at = ctx.currentTime) {
      if (released) return;
      released = true;
      // Even the briefest press gives a proper short blast
      const t = Math.max(at, when + 0.28);
      env.gain.setValueAtTime(level, t);
      env.gain.setTargetAtTime(0, t, 0.045);
      pitches.forEach((p) => {
        p.setValueAtTime(p === pitches[0] || p === pitches[1] ? HORN_LOW_HZ : HORN_HIGH_HZ, t);
        p.linearRampToValueAtTime((p === pitches[0] || p === pitches[1] ? HORN_LOW_HZ : HORN_HIGH_HZ) * 0.965, t + 0.16);
      });
      sources.forEach((s) => s.stop(t + 0.4));
    },
  };
}

/** One blast of a pea whistle. */
export function blowWhistle(ctx: BaseAudioContext, out: AudioNode, when: number, seconds: number, level = 0.3): void {
  const end = when + seconds;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(level, when + 0.025);
  env.gain.setValueAtTime(level, Math.max(when + 0.03, end - 0.06));
  env.gain.linearRampToValueAtTime(0, end);
  env.connect(out);

  // The pea opens and closes the slot, moving loudness and pitch together
  const pea = ctx.createOscillator();
  pea.type = 'triangle';
  pea.frequency.setValueAtTime(WHISTLE_PEA_HZ * 0.6, when);
  pea.frequency.linearRampToValueAtTime(WHISTLE_PEA_HZ, when + 0.12);
  pea.frequency.linearRampToValueAtTime(WHISTLE_PEA_HZ * 1.08, end - 0.05);
  const chop = ctx.createGain();
  chop.gain.value = 0.58;
  const depth = ctx.createGain();
  depth.gain.value = 0.4;
  pea.connect(depth);
  depth.connect(chop.gain);
  chop.connect(env);
  const bend = ctx.createGain();
  bend.gain.value = 95;
  pea.connect(bend);

  const srcs: AudioScheduledSourceNode[] = [pea];
  for (const [mult, gain] of [[1, 0.8], [1.062, 0.24], [2, 0.09], [3, 0.03]]) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(WHISTLE_HZ * mult * 0.93, when);
    o.frequency.exponentialRampToValueAtTime(WHISTLE_HZ * mult, when + 0.05);
    // A long breath sags slightly at the end
    o.frequency.setValueAtTime(WHISTLE_HZ * mult, Math.max(when + 0.06, end - 0.14));
    o.frequency.linearRampToValueAtTime(WHISTLE_HZ * mult * 0.965, end);
    bend.connect(o.frequency);
    const g = ctx.createGain();
    g.gain.value = gain;
    o.connect(g);
    g.connect(chop);
    srcs.push(o);
  }
  const breath = ctx.createBufferSource();
  breath.buffer = noiseBuffer(ctx, 1);
  breath.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 3300;
  band.Q.value = 1.6;
  const bg = ctx.createGain();
  bg.gain.value = 0.16;
  breath.connect(band);
  band.connect(bg);
  bg.connect(chop);
  srcs.push(breath);
  for (const s of srcs) {
    s.start(when);
    s.stop(end + 0.02);
  }
}

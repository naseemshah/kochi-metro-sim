// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The platform guard's pea whistle is synthesised; the driver's horn uses a recording.
 */

export const WHISTLE_HZ = 2900;
export const WHISTLE_PEA_HZ = 33;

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

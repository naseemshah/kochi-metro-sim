// SPDX-License-Identifier: GPL-3.0-or-later
//
// Bangs, crackle and the murmur of a crowd. Each bang arrives as late as sound would, and from far
// away only its low part is left.
import { soundDelay, type Shell, type Vec3 } from '../sim/fireworkShow';

export interface FireworkSound {
  /** Plans the sound of a shell that has just gone up. */
  shell: (shell: Shell, now: number, eye: Vec3) => void;
  /** Inside the coach everything is duller. `echo` is 0 to 1, more near towers; `crowd` 0 to 1. */
  place: (inside: boolean, echo: number, crowd: number) => void;
  setSoft: (soft: boolean) => void;
  stop: () => void;
}

export function createFireworkSound(mixer: () => { ctx: AudioContext; out: AudioNode } | null): FireworkSound {
  let made: ReturnType<typeof build> | null = null;
  let soft = false;

  function build(ctx: AudioContext, out: AudioNode) {
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const level = ctx.createGain();
    level.gain.value = soft ? 0.3 : 1;
    // Holds many bangs at once under one ceiling
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -16;
    limit.ratio.value = 9;
    limit.attack.value = 0.002;
    limit.release.value = 0.22;
    const wall = ctx.createBiquadFilter();
    wall.type = 'lowpass';
    wall.frequency.value = 1500;
    const bus = ctx.createGain();
    bus.connect(wall).connect(limit).connect(level).connect(out);
    const echo = ctx.createDelay(1.2);
    echo.delayTime.value = 0.43;
    const again = ctx.createGain();
    again.gain.value = 0.36;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 900;
    const send = ctx.createGain();
    send.gain.value = 0.15;
    bus.connect(send).connect(echo).connect(dull).connect(again).connect(echo);
    dull.connect(limit);
    // Many voices far off: noise in the range of speech that swells and falls
    const crowd = ctx.createGain();
    crowd.gain.value = 0;
    const voices = ctx.createBufferSource();
    voices.buffer = noise;
    voices.loop = true;
    voices.playbackRate.value = 0.5;
    const throat = ctx.createBiquadFilter();
    throat.type = 'bandpass';
    throat.frequency.value = 520;
    throat.Q.value = 1.1;
    const swell = ctx.createGain();
    swell.gain.value = 0.7;
    const wave = ctx.createOscillator();
    wave.frequency.value = 0.31;
    const depth = ctx.createGain();
    depth.gain.value = 0.28;
    wave.connect(depth).connect(swell.gain);
    voices.connect(throat).connect(swell).connect(crowd).connect(wall);
    voices.start();
    wave.start();
    return { ctx, noise, bus, wall, level, send, crowd };
  }

  function get(): ReturnType<typeof build> | null {
    const m = mixer();
    if (!m) return null;
    if (!made || made.ctx !== m.ctx) made = build(m.ctx, m.out);
    return made;
  }

  function burst(k: ReturnType<typeof build>, at: number, length: number, from: number, level: number, attack = 0.004): void {
    const src = k.ctx.createBufferSource();
    src.buffer = k.noise;
    const f = k.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, from * 0.16), at + length);
    const g = k.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    src.connect(f).connect(g).connect(k.bus);
    src.start(at, Math.random());
    src.stop(at + length + 0.05);
  }

  return {
    shell: (sh, now, eye) => {
      const k = get();
      if (!k) return;
      const away = Math.hypot(sh.at[0] - eye[0], sh.at[1] - eye[1], sh.at[2] - eye[2]);
      const late = soundDelay(away);
      const near = 1 / (1 + (away / 170) ** 1.35);
      const clear = Math.max(0, 1 - away / 1000);
      const t = k.ctx.currentTime;
      if (sh.kind === 'fountain') {
        // A long hiss from the ground
        const src = k.ctx.createBufferSource();
        src.buffer = k.noise;
        src.loop = true;
        const f = k.ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = 2400;
        const g = k.ctx.createGain();
        const from = t + Math.max(0, sh.launchAt - now) + late;
        const to = t + sh.burstAt - now + late;
        g.gain.setValueAtTime(0.0001, from);
        g.gain.linearRampToValueAtTime(0.22 * near * sh.loud * 4, from + 0.5);
        g.gain.setValueAtTime(0.22 * near * sh.loud * 4, Math.max(from + 0.5, to - 0.6));
        g.gain.linearRampToValueAtTime(0.0001, to);
        src.connect(f).connect(g).connect(k.bus);
        src.start(from);
        src.stop(to + 0.1);
        return;
      }
      if (sh.kind === 'fan') {
        // Nine comets leave their tubes, and nothing bursts
        for (let i = 0; i < 9; i++) burst(k, t + Math.max(0, sh.launchAt - now) + i * 0.17 * sh.slow + late, 0.3, 900, 0.5 * near * sh.loud, 0.01);
        return;
      }
      // The mortar, then the burst
      if (away < 420) burst(k, t + Math.max(0, sh.launchAt - now) + late, 0.22, 260, 0.4 * near * sh.loud);
      const at = t + Math.max(0, sh.burstAt - now) + late;
      const strength = near * sh.loud * (0.7 + sh.size / 130);
      burst(k, at, 0.5 + away / 900, 260 + 5200 * clear ** 2, 1.5 * strength);
      const boom = k.ctx.createOscillator();
      boom.frequency.setValueAtTime(86, at);
      boom.frequency.exponentialRampToValueAtTime(34, at + 0.42);
      const g = k.ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 1.1 * strength), at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
      boom.connect(g).connect(k.bus);
      boom.start(at);
      boom.stop(at + 0.65);
      if (sh.kind === 'crackle' && away < 700) {
        for (let i = 0; i < 26; i++) burst(k, at + 0.75 * sh.slow + Math.random() * 1.7, 0.035, 5200, 0.34 * strength * (0.4 + Math.random()), 0.002);
      } else if (sh.kind === 'crossette' && away < 700) {
        for (let i = 0; i < 9; i++) burst(k, at + 0.8 * sh.slow + Math.random() * 0.12, 0.07, 3600, 0.4 * strength, 0.002);
      } else if ((sh.kind === 'willow' || sh.kind === 'chrysanthemum' || sh.kind === 'strobe') && away < 500) {
        burst(k, at + 0.5, sh.kind === 'willow' ? 3.4 : 2.2, 4200, 0.09 * strength, 0.9);
      }
    },
    place: (inside, echo, crowd) => {
      const k = get();
      if (!k) return;
      const t = k.ctx.currentTime;
      k.wall.frequency.setTargetAtTime(inside ? 1500 : 9000, t, 0.25);
      k.send.gain.setTargetAtTime(0.12 + echo * 0.5, t, 0.5);
      k.crowd.gain.setTargetAtTime(crowd * 0.42, t, 0.8);
    },
    setSoft: (on) => {
      soft = on;
      if (made) made.level.gain.setTargetAtTime(on ? 0.3 : 1, made.ctx.currentTime, 0.1);
    },
    stop: () => {
      if (made) made.crowd.gain.setTargetAtTime(0, made.ctx.currentTime, 0.3);
    },
  };
}

// SPDX-License-Identifier: GPL-3.0-or-later
//
// General platform announcements behind the first screen: a chime, then a message as it sounds from
// a loudspeaker under a station roof, then a pause.
import type { AnnouncementLangMode } from './announcements';
import { makeEcho } from './railSignals';

/** Spoken by the clips in public/audio/platform/, made by scripts/build-platform-pa.py. */
export const PLATFORM_MESSAGES = ['yellow_line', 'let_off', 'mind_gap', 'bags'] as const;
const LANGS = ['ml', 'en', 'hi'] as const;

const FIRST_WAIT_SEC = 0.8;
const PAUSE_SEC = 11;
const LEVEL = 0.42;

/** The clips to play for one message, in order. */
export function platformClips(message: string, mode: AnnouncementLangMode): string[] {
  if (mode === 'off') return [];
  const langs = mode === 'english' ? (['en'] as const) : LANGS;
  return ['platform/chime', ...langs.map((l) => `platform/${message}_${l}`)];
}

interface Options {
  muted: () => boolean;
  languages: () => AnnouncementLangMode;
}

export class PlatformPa {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private wanted = false;
  /** Goes up whenever the announcements stop, so that a run still waiting on a clip gives up. */
  private run = 0;
  private playing = false;
  private next = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private readonly clips = new Map<string, Promise<AudioBuffer | null>>();

  constructor(private readonly opt: Options) {
    // Browsers keep a page silent until it has been clicked, tapped or typed on
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => this.refresh(), { capture: true });
    document.addEventListener('visibilitychange', () => this.refresh());
  }

  start(): void {
    this.wanted = true;
    this.refresh();
  }

  stop(): void {
    this.wanted = false;
    this.refresh();
  }

  /** Starts or stops to match what the player wants now. */
  refresh(): void {
    const on = this.wanted && !this.opt.muted() && !document.hidden && this.opt.languages() !== 'off';
    if (on && !this.playing && (navigator.userActivation?.hasBeenActive ?? true)) void this.loop();
    if (!on && this.playing) this.hush();
  }

  private hush(): void {
    this.playing = false;
    this.run += 1;
    const { ctx, out } = this;
    if (!ctx || !out) return;
    const end = ctx.currentTime + 0.7;
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(0, ctx.currentTime, 0.16);
    for (const s of this.sources) s.stop(end);
    this.sources.clear();
  }

  private open(): { ctx: AudioContext; out: GainNode } {
    if (this.ctx && this.out) return { ctx: this.ctx, out: this.out };
    const ctx = new AudioContext();
    const out = ctx.createGain();
    // A loudspeaker has little bass and no sparkle, and the roof rings after it
    const low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 260;
    const high = ctx.createBiquadFilter();
    high.type = 'lowpass';
    high.frequency.value = 5200;
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    out.connect(low).connect(high);
    high.connect(ctx.destination);
    high.connect(wet).connect(makeEcho(ctx, 1.8, 0.5)).connect(ctx.destination);
    this.ctx = ctx;
    this.out = out;
    return { ctx, out };
  }

  private clip(ctx: AudioContext, name: string): Promise<AudioBuffer | null> {
    let c = this.clips.get(name);
    if (!c) {
      c = fetch(`/audio/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => null);
      this.clips.set(name, c);
    }
    return c;
  }

  private async loop(): Promise<void> {
    this.playing = true;
    const run = ++this.run;
    const { ctx, out } = this.open();
    const live = (): boolean => run === this.run;
    const wait = (sec: number): Promise<void> => new Promise((r) => window.setTimeout(r, sec * 1000));
    await ctx.resume().catch(() => undefined);
    await wait(FIRST_WAIT_SEC);
    if (!live()) return;
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setValueAtTime(LEVEL, ctx.currentTime);
    while (live()) {
      const message = PLATFORM_MESSAGES[this.next % PLATFORM_MESSAGES.length];
      const buffers = await Promise.all(platformClips(message, this.opt.languages()).map((n) => this.clip(ctx, n)));
      if (!live()) return;
      let at = ctx.currentTime + 0.1;
      for (const b of buffers) {
        if (!b) continue;
        const src = ctx.createBufferSource();
        src.buffer = b;
        src.connect(out);
        src.start(at);
        src.onended = () => this.sources.delete(src);
        this.sources.add(src);
        at += b.duration + 0.35;
      }
      this.next += 1;
      await wait(at - ctx.currentTime + PAUSE_SEC);
    }
  }
}

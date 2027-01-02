// SPDX-License-Identifier: GPL-3.0-or-later
import type { StationData } from '../types';
import {
  announcementClips,
  buildAnnouncement,
  DEFAULT_LANG_MODE,
  type AnnouncementKind,
  type AnnouncementLangMode,
  type AnnouncementPayload,
} from './announcements';
import { HORN_MIN_SEC, stitchHorn, type StitchedHorn } from './hornStitch';
import { loopNoise } from './loopNoise';
import { motorSound, type DriveState } from './motorSound';
import { blowWhistle, makeEcho } from './railSignals';
import { WheelSlip, slipSound } from './wheelSlip';

export type CaptionListener = (payload: AnnouncementPayload | null) => void;

interface QueuedAnnouncement {
  kind: AnnouncementKind;
  payload: AnnouncementPayload;
  precedeWithDoorChime: boolean;
  onComplete?: () => void;
}

export interface AnnouncementOptions {
  precedeWithDoorChime?: boolean;
  onComplete?: () => void;
}

const HORN_LEVEL = 0.95;
/** How gently the horn dies away once it is let go. */
const HORN_FADE_SEC = 0.09;

interface HornBlast {
  startedAt: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

const PA_VOLUME = 0.88;

/**
 * Procedural Web Audio synthesizer + STRICT FIFO Trilingual Kochi Metro PA System.
 * - Guarantees ZERO overlapping announcements: every cue waits for the active clip to finish + 0.55s pause.
 * - Plays pre-made MP3 files in the chosen languages from `/audio/`, never the browser's own speech voices.
 * - Soft, studio-clean acoustic bell chime fallback (replace `/audio/chime_*.mp3` with a real recorded chenda anytime!).
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;

  // Continuous train audio nodes
  private vvvfOsc1: OscillatorNode | null = null;
  private vvvfOsc2: OscillatorNode | null = null;
  private vvvfGain: GainNode | null = null;
  private regenOsc: OscillatorNode | null = null;
  private regenGain: GainNode | null = null;
  private regenFilter: BiquadFilterNode | null = null;
  private brakeGain: GainNode | null = null;
  private rumbleGain: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private scrapeGain: GainNode | null = null;
  private airGain: GainNode | null = null;
  private readonly slip = new WheelSlip();
  private updatedAt = 0;
  private lastAtpBeepTime = 0;
  private hornHeld = false;
  private hornAudioBuf: Promise<{ buffer: AudioBuffer; horn: StitchedHorn } | null> | null = null;
  private hornBlast: HornBlast | null = null;
  private hornReady: { buffer: AudioBuffer; horn: StitchedHorn } | null = null;
  private hornBus: GainNode | null = null;
  private whistleBus: StereoPannerNode | null = null;
  private doorAudioBuf: Promise<AudioBuffer | null> | null = null;
  private doorSrc: AudioBufferSourceNode | null = null;

  // Strict single-channel FIFO PA queue
  private paQueue: QueuedAnnouncement[] = [];
  private paPlaying = false;
  private paAbortToken = 0;
  private currentAudioEl: HTMLAudioElement | null = null;
  private paVolume = PA_VOLUME;
  private missingCustomKeys = new Set<string>();
  private captionClearTimer: number | null = null;

  langMode: AnnouncementLangMode = DEFAULT_LANG_MODE;
  onCaption: CaptionListener | null = null;

  get isMuted(): boolean {
    return this.muted;
  }

  get announcementsEnabled(): boolean {
    return this.langMode !== 'off';
  }

  set announcementsEnabled(v: boolean) {
    this.langMode = v ? DEFAULT_LANG_MODE : 'off';
  }

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.44;
      this.masterGain.connect(this.ctx.destination);

      // Inverter whine of the motors. The filter only takes the edge off: one that rings at some pitch
      // would make the note swell and fade as it climbs past
      this.vvvfGain = this.ctx.createGain();
      this.vvvfGain.gain.value = 0;
      const vvvfFilter = this.ctx.createBiquadFilter();
      vvvfFilter.type = 'lowpass';
      vvvfFilter.frequency.value = 1500;
      vvvfFilter.Q.value = 0.5;
      this.vvvfOsc1 = this.ctx.createOscillator();
      this.vvvfOsc1.type = 'triangle';
      this.vvvfOsc1.frequency.value = 180;
      this.vvvfOsc2 = this.ctx.createOscillator();
      this.vvvfOsc2.type = 'sine';
      this.vvvfOsc2.frequency.value = 360;
      this.vvvfOsc1.connect(vvvfFilter);
      const octave = this.ctx.createGain();
      octave.gain.value = 0.35;
      this.vvvfOsc2.connect(octave).connect(vvvfFilter);
      vvvfFilter.connect(this.vvvfGain);
      this.vvvfGain.connect(this.masterGain);
      this.vvvfOsc1.start();
      this.vvvfOsc2.start();

      // Electric braking: the motors run as generators, a fuller and deeper note than pulling away
      this.regenGain = this.ctx.createGain();
      this.regenGain.gain.value = 0;
      this.regenFilter = this.ctx.createBiquadFilter();
      this.regenFilter.type = 'lowpass';
      this.regenFilter.frequency.value = 300;
      this.regenFilter.Q.value = 0.5;
      this.regenOsc = this.ctx.createOscillator();
      this.regenOsc.type = 'sawtooth';
      this.regenOsc.frequency.value = 120;
      this.regenOsc.connect(this.regenFilter).connect(this.regenGain).connect(this.masterGain);
      this.regenOsc.start();

      // Shared pink/brown noise buffer for rail rumble & monsoon rain
      const { sampleRate } = this.ctx;
      const noiseBuf = this.ctx.createBuffer(1, sampleRate * 5, sampleRate);
      noiseBuf.copyToChannel(loopNoise(sampleRate * 5, sampleRate / 2), 0);

      const rumbleSrc = this.ctx.createBufferSource();
      rumbleSrc.buffer = noiseBuf;
      rumbleSrc.loop = true;
      this.rumbleFilter = this.ctx.createBiquadFilter();
      this.rumbleFilter.type = 'lowpass';
      this.rumbleFilter.frequency.value = 120;
      this.rumbleGain = this.ctx.createGain();
      this.rumbleGain.gain.value = 0;
      rumbleSrc.connect(this.rumbleFilter);
      this.rumbleFilter.connect(this.rumbleGain);
      this.rumbleGain.connect(this.masterGain);
      rumbleSrc.start();

      // Friction brake: pads on discs over the last few metres of a stop
      const brakeSrc = this.ctx.createBufferSource();
      brakeSrc.buffer = noiseBuf;
      brakeSrc.loop = true;
      const brakeFilter = this.ctx.createBiquadFilter();
      brakeFilter.type = 'bandpass';
      brakeFilter.frequency.value = 2600;
      brakeFilter.Q.value = 1.4;
      this.brakeGain = this.ctx.createGain();
      this.brakeGain.gain.value = 0;
      brakeSrc.connect(brakeFilter).connect(this.brakeGain).connect(this.masterGain);
      brakeSrc.start();

      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1650;
      rainFilter.Q.value = 0.6;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      // Wheels that slide under the brake: steel dragged over wet steel, and air let out as the brakes ease
      const hiss = (hz: number, q: number, rate: number): GainNode => {
        const src = this.ctx!.createBufferSource();
        src.buffer = noiseBuf;
        src.loop = true;
        src.playbackRate.value = rate;
        const filter = this.ctx!.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = hz;
        filter.Q.value = q;
        const gain = this.ctx!.createGain();
        gain.gain.value = 0;
        src.connect(filter).connect(gain).connect(this.masterGain!);
        src.start();
        return gain;
      };
      this.scrapeGain = hiss(2400, 2.2, 1.3);
      this.airGain = hiss(3600, 0.7, 1.7);

      // The horn rings off the buildings beside the line, the whistle off the station roof
      this.hornBus = this.ctx.createGain();
      this.hornBus.connect(this.masterGain);
      const street = makeEcho(this.ctx, 1.1, 0.35);
      const streetLevel = this.ctx.createGain();
      streetLevel.gain.value = 0.16;
      this.hornBus.connect(streetLevel).connect(street).connect(this.masterGain);
      this.whistleBus = this.ctx.createStereoPanner();
      this.whistleBus.connect(this.masterGain);
      const roof = makeEcho(this.ctx, 1.5, 0.8);
      const roofLevel = this.ctx.createGain();
      roofLevel.gain.value = 0.2;
      this.whistleBus.connect(roofLevel).connect(roof).connect(this.masterGain);

      this.unlocked = true;
      // Ready before the first press, so that the horn answers at once
      void this.loadHorn(this.ctx);
    } catch {
      // Web Audio unavailable — fail silently
    }
  }

  /** For sounds that others make, such as fireworks; null until the player has pressed something. */
  get mixer(): { ctx: AudioContext; out: AudioNode } | null {
    return this.ctx && this.masterGain ? { ctx: this.ctx, out: this.masterGain } : null;
  }

  /** Announcements step back while somebody is on the intercom. */
  quietenAnnouncements(quiet: boolean): void {
    this.paVolume = quiet ? 0.16 : PA_VOLUME;
    if (this.currentAudioEl) this.currentAudioEl.volume = this.paVolume;
  }

  setPaused(paused: boolean): void {
    if (paused) this.cutHorn();
    if (this.ctx) {
      if (paused && this.ctx.state === 'running') void this.ctx.suspend();
      else if (!paused && this.ctx.state === 'suspended' && !this.muted) void this.ctx.resume();
    }
    if (this.currentAudioEl) {
      if (paused) this.currentAudioEl.pause();
      else if (!this.muted) void this.currentAudioEl.play().catch(() => {});
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.44, this.ctx.currentTime, 0.06);
    }
    if (m) {
      this.clearPaQueue();
    }
  }

  clearPaQueue(): void {
    this.paAbortToken += 1;
    this.paQueue = [];
    this.paPlaying = false;
    if (this.currentAudioEl) {
      this.currentAudioEl.pause();
      this.currentAudioEl.src = '';
      this.currentAudioEl = null;
    }
    if (this.captionClearTimer !== null) {
      window.clearTimeout(this.captionClearTimer);
      this.captionClearTimer = null;
    }
    this.onCaption?.(null);
  }

  /** Fades out the train and the rain. The first screen may stop drawing, and then nothing else turns them down. */
  quiet(): void {
    this.update(0, { effortMs2: 0, regenMs2: 0, brakeBar: 0 }, 0, false);
  }

  /** `rain` is how hard it falls, 0 to 1. */
  update(speedMs: number, drive: DriveState, rain: number, atpWarning: boolean, sliding = false): void {
    if (
      !this.unlocked ||
      !this.ctx ||
      !this.vvvfGain ||
      !this.vvvfOsc1 ||
      !this.vvvfOsc2 ||
      !this.regenOsc ||
      !this.regenGain ||
      !this.regenFilter ||
      !this.brakeGain ||
      !this.rumbleGain ||
      !this.rumbleFilter ||
      !this.rainGain
    ) {
      return;
    }
    const t = this.ctx.currentTime;
    const speedKmh = speedMs * 3.6;
    const slip = this.slip.step(Math.min(0.1, Math.max(0, t - this.updatedAt)), sliding && speedMs > 0.3, drive.effortMs2 < 0);
    this.updatedAt = t;
    const motor = slipSound(motorSound(speedMs, drive), slip);
    this.vvvfOsc1.frequency.setTargetAtTime(motor.powerHz, t, 0.08);
    this.vvvfOsc2.frequency.setTargetAtTime(motor.powerHz * 2, t, 0.08);
    // Loudness follows gently, except when the wheels slip: that is meant to surge
    const ease = slip.kind ? 0.09 : 0.22;
    this.vvvfGain.gain.setTargetAtTime(motor.powerLevel, t, ease);
    this.regenOsc.frequency.setTargetAtTime(motor.regenHz, t, 0.08);
    // Kept a few notes above the hum, so that it does not turn to a buzz as the train slows
    this.regenFilter.frequency.setTargetAtTime(motor.regenHz * 3, t, 0.08);
    this.regenGain.gain.setTargetAtTime(motor.regenLevel, t, ease);
    this.brakeGain.gain.setTargetAtTime(motor.padLevel, t, slip.kind ? 0.1 : 0.25);

    const rumbleVol = Math.min(0.24, (speedKmh / 80) * 0.22);
    this.rumbleGain.gain.setTargetAtTime(rumbleVol, t, 0.2);
    this.rumbleFilter.frequency.setTargetAtTime(110 + speedKmh * 3.6, t, 0.12);

    this.rainGain.gain.setTargetAtTime(rain * 0.2, t, 0.35);
    this.scrapeGain?.gain.setTargetAtTime(motor.scrapeLevel, t, 0.06);
    this.airGain?.gain.setTargetAtTime(motor.airLevel, t, 0.03);

    if (atpWarning && !this.muted && t - this.lastAtpBeepTime > 0.7) {
      this.lastAtpBeepTime = t;
      this.playTone(920, 0.08, 0.08, 'sine');
    }
  }

  private playTone(
    freq: number,
    duration: number,
    vol: number,
    type: OscillatorType = 'sine',
    delay = 0
  ): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  /** Soft, clean acoustic transit bell chime (no unnatural fake drums!). */
  private playCleanBell(variant: 'pa' | 'door_open' | 'door_close'): Promise<void> {
    if (this.muted || !this.ctx) return Promise.resolve();
    if (variant === 'pa') {
      this.playTone(523.25, 0.45, 0.14, 'sine', 0.0); // C5
      this.playTone(659.25, 0.48, 0.13, 'sine', 0.18); // E5
      this.playTone(783.99, 0.65, 0.15, 'sine', 0.36); // G5
      return new Promise((r) => window.setTimeout(r, 950));
    } else if (variant === 'door_open') {
      this.playTone(659.25, 0.38, 0.13, 'sine', 0.0); // E5
      this.playTone(880.0, 0.52, 0.14, 'sine', 0.16); // A5
      return new Promise((r) => window.setTimeout(r, 680));
    } else {
      for (let i = 0; i < 3; i++) {
        this.playTone(783.99, 0.16, 0.11, 'sine', i * 0.24);
      }
      return new Promise((r) => window.setTimeout(r, 780));
    }
  }

  private async playAudioFile(key: string, token: number): Promise<boolean> {
    if (this.missingCustomKeys.has(key) || this.muted || token !== this.paAbortToken) return false;
    const url = `/audio/${key}.mp3`;
    try {
      const resp = await fetch(url, { method: 'HEAD' });
      if (!resp.ok || !resp.headers.get('content-type')?.includes('audio')) {
        this.missingCustomKeys.add(key);
        return false;
      }
      if (token !== this.paAbortToken || this.muted) return false;
      return await new Promise<boolean>((resolve) => {
        const audio = new Audio(url);
        audio.volume = this.paVolume;
        this.currentAudioEl = audio;
        audio.onended = () => {
          if (this.currentAudioEl === audio) this.currentAudioEl = null;
          resolve(true);
        };
        audio.onerror = () => {
          if (this.currentAudioEl === audio) this.currentAudioEl = null;
          this.missingCustomKeys.add(key);
          resolve(false);
        };
        void audio.play().catch(() => {
          if (this.currentAudioEl === audio) this.currentAudioEl = null;
          resolve(false);
        });
      });
    } catch {
      this.missingCustomKeys.add(key);
      return false;
    }
  }

  private loadHorn(ctx: AudioContext): Promise<{ buffer: AudioBuffer; horn: StitchedHorn } | null> {
    this.hornAudioBuf ??= fetch('/audio/metro-horn.mp3')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => ctx.decodeAudioData(buf))
      .then((rec) => {
        const horn = stitchHorn(rec.getChannelData(0), rec.sampleRate);
        const buffer = ctx.createBuffer(1, horn.data.length, rec.sampleRate);
        buffer.getChannelData(0).set(horn.data);
        this.hornReady = { buffer, horn };
        return this.hornReady;
      })
      .catch((error: unknown) => {
        console.error('Unable to load metro horn audio', error);
        this.hornAudioBuf = null;
        return null;
      });
    return this.hornAudioBuf;
  }

  /** Sounds the horn until `hornUp`: the recorded attack, then its steady note for as long as it is held. */
  hornDown(): void {
    this.unlock();
    if (!this.ctx || !this.hornBus || this.muted || this.hornHeld) return;
    this.hornHeld = true;
    if (this.hornReady) this.blowHorn(this.hornReady);
    else {
      void this.loadHorn(this.ctx).then((ready) => {
        if (ready && this.hornHeld && !this.muted) this.blowHorn(ready);
      });
    }
  }

  private blowHorn({ buffer, horn }: { buffer: AudioBuffer; horn: StitchedHorn }): void {
    if (!this.ctx || !this.hornBus) return;
    this.cutHorn(true);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = horn.loopStart;
    source.loopEnd = horn.loopEnd;
    const gain = this.ctx.createGain();
    gain.gain.value = HORN_LEVEL;
    source.connect(gain).connect(this.hornBus);
    source.onended = () => gain.disconnect();
    source.start();
    this.hornBlast = { startedAt: this.ctx.currentTime, source, gain };
  }

  /** Lets go of the horn. A quick tap still gives a proper short toot, and the note dies away with its echo. */
  hornUp(): void {
    this.hornHeld = false;
    const blast = this.hornBlast;
    if (!this.ctx || !blast) return;
    this.hornBlast = null;
    const at = Math.max(this.ctx.currentTime, blast.startedAt + HORN_MIN_SEC);
    blast.gain.gain.setTargetAtTime(0, at, HORN_FADE_SEC);
    blast.source.stop(at + HORN_FADE_SEC * 8);
  }

  /** Stops the horn with no echo after it: the game was paused, or it is blown again. */
  private cutHorn(keepHeld = false): void {
    if (!keepHeld) this.hornHeld = false;
    const blast = this.hornBlast;
    if (!this.ctx || !blast) return;
    this.hornBlast = null;
    blast.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.008);
    blast.source.stop(this.ctx.currentTime + 0.05);
  }

  /**
   * The platform guard's whistle: a short double as the train runs in, one long blast to send it off.
   * An answer to the horn is two long ones, from someone who wants to be found.
   * `pan` is -1 for a platform on the left, 1 for the right; `distanceM` is how far off the guard is.
   */
  playGuardWhistle(kind: 'arrival' | 'departure' | 'answer', distanceM = 25, pan = -0.6): void {
    if (!this.ctx || !this.whistleBus || this.muted) return;
    const t = this.ctx.currentTime + 0.03;
    this.whistleBus.pan.setValueAtTime(pan, t);
    const level = 0.34 / (1 + Math.max(0, distanceM - 10) / 40);
    if (kind === 'arrival') {
      blowWhistle(this.ctx, this.whistleBus, t, 0.24, level * 0.9);
      blowWhistle(this.ctx, this.whistleBus, t + 0.36, 0.55, level);
    } else if (kind === 'answer') {
      blowWhistle(this.ctx, this.whistleBus, t, 0.7, level);
      blowWhistle(this.ctx, this.whistleBus, t + 0.95, 1.1, level);
    } else {
      blowWhistle(this.ctx, this.whistleBus, t, 1.35, level);
    }
  }

  playArrivalChime(): void {
    void this.playCleanBell('pa');
  }

  playDoorBeep(_opening: boolean): void {
    this.playDoorSound();
  }

  /** Plays the door opening/closing audio clip independently of the PA announcement queue. */
  playDoorSound(): void {
    if (this.muted) return;
    if (!this.ctx || !this.masterGain) {
      const audio = new Audio('/audio/doors-opening.mp3');
      audio.volume = 0.88;
      void audio.play().catch(() => {});
      return;
    }
    const ctx = this.ctx;
    const out = this.masterGain;
    if (!this.doorAudioBuf) {
      this.doorAudioBuf = fetch('/audio/doors-opening.mp3')
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((buf) => ctx.decodeAudioData(buf))
        .catch(() => null);
    }
    void this.doorAudioBuf.then((buf) => {
      if (!buf || this.muted) return;
      try {
        this.doorSrc?.stop();
      } catch {
        // ignore if already ended
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(out);
      src.onended = () => {
        if (this.doorSrc === src) this.doorSrc = null;
      };
      this.doorSrc = src;
      src.start();
    });
  }

  playNotchClick(): void {
    if (!this.ctx || this.muted) return;
    this.playTone(320, 0.035, 0.045, 'triangle', 0);
  }

  /** The key turns, and the desk checks itself with two soft notes. */
  playTrainOn(): void {
    this.playNotchClick();
    if (!this.ctx || this.muted) return;
    this.playTone(660, 0.14, 0.05, 'sine', 0.35);
    this.playTone(990, 0.2, 0.05, 'sine', 0.55);
  }

  /** The buzzer of the intercom in the cab, twice. */
  playIntercomBuzz(): void {
    if (!this.ctx || this.muted) return;
    for (const at of [0, 0.34]) {
      this.playTone(880, 0.22, 0.07, 'square', at);
      this.playTone(662, 0.22, 0.05, 'square', at);
    }
  }

  /**
   * Queues an announcement into the strict single-channel FIFO PA pipeline.
   * ZERO overlaps ever: `doors_closing` finishes completely before `next` starts!
   */
  triggerAnnouncement(
    kind: AnnouncementKind,
    station?: StationData,
    side: 'left' | 'right' = 'left',
    options: boolean | AnnouncementOptions = false
  ): void {
    const opts: AnnouncementOptions =
      typeof options === 'boolean' ? { precedeWithDoorChime: options } : options;
    if (this.langMode === 'off') {
      opts.onComplete?.();
      return;
    }
    const payload = buildAnnouncement(kind, station, side);

    // Prevent stale queued announcements from piling up:
    // - Urgent door actions replace stale earlier prompts waiting in line
    if (kind === 'doors_open' || kind === 'arriving') {
      this.paQueue = this.paQueue.filter((q) => q.kind !== 'next');
    } else if (kind === 'doors_closing') {
      this.paQueue = this.paQueue.filter((q) => q.kind !== 'next' && q.kind !== 'arriving' && q.kind !== 'doors_open');
    }
    // Avoid duplicating identical announcement already at tail of queue
    const last = this.paQueue[this.paQueue.length - 1];
    if (last && last.payload.customAudioKey === payload.customAudioKey) {
      if (opts.onComplete) {
        const prev = last.onComplete;
        last.onComplete = () => {
          prev?.();
          opts.onComplete?.();
        };
      }
      return;
    }

    this.paQueue.push({
      kind,
      payload,
      precedeWithDoorChime: Boolean(opts.precedeWithDoorChime),
      onComplete: opts.onComplete,
    });
    if (!this.paPlaying) {
      void this.drainPaQueue();
    }
  }

  private async drainPaQueue(): Promise<void> {
    if (this.paPlaying) return;
    this.paPlaying = true;
    const token = this.paAbortToken;

    while (this.paQueue.length > 0 && token === this.paAbortToken) {
      const item = this.paQueue.shift()!;
      const { kind, payload, precedeWithDoorChime, onComplete } = item;

      // Update live trilingual caption strictly when THIS clip actually begins speaking!
      this.onCaption?.(payload);
      if (this.captionClearTimer !== null) {
        window.clearTimeout(this.captionClearTimer);
        this.captionClearTimer = null;
      }

      if (!this.muted) {
        // 1. Optional door chime played strictly BEFORE door voice clip (tight 80ms lead-in!)
        if (precedeWithDoorChime && (kind === 'doors_open' || kind === 'doors_closing')) {
          const chimeKey = kind === 'doors_open' ? 'chime_open' : 'chime_close';
          const ok = await this.playAudioFile(chimeKey, token);
          if (!ok) await this.playCleanBell(kind === 'doors_open' ? 'door_open' : 'door_close');
          if (token !== this.paAbortToken) break;
          await new Promise((r) => window.setTimeout(r, 80));
        }

        // 2. The spoken clips
        let played = false;
        for (const key of announcementClips(payload, this.langMode)) {
          if (token !== this.paAbortToken || this.muted) break;
          played = (await this.playAudioFile(key, token)) || played;
        }
        if (token !== this.paAbortToken) break;

        // 3. A clip that will not load leaves the chime and the caption, never a browser voice
        if (!played && !this.muted) {
          if (kind === 'next' || kind === 'arriving') await this.playCleanBell('pa');
          if (token !== this.paAbortToken) break;
          await new Promise((r) => window.setTimeout(r, 1500));
        }
      } else if (!onComplete) {
        // Still pace captions cleanly when muted
        await new Promise((r) => window.setTimeout(r, 3200));
      }

      if (token !== this.paAbortToken) break;
      onComplete?.();

      // Natural 550ms breathing pause between consecutive announcements
      if (this.paQueue.length > 0 && token === this.paAbortToken) {
        await new Promise((r) => window.setTimeout(r, 550));
      }
    }

    if (token === this.paAbortToken) {
      this.paPlaying = false;
      this.captionClearTimer = window.setTimeout(() => {
        if (!this.paPlaying) this.onCaption?.(null);
      }, 1600);
    }
  }

  announceStation(station: StationData, isArriving: boolean): void {
    this.triggerAnnouncement(isArriving ? 'arriving' : 'next', station, 'left');
  }

  dispose(): void {
    this.clearPaQueue();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

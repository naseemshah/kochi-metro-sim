// SPDX-License-Identifier: GPL-3.0-or-later
import type { StationData } from '../types';
import {
  buildAnnouncement,
  type AnnouncementKind,
  type AnnouncementLangMode,
  type AnnouncementPayload,
} from './announcements';

export type CaptionListener = (payload: AnnouncementPayload | null) => void;

interface QueuedAnnouncement {
  kind: AnnouncementKind;
  payload: AnnouncementPayload;
  precedeWithDoorChime: boolean;
}

/**
 * Procedural Web Audio synthesizer + STRICT FIFO Trilingual Kochi Metro PA System.
 * - Guarantees ZERO overlapping announcements: every cue waits for the active clip to finish + 0.55s pause.
 * - Plays pre-made neural ML/EN/HI MP3 files from `/audio/` when in trilingual mode.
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
  private rumbleGain: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private lastAtpBeepTime = 0;
  private hornBuffer: AudioBuffer | null = null;
  private hornLoading = false;

  // Strict single-channel FIFO PA queue
  private paQueue: QueuedAnnouncement[] = [];
  private paPlaying = false;
  private paAbortToken = 0;
  private currentAudioEl: HTMLAudioElement | null = null;
  private availableVoices: SpeechSynthesisVoice[] = [];
  private missingCustomKeys = new Set<string>();
  private captionClearTimer: number | null = null;

  langMode: AnnouncementLangMode = 'trilingual';
  onCaption: CaptionListener | null = null;

  get isMuted(): boolean {
    return this.muted;
  }

  get announcementsEnabled(): boolean {
    return this.langMode !== 'off';
  }

  set announcementsEnabled(v: boolean) {
    this.langMode = v ? 'trilingual' : 'off';
  }

  unlock(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.refreshVoices();
      window.speechSynthesis.onvoiceschanged = () => this.refreshVoices();
    }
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

      // Stepped Alstom VVVF inverter traction whine
      this.vvvfGain = this.ctx.createGain();
      this.vvvfGain.gain.value = 0;
      const vvvfFilter = this.ctx.createBiquadFilter();
      vvvfFilter.type = 'bandpass';
      vvvfFilter.frequency.value = 720;
      vvvfFilter.Q.value = 1.6;
      this.vvvfOsc1 = this.ctx.createOscillator();
      this.vvvfOsc1.type = 'triangle';
      this.vvvfOsc1.frequency.value = 180;
      this.vvvfOsc2 = this.ctx.createOscillator();
      this.vvvfOsc2.type = 'sine';
      this.vvvfOsc2.frequency.value = 360;
      this.vvvfOsc1.connect(vvvfFilter);
      this.vvvfOsc2.connect(vvvfFilter);
      vvvfFilter.connect(this.vvvfGain);
      this.vvvfGain.connect(this.masterGain);
      this.vvvfOsc1.start();
      this.vvvfOsc2.start();

      // Shared pink/brown noise buffer for rail rumble & monsoon rain
      const bufSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.96 * b0 + white * 0.08;
        data[i] = Math.max(-1, Math.min(1, b0 * 2.4));
      }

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

      this.unlocked = true;
      void this.loadHornBuffer();
    } catch {
      // Web Audio unavailable — fail silently
    }
  }

  private refreshVoices(): void {
    try {
      this.availableVoices = window.speechSynthesis.getVoices() || [];
    } catch {
      this.availableVoices = [];
    }
  }

  private pickVoice(lang: 'ml-IN' | 'en-IN' | 'hi-IN'): SpeechSynthesisVoice | null {
    if (this.availableVoices.length === 0) this.refreshVoices();
    const prefix = lang.slice(0, 2).toLowerCase();
    const exact = this.availableVoices.filter((v) => v.lang.toLowerCase() === lang.toLowerCase());
    if (exact.length > 0) {
      const preferred = exact.find((v) => /neerja|heera|kalpana|midhun|sobha|swara|google|natural|female/i.test(v.name));
      return preferred ?? exact[0];
    }
    const partial = this.availableVoices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    if (partial.length > 0) return partial[0];
    return null;
  }

  setPaused(paused: boolean): void {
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
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (this.captionClearTimer !== null) {
      window.clearTimeout(this.captionClearTimer);
      this.captionClearTimer = null;
    }
    this.onCaption?.(null);
  }

  update(speedMs: number, accelMs2: number, monsoon: boolean, atpWarning: boolean): void {
    if (
      !this.unlocked ||
      !this.ctx ||
      !this.vvvfGain ||
      !this.vvvfOsc1 ||
      !this.vvvfOsc2 ||
      !this.rumbleGain ||
      !this.rumbleFilter ||
      !this.rainGain
    ) {
      return;
    }
    const t = this.ctx.currentTime;
    const speedKmh = speedMs * 3.6;
    const load = Math.min(1, Math.abs(accelMs2) / 1.0);

    const vvvfVol =
      speedMs > 0.25 && speedKmh < 78
        ? Math.min(0.1, (0.02 + load * 0.08) * Math.min(1, speedMs / 2.2))
        : 0;
    const baseFreq = speedKmh < 24 ? 190 + speedKmh * 18 : 420 + (speedKmh - 24) * 9.5;
    this.vvvfOsc1.frequency.setTargetAtTime(baseFreq, t, 0.08);
    this.vvvfOsc2.frequency.setTargetAtTime(baseFreq * 1.995, t, 0.08);
    this.vvvfGain.gain.setTargetAtTime(vvvfVol, t, 0.09);

    const rumbleVol = Math.min(0.24, (speedKmh / 80) * 0.22);
    this.rumbleGain.gain.setTargetAtTime(speedMs > 0.2 ? rumbleVol : 0, t, 0.12);
    this.rumbleFilter.frequency.setTargetAtTime(110 + speedKmh * 3.6, t, 0.12);

    this.rainGain.gain.setTargetAtTime(monsoon ? 0.2 : 0, t, 0.35);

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
        audio.volume = 0.88;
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

  private async loadHornBuffer(): Promise<void> {
    if (this.hornLoading || this.hornBuffer || !this.ctx) return;
    this.hornLoading = true;
    try {
      const resp = await fetch('/audio/horn.mp3');
      if (!resp.ok) return;
      const arr = await resp.arrayBuffer();
      if (this.ctx) {
        this.hornBuffer = await this.ctx.decodeAudioData(arr);
      }
    } catch {
      // keep synthesized fallback
    } finally {
      this.hornLoading = false;
    }
  }

  playHorn(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.hornBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.hornBuffer;
      const g = this.ctx.createGain();
      g.gain.value = 0.72;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
      return;
    }
    void this.loadHornBuffer();
    this.playTone(349.23, 0.55, 0.22, 'sawtooth', 0);
    this.playTone(440.0, 0.55, 0.15, 'sawtooth', 0);
    this.playTone(349.23, 0.45, 0.17, 'triangle', 0.02);
  }

  playArrivalChime(): void {
    void this.playCleanBell('pa');
  }

  playDoorBeep(opening: boolean): void {
    if (this.muted) return;
    const key = opening ? 'chime_open' : 'chime_close';
    const token = this.paAbortToken;
    void this.playAudioFile(key, token).then((ok) => {
      if (!ok) void this.playCleanBell(opening ? 'door_open' : 'door_close');
    });
  }

  playNotchClick(): void {
    if (!this.ctx || this.muted) return;
    this.playTone(320, 0.035, 0.045, 'triangle', 0);
  }

  /**
   * Queues an announcement into the strict single-channel FIFO PA pipeline.
   * ZERO overlaps ever: `doors_closing` finishes completely before `next` starts!
   */
  triggerAnnouncement(
    kind: AnnouncementKind,
    station?: StationData,
    side: 'left' | 'right' = 'right',
    precedeWithDoorChime = false
  ): void {
    if (this.langMode === 'off') return;
    const payload = buildAnnouncement(kind, station, side);

    // Prevent stale queued announcements from piling up:
    // - Urgent door actions replace stale `next` or `welcome` waiting in line
    if (kind === 'doors_open' || kind === 'arriving') {
      this.paQueue = this.paQueue.filter((q) => q.kind !== 'next' && q.kind !== 'welcome');
    }
    // Avoid duplicating identical announcement already at tail of queue
    const last = this.paQueue[this.paQueue.length - 1];
    if (last && last.payload.customAudioKey === payload.customAudioKey) {
      return;
    }

    this.paQueue.push({ kind, payload, precedeWithDoorChime });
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
      const { kind, payload, precedeWithDoorChime } = item;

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

        // 2. Play pre-made neural trilingual MP3 file when available
        let playedFile = false;
        if (this.langMode === 'trilingual') {
          playedFile = await this.playAudioFile(payload.customAudioKey, token);
          if (token !== this.paAbortToken) break;
        }

        // 3. Fallback to browser Web Speech (for English-only mode or missing MP3)
        if (!playedFile && typeof window !== 'undefined' && 'speechSynthesis' in window) {
          if (kind === 'next' || kind === 'arriving' || kind === 'welcome') {
            await this.playCleanBell('pa');
            if (token !== this.paAbortToken) break;
          }
          const segments =
            this.langMode === 'english'
              ? payload.segments.filter((s) => s.lang === 'en-IN')
              : payload.segments;
          for (const seg of segments) {
            if (token !== this.paAbortToken || this.muted) break;
            const voice = this.pickVoice(seg.lang);
            if (seg.lang !== 'en-IN' && !voice) continue;
            await new Promise<void>((resolve) => {
              try {
                const utt = new SpeechSynthesisUtterance(seg.text);
                utt.lang = seg.lang;
                if (voice) utt.voice = voice;
                utt.rate = seg.lang === 'en-IN' ? 0.94 : 0.92;
                utt.volume = 0.85;
                utt.onend = () => resolve();
                utt.onerror = () => resolve();
                window.speechSynthesis.speak(utt);
                window.setTimeout(resolve, 10000);
              } catch {
                resolve();
              }
            });
          }
        }
      } else {
        // Still pace captions cleanly when muted
        await new Promise((r) => window.setTimeout(r, 3200));
      }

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
    this.triggerAnnouncement(isArriving ? 'arriving' : 'next', station, 'right');
  }

  dispose(): void {
    this.clearPaQueue();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

// SPDX-License-Identifier: GPL-3.0-or-later
//
// The voices on the driver's intercom. One speaks at a time; the recordings come from scripts/build-intercom.py.

export interface IntercomHost {
  /** Null until the player has pressed something. */
  mixer: () => { ctx: AudioContext; out: AudioNode } | null;
  muted: () => boolean;
  /** Called when somebody starts to speak, and when they have finished. */
  speaking: (on: boolean) => void;
}

const LEVEL = 1.9;

export class IntercomVoice {
  private readonly clips = new Map<string, Promise<AudioBuffer | null>>();
  private wanted: string | null = null;
  private source: AudioBufferSourceNode | null = null;

  constructor(private readonly host: IntercomHost) {}

  /** Fetches the recordings ahead, so that a caller is heard the moment the driver picks up. */
  load(ids: readonly string[]): void {
    const mix = this.host.mixer();
    if (mix) for (const id of ids) void this.clip(mix.ctx, id);
  }

  /** `id` is who should be heard now. Null lets the last one finish; `ringing` cuts them off. */
  update(id: string | null, ringing: boolean): void {
    if (this.host.muted() || ringing) this.stop();
    if (id === this.wanted) return;
    this.wanted = id;
    if (!id || this.host.muted()) return;
    this.stop();
    void this.play(id);
  }

  stop(): void {
    const s = this.source;
    if (!s) return;
    this.source = null;
    s.onended = null;
    s.stop();
    s.disconnect();
    this.host.speaking(false);
  }

  /** The run is over: silence, and nothing kept of who was on the line. */
  end(): void {
    this.stop();
    this.wanted = null;
  }

  private async play(id: string): Promise<void> {
    const mix = this.host.mixer();
    const buffer = mix && (await this.clip(mix.ctx, id));
    // Somebody else may be on the line by the time it has loaded
    if (!buffer || this.wanted !== id || this.host.muted()) return;
    this.stop();
    const source = mix.ctx.createBufferSource();
    const gain = mix.ctx.createGain();
    gain.gain.value = LEVEL;
    source.buffer = buffer;
    source.connect(gain).connect(mix.out);
    source.onended = () => {
      if (this.source !== source) return;
      this.source = null;
      this.host.speaking(false);
    };
    this.source = source;
    this.host.speaking(true);
    source.start();
  }

  private clip(ctx: AudioContext, id: string): Promise<AudioBuffer | null> {
    let clip = this.clips.get(id);
    if (!clip) {
      clip = fetch(`/audio/intercom/${id}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .catch((error: unknown) => {
          // The words are on the screen as well, so the run goes on; the next call tries again
          console.error(`Unable to load the intercom voice ${id}`, error);
          this.clips.delete(id);
          return null;
        });
      this.clips.set(id, clip);
    }
    return clip;
  }
}

// SPDX-License-Identifier: GPL-3.0-or-later
//
// Decides how much of the full resolution the game can afford. The number of pixels is the largest part
// of what a frame costs, so when frames stay slow the picture gets fewer of them, step by step.

/** Share of the chosen quality's resolution, along each side. */
export const SHARES = [1, 0.85, 0.7, 0.6] as const;
/** Frames are judged over this long at a time. */
const WINDOW_MS = 2000;
const WINDOW_FRAMES = 12;
/** A longer frame is a stall: loading, or a tab that was out of sight. */
const STALL_MS = 400;
/** After this many good windows a higher resolution gets another try. */
const TRY_AFTER = 15;
const REFRESH_MS = 1000 / 60;

/** The time a frame should take, as a screen of 60 Hz can show it. */
export function targetMs(fpsCap: number): number {
  return fpsCap > 0 ? Math.max(1, Math.ceil(60 / fpsCap - 0.05)) * REFRESH_MS : REFRESH_MS;
}

/**
 * Is the page in front of the player? Browsers hold back the frames of a covered window, which looks like
 * a slow computer, and some still call it visible. It has lost the focus by then.
 */
export function inFront(page: Pick<Document, 'hidden' | 'hasFocus'>): boolean {
  return !page.hidden && page.hasFocus();
}

export class SteadyFrames {
  private step = 0;
  /** The step to go back up to; the ones above it were too slow. */
  private best = 0;
  /** Gone up a step, and not yet sure that it holds. */
  private trying = false;
  private gaveUp = false;
  private frames: number[] = [];
  private total = 0;
  private settling = false;
  private good = 0;
  /** How long frames took at the full resolution, until a lower one has helped. */
  private slowMs = 0;

  get share(): number {
    return SHARES[this.step];
  }

  /** Starts again at the full resolution, after another quality was chosen. */
  reset(): void {
    this.step = this.best = this.good = this.slowMs = 0;
    this.gaveUp = this.trying = this.settling = false;
    this.rest();
  }

  /** Forgets the last frames. Call while the game does not run as usual. */
  rest(): void {
    this.frames = [];
    this.total = 0;
  }

  /** Takes the length of a frame. True when `share` has changed. */
  note(frameMs: number, fpsCap: number): boolean {
    if (this.gaveUp) return false;
    if (frameMs > STALL_MS) {
      this.rest();
      return false;
    }
    this.frames.push(frameMs);
    this.total += frameMs;
    if (this.total < WINDOW_MS || this.frames.length < WINDOW_FRAMES) return false;
    // Without the longest few, which are work on the scenery and not pixels
    const kept = this.frames.sort((a, b) => a - b).slice(0, Math.ceil(this.frames.length * 0.9));
    const mean = kept.reduce((a, b) => a + b, 0) / kept.length;
    this.rest();
    if (this.settling) {
      // The first window after a change still holds the frames that made the new buffers
      this.settling = false;
      return false;
    }
    return this.judge(mean, targetMs(fpsCap));
  }

  private judge(mean: number, target: number): boolean {
    const last = SHARES.length - 1;
    if (mean > target * 1.3) {
      this.good = 0;
      if (this.trying) {
        this.trying = false;
        this.best = this.step + 1;
      }
      if (this.step === 0) this.slowMs = mean;
      if (this.step < last) return this.go(this.step + 1);
      const inVain = this.slowMs > 0 && mean > this.slowMs * 0.85;
      this.slowMs = 0;
      if (!inVain) return false;
      // Fewer pixels did not help, so something else is slow: give the picture back
      this.gaveUp = true;
      return this.go(0);
    }
    // It helped, so a slow stretch later on is no reason to give up
    this.slowMs = 0;
    if (mean > target * 1.12) {
      this.good = 0;
      return false;
    }
    if (++this.good < TRY_AFTER) return false;
    this.trying = false;
    if (this.step <= this.best) return false;
    this.trying = true;
    return this.go(this.step - 1);
  }

  private go(step: number): boolean {
    if (step === this.step) return false;
    this.step = step;
    this.good = 0;
    this.settling = true;
    return true;
  }
}

// SPDX-License-Identifier: GPL-3.0-or-later
//
// Medals and best results, kept in the browser. They are separate from the best scores of ordinary trips.
import { MEDALS, type ChallengeId, type ChallengeResult, type Medal } from './types';

const KEY = 'kochi_metro_challenges_v1';

export interface ChallengeRecord {
  medal: Medal | null;
  /** The best run's main figure and score. */
  best: { figure: string; caption: string; score: number } | null;
  storySeen: boolean;
  /** Ridden at least once, for a run with nothing to win. */
  seen: boolean;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export const medalRank = (m: Medal | null): number => (m ? MEDALS.indexOf(m) + 1 : 0);

export class ChallengeStore {
  private records: Partial<Record<ChallengeId, ChallengeRecord>> = {};

  constructor(private readonly storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage) {
    try {
      const saved: unknown = JSON.parse(this.storage?.getItem(KEY) || '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) this.records = saved as typeof this.records;
    } catch {
      this.records = {};
    }
  }

  get(id: ChallengeId): ChallengeRecord {
    const r = this.records[id];
    const medal = r?.medal && MEDALS.includes(r.medal) ? r.medal : null;
    return { medal, best: r?.best ?? null, storySeen: !!r?.storySeen, seen: !!r?.seen };
  }

  /** Medals won, counting silver as two and gold as three: each one includes those below it. */
  medalCount(): number {
    return (Object.keys(this.records) as ChallengeId[]).reduce((n, id) => n + medalRank(this.get(id).medal), 0);
  }

  sawStory(id: ChallengeId): void {
    this.put(id, { ...this.get(id), storySeen: true });
  }

  sawRide(id: ChallengeId): void {
    this.put(id, { ...this.get(id), seen: true });
  }

  /** Keeps the better medal and the better run. Says whether anything improved. */
  finish(id: ChallengeId, r: ChallengeResult): { newMedal: boolean; newBest: boolean } {
    const old = this.get(id);
    const newMedal = medalRank(r.medal) > medalRank(old.medal);
    const newBest = !old.best || r.score > old.best.score;
    this.put(id, {
      storySeen: old.storySeen,
      seen: old.seen,
      medal: newMedal ? r.medal : old.medal,
      best: newBest ? { figure: r.figure, caption: r.caption, score: r.score } : old.best,
    });
    return { newMedal, newBest };
  }

  private put(id: ChallengeId, r: ChallengeRecord): void {
    this.records[id] = r;
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.records));
    } catch {
      // Private windows may refuse; the medals then last until the page closes
    }
  }
}

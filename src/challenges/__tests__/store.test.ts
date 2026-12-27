// SPDX-License-Identifier: GPL-3.0-or-later
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHALLENGES, MEDAL_TOTAL, SOURCES, challenge, nextChallenge } from '../registry';
import { ChallengeStore } from '../store';
import type { ChallengeResult, Medal } from '../types';
import { trips } from './driver';

function memory(text: string | null = null) {
  let kept = text;
  return { getItem: () => kept, setItem: (_: string, v: string) => void (kept = v) };
}
const result = (medal: Medal | null, score: number): ChallengeResult => ({ medal, score, figure: String(score), caption: '', details: [], tip: '' });

describe('saved medals', () => {
  it('keeps the better medal and the better run, and survives a reload', () => {
    const disk = memory();
    const store = new ChallengeStore(disk);
    expect(store.finish('boat', result('silver', 60))).toEqual({ newMedal: true, newBest: true });
    expect(store.finish('boat', result('bronze', 70))).toEqual({ newMedal: false, newBest: true });
    store.sawStory('boat');
    const again = new ChallengeStore(disk);
    expect(again.get('boat')).toMatchObject({ medal: 'silver', storySeen: true, best: { score: 70 } });
    expect(again.medalCount()).toBe(2);
    again.finish('tea', result('gold', 9));
    expect(again.medalCount()).toBe(5);
  });

  it('starts empty when the saved text is damaged or storage is refused', () => {
    for (const bad of ['{', '[]', 'null', '7', '{"boat":{"medal":"platinum"}}']) expect(new ChallengeStore(memory(bad)).medalCount()).toBe(0);
    const refusing = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
    const store = new ChallengeStore(refusing);
    store.finish('boat', result('bronze', 1));
    expect(store.medalCount()).toBe(1);
  });
});

describe('the list of challenges', () => {
  it('has eleven, with 27 medals', () => {
    expect(CHALLENGES.map((c) => c.group)).toEqual([...Array(3).fill('easy'), ...Array(4).fill('medium'), ...Array(4).fill('hard')]);
    expect(MEDAL_TOTAL).toBe(27);
    expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(11);
  });

  it('names real stations and sources, and runs that a train can make', () => {
    const codes = new Set(trips.standard('full').stations.map((s) => s.code));
    for (const c of CHALLENGES) {
      expect(c.hard).toHaveLength(3);
      for (const code of c.stretch) expect(codes.has(code), `${c.id} ${code}`).toBe(true);
      for (const n of c.sources ?? []) expect(SOURCES.some((s) => s.n === n)).toBe(true);
      if (!c.play) continue;
      const { setup, story, briefing } = c.play;
      if (setup) expect(trips.between(setup.from, setup.to)?.north, c.id).toBe(setup.north);
      else expect(c.play.parts, c.id).toBeTruthy();
      expect(story.length).toBeLessThanOrEqual(4);
      expect(briefing.rules.length).toBeLessThanOrEqual(3);
    }
  });

  it('leads on only to challenges that can be played', () => {
    for (const c of CHALLENGES) {
      const next = nextChallenge(c.id);
      if (next) expect(challenge(next.id).play).toBeTruthy();
    }
  });

  it('gives every challenge a card image in public/challenges', () => {
    for (const c of CHALLENGES) {
      const file = resolve(process.cwd(), 'public', 'challenges', `${c.id}.webp`);
      expect(existsSync(file), file).toBe(true);
      expect(statSync(file).size, file).toBeGreaterThan(1024);
    }
  });
});

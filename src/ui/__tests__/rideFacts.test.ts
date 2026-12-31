import { describe, expect, it } from 'vitest';
import { FactDeck, RIDE_FACTS, factText } from '../rideFacts';

const memory = (start: Record<string, string> = {}) => {
  const m = { ...start };
  return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => void (m[k] = v) };
};
const ids = (deck: FactDeck, n: number): string[] => Array.from({ length: n }, () => deck.next().id);

describe('facts on the loader', () => {
  it('have their own names, and headlines short enough for two lines', () => {
    expect(new Set(RIDE_FACTS.map((f) => f.id)).size).toBe(RIDE_FACTS.length);
    for (const f of RIDE_FACTS) expect(f.head.length).toBeLessThanOrEqual(38);
  });

  it('are all seen before one comes back, and never twice in a row', () => {
    const deck = new FactDeck(memory());
    const n = RIDE_FACTS.length;
    const all = ids(deck, n * 3);
    for (let i = 0; i < 3; i++) expect(new Set(all.slice(i * n, (i + 1) * n)).size).toBe(n);
    for (let i = 1; i < all.length; i++) expect(all[i]).not.toBe(all[i - 1]);
  });

  it('go on where they were on the next visit', () => {
    const storage = memory();
    const n = RIDE_FACTS.length;
    const first = ids(new FactDeck(storage), 4);
    expect(new Set([...first, ...ids(new FactDeck(storage), n - 4)]).size).toBe(n);
  });

  it('work without storage, or with something unreadable in it', () => {
    expect(ids(new FactDeck(null), 2)).toHaveLength(2);
    expect(ids(new FactDeck(memory({ kochi_metro_facts_v1: '{oops' })), 2)).toHaveLength(2);
    expect(ids(new FactDeck(memory({ kochi_metro_facts_v1: '["gone", 4]' })), 2)).toHaveLength(2);
  });

  it('name the train of the ride only where that is a river', () => {
    const rivers = RIDE_FACTS.find((f) => f.id === 'rivers')!;
    expect(factText(rivers, 'Krishna')).toBe('Nila, Periyar and Kaveri are three of the 25. Today you drive Krishna.');
    expect(factText(rivers, 'Vaayu')).toBe(rivers.text);
    expect(factText(rivers)).toBe(rivers.text);
    expect(factText(RIDE_FACTS[0], 'Krishna')).toBe(RIDE_FACTS[0].text);
  });
});

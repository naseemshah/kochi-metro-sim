import { describe, expect, it } from 'vitest';
import { Coach, FIRST_DRIVE, MORE, TOUR, TOUR_STEPS, MORE_STEPS, lessonFor, lessonZone, type DriveView } from '../coach';
import { placeCard } from '../placeCard';

const view = (over: Partial<DriveView> = {}): DriveView => ({
  speedKmh: 0, limitKmh: 80, next: null, distM: 1241, leg: 1, station: 'Pathadipalam', doorsOpen: false, called: false, green: true, protecting: false, ...over,
});
const driving = (): Coach => {
  const c = new Coach();
  c.begin();
  return c;
};

describe('the first drive', () => {
  it('runs from Cochin University to Edappally', () => {
    expect(FIRST_DRIVE).toEqual({ from: 'CCUV', to: 'EDAP' });
    expect(TOUR).toHaveLength(TOUR_STEPS);
    expect(MORE).toHaveLength(MORE_STEPS);
  });

  it('holds the train during the tour, whatever happens', () => {
    const c = new Coach();
    c.update(view({ distM: 200 }));
    expect(c.phase).toBe('tour');
    expect(c.holding).toBe(true);
    expect(c.turn(-1)).toBe(true);
    expect(c.step).toBe(0);
    for (let i = 1; i < TOUR_STEPS; i++) expect(c.turn(1)).toBe(true);
    expect(c.turn(1)).toBe(false);
  });

  it('goes through the four lessons in order', () => {
    const c = driving();
    const seen: string[] = [];
    const go = (v: Partial<DriveView>): void => {
      c.update(view(v));
      if (seen[seen.length - 1] !== c.phase) seen.push(c.phase);
      expect(c.phase === 'done' || c.holding || lessonFor(c.phase, view(v)) !== null).toBe(true);
    };
    go({ doorsOpen: true, green: false });
    go({ green: false });
    go({ speedKmh: 0 });
    go({ speedKmh: 60, distM: 900, next: { distM: 310, limitKmh: 45 } });
    go({ speedKmh: 60, distM: 850, next: { distM: 260, limitKmh: 45 } });
    go({ speedKmh: 44, distM: 560, limitKmh: 45 });
    go({ speedKmh: 44, distM: 290 });
    go({ speedKmh: 20, distM: 30 });
    go({ speedKmh: 0, distM: 0.4 });
    go({ called: true, doorsOpen: true, distM: 0.4 });
    expect(seen).toEqual(['wait', 'away', 'slow', 'hold', 'stop', 'doors', 'more']);
    expect(c.holding).toBe(true);
    c.goOn();
    go({ called: true, doorsOpen: true, distM: 0.4 });
    expect(c.phase).toBe('shut');
    go({ leg: 2, green: false, distM: 1370 });
    go({ leg: 2, distM: 1300, speedKmh: 40 });
    go({ leg: 2, distM: 440, speedKmh: 70 });
    go({ leg: 2, distM: -2, speedKmh: 0 });
    go({ leg: 2, called: true, distM: -2 });
    expect(seen.slice(7)).toEqual(['shut', 'solo', 'solostop', 'solodoors', 'done']);
  });

  it('offers another try when the train goes too far, at either station', () => {
    for (const leg of [1, 2] as const) {
      const c = driving();
      c.update(view({ leg, distM: -10, speedKmh: 8 }));
      expect(c.phase).not.toBe('retry');
      c.update(view({ leg, distM: -14, speedKmh: 8 }));
      expect(c.phase).toBe('retry');
      expect(c.overM).toBe(14);
      expect(c.holding).toBe(true);
      c.retried(leg);
      expect(c.holding).toBe(false);
      c.update(view({ leg, distM: 300, speedKmh: 36 }));
      expect(c.holding).toBe(false);
      expect(lessonFor(c.phase, view({ leg, distM: 290, speedKmh: 36 }))).not.toBeNull();
    }
  });

  it('does not ask to shut doors that are still opening', () => {
    const c = driving();
    c.update(view({ distM: 0.4, speedKmh: 0 }));
    c.update(view({ distM: 0.4, speedKmh: 0, doorsOpen: true }));
    expect(c.phase).toBe('doors');
    c.update(view({ distM: 0.4, speedKmh: 0, doorsOpen: true, called: true }));
    expect(c.phase).toBe('more');
  });

  it('helps a train that stops short', () => {
    const c = driving();
    c.update(view({ distM: 60, speedKmh: 0 }));
    expect(c.phase).toBe('stop');
    expect(lessonFor('stop', view({ distM: 60, speedKmh: 0 }))?.title).toBe('A little further');
  });

  it('says when the speed is right and when it is not', () => {
    expect(lessonFor('hold', view({ speedKmh: 43 }))?.speed?.ok).toBe(true);
    expect(lessonFor('hold', view({ speedKmh: 52 }))?.speed?.ok).toBe(false);
    expect(lessonFor('slow', view({ speedKmh: 66, next: { distM: 204, limitKmh: 45 } }))?.speed).toEqual({ now: 66, to: 45, inM: 200 });
  });

  it('puts the lesson limit clear of the stop', () => {
    const z = lessonZone(9490);
    expect(z).toEqual({ from: 8900, to: 9190, kmh: 45 });
  });
});

describe('placing a card', () => {
  const card = { w: 340, h: 260 };
  it.each([[1280, 720], [1440, 900], [1024, 700], [1920, 1080]])('stays on a screen of %i by %i and off its target', (w, h) => {
    for (const box of [{ x: w / 2 - 200, y: 15, w: 420, h: 96 }, { x: w - 190, y: h - 220, w: 150, h: 200 }, { x: 130, y: h - 210, w: 92, h: 200 }, { x: 12, y: 60, w: 215, h: 196 }, { x: w - 60, y: 75, w: 48, h: 48 }]) {
      const p = placeCard(box, card, { w, h });
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + card.w).toBeLessThanOrEqual(w);
      expect(p.y + card.h).toBeLessThanOrEqual(h);
      const apart = p.x >= box.x + box.w || p.x + card.w <= box.x || p.y >= box.y + box.h || p.y + card.h <= box.y;
      expect(apart).toBe(true);
    }
  });
  it('goes to the middle with nothing to point at', () => {
    expect(placeCard(null, card, { w: 1280, h: 720 })).toEqual({ x: 470, y: 230, side: null, arrow: 0 });
  });
});

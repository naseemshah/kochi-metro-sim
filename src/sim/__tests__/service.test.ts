import { describe, expect, it } from 'vitest';
import { serviceAt } from '../service';

const stop = {};
const yard = { isYard: true };

describe('Empty trains to and from the yard', () => {
  it('carries nobody at any point on the way to the yard', () => {
    const run = [stop, stop, yard];
    for (const i of [0, 1, 2]) expect(serviceAt(run, i)).toEqual({ riders: false, boarding: false });
  });

  it('leaves the yard empty and fills at the first stop', () => {
    const run = [yard, stop, stop];
    expect(serviceAt(run, 1)).toEqual({ riders: false, boarding: true });
    expect(serviceAt(run, 2)).toEqual({ riders: true, boarding: true });
  });

  it('carries passengers on ordinary runs', () => {
    expect(serviceAt([stop, stop, stop], 1)).toEqual({ riders: true, boarding: true });
  });
});

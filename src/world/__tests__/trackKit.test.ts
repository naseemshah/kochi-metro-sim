// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TrackSpline } from '../../sim/spline';
import type { TrackData } from '../../types';
import { buildTrackKit, cabinetSpots, type TrackKitOptions } from '../trackKit';

const line = new TrackSpline(JSON.parse(readFileSync('public/data/track_blue_line.json', 'utf8')) as TrackData);
const APART = -3.7;
const FROM = 9000;
const TO = 9600;
const mat = new THREE.MeshBasicMaterial();

/** A crossing from the surveyed track to the other one, as the viaduct lays them. */
const points = {
  from: 9400,
  to: 9450,
  path: {
    sampleAt: (s: number) => {
      const p = line.sampleAt(s);
      const t = Math.min(1, Math.max(0, (s - 9400) / 50));
      const r = APART * t * t * (3 - 2 * t);
      return { ...p, x: p.x + p.rx * r, z: p.z + p.rz * r };
    },
  } as unknown as TrackKitOptions['line'],
};

const kit = (more: Partial<TrackKitOptions> = {}) =>
  buildTrackKit({
    line, from: FROM, to: TO, centre: () => APART / 2, opposite: () => APART, wallAt: () => true, leaving: () => false, bare: () => false,
    platforms: [{ from: 9200, to: 9270 }], points: [points], signals: [9396],
    materials: { slab: mat, paint: mat, railWeb: mat, railHead: mat }, ...more,
  });

/** Every corner of what is built: chainage, metres to the right of the surveyed track, and height over the rails' datum. */
function corners(group: THREE.Object3D): Array<{ s: number; right: number; up: number }> {
  const out: Array<{ s: number; right: number; up: number }> = [];
  const samples = Array.from({ length: 1301 }, (_, i) => line.sampleAt(FROM - 25 + i / 2));
  const v = new THREE.Vector3();
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      // The line bends gently, so narrow down by steps before looking closely
      let best = 0;
      let d = Infinity;
      const look = (k: number): void => {
        const q = samples[k];
        const e = q ? (q.x - v.x) ** 2 + (q.z - v.z) ** 2 : Infinity;
        if (e < d) [best, d] = [k, e];
      };
      for (let k = 0; k < samples.length; k += 40) look(k);
      for (let k = best - 40, to = best + 40; k <= to; k += 4) look(k);
      for (let k = best - 4, to = best + 4; k <= to; k++) look(k);
      const q = samples[best];
      out.push({ s: FROM - 25 + best / 2, right: (v.x - q.x) * q.rx + (v.z - q.z) * q.rz, up: v.y - q.y });
    }
  });
  return out;
}

describe('small things on the deck', () => {
  const k = kit();
  k.update(9300, true);
  const all = corners(k.group);

  it('leave room for the trains on both tracks', () => {
    expect(all.length).toBeGreaterThan(10_000);
    const hit = all.filter((c) => c.up > 0.3 && c.up < 3.9 && [0, APART].some((t) => Math.abs(c.right - t) < 1.55));
    expect(hit.slice(0, 5)).toEqual([]);
  });

  it('stay on the deck, between its walls', () => {
    // The camera poles stand on the walls themselves
    const off = all.filter((c) => c.up < 1 && Math.abs(c.right - APART / 2) > 4.3);
    expect(off.slice(0, 5)).toEqual([]);
  });

  it('are left out where a track leaves and on steel bridges', () => {
    const inside = (c: { s: number }): boolean => c.s > 9305 && c.s < 9345;
    const bare = kit({ bare: (s) => s > 9300 && s < 9350 });
    bare.update(9300, true);
    expect(corners(bare.group).filter(inside)).toEqual([]);
    const open = kit({ leaving: (side, s) => side === 1 && s > 9300 && s < 9350 });
    open.update(9300, true);
    const beside = corners(open.group).filter((c) => inside(c) && c.up > -0.3);
    expect(beside.filter((c) => c.right - APART / 2 > 3.5)).toEqual([]);
    expect(beside.some((c) => c.right - APART / 2 < -3.5)).toBe(true);
  });

  it('exist only near the train, and not at all when switched off', () => {
    const far = kit({ to: 12000 });
    far.update(9000, true);
    const near = far.group.children.length;
    expect(near).toBeGreaterThan(0);
    far.update(11500, true);
    expect(corners(far.group).length).toBeGreaterThan(0);
    expect(far.group.children.length).toBeLessThanOrEqual(near * 2);
    far.setOn(false);
    far.update(11500, true);
    expect(far.group.children).toEqual([]);
  });
});

describe('small things on the Pink Line', () => {
  const PINK = -4.2;
  const WALL = 4.45;
  const k = kit({
    centre: () => PINK / 2, opposite: () => PINK, points: [], signals: [],
    deck: { wallM: WALL, walkTop: -0.04, cablesUp: 0.2, pole: { at: 4.58, up: 0.95 }, jointS: 6, cabinets: false },
  });
  k.update(9300, true);
  const all = corners(k.group);

  it('leave room for the trains, and stay between its walls', () => {
    expect(all.length).toBeGreaterThan(10_000);
    expect(all.filter((c) => c.up > 0.3 && c.up < 3.9 && [0, PINK].some((t) => Math.abs(c.right - t) < 1.55)).slice(0, 5)).toEqual([]);
    expect(all.filter((c) => c.up < 0.9 && Math.abs(c.right - PINK / 2) > WALL + 0.06).slice(0, 5)).toEqual([]);
  });

  it('have their walkway below the cables on the wall', () => {
    const slabs = all.filter((c) => Math.abs(c.right - PINK / 2) > 3.9 && c.s > 9080 && c.s < 9190 && c.up > -0.1 && c.up < 0.9);
    expect(slabs.some((c) => c.up < 0)).toBe(true);
    // What is higher is fixed to the wall itself
    expect(slabs.filter((c) => c.up > 0.02 && WALL - Math.abs(c.right - PINK / 2) > 0.2).slice(0, 5)).toEqual([]);
  });
});

describe('small things along other layouts of the tracks', () => {
  const none = { points: [], signals: [] };

  it('can be laid for one track alone, with its wall where it stands', () => {
    const k = kit({ ...none, sides: [1], wall: (side) => (side === 1 ? 5 : 1.5), centre: () => 0, opposite: () => 0 });
    k.update(9300, true);
    const low = corners(k.group).filter((c) => c.up < 1);
    expect(low.length).toBeGreaterThan(1000);
    expect(low.filter((c) => c.right < -1.55 || c.right > 5.1).slice(0, 5)).toEqual([]);
    expect(low.some((c) => c.right > 4.5)).toBe(true);
  });

  it('have no sleeves where a track has no third rail', () => {
    const sleeves = (third: TrackKitOptions['third']): number => {
      const k = kit({ ...none, third });
      k.update(9300, true);
      return corners(k.group).filter((c) => Math.abs(c.right - 2.4) < 0.12 && c.up > 0.17 && c.up < 0.25).length;
    };
    expect(sleeves(() => 2.4)).toBeGreaterThan(sleeves(() => null));
  });

  it('have a machine beside a turnout, clear of the trains', () => {
    const count = (turnouts: TrackKitOptions['turnouts']) => {
      const k = kit({ ...none, turnouts });
      k.update(9300, true);
      return corners(k.group).filter((c) => Math.abs(c.s - 9300) < 8);
    };
    const without = count([]);
    for (const side of [1, -1] as const) {
      const near = count([{ s: 9300, side, way: -1 }]);
      expect(near.length).toBeGreaterThan(without.length);
      expect(near.filter((c) => c.up > 0.3 && c.up < 3.9 && [0, APART].some((m) => Math.abs(c.right - m) < 1.55)).slice(0, 5)).toEqual([]);
    }
  });
});

describe('cabinets beside points', () => {
  it('keep clear of signals and platforms', () => {
    expect(cabinetSpots({ from: 100, to: 150 }, [], [])).toEqual([96, 154]);
    expect(cabinetSpots({ from: 100, to: 150 }, [96], [])).toEqual([93, 154]);
    expect(cabinetSpots({ from: 100, to: 150 }, [], [{ from: 152, to: 220 }])).toEqual([96]);
  });
});

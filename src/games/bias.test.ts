import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { AtlasData } from '../data/atlas';
import { seeded } from '../lib/rand';
import { makeJoinQs, makeLineUpQs } from './relations';
import { items } from '../data/sets';

const data = JSON.parse(readFileSync(new URL('../../public/data/atlas.json', import.meta.url), 'utf8')) as AtlasData;

describe('game content', () => {
  it('spreads the answers in Joins across positions', () => {
    const pos = new Array(8).fill(0);
    let n = 0;
    for (let s = 0; s < 300; s++) {
      for (const q of makeJoinQs(data, 10, seeded('j' + s))) {
        q.correct.forEach((c) => pos[q.opts.indexOf(c)]++);
        n += q.correct.length;
        expect(q.correct.every((c) => q.opts.includes(c))).toBe(true);
      }
    }
    const used = pos.filter((p) => p > 0);
    const avg = n / used.length;
    // no position gets much more than its share
    for (const p of used.slice(0, 4)) expect(p / avg).toBeGreaterThan(0.7);
  });

  it('lists Line Them Up items in a random order, not the answer order', () => {
    let sorted = 0, total = 0;
    for (let s = 0; s < 200; s++)
      for (const q of makeLineUpQs(data, 5, seeded('l' + s))) {
        const vs = q.things.map((t) => t.v);
        if (vs.every((v, i) => !i || vs[i - 1] >= v)) sorted++;
        total++;
      }
    // one order in 24 is sorted by chance
    expect(sorted / total).toBeLessThan(0.08);
  });

  it('has the expected number of countries and layers', () => {
    expect(items(data, 'countries', false).length).toBe(195);
    expect(items(data, 'capitals', false).length).toBeGreaterThan(190);
    expect(items(data, 'seas').length).toBeGreaterThan(40);
    expect(data.layers.straits.filter((s) => s.joins?.length === 2).length).toBeGreaterThan(10);
  });
});

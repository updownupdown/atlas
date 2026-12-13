import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { AtlasData } from '../data/atlas';
import { seeded } from '../lib/rand';
import { items } from '../data/sets';
import { closeChoices, nameLike } from './close';

const data = JSON.parse(readFileSync(new URL('../../public/data/atlas.json', import.meta.url), 'utf8')) as AtlasData;
const show = (set: Parameters<typeof items>[1], name: string, n = 4) => {
  const pool = items(data, set, true);
  const a = pool.find((p) => p.name === name)!;
  expect(a, name).toBeTruthy();
  const seen = new Map<string, number>();
  for (let s = 0; s < 40; s++) for (const o of closeChoices(a, pool, n, data, seeded(name + s))) if (o !== a) seen.set(o.name, (seen.get(o.name) ?? 0) + 1);
  return [...seen.entries()].sort((x, y) => y[1] - x[1]).map((x) => x[0]);
};

describe('close choices', () => {
  it('rates look-alike names', () => {
    expect(nameLike('Niger', 'Nigeria')).toBeGreaterThan(0.6);
    expect(nameLike('Peru', 'Nigeria')).toBeLessThan(0.3);
  });
  it('picks close wrong answers', () => {
    const flags = show('flags', 'Romania');
    console.log('Romania flag:', flags.slice(0, 6).join(', '));
    expect(flags).not.toContain('Chad');
    expect(flags.slice(0, 4)).toContain('Moldova');
    console.log('Ireland flag:', show('flags', 'Ireland').slice(0, 6).join(', '));
    for (const n of ['Chad', 'Indonesia', 'Norway', 'Australia', 'Honduras', 'Senegal', 'Colombia', 'Slovenia', 'Haiti', 'Qatar', 'Egypt', 'Japan', 'Mexico'])
      console.log(n + ' flag:', show('flags', n).slice(0, 5).join(', '));
    console.log('Niger:', show('countries', 'Niger').slice(0, 6).join(', '));
    console.log('Alps:', show('ranges', 'Alps').slice(0, 6).join(', '));
    console.log('Superior:', show('lakes', 'Superior').slice(0, 6).join(', '));
    console.log('Canberra:', show('capitals', 'Canberra').slice(0, 6).join(', '));
  });
  it('always gives the answer once and no repeats', () => {
    const pool = items(data, 'countries', false);
    for (let s = 0; s < 200; s++) {
      const a = pool[s % pool.length];
      const c = closeChoices(a, pool, 4, data, seeded('x' + s));
      expect(c.length).toBe(4);
      expect(c.filter((x) => x === a).length).toBe(1);
      expect(new Set(c.map((x) => x.name)).size).toBe(4);
    }
  });
});

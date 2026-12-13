import { describe, it, expect } from 'vitest';
import { choiceList, shuffle, seeded } from './rand';
import { matches } from '../data/match';

describe('answer positions', () => {
  it('puts the right answer in every position about equally often', () => {
    const rand = seeded('positions');
    const counts = [0, 0, 0, 0];
    const runs = 20000;
    for (let i = 0; i < runs; i++) {
      const list = choiceList('A', ['B', 'C', 'D', 'E', 'F', 'G'], 4, rand);
      counts[list.indexOf('A')]++;
    }
    for (const c of counts) expect(Math.abs(c / runs - 0.25)).toBeLessThan(0.015);
  });

  it('shuffles two options evenly', () => {
    const rand = seeded('two');
    let first = 0;
    for (let i = 0; i < 10000; i++) if (shuffle(['x', 'y'], rand)[0] === 'x') first++;
    expect(Math.abs(first / 10000 - 0.5)).toBeLessThan(0.02);
  });
});

describe('forgiving answers', () => {
  it('accepts accents, case and small typos', () => {
    expect(matches('cote divoire', { name: "Côte d'Ivoire", alt: ['Ivory Coast'] })).toBe(true);
    expect(matches('ivory coast', { name: "Côte d'Ivoire", alt: ['Ivory Coast'] })).toBe(true);
    expect(matches('Kazakstan', { name: 'Kazakhstan' })).toBe(true);
    expect(matches('Iran', { name: 'Iraq' })).toBe(false);
    expect(matches('Niger', { name: 'Nigeria' })).toBe(false);
  });
});

import type { AtlasData } from '../data/atlas';
import type { Item } from '../data/sets';
import { km } from '../map/geo';
import { shuffle, type Rand } from '../lib/rand';
import flagSim from '../data/flagsim.json';
import { byId } from './common';

/*
 * Wrong answers that are hard to rule out.
 *
 * A random wrong answer is easy to drop ("Peru? For a flag of Asia? No"), so
 * each candidate is scored for how easily it could be mistaken for the
 * answer: being nearby or a neighbour, being in the same part of the world,
 * a similar size, a look-alike name, and for flags a look-alike flag. The
 * wrong answers are drawn from the closest few, so they vary from game to
 * game but always stay close.
 */

const SIM = flagSim as unknown as Record<string, string[]> & { _same: Record<string, string[]> };
const sameFlag = (a: Item, b: Item) =>
  !!a.country && !!b.country && (SIM._same[a.country.iso2.toLowerCase()] ?? []).includes(b.country.iso2.toLowerCase());

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** How alike two names look, 0 to 1 (Niger and Nigeria score high). */
export function nameLike(a: string, b: string) {
  const pairs = (s: string) => {
    const f = fold(s);
    const out = new Map<string, number>();
    for (let i = 0; i < f.length - 1; i++) out.set(f.slice(i, i + 2), (out.get(f.slice(i, i + 2)) ?? 0) + 1);
    return { out, n: Math.max(0, f.length - 1) };
  };
  const A = pairs(a);
  const B = pairs(b);
  if (!A.n || !B.n) return 0;
  let common = 0;
  for (const [k, v] of A.out) common += Math.min(v, B.out.get(k) ?? 0);
  return (2 * common) / (A.n + B.n);
}

function countriesOf(it: Item): string[] {
  if (it.country) return [it.country.id];
  return it.place?.countries ?? [];
}

export function closeness(answer: Item, c: Item, data: AtlasData) {
  const ids = byId(data);
  // For a flag, the look of the flag matters far more than where the country is
  const geo = answer.set === 'flags' ? 0.35 : 1;
  let s = 0;
  // Nearby things are the easiest to mix up
  s += geo * 1.6 * Math.exp(-km(answer.at, c.at) / 1800);
  const ac = countriesOf(answer);
  const cc = countriesOf(c);
  if (ac.length && cc.length) {
    if (ac.some((x) => cc.includes(x))) s += geo * 0.5;
    else if (ac.some((x) => ids.get(x)?.neighbours.some((n) => cc.includes(n)))) s += geo * 0.6;
    const ar = ids.get(ac[0]);
    const cr = ids.get(cc[0]);
    if (ar && cr) {
      if (ar.subregion && ar.subregion === cr.subregion) s += geo * 0.4;
      else if (ar.region === cr.region) s += geo * 0.2;
    }
  }
  if (answer.size > 0 && c.size > 0) s += 0.3 * Math.exp(-Math.abs(Math.log(c.size / answer.size)));
  s += 1.2 * nameLike(answer.name, c.name);
  if (answer.set === 'flags' && answer.country && c.country) {
    const r = SIM[answer.country.iso2.toLowerCase()]?.indexOf(c.country.iso2.toLowerCase()) ?? -1;
    if (r >= 0) s += 3 * (1 - r / 12);
  }
  return s;
}

/**
 * The answer and n-1 close wrong answers, shuffled. Candidates that share the
 * answer's name are left out, since both would be right.
 */
export function closeChoices(answer: Item, pool: Item[], n: number, data: AtlasData, rand: Rand = Math.random): Item[] {
  const seen = new Set([fold(answer.name)]);
  const cands: { it: Item; s: number }[] = [];
  for (const c of pool) {
    if (c.key === answer.key || (c.id === answer.id && c.set === answer.set)) continue;
    const f = fold(c.name);
    if (seen.has(f)) continue;
    if (answer.set === 'flags' && sameFlag(answer, c)) continue;
    seen.add(f);
    cands.push({ it: c, s: closeness(answer, c, data) });
  }
  cands.sort((a, b) => b.s - a.s);
  // Draw from the closest few, weighted to the closest, so games vary
  const top = cands.slice(0, Math.max(n + 3, Math.ceil((n - 1) * 2)));
  const picked: Item[] = [];
  while (picked.length < n - 1 && top.length) {
    const total = top.reduce((t, x) => t + x.s * x.s, 0);
    let r = rand() * total;
    let i = 0;
    for (; i < top.length - 1; i++) {
      r -= top[i].s * top[i].s;
      if (r <= 0) break;
    }
    picked.push(top[i].it);
    top.splice(i, 1);
  }
  return shuffle([answer, ...picked], rand);
}

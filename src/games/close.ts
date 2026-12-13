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
// Flags that can't be told apart as drawn here (the flags are all shown at the
// same shape, so Indonesia and Monaco match exactly), on top of the exact copies
const LOOK_SAME = [['id', 'mc'], ['td', 'ro'], ['no', 'sj', 'bv']];
const sameFlag = (a: Item, b: Item) => {
  if (!a.country || !b.country) return false;
  const x = a.country.iso2.toLowerCase(), y = b.country.iso2.toLowerCase();
  return (SIM._same[x] ?? []).includes(y) || LOOK_SAME.some((g) => g.includes(x) && g.includes(y));
};

/**
 * Flags that people often mix up, by ISO code. Being in the same group counts
 * for more than looking alike pixel by pixel, since these are the classic
 * confusions (Chad and Romania, Indonesia and Monaco, the Nordic crosses).
 */
const CONFUSED: string[][] = [
  ['td', 'ro', 'ad', 'md'],
  ['id', 'mc', 'pl', 'sg'],
  ['ie', 'ci', 'it', 'in', 'ne'],
  ['nl', 'lu', 'py', 'hr', 'fr'],
  ['ru', 'si', 'sk', 'rs', 'cz'],
  ['au', 'nz', 'fj', 'tv', 'ck'],
  ['sn', 'ml', 'gn', 'cm', 'bj'],
  ['co', 'ec', 've', 'bo'],
  ['no', 'is', 'dk', 'fi', 'se', 'fo'],
  ['hn', 'sv', 'ni', 'gt', 'ar'],
  ['eg', 'sy', 'iq', 'ye', 'sd'],
  ['jo', 'ps', 'sd', 'kw', 'ae', 'eh'],
  ['at', 'lv', 'lb', 'pe'],
  ['be', 'de'],
  ['be', 'td', 'ro'],
  ['hu', 'it', 'bg', 'ir', 'tj', 'mx'],
  ['ht', 'li'],
  ['qa', 'bh'],
  ['gh', 'bo', 'lt', 'et', 'cm'],
  ['my', 'us', 'lr', 'pr', 'cu'],
  ['cu', 'pr', 'cl'],
  ['jp', 'bd', 'pw', 'kr'],
  ['tr', 'tn', 'az', 'pk', 'dz'],
  ['ba', 'xk', 'cy'],
  ['ss', 'ke', 'sd'],
  ['cn', 'vn', 'ma'],
  ['ua', 'kz', 'se'],
  ['ee', 'bw', 'fi'],
  ['ng', 'nf', 'ie'],
  ['ga', 'ua', 'co'],
  ['sl', 'ga', 'ru'],
  ['do', 'pa', 'cu'],
  ['ge', 'gb', 'ch', 'dk'],
  ['ch', 'to', 'dk'],
  ['nz', 'ai', 'vg', 'ky', 'ms', 'fk'],
  ['mr', 'pk', 'dz'],
  ['cd', 'cg', 'tz'],
  ['zw', 'zm', 'mw'],
  ['bf', 'gh', 'cm', 'sn'],
  ['th', 'cr', 'kp'],
  ['sv', 'ni'],
  ['gq', 'st', 'cv'],
  ['me', 'al', 'mk'],
];
const GROUPS = new Map<string, Set<string>>();
for (const g of CONFUSED) for (const a of g) for (const b of g) if (a !== b) (GROUPS.get(a) ?? GROUPS.set(a, new Set()).get(a)!).add(b);
export const confusedWith = (a: string, b: string) => GROUPS.get(a)?.has(b) ?? false;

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
  const geo = answer.set === 'flags' ? 0.2 : 1;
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
    if (confusedWith(answer.country.iso2.toLowerCase(), c.country.iso2.toLowerCase())) s += 4;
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
  // Flags draw from a tighter few, so the classic look-alikes nearly always come up
  const top = cands.slice(0, answer.set === 'flags' ? n : Math.max(n + 3, Math.ceil((n - 1) * 2)));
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

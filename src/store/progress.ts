import { createEmptyCard, fsrs, Rating, type Card, type Grade } from 'ts-fsrs';
import { useSyncExternalStore } from 'react';
import { getAll, put, clear } from './db';

/**
 * Quiet repetition. Every answer updates an FSRS card for that item, but the
 * schedule is only used to choose what turns up in a round. Nothing is ever
 * "due" and no counts are shown.
 */

export type Mastery = 'unseen' | 'learning' | 'known' | 'mastered';

export interface Rec {
  card: Card;
  last: boolean[]; // most recent answers, newest last, true = within tolerance
  n: number;
}

const f = fsrs({ enable_fuzz: false });
let recs = new Map<string, Rec>();
let version = 0;
const subs = new Set<() => void>();
let ready = false;

function bump() {
  version++;
  subs.forEach((s) => s());
}

export async function initProgress() {
  const raw = await getAll<Rec>('cards');
  for (const r of raw.values()) revive(r);
  recs = raw;
  ready = true;
  bump();
}

function revive(r: Rec) {
  r.card.due = new Date(r.card.due);
  if (r.card.last_review) r.card.last_review = new Date(r.card.last_review);
  return r;
}

export function isReady() {
  return ready;
}

export function useProgressVersion() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => version,
  );
}

export function rec(key: string) {
  return recs.get(key);
}

/** grade: 4 easy, 3 good, 2 hard, 1 again */
export function record(key: string, ok: boolean, grade?: Grade) {
  const now = new Date();
  const r = recs.get(key) ?? { card: createEmptyCard(now), last: [], n: 0 };
  const g: Grade = grade ?? (ok ? Rating.Good : Rating.Again);
  r.card = f.next(r.card, now, g).card;
  r.last = [...r.last, ok].slice(-4);
  r.n += 1;
  recs.set(key, r);
  put('cards', key, r);
  bump();
}

/** Grade a distance answer: inside tolerance is Good or Easy, outside is Hard or Again by how far off. */
export function gradeDistance(km: number, tol: number): { ok: boolean; grade: Grade } {
  if (km <= tol * 0.35) return { ok: true, grade: Rating.Easy };
  if (km <= tol) return { ok: true, grade: Rating.Good };
  if (km <= tol * 2.5) return { ok: false, grade: Rating.Hard };
  return { ok: false, grade: Rating.Again };
}

export function mastery(key: string): Mastery {
  const r = recs.get(key);
  if (!r) return 'unseen';
  const l = r.last;
  if (r.card.stability >= 21 && l.length >= 2 && l[l.length - 1] && l[l.length - 2]) return 'mastered';
  if (l[l.length - 1]) return 'known';
  return 'learning';
}

export function counts(keys: string[]) {
  const c = { unseen: 0, learning: 0, known: 0, mastered: 0 };
  for (const k of keys) c[mastery(k)]++;
  return c;
}

/** Pin Drop precision tightens with mastery. */
export function levelKm(key: string) {
  const m = mastery(key);
  return m === 'mastered' ? 40 : m === 'known' ? 150 : 500;
}

/**
 * Pick n keys for a round: unseen and fading items first, with some
 * randomness so rounds never feel the same.
 */
export function pickKeys(keys: string[], n: number, rand = Math.random): string[] {
  const now = new Date();
  const scored = keys.map((k) => {
    const r = recs.get(k);
    let w: number;
    if (!r) w = 0.55 + rand() * 0.6;
    else {
      const ret = f.get_retrievability(r.card, now, false);
      const lastBad = r.last[r.last.length - 1] === false ? 0.35 : 0;
      w = (1 - ret) + lastBad + rand() * 0.6;
    }
    return { k, w };
  });
  scored.sort((a, b) => b.w - a.w);
  return scored.slice(0, n).map((s) => s.k);
}

export function exportAll() {
  return Object.fromEntries(recs);
}

export async function importAll(obj: Record<string, Rec>) {
  await clear('cards');
  recs = new Map();
  for (const [k, v] of Object.entries(obj)) {
    revive(v);
    recs.set(k, v);
    await put('cards', k, v);
  }
  bump();
}

export async function resetAll() {
  await clear('cards');
  recs = new Map();
  bump();
}

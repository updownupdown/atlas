export type Rand = () => number;

export function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const seeded = (s: string) => mulberry32(seedFrom(s));

/** Fisher–Yates. Every position is equally likely for every item. */
export function shuffle<T>(arr: readonly T[], rand: Rand = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function sample<T>(arr: readonly T[], n: number, rand: Rand = Math.random): T[] {
  return shuffle(arr, rand).slice(0, n);
}

export function pick<T>(arr: readonly T[], rand: Rand = Math.random): T {
  return arr[Math.floor(rand() * arr.length)];
}

/**
 * Build a multiple-choice list: the answer plus distractors, shuffled so the
 * answer is equally likely to land in any position.
 */
export function choiceList<T>(answer: T, distractors: readonly T[], n: number, rand: Rand = Math.random): T[] {
  const others = sample(distractors.filter((d) => d !== answer), n - 1, rand);
  return shuffle([answer, ...others], rand);
}

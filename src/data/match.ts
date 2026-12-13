export function fold(s: string) {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\bst\.?\s/g, 'saint ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the /, '')
    .trim();
}

function lev(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const allowed = (n: number) => (n >= 9 ? 2 : n >= 5 ? 1 : 0);

/** Names that count as this item, folded. */
export function namesOf(it: { name: string; alt?: string[] }) {
  const out = new Set<string>();
  for (const n of [it.name, ...(it.alt ?? [])]) {
    const f = fold(n);
    if (f) out.add(f);
    // "Lake Baikal" also answers to "Baikal", "Danube River" to "Danube"
    const bare = f.replace(/^(lake|lago|mount|mt|gulf of|bay of|sea of|strait of|straits of|isle of|republic of) /, '').replace(/ (river|mountains|range|desert|sea|islands|island|peninsula|plateau|plain|basin|lake|strait)$/, '');
    if (bare && bare !== f && bare.length > 3) out.add(bare);
  }
  return [...out];
}

/** Forgiving match: accents, case, punctuation and a small typo are fine. */
export function matches(input: string, it: { name: string; alt?: string[] }, typos = true) {
  const q = fold(input);
  if (!q) return false;
  for (const n of namesOf(it)) {
    if (n === q) return true;
    if (typos && lev(q, n, allowed(n.length)) <= allowed(n.length)) return true;
  }
  return false;
}

/** Suggestions for an answer box: names starting with, then containing, the query. */
export function suggest<T extends { name: string; alt?: string[] }>(query: string, list: T[], n = 5): T[] {
  const q = fold(query);
  if (q.length < 1) return [];
  const starts: T[] = [], words: T[] = [];
  for (const it of list) {
    const ns = namesOf(it);
    if (ns.some((x) => x.startsWith(q))) starts.push(it);
    else if (q.length >= 2 && ns.some((x) => x.includes(' ' + q))) words.push(it);
  }
  starts.sort((a, b) => a.name.length - b.name.length);
  return [...starts, ...words].slice(0, n);
}

/**
 * Short articles from Wikipedia, fetched when asked for. A name is matched to
 * an article by trying it as a title first, then searching with a hint word
 * (river, city...) when the title is ambiguous or about something else.
 */

export type Hint = 'country' | 'city' | 'river' | 'lake' | 'sea' | 'strait' | 'range' | 'island' | 'desert' | 'province' | 'peak' | 'concept';

const WORDS: Record<Hint, string[]> = {
  country: ['country', 'state', 'nation', 'kingdom', 'republic', 'territory', 'island'],
  city: ['city', 'capital', 'town', 'municipality', 'metropol'],
  river: ['river'],
  lake: ['lake', 'reservoir'],
  sea: ['sea', 'ocean', 'gulf', 'bay', 'bight', 'strait'],
  strait: ['strait', 'channel', 'passage', 'sound', 'canal'],
  range: ['mountain', 'range', 'highland'],
  island: ['island', 'peninsula', 'archipelago', 'cape'],
  desert: ['desert', 'plain', 'steppe', 'plateau', 'basin', 'savanna', 'outback', 'region'],
  province: ['province', 'state', 'region', 'territory', 'oblast', 'county', 'prefecture', 'department', 'district'],
  peak: ['mountain', 'peak', 'volcano'],
  concept: [],
};

export interface Article {
  title: string;
  description?: string;
  extract: string;
  image?: { src: string; fallback?: string; w: number; h: number };
  url: string;
  sections: { title: string; body: Block[] }[];
}
export type Block = { kind: 'p'; text: string } | { kind: 'h'; text: string };

const API = 'https://en.wikipedia.org';
const SKIP = /^(see also|notes|external links|further reading|bibliography|footnotes|gallery|explanatory notes|works cited)$|references|sources|citations/i;
const cache = new Map<string, Promise<Article | null>>();

interface Summary {
  type: string;
  title: string;
  description?: string;
  extract: string;
  thumbnail?: { source: string; width: number; height: number };
  originalimage?: { source: string; width: number; height: number };
  content_urls?: { mobile?: { page: string }; desktop?: { page: string } };
}

async function getSummary(title: string): Promise<Summary | null> {
  const r = await fetch(`${API}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`);
  if (!r.ok) return null;
  return (await r.json()) as Summary;
}

async function search(q: string): Promise<string | null> {
  const r = await fetch(`${API}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=1&format=json&origin=*`);
  if (!r.ok) return null;
  const j = (await r.json()) as { query?: { search?: { title: string }[] } };
  return j.query?.search?.[0]?.title ?? null;
}

async function getSections(title: string): Promise<Article['sections']> {
  const r = await fetch(`${API}/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&titles=${encodeURIComponent(title)}&format=json&origin=*`);
  if (!r.ok) return [];
  const j = (await r.json()) as { query?: { pages?: Record<string, { extract?: string }> } };
  const page = Object.values(j.query?.pages ?? {})[0];
  return parseSections(page?.extract ?? '');
}

/** Split plain article text into top-level sections with their paragraphs. */
export function parseSections(text: string): Article['sections'] {
  const out: Article['sections'] = [];
  let cur: Article['sections'][number] | null = null;
  let skipping = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(={2,})\s*(.+?)\s*\1$/.exec(line);
    if (m) {
      if (m[1].length === 2) {
        skipping = SKIP.test(m[2]);
        cur = skipping ? null : { title: m[2], body: [] };
        if (cur) out.push(cur);
      } else if (cur && !skipping) cur.body.push({ kind: 'h', text: m[2] });
      continue;
    }
    if (cur && !skipping) cur.body.push({ kind: 'p', text: line });
  }
  // drop subheads with nothing under them and sections left empty
  for (const s of out) s.body = s.body.filter((b, i) => b.kind === 'p' || (s.body[i + 1] && s.body[i + 1].kind === 'p'));
  return out.filter((s) => s.body.some((b) => b.kind === 'p'));
}

const fits = (s: Summary, hint?: Hint) => {
  if (s.type !== 'standard') return false;
  if (!hint || hint === 'concept') return true;
  const t = `${s.description ?? ''} ${s.extract.slice(0, 300)}`.toLowerCase();
  return WORDS[hint].some((w) => t.includes(w));
};

export function loadArticle(name: string, hint?: Hint, exact?: boolean): Promise<Article | null> {
  const key = `${name}|${hint ?? ''}|${exact ? 1 : 0}`;
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      let s = await getSummary(name).catch(() => null);
      if (!exact && (!s || !fits(s, hint))) {
        const t = await search(hint && hint !== 'concept' ? `${name} ${WORDS[hint][0]}` : name).catch(() => null);
        if (t) s = await getSummary(t).catch(() => null);
      }
      if (!s || s.type === 'disambiguation' || !s.extract) return null;
      const sections = await getSections(s.title).catch(() => []);
      // Wikimedia only serves thumbnails at its standard widths, so a large
      // image asks for the 960px step (sharp on a phone) and keeps the small
      // thumbnail as a fallback.
      const o = s.originalimage, t = s.thumbnail;
      let image: Article['image'];
      if (o && o.width <= 1280) image = { src: o.source, fallback: t?.source, w: o.width, h: o.height };
      else if (o && t && /\/\d+px-/.test(t.source)) image = { src: t.source.replace(/\/\d+px-/, '/960px-'), fallback: t.source, w: o.width, h: o.height };
      else if (t) image = { src: t.source, w: t.width, h: t.height };
      return {
        title: s.title,
        description: s.description,
        extract: s.extract,
        image,
        url: s.content_urls?.mobile?.page ?? s.content_urls?.desktop?.page ?? `${API}/wiki/${encodeURIComponent(s.title)}`,
        sections,
      };
    })();
    p.catch(() => cache.delete(key));
    p.then((a) => !a && cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

const SET_HINT: Record<string, Hint> = {
  countries: 'country', flags: 'country', capitals: 'city', cities: 'city', rivers: 'river', lakes: 'lake', seas: 'sea',
  straits: 'strait', ranges: 'range', islands: 'island', deserts: 'desert', provinces: 'province',
};
export const hintFor = (set: string): Hint | undefined => SET_HINT[set];

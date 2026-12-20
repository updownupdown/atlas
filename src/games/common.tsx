import { useMemo, useState, type ReactNode } from 'react';
import type { AtlasData, Country, LonLat } from '../data/atlas';
import { items as setItems, setDef, type Item, type SetKey } from '../data/sets';
import { packItems, packMeta } from '../data/packs';
import { curatedDef, curatedItems } from '../data/curated';
import { mastery, pickKeys, type Mastery } from '../store/progress';
import { GameFrame } from '../ui/kit';
import { Icon } from '../ui/Icon';
import type { Rand } from '../lib/rand';
import { shuffle } from '../lib/rand';

export interface GameConfig {
  set: SetKey;
  n: number;
  territories: boolean;
  region?: string;
  /** how rounds are made, from the setup screen's choice */
  mode?: string;
  /** a pack and one of its sets, in place of the world set */
  pack?: string;
  packSet?: string;
  /** a curated collection id, in place of the full set */
  curated?: string;
  /** YYYY-MM-DD for the shared daily puzzle */
  daily?: string;
  seed: string;
}

export interface GameProps {
  cfg: GameConfig;
  data: AtlasData;
  exit: () => void;
  again: () => void;
}

export interface Result {
  name: string;
  ok: boolean;
  detail?: string;
  score?: number;
}

export const M_COLOUR: Record<Mastery, string> = {
  unseen: '#E8E2D4',
  learning: '#F2C46D',
  known: '#86C5B6',
  mastered: '#2B7A86',
};

/** Choose the items for a round with quiet repetition. */
export function itemRegion(data: AtlasData, it: Item): string | undefined {
  if (it.country) return it.country.region;
  const cid = it.place?.countries?.[0];
  return cid ? byId(data).get(cid)?.region : undefined;
}

const idCache = new WeakMap<AtlasData, Map<string, Country>>();
export function byId(data: AtlasData) {
  let m = idCache.get(data);
  if (!m) idCache.set(data, (m = new Map(data.countries.map((c) => [c.id, c]))));
  return m;
}

type PoolCfg = { set: SetKey; territories: boolean; region?: string; mode?: string; pack?: string; packSet?: string; curated?: string };

export function poolFor(data: AtlasData, cfg: PoolCfg) {
  if (cfg.curated) return curatedItems(data, cfg.curated);
  if (cfg.pack && cfg.packSet) return packItems(data, cfg.pack, cfg.packSet);
  // Flag Call picks countries, territories or both itself
  const flagMode = cfg.set === 'flags' ? cfg.mode : undefined;
  let pool = setItems(data, cfg.set, flagMode ? flagMode !== 'countries' : cfg.territories);
  if (flagMode === 'minor') pool = pool.filter((it) => !it.country?.main);
  if (cfg.region) pool = pool.filter((it) => itemRegion(data, it) === cfg.region);
  return pool;
}

export function roundItems(data: AtlasData, cfg: PoolCfg & { n: number }, rand: Rand, filter?: (it: Item) => boolean): Item[] {
  const { n } = cfg;
  let pool = poolFor(data, cfg);
  if (filter) pool = pool.filter(filter);
  const count = n <= 0 ? pool.length : Math.min(n, pool.length);
  if (count >= pool.length) return shuffle(pool, rand);
  const byKey = new Map(pool.map((p) => [p.key, p]));
  return pickKeys([...byKey.keys()], count, rand).map((k) => byKey.get(k)!);
}

/** Tiny countries get a dot so they can be seen and tapped. */
export function smallMarkers(data: AtlasData, fill: (id: string) => string, territories = true) {
  return data.countries.filter((c) => c.size < 75 && (c.main || territories)).map((c) => ({ id: c.id, at: c.at, fill: fill(c.id) }));
}

export function masteryFill(set: SetKey) {
  return (id: string) => {
    const m = mastery(`${set}:${id}`);
    return m === 'unseen' ? undefined : M_COLOUR[m];
  };
}

export function useRound<Q>(questions: Q[]) {
  const [i, setI] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const [cur, setCur] = useState<Result | null>(null);
  return {
    i,
    q: questions[i] as Q | undefined,
    total: questions.length,
    result: cur,
    results,
    done: i >= questions.length,
    answer(r: Result) {
      if (cur) return;
      setCur(r);
      setResults((rs) => [...rs, r]);
    },
    next() {
      setCur(null);
      setI((x) => x + 1);
    },
    progress: (i + (cur ? 1 : 0)) / Math.max(1, questions.length),
  };
}

export function Summary({
  title,
  results,
  exit,
  again,
  extra,
  score,
}: {
  title: string;
  results: Result[];
  exit: () => void;
  again: () => void;
  extra?: ReactNode;
  score?: { value: string; label: string };
}) {
  const right = results.filter((r) => r.ok).length;
  const pct = Math.round((right / Math.max(1, results.length)) * 100);
  const [showAll, setShowAll] = useState(results.length <= 12);
  const list = useMemo(() => (showAll ? results : results.slice(0, 12)), [showAll, results]);
  return (
    <GameFrame
      title={title}
      onClose={exit}
      footer={
        <div className="row">
          <button className="btn ghost" onClick={exit}>
            Done
          </button>
          <button className="btn" onClick={again}>
            <Icon name="refresh" /> Play again
          </button>
        </div>
      }
    >
      <div className="section" style={{ paddingTop: 8 }}>
        <div className="card" style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <Ring value={right / Math.max(1, results.length)} />
          <div className="grow">
            <div className="title">{score ? score.value : `${right} of ${results.length}`}</div>
            <div className="muted">{score ? score.label : pct >= 80 ? 'A strong round' : pct >= 50 ? 'Good progress' : 'Every round fills in more of the map'}</div>
          </div>
        </div>
        {extra}
        <div className="list">
          {list.map((r, i) => (
            <div className="li" key={i}>
              <span style={{ width: 28, height: 28, borderRadius: 8, background: r.ok ? 'var(--good-soft)' : 'var(--bad-soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: r.ok ? 'var(--good)' : 'var(--bad)' }}>
                <Icon name={r.ok ? 'check' : 'close'} size={18} />
              </span>
              <span className="grow">{r.name}</span>
              {r.detail && <span className="sub num">{r.detail}</span>}
            </div>
          ))}
          {!showAll && (
            <button className="li" onClick={() => setShowAll(true)} style={{ color: 'var(--sea)', justifyContent: 'center' }}>
              Show all {results.length}
            </button>
          )}
        </div>
      </div>
    </GameFrame>
  );
}

export function Ring({ value, size = 64 }: { value: number; size?: number }) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ flex: 'none' }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={8} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--good)" strokeWidth={8} strokeLinecap="round" strokeDasharray={`${c * value} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  );
}

/** A compact arrow pointing in a compass direction. */
export function DirArrow({ deg, size = 22 }: { deg: number; size?: number }) {
  return (
    <span style={{ display: 'inline-flex', transform: `rotate(${deg}deg)` }} aria-hidden="true">
      <Icon name="arrow" size={size} />
    </span>
  );
}

export function midpoint(a: LonLat, b: LonLat): LonLat {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** The area a round's map should show: the curated set's, the pack's, the region's, or none. */
export function cfgBox(cfg: GameConfig, box: (r: string) => [number, number, number, number] | undefined, pool: Item[], union: (p: Item[]) => [number, number, number, number] | null) {
  if (cfg.curated) return curatedDef(cfg.curated)?.box ?? null;
  if (cfg.pack) return packMeta(cfg.pack)?.box ?? union(pool);
  return cfg.region ? box(cfg.region) ?? union(pool) : null;
}

/** "Lakes of Canada", "Rivers of Europe" or "Countries" */
export function cfgLabel(cfg: GameConfig) {
  if (cfg.curated) return curatedDef(cfg.curated)?.name ?? setDef(cfg.set).label;
  if (cfg.pack) {
    const m = packMeta(cfg.pack);
    const s = m?.sets.find((x) => x.key === cfg.packSet);
    if (m && s) return m.group === 'world' ? `${m.name}: ${s.label}` : `${s.label} of ${/^(United States|UK )/.test(m.name) ? 'the ' + m.name : m.name.replace(/^The /, 'the ')}`;
  }
  return `${setDef(cfg.set).label}${cfg.region ? ' of ' + cfg.region : ''}`;
}

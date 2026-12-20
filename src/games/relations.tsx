import { useEffect, useMemo, useRef, useState } from 'react';
import { geoContains } from 'd3-geo';
import { useSettings } from '../store/settings';
import { GameFrame, Prompt, Feedback, usePickHint, HintButton, HintLine } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { DragList } from '../ui/DragList';
import { useShapes } from '../data/useAtlas';
import type { AtlasData, City, Country, LonLat, Place, Shapes } from '../data/atlas';
import { seeded, shuffle, sample, pick, type Rand } from '../lib/rand';
import { km, arc, fmtKm, fmtNum } from '../map/geo';
import { merge, GOOD, BAD, HI, alpha } from '../map/scenes';
import type { MapHandle, Scene } from '../map/MapView';
import { GameMap, unionBox, Crosshair, useAim, AIM_FILL } from './mapkit';
import { pinScore } from './mapgames';
import { useRound, Summary, byId, type GameProps } from './common';
import { W } from '../wiki/Wiki';

/** Cities and countries in the chosen region, or everywhere. */
const inRegion = (data: AtlasData, region: string | undefined) => (country: string) => !region || byId(data).get(country)?.region === region;

const mains = (data: AtlasData) => data.countries.filter((c) => c.main);
const cityLabel = (c: City, data: AtlasData) => `${c.name}, ${byId(data).get(c.country)?.name ?? ''}`;

/* ------------------------------------------------------------ Anchor Pin */

export function AnchorPin({ cfg, data, exit, again }: GameProps) {
  const [round] = useState(() => {
    const rand = seeded(cfg.seed);
    const ok = inRegion(data, cfg.region);
    const [lo, hi] = cfg.mode === 'near' ? [250, 2000] : cfg.mode === 'far' ? [1500, 8000] : [400, 4200];
    const bigs = data.cities.filter((c) => c.big && ok(c.country));
    for (let tries = 0; tries < 100; tries++) {
      const anchor = pick(bigs.length ? bigs : data.cities.filter((c) => c.big), rand);
      // keep the other cities in the region too, unless there are too few
      const strict = tries < 60 && !!cfg.region;
      const near = data.cities.filter((c) => c !== anchor && c.country !== anchor.country && (!strict || ok(c.country)) && km(c.at, anchor.at) > lo && km(c.at, anchor.at) < hi);
      if (near.length >= cfg.n) {
        const targets = sample(near, cfg.n, rand);
        const far = Math.max(...targets.map((t) => km(t.at, anchor.at)));
        return { anchor, targets, radius: Math.ceil((far * 1.1) / 1000) * 1000 };
      }
    }
    throw new Error('no anchor');
  });
  const { anchor, targets, radius } = round;
  const r = useRound(targets);
  const [pin, setPin] = useState<LonLat | null>(null);
  const [total, setTotal] = useState(0);
  const rings = useMemo(() => Array.from({ length: radius / 1000 }, (_, i) => ({ at: anchor.at, km: (i + 1) * 1000, color: 'rgba(31,95,139,0.35)' })), [anchor, radius]);
  const scene = useMemo(() => {
    const s: Scene = merge({ borders: false, circles: rings, pins: [{ at: anchor.at, kind: 'star', color: '#18222E', label: anchor.name }] });
    if (pin) s.pins = [...(s.pins ?? []), { at: pin, kind: 'pin', color: r.result ? (r.result.ok ? GOOD : BAD) : HI }];
    if (r.result && r.q) {
      s.pins = [...(s.pins ?? []), { at: r.q.at, kind: 'dot', color: GOOD, label: r.q.name }];
      if (pin) s.lines = [{ coords: [pin, r.q.at], color: '#18222E', width: 2, dash: [5, 5] }];
    }
    return s;
  }, [pin, r.result, r.q, rings, anchor]);
  if (r.done) return <Summary title="Anchor Pin" results={r.results} exit={exit} again={again} score={{ value: `${total} points`, label: `out of ${r.total * 100}, around ${anchor.name}` }} />;
  const q = r.q!;
  const confirm = () => {
    if (!pin) return;
    const d = km(pin, q.at);
    const score = pinScore(d, 250);
    setTotal((t) => t + score);
    r.answer({ name: q.name, ok: d <= 300, detail: fmtKm(d), score });
  };
  return (
    <GameFrame
      title={`Anchor Pin · ${anchor.name}`}
      float
      score={<span className="num">{total} pts</span>}
      meta={<span className="num">{Math.min(r.i + 1, r.total)} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'} icon="pin"><b>{r.result.detail}</b> off · <b>{r.result.score}</b> points. It's {fmtKm(km(anchor.at, q.at))} from {anchor.name}</Feedback>
            <button className="btn block" onClick={() => { setPin(null); r.next(); }}>Next <Icon name="next" /></button>
          </>
        ) : (
          <button className="btn block amber" disabled={!pin} onClick={confirm}><Icon name="pin" /> {pin ? 'Drop the pin here' : 'Tap the map to place a pin'}</button>
        )
      }
    >
      <Prompt q={cityLabel(q, data)} hint={`Rings every 1,000 km from ${anchor.name}`} />
      <GameMap scene={scene} projection="azimuthal" center={anchor.at} azKm={radius} interactive={false} onTap={(p) => !r.result && setPin(p)} label={`Map centred on ${anchor.name}`} />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Further North */

type Dir = 'north' | 'south' | 'east' | 'west';

export function FurtherNorth({ cfg, data, exit, again }: GameProps) {
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    const ok = inRegion(data, cfg.region);
    const pool = data.cities.filter((c) => (c.big || c.capital) && ok(c.country));
    const dirs: Dir[] = cfg.mode === 'ns' ? ['north', 'south'] : cfg.mode === 'ew' ? ['east', 'west'] : ['north', 'north', 'south', 'east', 'west'];
    const out: { a: City; b: City; dir: Dir; opts: City[] }[] = [];
    const seen = new Set<string>();
    let guard = 0;
    while (out.length < cfg.n && guard++ < 5000) {
      const a = pick(pool, rand), b = pick(pool, rand);
      if (a === b || a.country === b.country) continue;
      const pk = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (seen.has(pk)) continue;
      const dir = pick<Dir>(dirs, rand);
      const dLat = Math.abs(a.at[1] - b.at[1]), dLon = Math.abs(a.at[0] - b.at[0]);
      if (dir === 'north' || dir === 'south') {
        if (dLat < 0.8 || dLat > 12) continue;
      } else if (dLon < 1.5 || dLon > 40) continue;
      seen.add(pk);
      out.push({ a, b, dir, opts: shuffle([a, b], rand) });
    }
    return out;
  });
  const r = useRound(qs);
  const [picked, setPicked] = useState<City | null>(null);
  const q = r.q;
  const winner = (x: NonNullable<typeof q>) => {
    const { a, b, dir } = x;
    const v = (c: City) => (dir === 'north' ? c.at[1] : dir === 'south' ? -c.at[1] : dir === 'east' ? c.at[0] : -c.at[0]);
    return v(a) > v(b) ? a : b;
  };
  const scene = useMemo(() => {
    if (!q || !r.result) return null;
    const w = winner(q);
    const line = (c: City) =>
      q.dir === 'north' || q.dir === 'south'
        ? Array.from({ length: 91 }, (_, i) => [-180 + i * 4, c.at[1]] as LonLat)
        : Array.from({ length: 41 }, (_, i) => [c.at[0], -80 + i * 4] as LonLat);
    return merge({
      borders: true,
      lines: [q.a, q.b].map((c) => ({ coords: line(c), color: c === w ? GOOD : '#9AA3AD', width: 1.5, dash: [6, 5] })),
      pins: [q.a, q.b].map((c) => ({ at: c.at, kind: 'dot' as const, color: c === w ? GOOD : '#18222E', label: c.name })),
    });
  }, [q, r.result]);
  if (r.done) return <Summary title="Further North" results={r.results} exit={exit} again={again} />;
  const cur = q!;
  const w = winner(cur);
  const choose = (c: City) => {
    setPicked(c);
    r.answer({ name: `${cur.a.name} or ${cur.b.name}: ${w.name}`, ok: c === w });
  };
  const fmt = (c: City) => (cur.dir === 'north' || cur.dir === 'south' ? `${Math.abs(c.at[1]).toFixed(1)}°${c.at[1] >= 0 ? 'N' : 'S'}` : `${Math.abs(c.at[0]).toFixed(1)}°${c.at[0] >= 0 ? 'E' : 'W'}`);
  const choices = (
    <div className="choices">
        {cur.opts.map((c) => {
        let cls = 'choice big';
        if (r.result) cls += c === w ? ' good' : c === picked ? ' bad' : ' dim';
        return (
          <button key={c.id} className={cls} disabled={!!r.result} onClick={() => choose(c)}>
            <span className="grow">
              <b style={{ fontWeight: 600 }}>{c.name}</b>
              {byId(data).get(c.country)?.name !== c.name && <span className="sub" style={{ display: 'block' }}>{byId(data).get(c.country)?.name}</span>}
            </span>
            {r.result && <span className="num sub">{fmt(c)}</span>}
          </button>
          );
        })}
    </div>
  );
  return (
    <GameFrame
      title="Further North"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          {choices}
          {r.result && (
            <>
              <Feedback tone={r.result.ok ? 'good' : 'bad'}><b><W hint="city">{w.name}</W></b> is further {cur.dir}</Feedback>
              <button className="btn block" onClick={() => { setPicked(null); r.next(); }}>Next <Icon name="next" /></button>
            </>
          )}
        </>
      }
    >
      <Prompt q={<>Which is further <span style={{ color: 'var(--amber-ink)' }}>{cur.dir}</span>?</>} />
      {!scene && <div className="fn-hint"><Icon name="compass" /><span>Picture both places on the globe, then choose.</span></div>}

      {scene && (
        <div className="minimap tall">
          <GameMap key={cur.a.id + cur.b.id} scene={scene} box={unionBox([cur.a, cur.b].map((c) => ({ at: c.at, bbox: [c.at[0] - 4, c.at[1] - 4, c.at[0] + 4, c.at[1] + 4] as [number, number, number, number] })))} controls={false} label="Map of both cities" />
        </div>
      )}
    </GameFrame>
  );
}

const listAnd = (xs: string[]) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

/* ------------------------------------------------------------ Straight Line */

function countriesAt(p: LonLat, shapes: Shapes) {
  for (const [id, g] of shapes.countries) {
    const b = boxOf(g);
    if (!g.geometry || p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) continue;
    if (geoContains(g, p)) return id;
  }
  return undefined;
}
const boxes = new WeakMap<object, number[]>();
function boxOf(g: { geometry: unknown }) {
  let b = boxes.get(g);
  if (!b) {
    let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
    const walk = (c: unknown): void => {
      if (typeof (c as number[])[0] === 'number') {
        const [x, y] = c as number[];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      } else (c as unknown[]).forEach(walk);
    };
    const geom = g.geometry as { coordinates?: unknown } | null;
    if (geom?.coordinates) walk(geom.coordinates);
    b = [x0, y0, x1, y1];
    boxes.set(g, b);
  }
  return b;
}

interface LineQ { a: City; b: City; path: LonLat[]; crossed: string[]; answer: string; opts: string[] }

export function makeLineQs(data: AtlasData, shapes: Shapes, n: number, rand: Rand, mode?: string): LineQ[] {
  const [lo, hi] = mode === 'short' ? [1500, 4000] : [2500, 9000];
  const bigs = data.cities.filter((c) => c.big);
  const ids = byId(data);
  const out: LineQ[] = [];
  const seen = new Set<string>();
  let guard = 0;
  while (out.length < n && guard++ < 600) {
    const a = pick(bigs, rand), b = pick(bigs, rand);
    const pk = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (seen.has(pk)) continue;
    const d = km(a.at, b.at);
    if (a.country === b.country || d < lo || d > hi) continue;
    const path = arc(a.at, b.at, Math.round(d / 25));
    const seq: string[] = [];
    for (const p of path) {
      const id = countriesAt(p, shapes);
      if (id && ids.get(id)?.main && seq[seq.length - 1] !== id) seq.push(id);
    }
    const crossed = [...new Set(seq)].filter((id) => id !== a.country && id !== b.country);
    if (!crossed.length) continue;
    const answer = pick(crossed, rand);
    const near = mains(data)
      .filter((c) => !crossed.includes(c.id) && c.id !== a.country && c.id !== b.country)
      .map((c) => ({ c, d: Math.min(...path.filter((_, i) => i % 4 === 0).map((p) => km(p, c.at))) }))
      .filter((x) => x.d < 1600 && x.d > 150)
      .sort((x, y) => x.d - y.d)
      .slice(0, 8);
    if (near.length < 3) continue;
    seen.add(pk);
    const opts = shuffle([answer, ...sample(near, 3, rand).map((x) => x.c.id)], rand);
    out.push({ a, b, path, crossed, answer, opts });
  }
  return out;
}

export function StraightLine({ cfg, data, exit, again }: GameProps) {
  const shapes = useShapes();
  const qs = useMemo(() => (shapes ? makeLineQs(data, shapes, cfg.n, seeded(cfg.seed), cfg.mode) : null), [shapes]);
  if (!qs) return <GameFrame title="Straight Line" onClose={exit}><div className="center" style={{ flex: 1 }}><div className="spin" /></div></GameFrame>;
  return <StraightLineRound qs={qs} data={data} exit={exit} again={again} />;
}

function StraightLineRound({ qs, data, exit, again }: { qs: LineQ[]; data: AtlasData; exit: () => void; again: () => void }) {
  const r = useRound(qs);
  const [picked, setPicked] = useState<string | null>(null);
  const ids = byId(data);
  const q = r.q;
  const scene = useMemo(() => {
    if (!q) return merge({});
    const cross = new Set(q.crossed);
    return merge({
      borders: true,
      countryFill: r.result ? (id) => (id === q.answer ? GOOD : id === picked ? BAD : cross.has(id) ? alpha(GOOD, 0.35) : undefined) : undefined,
      lines: r.result ? [{ coords: q.path, color: HI, width: 3 }] : [],
      pins: [q.a, q.b].map((c) => ({ at: c.at, kind: 'dot' as const, color: '#18222E', label: c.name })),
    });
  }, [q, r.result, picked]);
  if (r.done) return <Summary title="Straight Line" results={r.results} exit={exit} again={again} />;
  const cur = q!;
  const choose = (id: string) => {
    setPicked(id);
    r.answer({ name: `${cur.a.name} to ${cur.b.name}`, ok: id === cur.answer, detail: ids.get(cur.answer)?.name });
  };
  return (
    <GameFrame
      title="Straight Line"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          {r.result && (
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>
              The line crosses <b>{listAnd(cur.crossed.map((id) => ids.get(id)?.name ?? id))}</b>
            </Feedback>
          )}
          {r.result ? (
            <button className="btn block" onClick={() => { setPicked(null); r.next(); }}>Next <Icon name="next" /></button>
          ) : (
            <div className="choices" style={{ gridTemplateColumns: '1fr 1fr' }}>
              {cur.opts.map((id) => (
                <button key={id} className="choice" onClick={() => choose(id)}>{ids.get(id)?.name}</button>
              ))}
            </div>
          )}
        </>
      }
    >
      <Prompt q={<>{cur.a.name} to {cur.b.name}</>} hint="Flying the shortest way, which of these do you pass over?" />
      <GameMap key={cur.a.id + cur.b.id} scene={scene} box={unionBox([cur.a, cur.b].map((c) => ({ at: c.at })))} projection="globe" label={`Globe with ${cur.a.name} and ${cur.b.name}`} />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Border Run */

function bfs(start: string, goal: string, graph: Map<string, string[]>): string[] | null {
  const prev = new Map<string, string>([[start, '']]);
  const queue = [start];
  while (queue.length) {
    const c = queue.shift()!;
    if (c === goal) {
      const path = [c];
      let p = prev.get(c)!;
      while (p) {
        path.unshift(p);
        p = prev.get(p)!;
      }
      return path;
    }
    for (const n of graph.get(c) ?? []) if (!prev.has(n)) {
      prev.set(n, c);
      queue.push(n);
    }
  }
  return null;
}

export function BorderRun({ cfg, data, exit, again }: GameProps) {
  const graph = useMemo(() => new Map(mains(data).map((c) => [c.id, c.neighbours.filter((n) => byId(data).get(n)?.main)])), [data]);
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    const ms = mains(data).filter((c) => c.neighbours.length);
    const out: { a: Country; b: Country; best: string[] }[] = [];
    const [lo, hi] = cfg.mode === 'short' ? [3, 4] : cfg.mode === 'long' ? [6, 8] : [4, 6];
    let guard = 0;
    while (out.length < cfg.n && guard++ < 3000) {
      const a = pick(ms, rand), b = pick(ms, rand);
      const best = bfs(a.id, b.id, graph);
      if (best && best.length >= lo && best.length <= hi) out.push({ a, b, best });
    }
    return out;
  });
  const r = useRound(qs);
  const ids = byId(data);
  const [path, setPath] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [gaveUp, setGaveUp] = useState(false);
  const map = useRef<MapHandle>(null);
  const q = r.q;
  const [aimId, onView] = useAim(map, (a) => a.hit, !r.result);
  useEffect(() => {
    if (q) setPath([q.a.id]);
  }, [q]);
  const scene = useMemo(() => {
    if (!q) return merge({});
    const on = new Set(path);
    const best = new Set(gaveUp ? q.best : []);
    return merge({
      borders: true,
      countryFill: (id) => (id === q.a.id ? '#1F5F8B' : id === q.b.id ? HI : on.has(id) ? '#86C5B6' : best.has(id) ? '#F2C46D' : id === aimId && !r.result ? AIM_FILL : undefined),
      markers: data.countries.filter((c) => c.size < 75 && c.main).map((c) => ({ id: c.id, at: c.at, fill: on.has(c.id) ? '#86C5B6' : '#FBFAF6' })),
      labels: [q.a, q.b].map((c) => ({ at: c.at, text: c.name })),
    });
  }, [q, path, gaveUp, aimId, r.result]);
  if (r.done) return <Summary title="Border Run" results={r.results} exit={exit} again={again} />;
  const cur = q!;
  const last = path[path.length - 1];
  const steps = path.length - 1;
  const tap = (_p: LonLat, hit: string | undefined) => {
    if (r.result || !hit) return;
    if (hit === last) return;
    const i = path.indexOf(hit);
    if (i >= 0) {
      setPath(path.slice(0, i + 1));
      setMsg(`Back to ${ids.get(hit)?.name}`);
      return;
    }
    if (!graph.get(last)?.includes(hit)) {
      setMsg(`${ids.get(hit)?.name ?? 'That'} doesn't border ${ids.get(last)?.name}`);
      return;
    }
    const np = [...path, hit];
    setPath(np);
    setMsg('');
    if (hit === cur.b.id) {
      const used = np.length - 1, best = cur.best.length - 1;
      r.answer({ name: `${cur.a.name} to ${cur.b.name}`, ok: used === best, detail: `${used} crossings, best ${best}` });
    }
  };
  const giveUpTimer = useRef(0);
  useEffect(() => () => clearTimeout(giveUpTimer.current), []);
  const giveUp = () => {
    setGaveUp(true);
    const box = unionBox(cur.best.map((id) => ids.get(id)).filter((c): c is NonNullable<typeof c> => !!c).map((c) => ({ at: c.at })));
    clearTimeout(giveUpTimer.current);
    if (box) giveUpTimer.current = window.setTimeout(() => map.current?.fitBox(box), 60);
    r.answer({ name: `${cur.a.name} to ${cur.b.name}`, ok: false, detail: `best ${cur.best.length - 1}` });
  };
  return (
    <GameFrame
      title="Border Run"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>
              {gaveUp ? <>One shortest route: <b>{cur.best.map((id) => ids.get(id)?.name).join(' → ')}</b></> : r.result.ok ? <>Shortest route, <b>{steps}</b> crossings</> : <>You made it in {steps}. The shortest takes <b>{cur.best.length - 1}</b>: {cur.best.map((id) => ids.get(id)?.name).join(' → ')}</>}
            </Feedback>
            <button className="btn block" onClick={() => { clearTimeout(giveUpTimer.current); setGaveUp(false); setMsg(''); r.next(); }}>Next <Icon name="next" /></button>
          </>
        ) : (
          <>
            <div className="flash">{msg || `You're in ${ids.get(last)?.name}. Put the crosshair on a neighbouring country`}</div>
            <div className="row">
              <button className="btn ghost" style={{ flex: 'none', width: 56, padding: 0 }} aria-label="Undo" disabled={path.length < 2} onClick={() => setPath(path.slice(0, -1))}><Icon name="back" /></button>
              <button className="btn ghost" onClick={giveUp}>Show a route</button>
              <button className="btn" disabled={!aimId || aimId === last} onClick={() => { const a = map.current?.aim(); tap(a?.at ?? cur.a.at, a?.hit); }}>Cross</button>
            </div>
          </>
        )
      }
    >
      <Prompt q={<>{cur.a.name} to {cur.b.name}</>} hint={steps ? `${steps} ${steps === 1 ? 'step' : 'steps'} so far` : undefined} />
      <GameMap
        ref={map}
        key={cur.a.id + cur.b.id}
        scene={scene}
        onView={onView}
        overlay={r.result ? undefined : <Crosshair />}
        onTap={(p) => {
          const m = map.current;
          if (!r.result && m) m.flyTo(p, m.view().zoom, 300);
        }}
        box={unionBox([cur.a, cur.b])}
        label={`Map from ${cur.a.name} to ${cur.b.name}. Move it so the crosshair sits on the next country`}
      />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Neighbour Ring */

export function NeighbourRing({ cfg, data, exit, again }: GameProps) {
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    const [lo, hi] = cfg.mode === 'few' ? [2, 4] : cfg.mode === 'many' ? [5, 16] : [2, 9];
    const ok = inRegion(data, cfg.region);
    let ms = mains(data).filter((c) => c.neighbours.length >= lo && c.neighbours.length <= hi);
    if (ms.filter((c) => ok(c.id)).length >= 3) ms = ms.filter((c) => ok(c.id));
    return sample(ms, cfg.n, rand);
  });
  const r = useRound(qs);
  const ids = byId(data);
  const map = useRef<MapHandle>(null);
  const [found, setFound] = useState<Set<string>>(new Set());
  const [misses, setMisses] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [gaveUp, setGaveUp] = useState(false);
  const q = r.q;
  const [aimId, onView] = useAim(map, (a) => a.hit, !r.result);
  const s = useSettings();
  const missing = useMemo(() => (q ? q.neighbours.filter((n) => !found.has(n)).map((n) => ({ key: n, name: ids.get(n)?.name ?? n })) : []), [q, found]);
  // A hint first marks one missing neighbour on the map, then spells it out
  const hint = usePickHint(missing);
  const hintId = missing.find((m) => m.name === hint.name)?.key;
  const scene = useMemo(() => {
    if (!q) return merge({});
    const ns = new Set(q.neighbours);
    const miss = new Set(misses);
    return merge({
      borders: true,
      countryFill: (id) => (id === q.id ? HI : found.has(id) ? GOOD : miss.has(id) ? '#E7B4AC' : (gaveUp && ns.has(id)) || id === hintId ? '#F2C46D' : id === aimId && !r.result ? AIM_FILL : undefined),
      markers: data.countries.filter((c) => c.size < 75 && (c.main || ns.has(c.id))).map((c) => ({ id: c.id, at: c.at, fill: c.id === q.id ? HI : found.has(c.id) ? GOOD : '#FBFAF6' })),
      labels: [...found].map((id) => ({ at: ids.get(id)!.at, text: ids.get(id)!.name, size: 14 })),
    });
  }, [q, found, misses, gaveUp, hintId, aimId, r.result]);
  if (r.done) return <Summary title="Neighbour Ring" results={r.results} exit={exit} again={again} />;
  const cur = q!;
  const guess = (id: string | undefined) => {
    if (!id || r.result || id === cur.id || found.has(id)) return;
    const name = ids.get(id)?.name ?? 'That';
    if (cur.neighbours.includes(id)) {
      const nf = new Set(found).add(id);
      setFound(nf);
      setNote(`Yes, ${name} shares a border`);
      if (nf.size === cur.neighbours.length) r.answer({ name: cur.name, ok: misses.length <= 1, detail: misses.length ? `${misses.length} wrong` : undefined });
    } else {
      if (!misses.includes(id)) setMisses([...misses, id]);
      setNote(`${name} doesn't share a border with ${cur.name}`);
    }
  };
  const box = unionBox([cur, ...cur.neighbours.map((n) => ids.get(n)!).filter(Boolean)]);
  const next = () => {
    setFound(new Set());
    setMisses([]);
    setGaveUp(false);
    setNote('');
    r.next();
  };
  const aimed = aimId ? ids.get(aimId) : undefined;
  const canPick = !!aimed && aimId !== cur.id && !found.has(aimId!) && !misses.includes(aimId!);
  return (
    <GameFrame
      title="Neighbour Ring"
      meta={<span className="num">{found.size} of {cur.neighbours.length}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>
              {gaveUp ? <>Missing: <b>{cur.neighbours.filter((n) => !found.has(n)).map((n) => ids.get(n)?.name).join(', ')}</b></> : <>All {cur.neighbours.length} neighbours of <b><W hint="country">{cur.name}</W></b></>}
            </Feedback>
            <button className="btn block" onClick={next}>Next <Icon name="next" /></button>
          </>
        ) : (
          <>
            <div className="flash">{note || 'Put the crosshair on a neighbouring country'}</div>
            <HintLine hint={hint} />
            <div className="row">
              {s.hints && <HintButton hint={hint} />}
              <button className="btn ghost" onClick={() => { setGaveUp(true); r.answer({ name: cur.name, ok: false, detail: `${found.size} of ${cur.neighbours.length}` }); }}>Give up</button>
              <button className="btn" disabled={!canPick} onClick={() => guess(aimId)}>Pick</button>
            </div>
          </>
        )
      }
    >
      <Prompt q={<>Neighbours of {cur.name}</>} hint={`${cur.neighbours.length} countries share a land border${misses.length ? ` · not: ${misses.map((m) => ids.get(m)?.name).join(', ')}` : ''}`} />
      <GameMap
        ref={map}
        key={cur.id}
        scene={scene}
        onView={onView}
        overlay={r.result ? undefined : <Crosshair />}
        onTap={(p) => {
          const m = map.current;
          if (!r.result && m) m.flyTo(p, m.view().zoom, 300);
        }}
        box={box}
        label={`Map around ${cur.name}. Move it so the crosshair sits on a neighbour`}
      />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Joins */

interface JoinQ { kind: 'strait' | 'river'; place: Place; correct: string[]; opts: string[] }

export function makeJoinQs(data: AtlasData, n: number, rand: Rand, mode?: string): JoinQ[] {
  const waters = [...(data.layers.oceans ?? []), ...(data.layers.seas ?? [])];
  const ids = byId(data);
  const straits = (data.layers.straits ?? []).filter((s) => (s.joins?.length ?? 0) === 2);
  const rivers = (data.layers.rivers ?? []).filter((r) => r.countries.length >= 2);
  const qs: JoinQ[] = [];
  for (const s of straits) {
    const correct = s.joins!;
    const near = waters
      .filter((w) => !correct.includes(w.name))
      .map((w) => ({ w, d: km(w.at, s.at) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
    qs.push({ kind: 'strait', place: s, correct, opts: shuffle([...correct, ...sample(near, 3, rand).map((x) => x.w.name)], rand) });
  }
  for (const rv of rivers) {
    const correct = rv.countries.length > 4 ? sample(rv.countries, 3, rand) : rv.countries;
    const on = new Set(rv.countries);
    const ring = [...new Set(rv.countries.flatMap((c) => ids.get(c)?.neighbours ?? []))].filter((c) => !on.has(c) && ids.get(c)?.main);
    if (ring.length < 2) continue;
    const needExtra = Math.max(0, 6 - correct.length);
    const extraIds = [...sample(ring, needExtra, rand)];
    if (extraIds.length < needExtra) {
      const reg = ids.get(rv.countries[0])?.region;
      const used = new Set([...on, ...extraIds]);
      const fallback = mains(data)
        .filter((c) => !used.has(c.id) && (!reg || c.region === reg))
        .sort((a, b) => km(a.at, rv.at) - km(b.at, rv.at))
        .slice(0, 8)
        .map((c) => c.id);
      extraIds.push(...sample(fallback, needExtra - extraIds.length, rand));
    }
    qs.push({ kind: 'river', place: rv, correct: correct.map((c) => ids.get(c)!.name), opts: shuffle([...correct, ...extraIds].map((c) => ids.get(c)!.name), rand) });
  }
  const kind = mode === 'straits' ? 'strait' : mode === 'rivers' ? 'river' : null;
  return sample(kind ? qs.filter((q) => q.kind === kind) : qs, n, rand);
}

export function Joins({ cfg, data, exit, again }: GameProps) {
  const [qs] = useState(() => makeJoinQs(data, cfg.n, seeded(cfg.seed), cfg.mode));
  const r = useRound(qs);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const q = r.q;
  const waters = useMemo(() => new Map([...(data.layers.oceans ?? []), ...(data.layers.seas ?? [])].map((w) => [w.name, w])), [data]);
  const scene = useMemo(() => {
    if (!q) return merge({});
    if (q.kind === 'strait') {
      return merge({
        borders: false,
        physical: [
          ...(r.result ? q.correct.map((n) => waters.get(n)).filter(Boolean).map((w) => ({ id: w!.id, fill: alpha(GOOD, 0.35), stroke: GOOD, width: 1.5 })) : []),
          { id: q.place.id, fill: HI, stroke: HI, width: 6 },
        ],
        circles: [{ at: q.place.at, km: 120, color: HI }],
        labels: r.result ? q.correct.map((n) => waters.get(n)).filter(Boolean).map((w) => ({ at: w!.at, text: w!.name, size: 14 })) : [],
      });
    }
    const on = new Set(r.result ? q.place.countries : []);
    return merge({
      borders: true,
      countryFill: (id) => (on.has(id) ? alpha(GOOD, 0.45) : undefined),
      physical: [{ id: q.place.id, stroke: '#1F5F8B', width: 5 }],
      labels: r.result ? q.place.countries.map((c) => data.countries.find((x) => x.id === c)!).map((c) => ({ at: c.at, text: c.name, size: 14 })) : [],
    });
  }, [q, r.result]);
  if (r.done) return <Summary title="Joins" results={r.results} exit={exit} again={again} />;
  const cur = q!;
  const need = cur.correct.length;
  const check = () => {
    const ok = cur.correct.every((c) => sel.has(c)) && sel.size === need;
    r.answer({ name: cur.place.name, ok, detail: ok ? undefined : cur.correct.join(', ') });
  };
  const toggle = (o: string) => {
    if (r.result) return;
    const s = new Set(sel);
    if (s.has(o)) s.delete(o);
    else if (s.size < need) s.add(o);
    setSel(s);
  };
  const allOn = cur.place.countries.length;
  return (
    <GameFrame
      title="Joins"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          {r.result && (
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>
              {cur.kind === 'strait' ? <>The <W hint="strait">{cur.place.name}</W> joins <b>{listAnd(cur.correct)}</b></> : allOn > cur.correct.length ? <>The <W hint="river">{cur.place.name}</W> flows through {allOn} countries, including <b>{listAnd(cur.correct)}</b></> : <>The <W hint="river">{cur.place.name}</W> flows through <b>{listAnd(cur.correct)}</b></>}
            </Feedback>
          )}
          <div className="choices" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {cur.opts.map((o) => {
              let cls = 'choice';
              if (r.result) cls += cur.correct.includes(o) ? ' good' : sel.has(o) ? ' bad' : ' dim';
              else if (sel.has(o)) cls += ' sel';
              return (
                <button key={o} className={cls} aria-pressed={sel.has(o)} disabled={!!r.result} onClick={() => toggle(o)}>
                  {o}
                </button>
              );
            })}
          </div>
          {r.result ? (
            <button className="btn block" onClick={() => { setSel(new Set()); r.next(); }}>Next <Icon name="next" /></button>
          ) : (
            <button className="btn block amber" disabled={sel.size !== need} onClick={check}>{sel.size === need ? 'Check' : `Pick ${need - sel.size} more`}</button>
          )}
        </>
      }
    >
      <Prompt
        q={cur.kind === 'strait' ? <>What does the {cur.place.name} join?</> : <>Where does the {cur.place.name} flow?</>}
        hint={cur.kind === 'strait' ? 'Pick the two waters it connects' : `Pick the ${need} countries it flows through`}
      />
      <GameMap key={cur.place.id} scene={scene} box={cur.kind === 'strait' ? [cur.place.at[0] - 12, cur.place.at[1] - 8, cur.place.at[0] + 12, cur.place.at[1] + 8] : cur.place.bbox ?? null} label={`Map of the ${cur.place.name}`} />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Line Them Up */

type Sort = 'pop' | 'area' | 'lat';
interface LineUpQ { by: Sort; things: { id: string; name: string; sub: string; v: number; at: LonLat }[] }

export function makeLineUpQs(data: AtlasData, n: number, rand: Rand, mode?: string, region?: string): LineUpQ[] {
  const out: LineUpQ[] = [];
  const ok = inRegion(data, region);
  const ms = mains(data).filter((c) => ok(c.id));
  const cities = data.cities.filter((c) => (c.big || c.capital) && ok(c.country));
  const sorts: Sort[] = mode === 'pop' || mode === 'area' || mode === 'lat' ? [mode] : ['pop', 'area', 'lat'];
  let guard = 0;
  while (out.length < n && guard++ < 2000) {
    const by = pick<Sort>(sorts, rand);
    let things: LineUpQ['things'];
    if (by === 'lat') {
      const cs = sample(cities, 4, rand);
      things = cs.map((c) => ({ id: c.id, name: c.name, sub: byId(data).get(c.country)?.name ?? '', v: c.at[1], at: c.at }));
      const vs = things.map((t) => t.v).sort((a, b) => a - b);
      if (vs.some((v, i) => i && v - vs[i - 1] < 2)) continue;
    } else {
      const cs = sample(ms, 4, rand);
      things = cs.map((c) => ({ id: c.id, name: c.name, sub: by === 'pop' ? fmtNum(c.pop) + ' people' : fmtNum(c.area) + ' km²', v: by === 'pop' ? c.pop : c.area, at: c.at }));
      const vs = things.map((t) => t.v).sort((a, b) => a - b);
      if (vs.some((v, i) => i && v / vs[i - 1] < 1.25)) continue;
    }
    out.push({ by, things: shuffle(things, rand) });
  }
  return out;
}

const SORT_Q: Record<Sort, string> = { pop: 'Most people to fewest', area: 'Largest to smallest', lat: 'North to south' };

export function LineUp({ cfg, data, exit, again }: GameProps) {
  const [qs] = useState(() => makeLineUpQs(data, cfg.n, seeded(cfg.seed), cfg.mode, cfg.region));
  const r = useRound(qs);
  const [order, setOrder] = useState<LineUpQ['things'] | null>(null);
  const q = r.q;
  if (r.done) return <Summary title="Line Them Up" results={r.results} exit={exit} again={again} />;
  const cur = q!;
  const list = order ?? cur.things;
  const truth = [...cur.things].sort((a, b) => b.v - a.v);
  const check = () => {
    const right = list.filter((t, i) => truth[i].id === t.id).length;
    r.answer({ name: SORT_Q[cur.by], ok: right === 4, detail: `${right} of 4 in place` });
  };
  const ends: Record<Sort, [string, string]> = { pop: ['Most people', 'Fewest'], area: ['Largest', 'Smallest'], lat: ['Furthest north', 'Furthest south'] };
  return (
    <GameFrame
      title="Line Them Up"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}><span>{r.result.ok ? 'All four in order' : <>{r.result.detail}. The right order is shown</>}</span></Feedback>
            <button className="btn block" onClick={() => { setOrder(null); r.next(); }}>Next <Icon name="next" /></button>
          </>
        ) : (
          <button className="btn block amber" onClick={check}>Check order</button>
        )
      }
    >
      <Prompt q={SORT_Q[cur.by]} />
      {r.result && (
        <div className="minimap tall">
          <GameMap
            key={'lu' + r.i}
            scene={merge({ borders: true, pins: truth.map((t, i) => ({ at: t.at, kind: 'dot' as const, color: list[i].id === t.id ? GOOD : BAD, label: `${i + 1} ${t.name}` })) })}
            box={unionBox(truth.map((t) => ({ at: t.at, bbox: [t.at[0] - 4, t.at[1] - 4, t.at[0] + 4, t.at[1] + 4] as [number, number, number, number] })))}
            controls={false}
            label="Map of the four places"
          />
        </div>
      )}
      <div style={{ padding: '4px 16px 8px' }}>
        {!r.result && <div className="lu-end muted">{ends[cur.by][0]}</div>}
        <DragList
          items={r.result ? truth : list}
          onChange={setOrder}
          disabled={!!r.result}
          rowClass={(t, i) => (r.result ? (list[i].id === t.id ? 'good' : 'bad') : '')}
          render={(t, i) => (
            <>
              <span className="k">{i + 1}</span>
              <span className="grow">
                <b style={{ fontWeight: 600 }}>{t.name}</b>
                {(r.result || cur.by === 'lat') && <span className="sub">{r.result ? (cur.by === 'lat' ? `${t.sub} · ${Math.abs(t.v).toFixed(1)}°${t.v >= 0 ? 'N' : 'S'}` : t.sub) : t.sub}</span>}
              </span>
              {r.result ? <Icon name={list[i].id === t.id ? 'check' : 'close'} /> : <span className="grip"><Icon name="grip" /></span>}
            </>
          )}
        />
        {!r.result && <div className="lu-end muted">{ends[cur.by][1]}</div>}
      </div>
    </GameFrame>
  );
}


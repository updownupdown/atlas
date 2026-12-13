import { useEffect, useMemo, useRef, useState } from 'react';
import { geoArea, geoAzimuthalEqualArea, geoCentroid, geoPath } from 'd3-geo';
import type { MultiPolygon, Polygon } from 'geojson';
import { Rating } from 'ts-fsrs';
import { GameFrame, Prompt, Feedback, AnswerBox, Choices, useLetterHint, HintButton, HintLine } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { useShapes } from '../data/useAtlas';
import { loadHiCountries, theName, type Geo, type LonLat } from '../data/atlas';
import { setDef, type Item } from '../data/sets';
import { record, gradeDistance, levelKm } from '../store/progress';
import { useSettings } from '../store/settings';
import { seeded, choiceList, shuffle, type Rand } from '../lib/rand';
import { km, nearest, fmtKm } from '../map/geo';
import { merge, highlight, GOOD, BAD, HI, alpha } from '../map/scenes';
import type { MapHandle } from '../map/MapView';
import { GameMap, itemBox, pointGeo, unionBox, REGION_BOX, Crosshair, useAim, aimCountry } from './mapkit';
import { poolFor, roundItems, useRound, Summary, type GameProps, type Result, cfgBox, cfgLabel } from './common';
import { W } from '../wiki/Wiki';
import { hintFor } from '../wiki/wiki';

/* ------------------------------------------------------------ Pin Drop */

export function pinScore(d: number, tol: number) {
  return Math.max(0, Math.round(100 * Math.exp(-d / (tol * 1.6))));
}

export function PinDrop({ cfg, data, exit, again }: GameProps) {
  const shapes = useShapes();
  const [qs] = useState(() => roundItems(data, cfg, seeded(cfg.seed)));
  const r = useRound(qs);
  const [pin, setPin] = useState<LonLat | null>(null);
  const [near, setNear] = useState<LonLat | null>(null);
  const [total, setTotal] = useState(0);
  const map = useRef<MapHandle>(null);
  const q = r.q;
  const settings = useSettings();
  const [hinted, setHinted] = useState(false);
  const water = q?.set === 'seas' || q?.set === 'straits' || q?.set === 'lakes';
  // the country under the crosshair is shaded, which helps place a city
  const [aimId, onView] = useAim(map, (a) => a.hit, !r.result && !water);
  const box = useMemo(() => cfgBox(cfg, (r) => REGION_BOX[r], poolFor(data, cfg), unionBox), [data, cfg]);
  // in a pack or region, a pin anywhere in it should not count: keep the
  // circle to about a tenth of the area the places spread over
  const spread = useMemo(() => {
    if (!cfg.pack && !cfg.region) return Infinity;
    const b = unionBox(poolFor(data, cfg));
    return b ? km([b[0], b[1]], [b[2], b[3]]) : Infinity;
  }, [data, cfg]);
  const tol = q ? Math.min(levelKm(q.key), Math.max(25, Math.round(spread / 120) * 10)) : 500;
  const scene = useMemo(() => {
    const parts: object[] = [{ borders: !water, adm1: !water }];
    if (!r.result) parts.push(aimCountry(aimId));
    if (pin) parts.push({ pins: [{ at: pin, color: r.result ? (r.result.ok ? GOOD : BAD) : HI, kind: 'pin' as const }] } as never);
    if (r.result && q) {
      parts.push(highlight(q, GOOD, { label: true }) as never);
      if (pin && near) parts.push({ lines: [{ coords: [pin, near], color: '#18222E', width: 2, dash: [5, 5] }] } as never);
      if (q.shape === 'point' || q.set === 'capitals') parts.push({ circles: [{ at: q.at, km: tol, color: GOOD }] } as never);
    }
    return merge(...(parts as object[]));
  }, [pin, near, r.result, q, tol, aimId, water]);

  if (r.done)
    return <Summary title="Pin Drop" results={r.results} exit={exit} again={again} score={{ value: `${total} points`, label: `out of ${r.total * 100}` }} />;
  const it = q!;
  const confirm = () => {
    const m = map.current;
    if (!m || r.result) return;
    const pin = m.view().center;
    setPin(pin);
    const g = it.set === 'capitals' || it.shape === 'point' ? pointGeo(it.at) : it.shape === 'country' ? shapes?.countries.get(it.id) : shapes?.physical.get(it.id);
    const res = g ? nearest(pin, g) : { d: km(pin, it.at), at: it.at };
    const { ok, grade } = gradeDistance(res.d, tol);
    const score = pinScore(res.d, tol);
    setNear(res.at);
    setTotal((t) => t + score);
    record(it.key, ok, hinted && ok ? Rating.Hard : grade);
    r.answer({ name: it.name, ok, detail: res.d === 0 ? 'inside' : fmtKm(res.d), score });
    if (!ok) setTimeout(() => map.current?.fitPoints(pin, res.at), 200);
  };
  const next = () => {
    setPin(null);
    setNear(null);
    setHinted(false);
    r.next();
  };
  // A capital's country gives it away, so it only shows as a hint.
  const noun = it.set === 'capitals' ? (hinted ? `capital of ${theName(it.country?.name ?? '')}` : 'capital') : it.set === 'cities' && it.country ? `city in ${theName(it.country.name)}` : it.kind.toLowerCase();
  return (
    <GameFrame
      title="Pin Drop"
      float
      score={<span className="num">{total} pts</span>}
      meta={<span className="num">{Math.min(r.i + 1, r.total)} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'} icon="pin">
              {r.result.detail === 'inside' ? 'Right on it' : <><b>{r.result.detail}</b> away</>} · <b>{r.result.score}</b> points
            </Feedback>
            <button className="btn block" onClick={next}>Next <Icon name="next" /></button>
          </>
        ) : (
          <div className="row">
            {settings.hints && it.set === 'capitals' && !hinted && (
              <button className="btn ghost" style={{ flex: 'none', width: 56, padding: 0 }} aria-label="Show a hint" onClick={() => setHinted(true)}><Icon name="hint" /></button>
            )}
            <button className="btn amber" onClick={confirm}><Icon name="pin" /> Place pin</button>
          </div>
        )
      }
    >
      <Prompt q={it.name} hint={`${noun[0].toUpperCase() + noun.slice(1)} · within ${fmtKm(tol)} counts`} />
      <GameMap
        ref={map}
        scene={scene}
        box={box}
        onView={onView}
        overlay={r.result ? undefined : <Crosshair />}
        onTap={(p) => {
          const m = map.current;
          if (!r.result && m) m.flyTo(p, m.view().zoom, 300);
        }}
        label={`Map. Move it so the crosshair sits on ${it.name}`}
      />
    </GameFrame>
  );
}


/* ------------------------------------------------------------ Trace & Pick */

const TRACE = ['#1F5F8B', '#D9732B', '#2B7A86', '#8A4FA0'];

export function neighboursOf(q: Item, pool: Item[], n: number, rand: Rand) {
  const others = pool.filter((p) => p.key !== q.key).map((p) => ({ p, d: km(p.at, q.at) }));
  others.sort((a, b) => a.d - b.d);
  // mostly nearby features, with a little variety
  return shuffle(others.slice(0, n + 2), rand)
    .slice(0, n)
    .map((x) => x.p);
}

export function TracePick({ cfg, data, exit, again }: GameProps) {
  const rand = useMemo(() => seeded(cfg.seed), [cfg.seed]);
  const pool = useMemo(() => poolFor(data, cfg), [data, cfg]);
  const [qs] = useState(() =>
    roundItems(data, cfg, rand).map((q) => ({ q, opts: shuffle([q, ...neighboursOf(q, pool, 3, rand)], rand) })),
  );
  const r = useRound(qs);
  const [picked, setPicked] = useState<Item | null>(null);
  const cur = r.q;
  const scene = useMemo(() => {
    if (!cur) return merge({});
    const phys = cur.opts.map((o, i) => {
      const col = r.result ? (o.key === cur.q.key ? GOOD : o === picked ? BAD : '#B9B0A0') : TRACE[i];
      if (o.shape === 'line') return { id: o.id, stroke: col, width: 5 };
      return { id: o.id, fill: alpha(col, 0.5), stroke: col, width: 2.5 };
    });
    const labels = cur.opts.map((o, i) => ({ at: o.at, text: r.result ? o.name : String(i + 1), color: r.result ? '#18222E' : TRACE[i], size: r.result ? 15 : 22 }));
    return merge({ borders: false, relief: cfg.set === 'ranges', physical: phys, labels });
  }, [cur, r.result, picked, cfg.set]);
  if (r.done) return <Summary title="Trace & Pick" results={r.results} exit={exit} again={again} />;
  const { q, opts } = cur!;
  const choose = (o: Item) => {
    const ok = o.key === q.key;
    setPicked(o);
    record(q.key, ok);
    r.answer({ name: q.name, ok, detail: ok ? undefined : `picked ${o.name}` });
  };
  return (
    <GameFrame
      title="Trace & Pick"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>{r.result.ok ? <>Yes, that's the <b><W hint={hintFor(cfg.set)}>{q.name}</W></b></> : <>The <b><W hint={hintFor(cfg.set)}>{q.name}</W></b> is shown in green</>}</Feedback>
            <button className="btn block" onClick={() => { setPicked(null); r.next(); }}>Next <Icon name="next" /></button>
          </>
        ) : (
          <div className="choices" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
            {opts.map((o, i) => (
              <button key={o.key} className="choice" style={{ justifyContent: 'center', borderColor: TRACE[i], borderWidth: 2, color: TRACE[i], fontSize: 22, fontWeight: 600 }} aria-label={`Feature ${i + 1}`} onClick={() => choose(o)}>
                {i + 1}
              </button>
            ))}
          </div>
        )
      }
    >
      <Prompt q={<>Which is the {q.name}?</>} hint={`Four ${(cfg.pack && !cfgLabel(cfg).includes(': ') ? cfgLabel(cfg).replace(/ of .*/, '') : setDef(cfg.set).label).toLowerCase()}, none labelled`} />
      <GameMap key={q.key} scene={scene} box={unionBox(opts)} projection="globe" label="Map with four numbered features" />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Bare Earth */

export function BareEarth({ cfg, data, exit, again }: GameProps) {
  const s = useSettings();
  const pool = useMemo(() => poolFor(data, cfg), [data, cfg]);
  const [qs] = useState(() => roundItems(data, cfg, seeded(cfg.seed)));
  const r = useRound(qs);
  const [bad, setBad] = useState('');
  const q = r.q;
  const hint = useLetterHint(q?.name);
  const opts = useMemo(() => (q ? choiceList(q, neighboursOf(q, pool, 8, Math.random), 4, Math.random) : []), [q, pool]);
  const scene = useMemo(() => (q ? merge({ borders: false, relief: true, graticule: true }, highlight(q, HI, { label: !!r.result, fillAlpha: 0.45 })) : merge({})), [q, r.result]);
  if (r.done) return <Summary title="Bare Earth" results={r.results} exit={exit} again={again} />;
  const it = q!;
  const done = (ok: boolean, given?: string) => {
    record(it.key, ok, ok ? (hint.used ? Rating.Hard : Rating.Good) : Rating.Again);
    r.answer({ name: it.name, ok, detail: ok ? undefined : given });
  };
  return (
    <GameFrame
      title="Bare Earth"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>{r.result.ok ? <>Yes, <b><W hint={hintFor(cfg.set)}>{it.name}</W></b></> : <>This is <b><W hint={hintFor(cfg.set)}>{it.name}</W></b></>}</Feedback>
            <button className="btn block" onClick={() => { setBad(''); r.next(); }}>Next <Icon name="next" /></button>
          </>
        ) : s.answers === 'choices' ? (
          <Choices options={opts} label={(o) => o.name} onPick={(o) => done(o.key === it.key, o.name)} columns={2} />
        ) : (
          <>
            {bad && <div className="flash bad">{bad}</div>}
            <HintLine hint={hint} />
            <AnswerBox
              key={it.key}
              pool={pool}
              hintText={hint.text}
              placeholder={`Name this ${it.kind.toLowerCase()}`}
              onSubmit={(x, raw) => {
                if (!x) return setBad(`Nothing called “${raw.trim()}” in ${setDef(cfg.set).label.toLowerCase()}. Try again`);
                done(x.key === it.key, x.name);
              }}
              extra={s.hints ? <HintButton hint={hint} /> : undefined}
            />
          </>
        )
      }
    >
      <Prompt small q={`Name this ${it.kind.toLowerCase()}`} hint="No borders, no labels" />
      <GameMap key={it.key} scene={scene} box={itemBox(it, it.size > 800 ? 900 : 1500)} label="Map with no labels and one highlighted feature" />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Shape Up */

/** Keep the main body of a shape and drop far-off islands and overseas parts. */
function mainland(g: Geo): Geo {
  if (g.geometry.type !== 'MultiPolygon') return g;
  const polys = (g.geometry as MultiPolygon).coordinates.map((c) => {
    const f = { type: 'Polygon', coordinates: c } as Polygon;
    return { c, a: geoArea(f), at: geoCentroid(f) as LonLat };
  });
  polys.sort((a, b) => b.a - a.a);
  const big = polys[0];
  const keep = polys.filter((p) => p === big || (km(p.at, big.at) < 900 && p.a > big.a * 0.0005));
  return { ...g, geometry: { type: 'MultiPolygon', coordinates: keep.map((p) => p.c) } };
}

/** A country's outline drawn like the globe: pale land on the sea, or tinted when colour is given. */
export function Outline({ g, colour, size = 140 }: { g: Geo; colour?: string; size?: number }) {
  const d = useMemo(() => {
    const m = mainland(g);
    const c = geoCentroid(m);
    const proj = geoAzimuthalEqualArea().rotate([-c[0], -c[1]]).fitExtent([[8, 8], [size - 8, size - 8]], m);
    return geoPath(proj)(m) ?? '';
  }, [g, size]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" aria-hidden="true">
      <path d={d} fill="none" stroke="#fff" strokeOpacity={0.75} strokeWidth={5} strokeLinejoin="round" />
      <path d={d} fill={colour ? alpha(colour, 0.2) : '#FAF7EF'} stroke={colour ?? '#8FA9B8'} strokeWidth={colour ? 1.8 : 1.3} strokeLinejoin="round" />
    </svg>
  );
}

export function ShapeUp({ cfg, data, exit, again }: GameProps) {
  const shapes = useShapes();
  const [hi, setHi] = useState<Map<string, Geo> | null>(null);
  useEffect(() => {
    if (cfg.set === 'countries') loadHiCountries().then(setHi);
  }, [cfg.set]);
  const [groups] = useState(() => {
    const rand = seeded(cfg.seed);
    const its = roundItems(data, { ...cfg, n: Math.max(4, cfg.n) }, rand);
    const out: Item[][] = [];
    for (let i = 0; i + 4 <= its.length; i += 4) out.push(its.slice(i, i + 4));
    if (!out.length) out.push(its);
    return out.map((g) => ({ items: g, names: shuffle(g, rand) }));
  });
  const [gi, setGi] = useState(0);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [missed, setMissed] = useState<Set<string>>(new Set());
  const [selName, setSelName] = useState<Item | null>(null);
  const [selShape, setSelShape] = useState<Item | null>(null);
  const [wrong, setWrong] = useState<string[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const g = groups[gi];
  const geoOf = (it: Item) => (it.shape === 'country' ? hi?.get(it.id) ?? shapes?.countries.get(it.id) : shapes?.physical.get(it.id));
  const groupDone = g && g.items.every((it) => matched.has(it.key));

  useEffect(() => {
    if (!selName || !selShape) return;
    if (selName.key === selShape.key) {
      const ok = !missed.has(selName.key);
      record(selName.key, ok, ok ? Rating.Good : Rating.Hard);
      setResults((rs) => [...rs, { name: selName.name, ok }]);
      setMatched((m) => new Set(m).add(selName.key));
    } else {
      setMissed((m) => new Set(m).add(selName.key).add(selShape.key));
      setWrong([selName.key, selShape.key]);
      setTimeout(() => setWrong([]), 600);
    }
    setSelName(null);
    setSelShape(null);
  }, [selName, selShape]);

  if (gi >= groups.length) return <Summary title="Shape Up" results={results} exit={exit} again={again} />;
  const loading = !shapes || (cfg.set === 'countries' && !hi);
  return (
    <GameFrame
      title="Shape Up"
      meta={<span className="num">{Math.min(gi + 1, groups.length)} of {groups.length}</span>}
      progress={(gi + (groupDone ? 1 : 0)) / groups.length}
      onClose={exit}
      footer={
        groupDone ? (
          <button className="btn block" onClick={() => { setGi(gi + 1); setMatched(new Set()); }}>
            {gi + 1 < groups.length ? <>Next set <Icon name="next" /></> : 'See results'}
          </button>
        ) : (
          <div className="choices" style={{ gridTemplateColumns: '1fr 1fr' }}>
            {g.names.map((it) => {
              const m = matched.has(it.key);
              return (
                <button key={it.key} className={'choice' + (m ? ' good' : selName === it ? ' sel' : wrong.includes(it.key) ? ' bad' : '')} disabled={m} onClick={() => setSelName(selName === it ? null : it)}>
                  {it.name}
                </button>
              );
            })}
          </div>
        )
      }
    >
      <Prompt small q="Match each outline to its name" hint="Tap a name, then its shape. Not to the same scale" />
      {loading ? (
        <div className="center" style={{ flex: 1 }}><div className="spin" /></div>
      ) : (
        <div className="shapegrid">
          {g.items.map((it) => {
            const geo = geoOf(it);
            const m = matched.has(it.key);
            const cls = 'shapecard' + (m ? ' good' : selShape === it ? ' sel' : wrong.includes(it.key) ? ' bad' : '');
            return (
              <button key={it.key} className={cls} disabled={m} aria-label={m ? it.name : 'An outline'} onClick={() => setSelShape(selShape === it ? null : it)}>
                {geo && <Outline g={geo} colour={m ? GOOD : undefined} />}
                {m && <span className="cap">{it.name}</span>}
              </button>
            );
          })}
        </div>
      )}
    </GameFrame>
  );
}



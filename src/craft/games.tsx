import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { geoArea, geoCentroid, geoMercator, geoPath, geoAzimuthalEqualArea } from 'd3-geo';
import type { GameProps } from '../games/common';
import { Summary, useRound } from '../games/common';
import { GameFrame, Prompt, Feedback } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { seeded, shuffle, pick, type Rand } from '../lib/rand';
import { useShapes } from '../data/useAtlas';
import type { LonLat } from '../data/atlas';
import { GameMap, Crosshair } from '../games/mapkit';
import type { MapHandle, Scene } from '../map/MapView';
import { km, fmtKm } from '../map/geo';
import { HI, GOOD, BAD } from '../map/scenes';
import { W } from '../wiki/Wiki';
import { hills, landform, LANDFORMS, LANDFORM_INFO, grad, profile, dist, bearingDeg, flowPath, sight, type Terrain, type Landform } from './terrain';
import { fmtM, INK, WATER, type UV } from './draw';
import { TopoView, ProfileChart, Dial, compassWord, angleDiff } from './view';

const A_COL = '#1F5F8B';
const B_COL = '#D9732B';

function inside(rand: Rand, lo = 0.12, hi = 0.88): UV {
  return [lo + rand() * (hi - lo), lo + rand() * (hi - lo)];
}

function lineAB(rand: Rand, minLen: number, maxLen: number, lo = 0.12, hi = 0.88): [UV, UV] {
  for (;;) {
    const a = inside(rand, lo, hi), b = inside(rand, lo, hi);
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (d >= minLen && d <= maxLen) return [a, b];
  }
}

function Next({ onClick, last }: { onClick: () => void; last: boolean }) {
  return (
    <button className="btn block" onClick={onClick}>
      {last ? 'See results' : 'Next'} <Icon name="next" />
    </button>
  );
}

const meta = (r: { i: number; total: number }) => <span className="num">{Math.min(r.i + 1, r.total)} of {r.total}</span>;

/* ------------------------------------------------------------ Cross Section */

interface CrossQ {
  t: Terrain;
  a: UV;
  b: UV;
  opts: number[][];
  answer: number;
}

function norm(v: number[], lo: number, hi: number) {
  return v.map((x) => (x - lo) / Math.max(1, hi - lo));
}
const gap = (p: number[], q: number[]) => p.reduce((s, x, i) => s + Math.abs(x - q[i]), 0) / p.length;

export function CrossSection({ cfg, exit, again }: GameProps) {
  const [qs] = useState<CrossQ[]>(() => {
    const rand = seeded(cfg.seed);
    return Array.from({ length: cfg.n }, () => {
      const t = hills(rand);
      let best: [UV, UV] = lineAB(rand, 0.5, 0.95), bestVar = -1;
      for (let k = 0; k < 14; k++) {
        const ab = lineAB(rand, 0.5, 0.95);
        const p = profile(t, ab[0], ab[1], 60);
        const m = p.reduce((s, x) => s + x, 0) / p.length;
        const v = p.reduce((s, x) => s + (x - m) ** 2, 0);
        if (v > bestVar) {
          bestVar = v;
          best = ab;
        }
      }
      const [a, b] = best;
      const truth = profile(t, a, b, 60);
      const cands = [truth.slice().reverse(), truth.map((x) => t.max + t.min - x)];
      for (let k = 0; k < 20; k++) {
        const [c, d] = lineAB(rand, 0.5, 0.95);
        cands.push(profile(t, c, d, 60));
      }
      const chosen: number[][] = [truth];
      for (const thresh of [0.09, 0.04, 0]) {
        for (const c of cands) {
          if (chosen.length >= 4) break;
          if (chosen.includes(c)) continue;
          const nc = norm(c, t.min, t.max);
          if (chosen.every((x) => gap(norm(x, t.min, t.max), nc) > thresh)) chosen.push(c);
        }
        if (chosen.length >= 4) break;
      }
      const opts = shuffle(chosen, rand);
      return { t, a, b, opts, answer: opts.indexOf(truth) };
    });
  });
  const r = useRound(qs);
  const [picked, setPicked] = useState<number | null>(null);
  if (r.done) return <Summary title="Cross Section" results={r.results} exit={exit} again={again} />;
  const q = r.q!;
  const choose = (i: number) => {
    setPicked(i);
    r.answer({ name: `Profile ${r.i + 1}`, ok: i === q.answer });
  };
  return (
    <GameFrame
      title="Cross Section"
      meta={meta(r)}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          <div className="profiles">
            {q.opts.map((p, i) => {
              let cls = 'choice profilebtn';
              if (r.result) cls += i === q.answer ? ' good' : i === picked ? ' bad' : ' dim';
              return (
                <button key={i} className={cls} disabled={!!r.result} onClick={() => choose(i)} aria-label={`Profile ${i + 1}`}>
                  <span className="k">{i + 1}</span>
                  <span className="grow" style={{ height: 52 }}>
                    <ProfileChart vals={p} lo={q.t.min} hi={q.t.max} labels />
                  </span>
                </button>
              );
            })}
          </div>
          {r.result && (
            <>
              <Feedback tone={r.result.ok ? 'good' : 'bad'}>
                {r.result.ok ? 'Right.' : `It was profile ${q.answer + 1}.`} Close <W t="Contour line" exact>contours</W> mean steep ground.
              </Feedback>
              <Next last={r.i + 1 >= r.total} onClick={() => { setPicked(null); r.next(); }} />
            </>
          )}
        </>
      }
    >
      <Prompt small q="Which profile matches the ground from A to B?" hint={`Contours every ${q.t.interval} m`} />
      <TopoView
        key={r.i}
        t={q.t}
        allow3D={!!r.result}
        label="Contour map with a line from A to B"
        overlay={{
          scaleBar: true,
          lines: [{ pts: [q.a, q.b], color: INK, width: 2.5 }],
          points: [
            { p: q.a, label: 'A', color: A_COL },
            { p: q.b, label: 'B', color: B_COL },
          ],
        }}
      />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Lay of the Land */

const LANDFORM_WIKI: Record<Landform, string> = {
  hill: 'Hill',
  saddle: 'Saddle (landform)',
  ridge: 'Ridge',
  valley: 'Valley',
  spur: 'Spur (topography)',
  depression: 'Depression (geology)',
  plateau: 'Plateau',
  cliff: 'Cliff',
};

export function LayOfTheLand({ cfg, exit, again }: GameProps) {
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    let bag: Landform[] = [];
    return Array.from({ length: cfg.n }, () => {
      if (!bag.length) bag = shuffle([...LANDFORMS], rand);
      const kind = bag.pop()!;
      const others = shuffle(LANDFORMS.filter((k) => k !== kind), rand).slice(0, 3);
      return { kind, t: landform(kind, rand), opts: shuffle([kind, ...others], rand) };
    });
  });
  const r = useRound(qs);
  const [picked, setPicked] = useState<Landform | null>(null);
  if (r.done) return <Summary title="Lay of the Land" results={r.results} exit={exit} again={again} />;
  const q = r.q!;
  const info = LANDFORM_INFO[q.kind];
  return (
    <GameFrame
      title="Lay of the Land"
      meta={meta(r)}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          <div className="choices two">
            {q.opts.map((k) => {
              let cls = 'choice';
              if (r.result) cls += k === q.kind ? ' good' : k === picked ? ' bad' : ' dim';
              return (
                <button key={k} className={cls} disabled={!!r.result} onClick={() => { setPicked(k); r.answer({ name: info.name, ok: k === q.kind }); }}>
                  {LANDFORM_INFO[k].name}
                </button>
              );
            })}
          </div>
          {r.result && (
            <>
              <Feedback tone={r.result.ok ? 'good' : 'bad'}>
                <b><W t={LANDFORM_WIKI[q.kind]} exact>{info.name}</W>.</b> {info.tip}
              </Feedback>
              <Next last={r.i + 1 >= r.total} onClick={() => { setPicked(null); r.next(); }} />
            </>
          )}
        </>
      }
    >
      <Prompt small q="What landform is inside the circle?" hint={`Contours every ${q.t.interval} m`} />
      <TopoView key={r.i} t={q.t} allow3D={!!r.result} label="Contour map with a circle in the middle" overlay={{ areas: [{ p: [0.5, 0.5], r: 0.3, color: 'rgba(24,34,46,0.55)' }], scaleBar: true }} />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Runoff */

export function Runoff({ cfg, exit, again }: GameProps) {
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    const out: { t: Terrain; p: UV; deg: number; path: UV[] }[] = [];
    while (out.length < cfg.n) {
      const t = hills(rand, { relief: 250 + rand() * 300 });
      for (let k = 0; k < 60; k++) {
        const p = inside(rand, 0.27, 0.73);
        const [gx, gy] = grad(t, p[0], p[1]);
        if (Math.hypot(gx, gy) < 0.05) continue;
        const deg = ((Math.atan2(-gx, gy) * 180) / Math.PI + 360) % 360;
        if (angleDiff(deg, Math.round(deg / 45) * 45) > 12) continue;
        const path = flowPath(t, p);
        if (path.length < 25) continue;
        out.push({ t, p, deg, path });
        break;
      }
    }
    return out;
  });
  const r = useRound(qs);
  const [picked, setPicked] = useState<number | null>(null);
  if (r.done) return <Summary title="Runoff" results={r.results} exit={exit} again={again} />;
  const q = r.q!;
  const right = Math.round(q.deg / 45) * 45 % 360;
  const choose = (d: number) => {
    setPicked(d);
    r.answer({ name: `Flows ${compassWord(q.deg)}`, ok: angleDiff(d, q.deg) <= 30 });
  };
  return (
    <GameFrame
      title="Runoff"
      meta={meta(r)}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>
              Water runs <b>{compassWord(q.deg)}</b>, straight down the slope and across the <W t="Contour line" exact>contours</W>.
            </Feedback>
            <Next last={r.i + 1 >= r.total} onClick={() => { setPicked(null); r.next(); }} />
          </>
        ) : (
          <div className="feedback info"><Icon name="water" /><div className="grow">Tap the arrow for the way the water goes first.</div></div>
        )
      }
    >
      <Prompt small q="Rain falls on the dot. Which way does it run?" hint={`Contours every ${q.t.interval} m`} />
      <TopoView
        key={r.i}
        t={q.t}
        allow3D={!!r.result}
        label="Contour map with a dot where the rain falls"
        overlay={{
          scaleBar: true,
          lines: r.result ? [{ pts: q.path, color: WATER, width: 3, arrow: true }] : [],
          points: [{ p: q.p, color: WATER }],
        }}
        extra={(place, size) => {
          const [x, y] = place(q.p[0], q.p[1]);
          return Array.from({ length: 8 }, (_, i) => {
            const d = i * 45;
            const rr = Math.max(58, Math.min(72, size * 0.15));
            const bx = x + Math.sin((d * Math.PI) / 180) * rr, by = y - Math.cos((d * Math.PI) / 180) * rr;
            let cls = 'arrowbtn';
            if (r.result) cls += d === right ? ' good' : d === picked ? ' bad' : ' gone';
            return (
              <button key={d} className={cls} style={{ left: bx, top: by }} disabled={!!r.result} aria-label={`Runs ${compassWord(d)}`} onClick={() => choose(d)}>
                <span style={{ display: 'inline-flex', transform: `rotate(${d}deg)` }}>
                  <Icon name="arrow" size={20} />
                </span>
              </button>
            );
          });
        }}
      />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ In View */

export function InView({ cfg, exit, again }: GameProps) {
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    const out: { t: Terrain; a: UV; b: UV; seen: boolean; where: number; clear: number }[] = [];
    while (out.length < cfg.n) {
      const want = rand() < 0.5;
      const t = hills(rand, { relief: 200 + rand() * 300 });
      for (let k = 0; k < 150; k++) {
        const [a, b] = lineAB(rand, 0.35, 0.8);
        const s = sight(t, a, b);
        // clear calls only: a good margin either way
        if (s.clearance > -12 && s.clearance < 6) continue;
        if (s.clearance > 0 !== want) continue;
        // a hidden B should be hidden by ground well between the two, not a brow right beside one
        if (!want && (s.where < 0.2 || s.where > 0.8)) continue;
        out.push({ t, a, b, seen: s.clearance > 0, where: s.where, clear: s.clearance });
        break;
      }
    }
    return out;
  });
  const r = useRound(qs);
  const [picked, setPicked] = useState<boolean | null>(null);
  if (r.done) return <Summary title="In View" results={r.results} exit={exit} again={again} />;
  const q = r.q!;
  const prof = profile(q.t, q.a, q.b, 80);
  const lo = Math.min(...prof), hi = Math.max(...prof) + 4;
  const block: UV = [q.a[0] + (q.b[0] - q.a[0]) * q.where, q.a[1] + (q.b[1] - q.a[1]) * q.where];
  const choose = (v: boolean) => {
    setPicked(v);
    r.answer({ name: q.seen ? 'In view' : 'Hidden', ok: v === q.seen });
  };
  return (
    <GameFrame
      title="In View"
      meta={meta(r)}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          {r.result && (
            <div className="profilecard">
              <ProfileChart vals={prof} lo={lo} hi={hi} w={300} h={70} sight={{ eye: 2, blockedAt: q.seen ? undefined : q.where }} labels />
            </div>
          )}
          <div className="choices two">
            {[true, false].map((v) => {
              let cls = 'choice';
              if (r.result) cls += v === q.seen ? ' good' : v === picked ? ' bad' : ' dim';
              return (
                <button key={String(v)} className={cls} disabled={!!r.result} onClick={() => choose(v)}>
                  <Icon name={v ? 'eye' : 'eyeoff'} /> {v ? 'In view' : 'Hidden'}
                </button>
              );
            })}
          </div>
          {r.result && (
            <>
              <Feedback tone={r.result.ok ? 'good' : 'bad'}>
                {q.seen ? <>B is in view, with {Math.round(q.clear)} m to spare at the closest point.</> : <>The ground rises {Math.round(-q.clear)} m above the <W t="Viewshed" exact>line of sight</W> and hides B.</>}
              </Feedback>
              <Next last={r.i + 1 >= r.total} onClick={() => { setPicked(null); r.next(); }} />
            </>
          )}
        </>
      }
    >
      <Prompt small q="Standing at A, can you see someone at B?" hint={`Contours every ${q.t.interval} m`} />
      <TopoView
        key={r.i}
        t={q.t}
        allow3D={!!r.result}
        label="Contour map with points A and B"
        overlay={{
          scaleBar: true,
          lines: r.result ? [{ pts: [q.a, q.b], color: q.seen ? GOOD : BAD, width: 2.5, dash: [7, 5] }] : [],
          points: [
            { p: q.a, label: 'A', color: A_COL },
            { p: q.b, label: 'B', color: B_COL },
            ...(r.result && !q.seen ? [{ p: block, color: BAD }] : []),
          ],
        }}
      />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Pace It */

const SPANS = [1200, 2500, 5000, 10000];

export function PaceIt({ cfg, exit, again }: GameProps) {
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    return Array.from({ length: cfg.n }, (_, i) => {
      const span = SPANS[Math.floor(rand() * SPANS.length)];
      const t = hills(rand, { span, relief: 80 + rand() * 200 });
      const [a, b] = lineAB(rand, 0.3, 0.85);
      const kind: 'dist' | 'time' = i % 3 === 2 ? 'time' : 'dist';
      return { t, a, b, kind, m: dist(t, a, b) };
    });
  });
  const r = useRound(qs);
  const q = r.q;
  const [val, setVal] = useState<number | null>(null);
  if (r.done || !q) return <Summary title="Pace It" results={r.results} exit={exit} again={again} score={{ value: `${r.results.reduce((s, x) => s + (x.score ?? 0), 0)} points`, label: `out of ${r.total * 100}` }} />;
  const isTime = q.kind === 'time';
  const truth = isTime ? (q.m / 5000) * 60 : q.m;
  const max = isTime ? Math.ceil(((q.t.span * 1.25) / 5000) * 60 / 5) * 5 : Math.ceil((q.t.span * 1.25) / 100) * 100;
  const step = isTime ? 1 : max > 6000 ? 100 : max > 2000 ? 50 : 10;
  const v = val ?? Math.round(max / 2 / step) * step;
  const fmt = (x: number) => (isTime ? `${Math.round(x)} min` : fmtM(x));
  const lock = () => {
    const err = Math.abs(v - truth) / truth;
    const score = Math.round(100 * Math.max(0, 1 - err / 0.6));
    r.answer({ name: isTime ? `Walk: ${fmt(truth)}` : `Distance: ${fmt(truth)}`, ok: err <= 0.15, score, detail: `${score} pts` });
  };
  const err = Math.round((Math.abs(v - truth) / truth) * 100);
  return (
    <GameFrame
      title="Pace It"
      meta={meta(r)}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          <div className="estimate">
            <div className="estimate-val num">{fmt(v)}</div>
            <input type="range" className="range" style={{ ['--p' as string]: `${(v / max) * 100}%` }} min={0} max={max} step={step} value={v} disabled={!!r.result} onChange={(e) => setVal(Number(e.target.value))} aria-label={isTime ? 'Minutes' : 'Distance'} />
          </div>
          {r.result ? (
            <>
              <Feedback tone={r.result.ok ? 'good' : 'bad'}>
                {isTime ? <>About <b>{fmt(truth)}</b> for {fmtM(q.m)}.</> : <>It is <b>{fmt(truth)}</b>.</>} You were {err}% off.
              </Feedback>
              <Next last={r.i + 1 >= r.total} onClick={() => { setVal(null); r.next(); }} />
            </>
          ) : (
            <button className="btn block" onClick={lock}>Lock it in</button>
          )}
        </>
      }
    >
      <Prompt small q={isTime ? 'Walking at 5 km/h, how many minutes from A to B?' : 'How far is it from A to B in a straight line?'} />
      <TopoView
        key={r.i}
        t={q.t}
        label="Contour map with a scale bar and points A and B"
        overlay={{
          scaleBar: true,
          north: true,
          lines: r.result ? [{ pts: [q.a, q.b], color: INK, width: 2, dash: [6, 5] }] : [],
          points: [
            { p: q.a, label: 'A', color: A_COL },
            { p: q.b, label: 'B', color: B_COL },
          ],
        }}
      />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Take a Bearing */

export function TakeBearing({ cfg, exit, again }: GameProps) {
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    return Array.from({ length: cfg.n }, (_, i) => {
      const t = hills(rand);
      let a: UV, b: UV;
      for (;;) {
        [a, b] = lineAB(rand, 0.3, 0.7, 0.18, 0.82);
        if (Math.hypot(a[0] - 0.5, a[1] - 0.5) < 0.34 && Math.hypot(b[0] - 0.5, b[1] - 0.5) < 0.34) break;
      }
      const rotate = i < 2 ? 0 : Math.round((rand() * 300 + 30) / 5) * 5;
      return { t, a, b, rotate, deg: bearingDeg(a, b) };
    });
  });
  const r = useRound(qs);
  const [val, setVal] = useState(0);
  const q = r.q;
  if (r.done || !q) return <Summary title="Take a Bearing" results={r.results} exit={exit} again={again} score={{ value: `${r.results.reduce((s, x) => s + (x.score ?? 0), 0)} points`, label: `out of ${r.total * 100}` }} />;
  const truth = Math.round(q.deg);
  const lock = () => {
    const e = angleDiff(val, truth);
    const score = Math.round(100 * Math.max(0, 1 - e / 60));
    r.answer({ name: `Bearing ${truth}°`, ok: e <= 10, score, detail: `${score} pts` });
  };
  const northLine: UV[] = [q.a, [q.a[0], q.a[1] - 0.16]];
  return (
    <GameFrame
      title="Take a Bearing"
      meta={meta(r)}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          <div className="dialrow">
            <button className="iconbtn" aria-label="One degree less" disabled={!!r.result} onClick={() => setVal((val + 359) % 360)}><Icon name="minus" /></button>
            <div className="dialwrap">
              <Dial value={val} onChange={setVal} answer={r.result ? truth : undefined} disabled={!!r.result} />
            </div>
            <button className="iconbtn" aria-label="One degree more" disabled={!!r.result} onClick={() => setVal((val + 1) % 360)}><Icon name="plus" /></button>
          </div>
          {r.result ? (
            <>
              <Feedback tone={r.result.ok ? 'good' : 'bad'}>
                The <W t="Bearing (angle)" exact>bearing</W> is <b>{truth}°</b>, roughly {compassWord(truth)}. You were {angleDiff(val, truth)}° off.
              </Feedback>
              <Next last={r.i + 1 >= r.total} onClick={() => { setVal(0); r.next(); }} />
            </>
          ) : (
            <button className="btn block" onClick={lock}>Lock in <span className="num">{val}°</span></button>
          )}
        </>
      }
    >
      <Prompt small q="What is the bearing from A to B?" hint={q.rotate ? 'This map is turned. Follow the north arrow.' : undefined} />
      <TopoView
        key={r.i}
        t={q.t}
        round={!!q.rotate}
        label={q.rotate ? `Contour map turned ${q.rotate} degrees, with points A and B` : 'Contour map with points A and B'}
        overlay={{
          rotate: q.rotate,
          north: true,
          labels: false,
          lines: r.result ? [{ pts: northLine, color: '#B4463A', width: 2, dash: [5, 4] }, { pts: [q.a, q.b], color: INK, width: 2.5, arrow: true }] : [],
          points: [
            { p: q.a, label: 'A', color: A_COL },
            { p: q.b, label: 'B', color: B_COL },
          ],
        }}
      />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ True Size */

type Geo = Parameters<typeof geoArea>[0];

export function TrueSize({ cfg, data, exit, again }: GameProps) {
  const shapes = useShapes();
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    const big = data.countries.filter((c) => c.main && c.area > 120000);
    const north = big.filter((c) => Math.abs(c.at[1]) > 45);
    const south = big.filter((c) => Math.abs(c.at[1]) < 25);
    const merc = (c: (typeof big)[number]) => {
      const k = 1 / Math.cos((Math.min(80, Math.abs(c.at[1])) * Math.PI) / 180);
      return c.area * k * k;
    };
    const out: { x: (typeof big)[number]; y: (typeof big)[number] }[] = [];
    let guard = 0;
    while (out.length < cfg.n && guard++ < 4000) {
      const a = pick(north, rand), b = pick(south, rand);
      const ratio = a.area / b.area;
      if (ratio < 0.25 || ratio > 3) continue;
      // most rounds are ones where the stretched map points the wrong way
      const fooled = merc(a) > merc(b) !== a.area > b.area;
      if (cfg.mode !== 'mixed' && !fooled && rand() < 0.75) continue;
      if (out.some((o) => o.x === a || o.y === b)) continue;
      out.push(rand() < 0.5 ? { x: a, y: b } : { x: b, y: a });
    }
    return out;
  });
  const r = useRound(qs);
  const [picked, setPicked] = useState<string | null>(null);
  if (r.done) return <Summary title="True Size" results={r.results} exit={exit} again={again} />;
  const q = r.q!;
  const bigger = q.x.area > q.y.area ? q.x : q.y;
  const smaller = bigger === q.x ? q.y : q.x;
  const gx = shapes?.countries.get(q.x.id) as Geo | undefined, gy = shapes?.countries.get(q.y.id) as Geo | undefined;
  const fmtArea = (a: number) => (a >= 1e6 ? `${(a / 1e6).toFixed(1)} million km²` : `${Math.round(a / 1000)} thousand km²`);
  return (
    <GameFrame
      title="True Size"
      meta={meta(r)}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        <>
          <div className="choices two">
            {[q.x, q.y].map((c) => {
              let cls = 'choice';
              if (r.result) cls += c === bigger ? ' good' : c.id === picked ? ' bad' : ' dim';
              return (
                <button key={c.id} className={cls} disabled={!!r.result} onClick={() => { setPicked(c.id); r.answer({ name: `${bigger.name} over ${smaller.name}`, ok: c === bigger }); }}>
                  <span className="swatch" style={{ background: c === q.x ? A_COL : HI }} /> {c.name}
                </button>
              );
            })}
          </div>
          {r.result && (
            <>
              <Feedback tone={r.result.ok ? 'good' : 'bad'}>
                <b><W hint="country">{bigger.name}</W></b> is {fmtArea(bigger.area)}, <W hint="country">{smaller.name}</W> {fmtArea(smaller.area)}. <W t="Mercator projection" exact>Mercator</W> stretches land more the further it is from the equator.
              </Feedback>
              <Next last={r.i + 1 >= r.total} onClick={() => { setPicked(null); r.next(); }} />
            </>
          )}
        </>
      }
    >
      <Prompt small q="Which is bigger in real life?" hint={r.result ? 'Both shown at their true size' : 'On a Mercator map'} />
      {gx && gy ? (
        r.result ? <TrueCompare a={gx} b={gy} na={q.x.name} nb={q.y.name} /> : <MercatorWorld shapes={shapes!} a={gx} b={gy} />
      ) : (
        <div className="center grow"><div className="spin" /></div>
      )}
    </GameFrame>
  );
}

function Measured({ children, className }: { children: (w: number, h: number) => React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [wh, setWh] = useState<[number, number]>([0, 0]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setWh([el.clientWidth, el.clientHeight]);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={className ?? 'measured'}>
      {wh[0] > 0 && children(wh[0], wh[1])}
    </div>
  );
}

function MercatorWorld({ shapes, a, b }: { shapes: NonNullable<ReturnType<typeof useShapes>>; a: Geo; b: Geo }) {
  return (
    <Measured className="sizebox">
      {(w, h) => {
        const W = w - 32, H = h - 8;
        // frame the two countries with room around them, so both read clearly
        const pad = Math.min(W, H) * 0.14;
        const proj = geoMercator().fitExtent([[pad, pad], [W - pad, H - pad]], { type: 'GeometryCollection', geometries: [a, b].map((g) => ((g as { type: string; geometry?: unknown }).type === 'Feature' ? (g as { geometry: unknown }).geometry : g)) } as never);
        const k0 = proj.scale();
        // never zoom so far in that the stretch is hidden: show at least a quarter of the world's width
        const minK = W / (2 * Math.PI) * 4;
        if (k0 > minK) {
          const c = proj.invert!([W / 2, H / 2])!;
          proj.scale(minK).center([0, 0]).translate([W / 2, H / 2]);
          const xy = proj(c)!;
          proj.translate([W - xy[0], H - xy[1]]);
        }
        const p = geoPath(proj);
        const land = [...shapes.countries.values()].map((g) => p(g as Geo)).join('');
        return (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="sizecard" role="img" aria-label="Mercator world map with two countries coloured">
            <rect width={W} height={H} fill="#D5E5EE" />
            <path d={land} fill="#F4EFE4" stroke="#C9BFAE" strokeWidth={0.5} />
            <path d={p(a) ?? ''} fill={A_COL} />
            <path d={p(b) ?? ''} fill={HI} />
          </svg>
        );
      }}
    </Measured>
  );
}

function TrueCompare({ a, b, na, nb }: { a: Geo; b: Geo; na: string; nb: string }) {
  return (
    <Measured className="sizebox">
      {(w, h) => {
        const W = w - 32, H = Math.min(h - 8, W * 0.95);
        // each country on its own equal-area map, both at the same scale
        const pa = geoAzimuthalEqualArea().rotate([-geoCentroid(a)[0], -geoCentroid(a)[1]]);
        const pb = geoAzimuthalEqualArea().rotate([-geoCentroid(b)[0], -geoCentroid(b)[1]]);
        const ba = geoPath(pa.scale(1).translate([0, 0])).bounds(a), bb = geoPath(pb.scale(1).translate([0, 0])).bounds(b);
        const wa = ba[1][0] - ba[0][0], ha = ba[1][1] - ba[0][1], wb = bb[1][0] - bb[0][0], hb = bb[1][1] - bb[0][1];
        const side = W >= H * 0.9;
        const k = side ? Math.min((W - 40) / (wa + wb), (H - 50) / Math.max(ha, hb)) : Math.min((W - 24) / Math.max(wa, wb), (H - 80) / (ha + hb));
        pa.scale(k);
        pb.scale(k);
        const ca: [number, number] = side ? [16 + (wa * k) / 2, H / 2] : [W / 2, 30 + (ha * k) / 2];
        const cb: [number, number] = side ? [W - 16 - (wb * k) / 2, H / 2] : [W / 2, H - 16 - (hb * k) / 2];
        pa.translate([ca[0] - ((ba[0][0] + ba[1][0]) / 2) * k, ca[1] - ((ba[0][1] + ba[1][1]) / 2) * k]);
        pb.translate([cb[0] - ((bb[0][0] + bb[1][0]) / 2) * k, cb[1] - ((bb[0][1] + bb[1][1]) / 2) * k]);
        return (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="sizecard" role="img" aria-label={`${na} and ${nb} side by side at their true sizes`}>
            <rect width={W} height={H} fill="#FBFAF7" />
            <path d={geoPath(pa)(a) ?? ''} fill={A_COL} opacity={0.9} />
            <path d={geoPath(pb)(b) ?? ''} fill={HI} opacity={0.9} />
            <text x={ca[0]} y={side ? 24 : Math.max(20, ca[1] - (ha * k) / 2 - 8)} textAnchor="middle" className="sizelab">{na}</text>
            <text x={cb[0]} y={side ? 24 : Math.max(20, cb[1] - (hb * k) / 2 - 8)} textAnchor="middle" className="sizelab">{nb}</text>
          </svg>
        );
      }}
    </Measured>
  );
}

/* ------------------------------------------------------------ Coordinates */

export const wrapLon = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
const fmtLat = (x: number) => (x === 0 ? '0°' : `${Math.abs(x)}°${x > 0 ? 'N' : 'S'}`);
const fmtLon = (x: number) => (x === 0 || Math.abs(x) === 180 ? `${Math.abs(x)}°` : `${Math.abs(x)}°${x > 0 ? 'E' : 'W'}`);
const fmtLL = (p: LonLat) => `${fmtLat(p[1])}, ${fmtLon(p[0])}`;

const GRID_LINES: Scene['lines'] = [
  ...Array.from({ length: 5 }, (_, i) => ({ coords: Array.from({ length: 73 }, (_, k) => [-180 + k * 5, -60 + i * 30] as LonLat), color: i === 2 ? '#7A8794' : '#A9B4BE', width: i === 2 ? 1.6 : 1 })),
  ...Array.from({ length: 12 }, (_, i) => ({ coords: Array.from({ length: 33 }, (_, k) => [-180 + i * 30, -80 + k * 5] as LonLat), color: i === 6 ? '#7A8794' : '#A9B4BE', width: i === 6 ? 1.6 : 1 })),
];
const GRID_LABELS: Scene['labels'] = [
  ...Array.from({ length: 11 }, (_, i) => -150 + i * 30).map((lon) => ({ at: [lon, 0] as LonLat, text: fmtLon(lon), color: '#4A5563', size: 14 })),
  ...[-60, -30, 30, 60].flatMap((lat) => Array.from({ length: 6 }, (_, i) => -165 + i * 60).map((lon) => ({ at: [lon, lat + 3] as LonLat, text: fmtLat(lat), color: '#4A5563', size: 14 }))),
];

export function coordOptions(at: LonLat, rand: Rand): LonLat[] {
  const seen = new Set<string>([fmtLL(at)]);
  const cands: LonLat[] = [
    [at[0], -at[1] || 15],
    [wrapLon(-at[0] || 20), at[1]],
    [wrapLon(at[0] + (rand() < 0.5 ? 25 : -25)), Math.max(-70, Math.min(70, at[1] + (rand() < 0.5 ? 15 : -15)))],
    [wrapLon(at[0] + (rand() < 0.5 ? -35 : 35)), Math.max(-70, Math.min(70, at[1] + (rand() < 0.5 ? -20 : 20)))],
    [wrapLon(at[0] + 45), at[1]],
  ];
  const wrong: LonLat[] = [];
  for (const w of cands) {
    const key = fmtLL(w);
    if (!seen.has(key)) {
      seen.add(key);
      wrong.push(w);
    }
    if (wrong.length === 3) break;
  }
  return shuffle([at, ...wrong], rand);
}

export function Coordinates({ cfg, data, exit, again }: GameProps) {
  const [qs] = useState(() => {
    const rand = seeded(cfg.seed);
    const pool = shuffle(data.cities.filter((c) => c.capital || c.pop >= 3e6), rand);
    return pool.slice(0, cfg.n).map((c, i) => {
      const at: LonLat = [wrapLon(Math.round(c.at[0])), Math.round(c.at[1])];
      const kind: 'place' | 'read' = cfg.mode === 'read' ? 'read' : cfg.mode === 'place' ? 'place' : i % 2 ? 'read' : 'place';
      const opts = coordOptions(at, rand);
      return { c, at, kind, opts };
    });
  });
  const r = useRound(qs);
  const map = useRef<MapHandle>(null);
  const [mine, setMine] = useState<LonLat | null>(null);
  const [pickedI, setPickedI] = useState<number | null>(null);
  const q = r.q;
  const scene = useMemo<Scene>(() => {
    if (!q) return { land: true };
    const pins: NonNullable<Scene['pins']> = [];
    if (q.kind === 'read' || r.result) pins.push({ at: q.at, kind: 'dot', color: GOOD, label: r.result ? q.c.name : undefined });
    if (mine) pins.push({ at: mine, kind: 'pin', color: HI });
    return {
      land: true,
      borders: true,
      depth: false,
      graticule: true,
      lines: [...GRID_LINES!, ...(mine && r.result ? [{ coords: [mine, q.at], color: INK, width: 1.5, dash: [5, 4] }] : [])],
      // keep grid labels clear of the dot and its name
      labels: GRID_LABELS!.filter((l) => Math.abs(l.at[0] - q.at[0]) > 9 || Math.abs(l.at[1] - q.at[1]) > 7),
      pins,
    };
  }, [q, mine, r.result]);
  if (r.done || !q) return <Summary title="Coordinates" results={r.results} exit={exit} again={again} />;
  const placing = q.kind === 'place' && !r.result;
  const place = () => {
    const c = map.current!.view().center;
    setMine(c);
    const d = km(c, q.at);
    r.answer({ name: fmtLL(q.at), ok: d <= 400, detail: fmtKm(d) });
  };
  const next = () => {
    setMine(null);
    setPickedI(null);
    r.next();
  };
  return (
    <GameFrame
      title="Coordinates"
      meta={meta(r)}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        q.kind === 'read' ? (
          <>
            <div className="choices two">
              {q.opts.map((o, i) => {
                let cls = 'choice num';
                const right = o === q.at;
                if (r.result) cls += right ? ' good' : i === pickedI ? ' bad' : ' dim';
                return (
                  <button key={i} className={cls} disabled={!!r.result} onClick={() => { setPickedI(i); r.answer({ name: fmtLL(q.at), ok: right }); }}>
                    {fmtLL(o)}
                  </button>
                );
              })}
            </div>
            {r.result && (
              <>
                <Feedback tone={r.result.ok ? 'good' : 'bad'}>That's <b>{fmtLL(q.at)}</b>, near <W hint="city">{q.c.name}</W>.</Feedback>
                <Next last={r.i + 1 >= r.total} onClick={next} />
              </>
            )}
          </>
        ) : r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>{r.result.ok ? 'Close.' : 'Not quite.'} {r.result.detail} away. That spot is near <W hint="city">{q.c.name}</W>.</Feedback>
            <Next last={r.i + 1 >= r.total} onClick={next} />
          </>
        ) : (
          <button className="btn block amber" onClick={place}><Icon name="pin" /> Place pin</button>
        )
      }
    >
      <Prompt small
        q={q.kind === 'place' ? <>Move the crosshair to <span className="num" style={{ color: 'var(--amber-ink)' }}>{fmtLL(q.at)}</span></> : 'What are the coordinates of the green dot?'}
        hint="Lines every 30°, thin lines every 10°"
      />
      <GameMap
        key={r.i}
        ref={map}
        scene={scene}
        projection="flat"
        center={q.kind === 'read' ? [q.at[0] + 12, q.at[1] - 6] : [0, 10]}
        zoom={q.kind === 'read' ? 2.6 : 2.8}
        overlay={placing ? <Crosshair /> : undefined}
        label={placing ? 'Flat world map with latitude and longitude lines. Move the map so the crosshair sits on the place.' : 'Flat world map with latitude and longitude lines'}
      />
    </GameFrame>
  );
}


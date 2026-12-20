import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GameFrame, Prompt, Feedback, Modal } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { useShapes } from '../data/useAtlas';
import { loadHiCountries, type AtlasData, type City, type Country, type Geo, type LonLat } from '../data/atlas';
import { items } from '../data/sets';
import { seeded, pick, shuffle } from '../lib/rand';
import { km, bearing, distShapes, fmtKm, fmtNum } from '../map/geo';
import { merge, GOOD, HI } from '../map/scenes';
import type { MapHandle, Pin } from '../map/MapView';
import { GameMap, Crosshair, useAim, aimCountry, AIM_FILL } from './mapkit';
import { Outline, pinScore } from './mapgames';
import { byId, Ring, type GameProps } from './common';
import { loadDaily, saveDaily, prettyDate } from '../store/daily';
import { W } from '../wiki/Wiki';

const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
const arrowOf = (deg: number) => ARROWS[Math.round(deg / 45) % 8];

/** Load and save the state of a daily puzzle. Practice rounds are not saved. */
function useDaily<T>(game: string, cfg: GameProps['cfg'], init: T) {
  const [st, setSt] = useState<T>(init);
  const [loaded, setLoaded] = useState(!cfg.daily);
  useEffect(() => {
    if (!cfg.daily) return;
    loadDaily<T>(game, cfg.daily).then((s) => {
      if (s) setSt(s.data);
      setLoaded(true);
    });
  }, []);
  const save = (next: T, done: boolean, won: boolean, summary: string) => {
    setSt(next);
    if (cfg.daily) saveDaily(game, cfg.daily, { done, won, data: { ...next, summary } });
  };
  return { st, save, loaded };
}

const REGION_SHORT: Record<string, string> = {
  'Australia and New Zealand': 'Australasia',
  'South-Eastern Asia': 'SE Asia',
  'Southeast Europe': 'SE Europe',
};
/** Short region names that fit a narrow cell: "Southern Asia" becomes "S. Asia". */
const shortRegion = (s: string) => REGION_SHORT[s] ?? s.replace(/^(North|South|East|West)ern /, (_, d: string) => d[0] + '. ');

function mystery(data: AtlasData, game: string, cfg: GameProps['cfg']) {
  const pool = data.countries.filter((c) => c.main && c.area > 2000);
  if (!cfg.daily) return pick(pool, seeded(cfg.seed));
  // One shuffle per day, so the three mystery-country puzzles never share an answer.
  const order = shuffle(pool, seeded(`mystery:${cfg.daily}`));
  return order[Math.max(0, ['bearing', 'warmer', 'clues'].indexOf(game))];
}

function EndFooter({ cfg, exit, again, children }: { cfg: GameProps['cfg']; exit: () => void; again: () => void; children: ReactNode }) {
  return (
    <>
      {children}
      {cfg.daily ? (
        <button className="btn block" onClick={exit}>Done</button>
      ) : (
        <div className="row">
          <button className="btn ghost" onClick={exit}>Done</button>
          <button className="btn" onClick={again}><Icon name="refresh" /> Another</button>
        </div>
      )}
    </>
  );
}

const countryPool = (data: AtlasData) => items(data, 'countries', false);

/**
 * Guess a country by moving the globe so the crosshair sits on it. Countries
 * already tried are greyed out. Used by Bearing and Clues, whose own screens
 * are taken up by their clue tables.
 */
function CountryPicker({ data, tried, onPick, onClose }: { data: AtlasData; tried: Set<string>; onPick: (c: Country) => void; onClose: () => void }) {
  const map = useRef<MapHandle>(null);
  const ok = useMemo(() => new Set(countryPool(data).map((i) => i.country!.id)), [data]);
  const [aim, onView] = useAim(map, (a) => a.hit);
  const c = aim ? byId(data).get(aim) : undefined;
  const scene = useMemo(() => merge({ borders: true, countryFill: (id) => (tried.has(id) ? '#D6D0C2' : undefined) }, aimCountry(aim)), [aim, tried]);
  const label = !c ? 'Aim at a country' : tried.has(c.id) ? `Already tried ${c.name}` : ok.has(c.id) ? `Guess ${c.name}` : `${c.name} isn't one of the countries`;
  return (
    <Modal title="Pick a country" onClose={onClose} className="pickmodal">
      <div className="pickmap">
        <GameMap
          ref={map}
          scene={scene}
          onView={onView}
          overlay={<Crosshair />}
          onTap={(p) => {
            const m = map.current;
            if (m) m.flyTo(p, m.view().zoom, 300);
          }}
          label="Globe. Move it so the crosshair sits on your guess"
        />
      </div>
      <button className="btn block" disabled={!c || tried.has(c.id) || !ok.has(c.id)} onClick={() => { onPick(c!); onClose(); }}>
        {label}
      </button>
    </Modal>
  );
}

/* ------------------------------------------------------------ Bearing */

interface Guess { id: string }

export function Bearing({ cfg, data, exit, again }: GameProps) {
  const target = useMemo(() => mystery(data, 'bearing', cfg), [data, cfg]);
  const [picking, setPicking] = useState(false);
  const ids = byId(data);
  const { st, save, loaded } = useDaily<{ guesses: Guess[] }>('bearing', cfg, { guesses: [] });
  const [hi, setHi] = useState<Map<string, Geo> | null>(null);
  const shapes = useShapes();
  const [bad, setBad] = useState('');
  useEffect(() => {
    loadHiCountries().then(setHi);
  }, []);
  const max = 6;
  const won = st.guesses.some((g) => g.id === target.id);
  const done = won || st.guesses.length >= max;
  const rows = st.guesses.map((g) => {
    const c = ids.get(g.id)!;
    const d = km(c.at, target.at);
    return { c, d, dir: arrowOf(bearing(c.at, target.at)), pct: Math.round(100 * (1 - d / 20037)), hit: c.id === target.id };
  });
  const guess = (c: Country) => {
    if (done) return;
    if (st.guesses.some((g) => g.id === c.id)) return setBad(`You already tried ${c.name}`);
    setBad('');
    const gs = [...st.guesses, { id: c.id }];
    const w = c.id === target.id;
    const finished = w || gs.length >= max;
    save({ guesses: gs }, finished, w, w ? `Found in ${gs.length} of ${max}` : finished ? `It was ${target.name}` : `${gs.length} of ${max} guesses so far`);
  };
  const outline = hi?.get(target.id) ?? shapes?.countries.get(target.id);
  return (
    <GameFrame
      title="Bearing"
      meta={<span className="num">{st.guesses.length} of {max}</span>}
      progress={st.guesses.length / max}
      onClose={exit}
      footer={
        done ? (
          <EndFooter cfg={cfg} exit={exit} again={again}>
            <Feedback tone={won ? 'good' : 'bad'}>{won ? <>Found <b><W hint="country">{target.name}</W></b> in {rows.length}</> : <>It was <b><W hint="country">{target.name}</W></b></>}</Feedback>
          </EndFooter>
        ) : loaded ? (
          <>
            {bad && <div className="flash bad">{bad}</div>}
            <button className="btn block" onClick={() => setPicking(true)}><Icon name="target" /> Pick guess {st.guesses.length + 1} of {max}</button>
            {picking && <CountryPicker data={data} tried={new Set(st.guesses.map((g) => g.id))} onPick={guess} onClose={() => setPicking(false)} />}
          </>
        ) : null
      }
    >
      <Prompt small q="Which country is this?" />
      <div className="outlinestage">
        <div className="outlinebox">{outline ? <Outline g={outline} colour={done ? (won ? GOOD : HI) : undefined} size={200} /> : <div className="spin" />}</div>
      </div>
      <div className="guesses">
        {rows.map((r) => (
          <div key={r.c.id} className={'guess' + (r.hit ? ' hit' : '')}>
            <span className="grow">{r.c.name}</span>
            <span className="num">{r.hit ? '' : fmtKm(r.d)}</span>
            <span className="dir" aria-label={r.hit ? 'Found' : `Go ${r.dir}`}>{r.hit ? <Icon name="check" size={18} /> : r.dir}</span>
            <span className="num pct">{r.pct}%</span>
          </div>
        ))}
        {Array.from({ length: Math.max(0, max - rows.length) }, (_, i) => (
          <div key={'e' + i} className="guess empty" />
        ))}
      </div>
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Warmer */

export function warmth(d: number) {
  if (d <= 0) return '#9E2B22';
  if (d < 500) return '#C9472F';
  if (d < 1500) return '#E0763A';
  if (d < 3000) return '#EEA54B';
  if (d < 6000) return '#F3CD86';
  return '#EFE6CF';
}

export function Warmer({ cfg, data, exit, again }: GameProps) {
  const target = useMemo(() => mystery(data, 'warmer', cfg), [data, cfg]);
  const ids = byId(data);
  const shapes = useShapes();
  const { st, save, loaded } = useDaily<{ guesses: Guess[] }>('warmer', cfg, { guesses: [] });
  const [bad, setBad] = useState('');
  const map = useRef<MapHandle>(null);
  const ok = useMemo(() => new Set(countryPool(data).map((i) => i.country!.id)), [data]);
  const [aimId, onView] = useAim(map, (a) => a.hit);
  const won = st.guesses.some((g) => g.id === target.id);
  const dist = useMemo(() => {
    const m = new Map<string, number>();
    const tg = shapes?.countries.get(target.id);
    for (const g of st.guesses) {
      const gg = shapes?.countries.get(g.id);
      m.set(g.id, g.id === target.id ? -1 : tg && gg ? distShapes(gg, tg) : km(ids.get(g.id)!.at, target.at));
    }
    return m;
  }, [st.guesses, shapes]);
  const scene = useMemo(
    () =>
      merge({
        borders: true,
        countryFill: (id) => {
          const d = dist.get(id);
          return d === undefined ? (id === aimId && !won ? AIM_FILL : undefined) : d < 0 ? GOOD : warmth(d);
        },
        markers: data.countries.filter((c) => c.size < 75 && dist.has(c.id)).map((c) => ({ id: c.id, at: c.at, fill: dist.get(c.id)! < 0 ? GOOD : warmth(dist.get(c.id)!) })),
      }),
    [dist, aimId, won],
  );
  const lastG = st.guesses[st.guesses.length - 1];
  const awayText = (d: number) => (d <= 0 ? 'touching it' : fmtKm(d) + ' away');
  const guess = (c: Country) => {
    if (won) return;
    if (st.guesses.some((g) => g.id === c.id)) return setBad(`You already tried ${c.name}`);
    setBad('');
    const gs = [...st.guesses, { id: c.id }];
    const w = c.id === target.id;
    save({ guesses: gs }, w, w, w ? `Found in ${gs.length} guesses` : `${gs.length} guesses so far`);
    const z = map.current?.view().zoom ?? 1;
    map.current?.flyTo(c.at, w ? Math.max(z, 3) : z, w ? 900 : 600);
  };
  const sorted = [...st.guesses].filter((g) => g.id !== target.id).sort((a, b) => (dist.get(a.id) ?? 0) - (dist.get(b.id) ?? 0));
  const closest = sorted[0];
  const aimed = aimId ? ids.get(aimId) : undefined;
  const tried = !!aimed && st.guesses.some((g) => g.id === aimed.id);
  return (
    <GameFrame
      title="Warmer"
      meta={cfg.daily ? prettyDate(cfg.daily) : 'Practice'}
      onClose={exit}
      fixed
      footer={
        won ? (
          <EndFooter cfg={cfg} exit={exit} again={again}>
            <Feedback tone="good">Found <b><W hint="country">{target.name}</W></b> in {st.guesses.length} guesses</Feedback>
          </EndFooter>
        ) : loaded ? (
          <>
            {bad ? <div className="flash bad">{bad}</div> : closest ? <div className="flash"><span>{lastG && lastG.id !== closest.id && <><b>{ids.get(lastG.id)!.name}</b> is {awayText(dist.get(lastG.id)!)}. </>}Warmest so far: <b>{ids.get(closest.id)!.name}</b>, {awayText(dist.get(closest.id)!)}</span></div> : null}
            <button className="btn block" disabled={!aimed || tried || !ok.has(aimed.id)} onClick={() => aimed && guess(aimed)}>
              {!aimed ? 'Aim at a country' : tried ? `Already tried ${aimed.name}` : ok.has(aimed.id) ? <><Icon name="target" /> Guess {aimed.name}</> : `${aimed.name} isn't one of the countries`}
            </button>
          </>
        ) : null
      }
    >
      <Prompt small q="Find the mystery country" hint={st.guesses.length ? `${st.guesses.length} ${st.guesses.length === 1 ? 'guess' : 'guesses'} so far` : undefined} />
      <GameMap
        ref={map}
        scene={scene}
        onView={onView}
        overlay={won ? undefined : <Crosshair />}
        onTap={(p) => {
          const m = map.current;
          if (!won && m) m.flyTo(p, m.view().zoom, 300);
        }}
        label="Globe coloured by how close each guess is. Move it so the crosshair sits on your guess"
      />
      <div className="warmscale" aria-hidden="true">
        <span>Far</span>
        {[7000, 4000, 2000, 900, 200, 0].map((d) => (
          <i key={d} style={{ background: warmth(d) }} />
        ))}
        <span>Touching</span>
      </div>
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Clues */

function cmp(a: number, b: number) {
  const r = a / b;
  return r > 1.1 ? 'up' : r < 1 / 1.1 ? 'down' : 'same';
}

export function Clues({ cfg, data, exit, again }: GameProps) {
  const target = useMemo(() => mystery(data, 'clues', cfg), [data, cfg]);
  const [picking, setPicking] = useState(false);
  const ids = byId(data);
  const { st, save, loaded } = useDaily<{ guesses: Guess[] }>('clues', cfg, { guesses: [] });
  const [bad, setBad] = useState('');
  const max = 8;
  const won = st.guesses.some((g) => g.id === target.id);
  const done = won || st.guesses.length >= max;
  const rows = st.guesses.map((g) => {
    const c = ids.get(g.id)!;
    return {
      c,
      region: c.subregion === target.subregion ? 'same' : c.region === target.region ? 'near' : 'no',
      pop: cmp(target.pop, c.pop),
      area: cmp(target.area, c.area),
      coast: c.landlocked === target.landlocked,
      hit: c.id === target.id,
    };
  });
  const guess = (c: Country) => {
    if (done) return;
    if (st.guesses.some((g) => g.id === c.id)) return setBad(`You already tried ${c.name}`);
    setBad('');
    const gs = [...st.guesses, { id: c.id }];
    const w = c.id === target.id;
    const finished = w || gs.length >= max;
    save({ guesses: gs }, finished, w, w ? `Found in ${gs.length} of ${max}` : finished ? `It was ${target.name}` : `${gs.length} of ${max} guesses so far`);
  };
  return (
    <GameFrame
      title="Clues"
      meta={<span className="num">{st.guesses.length} of {max}</span>}
      progress={st.guesses.length / max}
      onClose={exit}
      footer={
        done ? (
          <EndFooter cfg={cfg} exit={exit} again={again}>
            <Feedback tone={won ? 'good' : 'bad'}>{won ? <>Found <b><W hint="country">{target.name}</W></b> in {rows.length}</> : <>It was <b><W hint="country">{target.name}</W></b></>}</Feedback>
          </EndFooter>
        ) : loaded ? (
          <>
            {bad && <div className="flash bad">{bad}</div>}
            <button className="btn block" onClick={() => setPicking(true)}><Icon name="target" /> Pick guess {st.guesses.length + 1} of {max}</button>
            {picking && <CountryPicker data={data} tried={new Set(st.guesses.map((g) => g.id))} onPick={guess} onClose={() => setPicking(false)} />}
          </>
        ) : null
      }
    >
      <Prompt small q="Guess the mystery country" />
      <div className="cluegrid" role="table">
        <div className="ch" role="row">
          <span role="columnheader">Guess</span>
          <span role="columnheader">Region</span>
          <span role="columnheader">People</span>
          <span role="columnheader">Area</span>
          <span role="columnheader">Coast</span>
        </div>
        {rows.map((r) => (
          <div key={r.c.id} className={'cr' + (r.hit ? ' hit' : '')} role="row">
            <span className="nm">{r.c.name}</span>
            <span className={'cell ' + (r.region === 'same' ? 'g' : r.region === 'near' ? 'y' : 'n')} aria-label={r.region === 'same' ? 'Same region' : r.region === 'near' ? 'Same continent' : 'Different region'}>{shortRegion(r.c.subregion)}</span>
            <span className={'cell ' + (r.pop === 'same' ? 'g' : 'n')} aria-label={`People ${r.pop}`}>{r.pop === 'same' ? '=' : r.pop === 'up' ? '↑' : '↓'} <small>{fmtNum(r.c.pop)}</small></span>
            <span className={'cell ' + (r.area === 'same' ? 'g' : 'n')} aria-label={`Area ${r.area}`}>{r.area === 'same' ? '=' : r.area === 'up' ? '↑' : '↓'} <small>{fmtNum(r.c.area)}</small></span>
            <span className={'cell ' + (r.coast ? 'g' : 'n')} aria-label={r.coast ? 'Coast matches' : 'Coast differs'}>{r.c.landlocked ? 'None' : 'Yes'}</span>
          </div>
        ))}
      </div>
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Five Taps */

export function FiveTaps({ cfg, data, exit, again }: GameProps) {
  const cities = useMemo<City[]>(() => {
    // Five big cities in five different countries.
    const seen = new Set<string>();
    return shuffle(data.cities.filter((c) => c.big), seeded(cfg.daily ? `five:${cfg.daily}` : cfg.seed))
      .filter((c) => !seen.has(c.country) && !!seen.add(c.country))
      .slice(0, 5);
  }, [data, cfg]);
  const { st, save, loaded } = useDaily<{ taps: (LonLat | null)[] }>('five-taps', cfg, { taps: [] });
  const [show, setShow] = useState(false);
  const [pick, setPick] = useState<number | null>(null);
  const tapMap = useRef<MapHandle>(null);
  const i = st.taps.length;
  const done = i >= 5 && !show;
  const scores = st.taps.map((t, k) => (t ? pinScore(km(t, cities[k].at), 400) : 0));
  const total = scores.reduce((a, b) => a + b, 0);
  const [aimId, onView] = useAim(tapMap, (a) => a.hit, !show && !done);
  const scene = useMemo(() => {
    const pins: Pin[] = [];
    const lines: { coords: LonLat[]; color: string; width: number; dash: number[] }[] = [];
    if (done) {
      st.taps.forEach((t, k) => {
        if (pick !== null && pick !== k) return;
        pins.push({ at: cities[k].at, kind: 'dot' as const, color: GOOD, label: cities[k].name });
        if (t) {
          pins.push({ at: t, kind: pick === k ? ('pin' as const) : ('dot' as const), color: HI });
          lines.push({ coords: [t, cities[k].at] as LonLat[], color: '#18222E', width: pick === k ? 2 : 1.5, dash: [4, 4] });
        }
      });
    } else if (show && i > 0) {
      const c = cities[i - 1];
      const t = st.taps[i - 1];
      if (t) pins.push({ at: t, kind: 'pin' as const, color: HI });
      pins.push({ at: c.at, kind: 'dot' as const, color: GOOD, label: c.name });
      if (t) lines.push({ coords: [t, c.at] as LonLat[], color: '#18222E', width: 2, dash: [5, 5] });
    }
    return merge({ borders: true, adm1: true, pins, lines }, !show && !done ? aimCountry(aimId) : {});
  }, [show, st.taps, done, pick, aimId]);
  if (!loaded) return <GameFrame title="Five Taps" onClose={exit}><div className="center" style={{ flex: 1 }}><div className="spin" /></div></GameFrame>;
  // While the last answer shows, keep naming that city, not the next one.
  const cur = show && i > 0 ? cities[i - 1] : cities[Math.min(i, 4)];
  const confirm = () => {
    const m = tapMap.current;
    if (!m) return;
    const at = m.view().center;
    const taps = [...st.taps, at];
    const tot = taps.reduce((a, t, k) => a + (t ? pinScore(km(t, cities[k].at), 400) : 0), 0);
    save({ taps }, taps.length >= 5, true, `${tot} of 500 points`);
    setShow(true);
    m.fitPoints(at, cities[taps.length - 1].at);
  };
  const review = (k: number) => {
    const m = tapMap.current;
    if (pick === k) {
      setPick(null);
      if (m) m.flyTo(m.view().center, 1, 700);
      return;
    }
    setPick(k);
    const t = st.taps[k];
    if (m) t ? m.fitPoints(t, cities[k].at) : m.flyTo(cities[k].at, 3, 700);
  };
  const last = i > 0 ? { c: cities[i - 1], d: st.taps[i - 1] ? km(st.taps[i - 1]!, cities[i - 1].at) : 0, s: scores[i - 1] } : null;
  const ids = byId(data);
  const placing = !show && !done;
  return (
    <GameFrame
      title="Five Taps"
      float
      score={<span className="num">{total} pts</span>}
      meta={<span className="num">{Math.min(show ? i : i + 1, 5)} of 5</span>}
      progress={Math.min(5, i) / 5}
      onClose={exit}
      fixed
      footer={
        done ? (
          <EndFooter cfg={cfg} exit={exit} again={again}>
            <div className="reviewlist">
              {cities.map((c, k) => {
                const t = st.taps[k];
                return (
                  <button key={c.name + k} className={pick === k ? 'on' : ''} onClick={() => review(k)} aria-pressed={pick === k}>
                    <span className="n">{k + 1}</span>
                    <span className="grow">{c.name}</span>
                    <span className="muted num">{t ? fmtKm(km(t, c.at)) : 'no pin'}</span>
                    <span className="pts num">{scores[k]}</span>
                  </button>
                );
              })}
            </div>
          </EndFooter>
        ) : show && last ? (
          <>
            <Feedback tone={last.s >= 50 ? 'good' : 'bad'} icon="pin"><span><b><W hint="city">{last.c.name}</W></b>: {fmtKm(last.d)} off · <b>{last.s}</b> points</span></Feedback>
            <button className="btn block" onClick={() => { setShow(false); const m = tapMap.current; if (m) m.flyTo(m.view().center, 0.95, 700); }}>{i >= 5 ? 'See your score' : <>Next city <Icon name="next" /></>}</button>
          </>
        ) : (
          <button className="btn block amber" onClick={confirm}><Icon name="pin" /> Place pin</button>
        )
      }
    >
      {done ? (
        <div className="scorehead">
          <Ring value={total / 500} size={52} />
          <div className="grow">
            <div className="title num">{total} of 500</div>
            <div className="muted">Tap a city to see your pin</div>
          </div>
        </div>
      ) : (
        <Prompt q={`${cur.name}, ${ids.get(cur.country)?.name}`} />
      )}
      <GameMap
        ref={tapMap}
        scene={scene}
        onView={onView}
        overlay={placing ? <Crosshair /> : undefined}
        onTap={(p) => {
          const m = tapMap.current;
          if (placing && m) m.flyTo(p, m.view().zoom, 350);
        }}
        label={done ? 'World map showing your pins and the cities' : 'World map for placing pins. Move the map so the crosshair sits on the city.'}
      />
    </GameFrame>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { Rating } from 'ts-fsrs';
import { GameFrame, Prompt, Feedback, AnswerBox, Choices, Flag, useLetterHint, usePickHint, HintButton, HintLine } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { useShapes } from '../data/useAtlas';
import { theName } from '../data/atlas';
import { type Item } from '../data/sets';
import { record } from '../store/progress';
import { useSettings } from '../store/settings';
import { seeded, choiceList } from '../lib/rand';
import { matches } from '../data/match';
import { merge, highlight, GOOD, BAD, HI } from '../map/scenes';
import type { MapHandle } from '../map/MapView';
import { GameMap, itemBox, poolScene, resolveTap, unionBox, REGION_BOX, Crosshair, useAim, aimPart } from './mapkit';
import { poolFor, roundItems, useRound, Summary, itemRegion, type GameProps, type GameConfig, type Result, cfgBox, cfgLabel } from './common';
import { packMeta } from '../data/packs';
import { W } from '../wiki/Wiki';
import { hintFor } from '../wiki/wiki';

const NOUN: Record<string, string> = {
  countries: 'country', capitals: 'capital', flags: 'country', provinces: 'province or state', seas: 'sea', straits: 'strait', lakes: 'lake', rivers: 'river', ranges: 'mountain range', islands: 'island or peninsula', deserts: 'desert or plain', cities: 'city',
  peaks: 'mountain',
};

/** The word for one place: from a pack's own set name where it has one. */
function nounFor(cfg: GameConfig) {
  const m = cfg.pack ? packMeta(cfg.pack) : undefined;
  const s = m?.sets.find((x) => x.key === cfg.packSet);
  if (s && m?.group !== 'world' && /^(provinces|countries)$/.test(s.base)) {
    const one = (w: string) => w.replace(/ies$/, 'y').replace(/(ces|tes|ns|ts|ds|es|ries)$/, (x) => x.slice(0, -1)).replace(/s$/, '');
    const words = s.label.split(' and ').map((w) => w.split(' ').map(one).join(' '));
    const t = words.join(' or ');
    return /^(Irish|Alpine)/.test(t) ? t : t[0].toLowerCase() + t.slice(1);
  }
  return NOUN[cfg.set] ?? 'place';
}

/* ------------------------------------------------------------ Name Them All */

export function NameAll({ cfg, data, exit, again }: GameProps) {
  const s = useSettings();
  const pool = useMemo(() => poolFor(data, cfg), [data, cfg]);
  const world = useMemo(() => (cfg.region && !cfg.pack ? poolFor(data, { ...cfg, region: undefined }) : pool), [data, cfg, pool]);
  const [found, setFound] = useState<Set<string>>(new Set());
  const [state, setState] = useState<'good' | 'bad' | undefined>();
  const [last, setLast] = useState<string>('');
  const [gaveUp, setGaveUp] = useState(false);
  const [showList, setShowList] = useState(false);
  const [t0] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const map = useRef<MapHandle>(null);
  const done = gaveUp || found.size === pool.length;
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [done]);
  const secs = Math.floor((now - t0) / 1000);
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const remaining = useMemo(() => pool.filter((p) => !found.has(p.key)), [pool, found]);
  // A hint first marks one missing place on the map, then spells it out
  const hint = usePickHint(remaining);
  const scene = useMemo(
    () => merge(poolScene(pool, data, (it) => (found.has(it.key) ? GOOD : gaveUp ? BAD : it.name === hint.name ? HI : undefined), !!(cfg.region || cfg.pack))),
    [pool, found, gaveUp, data, hint.name],
  );

  const submit = (_it: Item | null, raw: string) => {
    const exact = remaining.filter((p) => matches(raw, p, false));
    const hits = exact.length ? exact : remaining.filter((p) => matches(raw, p));
    if (hits.length) {
      const nf = new Set(found);
      hits.forEach((h) => {
        nf.add(h.key);
        record(h.key, true);
      });
      setFound(nf);
      setState('good');
      setLast(hits.map((h) => h.name).join(', '));
      if (hits.length === 1 && hits[0].shape !== 'country') map.current?.fitBox(itemBox(hits[0], 600));
    } else {
      const already = pool.find((p) => found.has(p.key) && matches(raw, p));
      setState('bad');
      const elsewhere = !already && cfg.region && !cfg.pack ? world.find((p) => matches(raw, p, false)) : undefined;
      setLast(already ? `${already.name} is already on the map` : elsewhere ? `${elsewhere.name} isn't in ${cfg.region}` : '');
    }
    setTimeout(() => setState(undefined), 600);
  };

  if (done && gaveUp && showList) {
    const results: Result[] = pool.map((p) => ({ name: p.name, ok: found.has(p.key) })).sort((a, b) => Number(b.ok) - Number(a.ok));
    return <Summary title="Name Them All" results={results} exit={exit} again={again} score={{ value: `${found.size} of ${pool.length}`, label: `Named in ${clock}` }} />;
  }
  const label = cfgLabel(cfg);
  return (
    <GameFrame
      title={label}
      meta={<span className="num">{found.size}/{pool.length} · {clock}</span>}
      progress={found.size / pool.length}
      onClose={exit}
      fixed
      footer={
        done && gaveUp ? (
          <>
            <Feedback tone="info">You named <b>{found.size} of {pool.length}</b>. The ones you missed are in red</Feedback>
            <div className="row">
              <button className="btn ghost" onClick={() => setShowList(true)}>See the list</button>
              <button className="btn" onClick={again}><Icon name="refresh" /> Play again</button>
            </div>
          </>
        ) : done ? (
          <>
            <Feedback tone="good" icon="trophy">All {pool.length} named in <b>{clock}</b></Feedback>
            <div className="row">
              <button className="btn ghost" onClick={exit}>Done</button>
              <button className="btn" onClick={again}><Icon name="refresh" /> Play again</button>
            </div>
          </>
        ) : (
          <>
            {last && <div className={'flash ' + (state ?? '')}>{state === 'good' ? <Icon name="check" size={18} /> : null}{last}</div>}
            <HintLine hint={hint} />
            <AnswerBox
              pool={remaining}
              onSubmit={submit}
              state={state}
              hintText={hint.text}
              placeholder={`Name a${/^[aeiouAEIOU]/.test(nounFor(cfg)) ? 'n' : ''} ${nounFor(cfg)}`}
              extra={
                <>
                  {s.hints && <HintButton hint={hint} />}
                  <button className="btn ghost" style={{ padding: '0 14px' }} onClick={() => setGaveUp(true)}>Give up</button>
                </>
              }
            />
          </>
        )
      }
    >
      <GameMap ref={map} scene={scene} box={cfgBox(cfg, (r) => REGION_BOX[r], pool, unionBox) ?? unionBox(pool)} label="Map of the places you have named" />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ Find It */

export function FindIt({ cfg, data, exit, again }: GameProps) {
  const shapes = useShapes();
  const [qs] = useState(() => roundItems(data, cfg, seeded(cfg.seed)));
  const pool = useMemo(() => poolFor(data, cfg), [data, cfg]);
  const r = useRound(qs);
  const [tapped, setTapped] = useState<Item | null>(null);
  const [tries, setTries] = useState(0);
  const [hits, setHits] = useState<Map<string, boolean>>(new Map());
  const map = useRef<MapHandle>(null);
  const box = useMemo(() => cfgBox(cfg, (r) => REGION_BOX[r], pool, unionBox), [pool, cfg]);
  const [outside, setOutside] = useState('');
  const [hinted, setHinted] = useState(false);
  const settings = useSettings();
  // what sits under the crosshair, by item key
  const [aimKey, onView] = useAim(map, (a) => resolveTap(a.at, a.hit, pool, shapes, a.zoom).it?.key, !r.result);
  const aimed = aimKey ? pool.find((x) => x.key === aimKey) ?? null : null;

  const scene = useMemo(() => {
    const base = poolScene(
      pool,
      data,
      (it) => {
        const h = hits.get(it.key);
        return h === undefined ? undefined : h ? '#86C5B6' : '#F2C46D';
      },
      !!(cfg.region || cfg.pack),
    );
    const parts = [base];
    if (r.result && r.q) {
      parts.push(highlight(r.q, r.result.ok ? GOOD : HI, { label: true }));
      if (tapped && !r.result.ok && tapped.key !== r.q.key) parts.push(highlight(tapped, BAD));
    } else {
      if (tapped && r.q) parts.push(highlight(tapped, BAD));
      if (aimed && aimed.key !== tapped?.key) parts.push(aimPart(aimed));
    }
    return merge(...parts);
  }, [pool, data, hits, r.result, r.q, tapped, aimed]);

  if (r.done) return <Summary title="Find It" results={r.results} exit={exit} again={again} />;
  const q = r.q!;
  const finish = (ok: boolean, grade?: 1 | 2 | 3 | 4) => {
    record(q.key, ok, grade);
    setHits((h) => new Map(h).set(q.key, ok));
    r.answer({ name: q.name, ok });
    if (!ok) setTimeout(() => map.current?.fitBox(itemBox(q, 900)), 250);
  };
  const advance = () => {
    setOutside('');
    setTapped(null);
    setTries(0);
    setHinted(false);
    r.next();
  };
  // A tap moves the crosshair there; the button picks what is under it.
  const onTap = (p: [number, number]) => {
    const m = map.current;
    if (!r.result && m) m.flyTo(p, m.view().zoom, 300);
  };
  const choose = () => {
    const m = map.current;
    if (r.result || !m) return;
    const a = m.aim();
    const { it } = resolveTap(a.at, a.hit, pool, shapes, m.view().zoom);
    const hit = a.hit;
    if (!it) {
      const name = hit ? data.countries.find((c) => c.id === hit)?.name : undefined;
      setOutside(name ? `${name} isn't part of this round` : 'Nothing to find there. Try zooming in');
      return;
    }
    setOutside('');
    if (it.key === q.key) finish(true, tries === 0 && !hinted ? Rating.Good : Rating.Hard);
    else {
      setTapped(it);
      // one more go before the answer is shown
      if (tries >= 1) finish(false);
      else setTries(1);
    }
  };
  const noun = nounFor(cfg);
  return (
    <GameFrame
      title="Find It"
      float
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>
              {r.result.ok ? <>That's <b><W hint={hintFor(q.set)}>{q.name}</W></b></> : <><b><W hint={hintFor(q.set)}>{q.name}</W></b> is shown in orange{tapped ? <>. You tapped {tapped.name}</> : null}</>}
            </Feedback>
            <button className="btn block" onClick={advance}>Next <Icon name="next" /></button>
          </>
        ) : (
          <>
            {tapped ? <Feedback tone="bad">That's {tapped.name}. One more try</Feedback> : outside ? <Feedback tone="info">{outside}</Feedback> : hinted && q.country ? <Feedback tone="info" icon="hint">It's {cfg.set === 'capitals' ? 'the capital of' : 'in'} {theName(q.country.name)}</Feedback> : null}
            <div className="row">
              <button className="btn ghost" onClick={() => finish(false)}>Show me</button>
              {settings.hints && q.country && cfg.set !== 'countries' && !hinted && (
                <button className="btn ghost" style={{ flex: 'none', width: 56, padding: 0 }} aria-label="Show a hint" onClick={() => setHinted(true)}><Icon name="hint" /></button>
              )}
              <button className="btn" disabled={!aimed} onClick={choose}><Icon name="target" /> Pick</button>
            </div>
          </>
        )
      }
    >
      <Prompt q={<>Find {q.name}</>} hint={`Put the crosshair on the ${noun}`} />
      <GameMap ref={map} scene={scene} onTap={onTap} onView={onView} box={box} overlay={r.result ? undefined : <Crosshair />} label={`Map. Move it so the crosshair sits on ${q.name}`} />
    </GameFrame>
  );
}

/* ------------------------------------------------------------ shared answer step */


function distractorsFor(q: Item, pool: Item[], data: Parameters<typeof itemRegion>[0]) {
  const reg = itemRegion(data, q);
  const same = pool.filter((p) => p.key !== q.key && itemRegion(data, p) === reg);
  return same.length >= 6 ? same : pool.filter((p) => p.key !== q.key);
}

function AnswerStep({
  q,
  pool,
  answerPool,
  data,
  onDone,
  noun,
  label,
}: {
  q: Item;
  pool: Item[];
  answerPool: Item[];
  data: Parameters<typeof itemRegion>[0];
  onDone: (ok: boolean, hinted: boolean, given: string) => void;
  noun: string;
  label: (it: Item) => string;
}) {
  const s = useSettings();
  const hint = useLetterHint(label(q));
  const [bad, setBad] = useState<string>('');
  const [state, setState] = useState<'bad' | undefined>();
  const opts = useMemo(() => choiceList(q, distractorsFor(q, pool, data), 4, Math.random), [q]);
  if (s.answers === 'choices')
    return <Choices options={opts} label={(o) => label(o)} onPick={(o) => onDone(o.key === q.key, false, label(o))} columns={1} />;
  const answerables = answerPool.map((it) => ({ ...it, name: label(it), alt: it.alt }));
  return (
    <>
      {bad && <div className="flash bad">{bad}</div>}
      <HintLine hint={hint} />
      <AnswerBox
        pool={answerables}
        state={state}
        hintText={hint.text}
        placeholder={`Type the ${noun}`}
        onSubmit={(it, raw) => {
          if (!it) {
            setBad(`No ${noun} called “${raw.trim()}”. Try again`);
            setState('bad');
            setTimeout(() => setState(undefined), 500);
            return;
          }
          onDone(it.key === q.key || matches(raw, { name: label(q), alt: q.alt }), hint.k > 0, it.name);
        }}
        extra={s.hints ? <HintButton hint={hint} /> : undefined}
      />
    </>
  );
}

/* ------------------------------------------------------------ Flag Call */

export function FlagCall({ cfg, data, exit, again }: GameProps) {
  const [qs] = useState(() => roundItems(data, { ...cfg, set: 'flags' }, seeded(cfg.seed)));
  const pool = useMemo(() => poolFor(data, { ...cfg, set: 'flags' }), [data, cfg]);
  const all = useMemo(() => poolFor(data, { set: 'flags', territories: true }), [data]);
  const r = useRound(qs);
  if (r.done) return <Summary title="Flag Call" results={r.results} exit={exit} again={again} />;
  const q = r.q!;
  const done = (ok: boolean, hinted: boolean, given: string) => {
    record(q.key, ok, ok ? (hinted ? Rating.Hard : Rating.Good) : Rating.Again);
    r.answer({ name: q.name, ok, detail: ok ? undefined : given });
  };
  return (
    <GameFrame
      title="Flag Call"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>{r.result.ok ? <>Yes, <b><W hint="country">{q.name}</W></b></> : <>This is the flag of <b><W t={q.name} hint="country">{theName(q.name)}</W></b></>}</Feedback>
            <button className="btn block" onClick={r.next}>Next <Icon name="next" /></button>
          </>
        ) : (
          <AnswerStep key={q.key} q={q} pool={pool} answerPool={all} data={data} noun="country" label={(it) => it.name} onDone={done} />
        )
      }
    >
      <Prompt small q="Whose flag is this?" />
      <div className={'flagstage' + (r.result ? ' answered' : '')}>
        <div className="sp" />
        <div className="flagbox">
          <Flag iso2={q.country!.iso2} width={280} alt="A flag to name" />
        </div>
        <div className="mapslot">{r.result && <MiniMap it={q} data={data} />}</div>
      </div>
    </GameFrame>
  );
}

function MiniMap({ it, data }: { it: Item; data: GameProps['data'] }) {
  const scene = useMemo(() => merge({ borders: true }, highlight(it, GOOD)), [it]);
  void data;
  return (
    <div className="minimap">
      <GameMap key={it.key} scene={scene} projection="globe" center={it.at} zoom={it.size > 900 ? 1.1 : it.size > 300 ? 2 : it.size > 120 ? 3.5 : it.size > 25 ? 5 : 9} controls={false} label={`${it.name} on the globe`} />
    </div>
  );
}

/* ------------------------------------------------------------ Capital Call */

export function CapitalCall({ cfg, data, exit, again }: GameProps) {
  const [qs] = useState(() => roundItems(data, { ...cfg, set: 'capitals' }, seeded(cfg.seed)));
  const pool = useMemo(() => poolFor(data, { ...cfg, set: 'capitals' }), [data, cfg]);
  const all = useMemo(() => poolFor(data, { set: 'capitals', territories: true }), [data]);
  const r = useRound(qs);
  if (r.done) return <Summary title="Capital Call" results={r.results} exit={exit} again={again} />;
  const q = r.q!;
  const c = q.country!;
  const done = (ok: boolean, hinted: boolean, given: string) => {
    record(q.key, ok, ok ? (hinted ? Rating.Hard : Rating.Good) : Rating.Again);
    r.answer({ name: `${q.name}, ${c.name}`, ok, detail: ok ? undefined : given });
  };
  const country = data.countries.find((x) => x.id === q.id)!;
  const countryItem: Item = { ...q, set: 'countries', shape: 'country', at: country.at, name: country.name };
  return (
    <GameFrame
      title="Capital Call"
      meta={<span className="num">{r.i + 1} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>{r.result.ok ? <>Yes, <b><W hint="city">{q.name}</W></b></> : <>The capital is <b><W hint="city">{q.name}</W></b></>}</Feedback>
            <button className="btn block" onClick={r.next}>Next <Icon name="next" /></button>
          </>
        ) : (
          <AnswerStep key={q.key} q={q} pool={pool} answerPool={all} data={data} noun="capital" label={(it) => it.name} onDone={done} />
        )
      }
    >
      <div className="row" style={{ padding: '4px 20px 0' }}>
        <Flag iso2={c.iso2} width={56} alt="" />
        <Prompt q={<>Capital of {c.name}?</>} />
      </div>
      <div className="minimap tall">
        <CapitalMap it={countryItem} cap={r.result ? q : null} />
      </div>
    </GameFrame>
  );
}

function CapitalMap({ it, cap }: { it: Item; cap: Item | null }) {
  const scene = useMemo(() => merge({ borders: true }, highlight(it, '#F2C46D'), cap ? { pins: [{ at: cap.at, color: GOOD, kind: 'pin' as const, label: cap.name }] } : {}), [it, cap]);
  return <GameMap key={it.key} scene={scene} box={itemBox(it, 500)} controls={false} label={`${it.name} on the map`} />;
}


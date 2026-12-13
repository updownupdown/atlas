import { useEffect, useMemo, useRef, useState } from 'react';
import { Rating } from 'ts-fsrs';
import { GameFrame, Prompt, Feedback, AnswerBox, Choices, useLetterHint, HintButton, HintLine } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { setDef, type Item } from '../data/sets';
import { record } from '../store/progress';
import { useSettings } from '../store/settings';
import { seeded, choiceList } from '../lib/rand';
import { merge, highlight, GOOD, BAD } from '../map/scenes';
import type { MapHandle } from '../map/MapView';
import { GameMap, itemBox, Crosshair } from './mapkit';
import { neighboursOf } from './mapgames';
import { poolFor, roundItems, useRound, Summary, type GameProps } from './common';
import { W } from '../wiki/Wiki';
import { hintFor } from '../wiki/wiki';

/* ------------------------------------------------------------ Zoom Out */

/** Points for a right answer in each view, closest first. */
export const ZOOM_POINTS = [100, 70, 45, 25, 10];

/** How wide each view is, in km, from closest to widest. */
export function zoomViews(it: Item): number[] {
  // the map can't zoom in much closer than about 250 km across on a phone
  const base = it.shape === 'point' || it.set === 'cities' || it.set === 'capitals' ? 250 : Math.max(250, Math.min(800, it.size * 0.8));
  return [1, 1.8, 3.2, 6, 11].map((f) => Math.min(9000, Math.round((base * f) / 10) * 10));
}

/** A box about `w` km across, centred on a point. */
export function boxAround(at: [number, number], w: number): [number, number, number, number] {
  const dy = w / 2 / 111;
  const dx = dy / Math.max(0.2, Math.cos((at[1] * Math.PI) / 180));
  return [at[0] - dx, Math.max(-85, at[1] - dy), at[0] + dx, Math.min(85, at[1] + dy)];
}

export function ZoomOut({ cfg, data, exit, again }: GameProps) {
  const s = useSettings();
  const pool = useMemo(() => poolFor(data, cfg), [data, cfg]);
  const [qs] = useState(() => roundItems(data, cfg, seeded(cfg.seed)));
  const r = useRound(qs);
  const [view, setView] = useState(0);
  const [tried, setTried] = useState<string[]>([]);
  const [bad, setBad] = useState('');
  const [total, setTotal] = useState(0);
  const map = useRef<MapHandle>(null);
  const q = r.q;
  const hint = useLetterHint(q?.name);
  const views = useMemo(() => (q ? zoomViews(q) : []), [q]);
  const opts = useMemo(() => (q ? choiceList(q, neighboursOf(q, pool, 8, Math.random), 4, Math.random) : []), [q, pool]);
  // rivers and lakes drawn faintly, so the plain map has something to read too
  const water = useMemo(
    () => ({
      physical: [
        ...(data.layers.rivers ?? []).map((p) => ({ id: p.id, stroke: '#7FB2D3', width: 1.4 })),
        ...(data.layers.lakes ?? []).map((p) => ({ id: p.id, fill: '#C8E2EE', stroke: '#7FB2D3', width: 1 })),
      ],
    }),
    [data],
  );
  // borders only show in the last two views, as a bit of extra help
  const scene = useMemo(() => {
    if (!q) return merge({});
    if (r.result) return merge({ borders: true, relief: true }, water, highlight(q, r.result.ok ? GOOD : BAD, { label: true, fillAlpha: 0.3 }));
    return merge({ borders: view >= 3, relief: true }, water);
  }, [q, r.result, view, water]);

  // widen the view after each wrong guess, and frame the answer at the end
  useEffect(() => {
    if (!q || r.result) return;
    map.current?.fitBox(boxAround(q.at, views[view]), view === 0 ? 0 : 700);
  }, [view, q, r.result, views]);
  useEffect(() => {
    if (q && r.result) setTimeout(() => map.current?.fitBox(itemBox(q, Math.max(80, views[Math.min(view, 4)] / 3)), 700), 50);
  }, [r.result]);

  if (r.done)
    return <Summary title="Zoom Out" results={r.results} exit={exit} again={again} score={{ value: `${total} points`, label: `out of ${r.total * 100}` }} />;
  const it = q!;
  const noun = it.set === 'capitals' ? 'capital' : it.set === 'cities' ? 'city' : it.kind.toLowerCase();
  const finish = (ok: boolean) => {
    const pts = ok ? Math.round(ZOOM_POINTS[view] * (hint.used ? 0.5 : 1)) : 0;
    setTotal((t) => t + pts);
    record(it.key, ok, ok ? (view > 1 || hint.used ? Rating.Hard : Rating.Good) : Rating.Again);
    r.answer({ name: it.name, ok, detail: ok ? `view ${view + 1}` : undefined, score: pts });
  };
  const guess = (x: Item | null, raw: string) => {
    if (!x) return setBad(`Nothing called “${raw.trim()}” in ${setDef(cfg.set).label.toLowerCase()}. Try again`);
    setBad('');
    if (x.key === it.key) return finish(true);
    setTried((t) => [...t, x.name]);
    if (view >= 4) return finish(false);
    setView((v) => v + 1);
  };
  const next = () => {
    setView(0);
    setTried([]);
    setBad('');
    r.next();
  };
  const across = views[view];
  return (
    <GameFrame
      title="Zoom Out"
      float
      score={<span className="num">{total} pts</span>}
      meta={<span className="num">{Math.min(r.i + 1, r.total)} of {r.total}</span>}
      progress={r.progress}
      onClose={exit}
      fixed
      footer={
        r.result ? (
          <>
            <Feedback tone={r.result.ok ? 'good' : 'bad'}>
              {r.result.ok ? (
                <>Yes, <b><W hint={hintFor(cfg.set)}>{it.name}</W></b>, in view {view + 1} · <b>{r.result.score}</b> points</>
              ) : (
                <>It was <b><W hint={hintFor(cfg.set)}>{it.name}</W></b></>
              )}
            </Feedback>
            <button className="btn block" onClick={next}>Next <Icon name="next" /></button>
          </>
        ) : s.answers === 'choices' ? (
          <Choices key={`${it.key}-${view}`} options={opts.filter((o) => !tried.includes(o.name))} label={(o) => o.name} onPick={(o) => guess(o, o.name)} columns={2} />
        ) : (
          <>
            {bad && <div className="flash bad">{bad}</div>}
            <HintLine hint={hint} />
            <AnswerBox key={it.key} pool={pool} hintText={hint.text} placeholder={`Name the ${noun}`} onSubmit={guess} extra={s.hints ? <HintButton hint={hint} /> : undefined} />
          </>
        )
      }
    >
      <Prompt
        small
        q={r.result ? it.name : `Which ${noun} is under the crosshair?`}
        hint={
          r.result
            ? undefined
            : tried.length
              ? `Not ${tried.join(', ')} · view ${view + 1} of 5, ${Math.round(across)} km across`
              : `View 1 of 5, ${Math.round(across)} km across. Each wrong guess widens the view`
        }
      />
      <GameMap
        key={it.key}
        ref={map}
        scene={scene}
        box={boxAround(it.at, views[0])}
        interactive={!!r.result}
        label="Unlabelled close view of the map"
        overlay={r.result ? undefined : <Crosshair />}
      />
    </GameFrame>
  );
}

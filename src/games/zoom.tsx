import { useEffect, useMemo, useRef, useState } from 'react';
import { Rating } from 'ts-fsrs';
import { GameFrame, Prompt, Feedback, Choices } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { type Item } from '../data/sets';
import { record } from '../store/progress';
import { seeded } from '../lib/rand';
import { merge, highlight, GOOD, BAD } from '../map/scenes';
import type { MapHandle } from '../map/MapView';
import { GameMap, itemBox, Crosshair } from './mapkit';
import { closeChoices } from './close';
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
  const pool = useMemo(() => poolFor(data, cfg), [data, cfg]);
  const [qs] = useState(() => roundItems(data, cfg, seeded(cfg.seed)));
  const r = useRound(qs);
  const [view, setView] = useState(0);
  const [tried, setTried] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const map = useRef<MapHandle>(null);
  const q = r.q;
  const views = useMemo(() => (q ? zoomViews(q) : []), [q]);
  // six choices, since each wrong guess takes one away as the view widens
  const opts = useMemo(() => (q ? closeChoices(q, pool, 6, data) : []), [q, pool]);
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
    if (!q || !r.result) return;
    const t = window.setTimeout(() => map.current?.fitBox(itemBox(q, Math.max(80, views[Math.min(view, 4)] / 3)), 700), 50);
    return () => clearTimeout(t);
  }, [r.result, q, view, views]);

  if (r.done)
    return <Summary title="Zoom Out" results={r.results} exit={exit} again={again} score={{ value: `${total} points`, label: `out of ${r.total * 100}` }} />;
  const it = q!;
  const noun = it.set === 'capitals' ? 'capital' : it.set === 'cities' ? 'city' : it.kind.toLowerCase();
  const elev = it.place?.elev ? ` · ${it.place.elev.toLocaleString()} m` : '';
  const finish = (ok: boolean) => {
    const pts = ok ? ZOOM_POINTS[view] : 0;
    setTotal((t) => t + pts);
    record(it.key, ok, ok ? (view > 1 ? Rating.Hard : Rating.Good) : Rating.Again);
    r.answer({ name: it.name, ok, detail: ok ? `view ${view + 1}` : undefined, score: pts });
  };
  const guess = (x: Item) => {
    if (x.key === it.key) return finish(true);
    setTried((t) => [...t, x.name]);
    if (view >= 4) return finish(false);
    setView((v) => v + 1);
  };
  const next = () => {
    setView(0);
    setTried([]);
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
                <>Yes, <b><W hint={hintFor(cfg.set)}>{it.name}</W></b>, in view {view + 1} · <b>{r.result.score}</b> points{elev}</>
              ) : (
                <>It was <b><W hint={hintFor(cfg.set)}>{it.name}</W></b>{elev}</>
              )}
            </Feedback>
            <button className="btn block" onClick={next}>Next <Icon name="next" /></button>
          </>
        ) : (
          <Choices key={`${it.key}-${view}`} options={opts.filter((o) => !tried.includes(o.name))} label={(o) => o.name} onPick={guess} columns={2} />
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
              : `View 1 of 5, ${Math.round(across)} km across`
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

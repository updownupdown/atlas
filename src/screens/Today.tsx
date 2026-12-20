import { useMemo } from 'react';
import { items } from '../data/sets';
import { useData } from '../data/useAtlas';
import { counts, useProgressVersion } from '../store/progress';
import { useSettings } from '../store/settings';
import { Icon } from '../ui/Icon';
import { MasteryBar } from '../ui/kit';
import { go } from '../lib/router';
import { useDailyStatus, today, prettyDate } from '../store/daily';
import type { AtlasData } from '../data/atlas';
import { REGIONS, GAMES } from '../games/registry';
import { openSettings } from './Settings';

/** Today: the day's shared puzzles and a suggestion for what to explore next. */
export function Today() {
  const data = useData()!;
  const settings = useSettings();
  const v = useProgressVersion();
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Today</h1>
          <p>{prettyDate(today())}</p>
        </div>
        <button className="iconbtn" aria-label="Settings" onClick={openSettings}>
          <Icon name="sliders" />
        </button>
      </div>
      <DailyList />
      <NextUp data={data} territories={settings.territories} v={v} />
    </div>
  );
}

function NextUp({ data, territories, v }: { data: AtlasData; territories: boolean; v: number }) {
  const next = useMemo(() => {
    const all = items(data, 'countries', territories);
    let best: { region: string; known: number; total: number; c: ReturnType<typeof counts>; score: number } | null = null;
    for (const r of REGIONS) {
      const list = all.filter((it) => it.country!.region === r);
      if (!list.length) continue;
      const c = counts(list.map((it) => it.key));
      const known = c.known + c.mastered;
      const started = c.learning + known > 0;
      const left = (list.length - known) / list.length;
      // keep going where you started, otherwise the region with the most to discover
      const score = left > 0 ? (started ? 2 : 1) + left : 0;
      if (!best || score > best.score) best = { region: r, known, total: list.length, c, score };
    }
    return best;
  }, [data, territories, v]);
  if (!next) return null;
  return (
    <div className="section">
      <h2>Next up</h2>
      <div className="card">
        <div className="row">
          <span className="ic big" style={{ background: 'var(--sea-soft)', color: 'var(--sea)' }}>
            <Icon name="target" />
          </span>
          <div className="grow">
            <div style={{ fontSize: 18, fontWeight: 600 }}>Countries of {next.region}</div>
            <div className="muted num" style={{ marginBottom: 6 }}>
              {next.known} of {next.total} known
            </div>
            <MasteryBar c={next.c} total={next.total} />
          </div>
        </div>
        <button className="btn block" style={{ marginTop: 14 }} onClick={() => go(`setup/find-it?set=countries&region=${next.region}`)}>
          Explore {next.region}
        </button>
      </div>
    </div>
  );
}

const DAILIES = GAMES.filter((g) => g.daily);

function DailyList() {
  const date = today();
  const st = useDailyStatus(DAILIES.map((g) => g.id), date);
  return (
    <div className="section">
      <h2>Puzzles</h2>
      <div className="gamelist">
        {DAILIES.map((g) => {
          const s = st[g.id] as { done: boolean; data: { summary?: string } } | undefined;
          return (
            <button key={g.id} className="gamerow" onClick={() => go(`game/${g.id}?daily=${date}`)}>
              <span className="ic" style={{ background: g.tint, color: g.ink }}>
                <Icon name={g.icon} />
              </span>
              <span className="txt">
                <b>{g.name}</b>
                <span className="d">{s?.done ? s.data?.summary ?? 'Played' : s ? 'Carry on where you left off' : g.blurb}</span>
              </span>
              {s?.done ? (
                <span className="tick" aria-label="Played">
                  <Icon name="check" size={18} />
                </span>
              ) : (
                <Icon name="next" size={20} color="var(--ink-3)" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}


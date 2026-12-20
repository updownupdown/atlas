import { useMemo, useState } from 'react';
import { useData } from '../data/useAtlas';
import { usePack, usePackIndex, allPackItems, packIcon, PACK_BLURB, type PackMeta, type PackSetMeta } from '../data/packs';
import { mastery, useProgressVersion } from '../store/progress';
import { GameMap, poolScene } from '../games/mapkit';
import { M_COLOUR } from '../games/common';
import { Icon, type IconName } from '../ui/Icon';
import { Loading, MasteryBar, Modal } from '../ui/kit';
import { go, back } from '../lib/router';
import { gameDef } from '../games/registry';
import { fold } from '../data/match';
import type { Item, SetKey } from '../data/sets';

const ZOOM_SETS: SetKey[] = ['countries', 'capitals', 'cities', 'peaks', 'lakes', 'islands'];

/** Which games can play a pack set, by the kind of place in it. */
function gamesFor(s: Pick<PackSetMeta, 'base'>, items: Item[]) {
  const shape = items[0]?.shape;
  const ids = ['find-it', 'pin-drop', 'name-all'];
  if (ZOOM_SETS.includes(s.base)) ids.push('zoom-out');
  if (shape === 'line' || (shape === 'area' && s.base !== 'provinces')) ids.push('trace-pick');
  if (s.base === 'provinces' || s.base === 'countries') ids.push('shape-up');
  return ids.map((id) => gameDef(id)!).filter(Boolean);
}

function counts(items: Item[]) {
  const c = { learning: 0, known: 0, mastered: 0 };
  for (const it of items) {
    const m = mastery(it.key);
    if (m !== 'unseen') c[m]++;
  }
  return c;
}

export function PackPage({ id }: { id: string }) {
  const data = useData();
  const index = usePackIndex();
  const meta = index?.find((p) => p.id === id);
  const { doc, err } = usePack(id);
  const pv = useProgressVersion();
  const [pick, setPick] = useState<string | null>(null);
  const sets = useMemo(() => (doc && data ? allPackItems(data, id) : []), [doc, data, id]);
  // the map shows the first set that has shapes, coloured by how well you know it
  const shown = sets.find((s) => s.items[0]?.shape !== 'point') ?? sets[0];
  const scene = useMemo(() => {
    if (!shown || !data) return {};
    return {
      ...poolScene(shown.items, data, (it) => {
        const m = mastery(it.key);
        return m === 'unseen' ? undefined : M_COLOUR[m];
      }, true),
      labels: [],
    };
  }, [shown, data, pv]);

  if (err) return <div className="page"><PackHead meta={meta} /><div className="empty">This pack could not be loaded. Check your connection and try again.</div></div>;
  if (!meta || !doc || !data) return <div className="page"><PackHead meta={meta} /><Loading /></div>;
  const all = sets.flatMap((s) => s.items);
  const c = counts(all);
  const chosen = sets.find((s) => s.set.key === pick);
  return (
    <div className="page packpage">
      <PackHead meta={meta} />
      <div className="packmap">
        <GameMap scene={scene} box={meta.box} projection={meta.group === 'world' ? 'globe' : 'flat'} controls={false} interactive={meta.group === 'world'} label={`Map of ${meta.name}`} />
      </div>
      <div className="packsum">
        <div className="grow">
          <b>{c.known + c.mastered}</b> of {all.length} places known
        </div>
        <div style={{ width: 120 }}>
          <MasteryBar c={c} total={all.length} />
        </div>
      </div>
      <div className="section">
        <h2>Sets</h2>
        <div className="gamelist">
          {sets.map(({ set, items }) => {
            const sc = counts(items);
            return (
              <button key={set.key} className="gamerow" onClick={() => setPick(set.key)}>
                <span className="ic plain" style={{ color: 'var(--sea)' }}>
                  <Icon name={packIcon(set.icon) as IconName} />
                </span>
                <span className="txt">
                  <b>{set.label}</b>
                  <span className="d">
                    {sc.known + sc.mastered} of {items.length} known
                  </span>
                </span>
                <span style={{ width: 64 }}>
                  <MasteryBar c={sc} total={items.length} />
                </span>
                <Icon name="next" size={20} color="var(--ink-3)" />
              </button>
            );
          })}
        </div>
      </div>
      {chosen && (
        <Modal title={chosen.set.label} sub={`${chosen.items.length} places in ${meta.name}`} onClose={() => setPick(null)}>
          <div className="gamelist">
            {gamesFor(chosen.set, chosen.items).map((g) => (
              <button
                key={g.id}
                className="gamerow"
                onClick={() => {
                  setPick(null);
                  go(`game/${g.id}?pack=${id}&pset=${chosen.set.key}&set=${chosen.set.base}`);
                }}
              >
                <span className="ic plain" style={{ color: g.ink }}>
                  <Icon name={g.icon} />
                </span>
                <span className="txt">
                  <b>{g.name}</b>
                  <span className="d">{g.blurb}</span>
                </span>
                <Icon name="next" size={20} color="var(--ink-3)" />
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

function PackHead({ meta }: { meta?: PackMeta }) {
  return (
    <div className="page-head center-y">
      <button className="iconbtn bare" aria-label="Back to Play" onClick={() => back('play')}>
        <Icon name="back" />
      </button>
      <div className="grow">
        <h1 className="packtitle">{meta?.name ?? 'Pack'}</h1>
        {meta && <div className="muted small">{PACK_BLURB[meta.id]}</div>}
      </div>
    </div>
  );
}

/** The packs, grouped, for the Play page. */
export function PackList({ filter }: { filter: string }) {
  const index = usePackIndex();
  if (!index) return null;
  const shown = index.filter((p) => !filter || fold(p.name + ' ' + (PACK_BLURB[p.id] ?? '')).includes(filter));
  if (!shown.length) return null;
  const groups = [
    { key: 'country', label: 'Country packs' },
    { key: 'closer', label: 'Closer looks' },
    { key: 'world', label: 'Around the world' },
  ] as const;
  return (
    <>
      {groups
        .filter((g) => shown.some((p) => p.group === g.key))
        .map((g) => (
          <div className="section" key={g.key}>
            <h2>{g.label}</h2>
            <div className="packgrid">
              {shown
                .filter((p) => p.group === g.key)
                .map((p) => (
                  <button key={p.id} className="packcard" onClick={() => go(`pack/${p.id}`)}>
                    <b>{p.name}</b>
                    <span className="d">{PACK_BLURB[p.id]}</span>
                    <span className="n">{p.sets.reduce((a, s) => a + s.n, 0)} places</span>
                  </button>
                ))}
            </div>
          </div>
        ))}
    </>
  );
}

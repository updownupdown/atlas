import { useEffect, useMemo, useRef, useState } from 'react';
import { GAMES, FAMILIES, gameDef, type GameDef } from '../games/registry';
import { CURATED, CURATED_GROUPS, curatedItems, type CuratedDef } from '../data/curated';
import { useData } from '../data/useAtlas';
import { counts as masteryCounts, useProgressVersion } from '../store/progress';
import { Icon } from '../ui/Icon';
import { MasteryBar, Modal } from '../ui/kit';
import { go } from '../lib/router';
import { fold } from '../data/match';
import { PackList } from './Pack';
import { PACK_BLURB, usePackIndex } from '../data/packs';
import { openSettings } from './Settings';

export function GameRow({ g, onClick }: { g: GameDef; onClick?: () => void }) {
  return (
    <button className="gamerow" onClick={onClick ?? (() => go(`setup/${g.id}`))}>
      <span className="ic plain" style={{ color: g.ink }}>
        <Icon name={g.icon} />
      </span>
      <span className="txt">
        <b>{g.name}</b>
        <span className="d">{g.blurb}</span>
      </span>
      <Icon name="next" size={20} color="var(--ink-3)" />
    </button>
  );
}

export function Play() {
  const data = useData()!;
  const pv = useProgressVersion();
  const packIndex = usePackIndex();
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [curatedPick, setCuratedPick] = useState<CuratedDef | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searching) input.current?.focus();
  }, [searching]);

  const fq = fold(q);
  const shown = useMemo(
    () => GAMES.filter((g) => !fq || fold(g.name + ' ' + g.blurb).includes(fq)),
    [fq],
  );
  const curatedShown = useMemo(
    () => CURATED.filter((c) => !fq || fold(c.name + ' ' + c.blurb).includes(fq)),
    [fq],
  );
  const packMatches = useMemo(
    () => !fq || (packIndex?.some((p) => fold(p.name + ' ' + (PACK_BLURB[p.id] ?? '')).includes(fq)) ?? false),
    [packIndex, fq],
  );
  const close = () => {
    setQ('');
    setSearching(false);
  };
  const activeCurated = curatedPick;
  const activeItems = useMemo(() => (activeCurated ? curatedItems(data, activeCurated.id) : []), [data, activeCurated]);

  return (
    <div className="page">
      <div className="page-head center-y">
        {searching ? (
          <label className="field grow searchfield">
            <Icon name="search" color="var(--ink-3)" />
            <span className="sr">Search games</span>
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games, quizzes and packs" autoComplete="off" enterKeyHint="search" onKeyDown={(e) => e.key === 'Escape' && close()} />
            <button className="iconbtn bare" aria-label="Close search" onClick={close}>
              <Icon name="close" size={20} />
            </button>
          </label>
        ) : (
          <>
            <h1>Play</h1>
            <div className="row" style={{ gap: 8 }}>
              <button className="iconbtn" aria-label="Search games" onClick={() => setSearching(true)}>
                <Icon name="search" />
              </button>
              <button className="iconbtn" aria-label="Settings" onClick={openSettings}>
                <Icon name="sliders" />
              </button>
            </div>
          </>
        )}
      </div>

      {CURATED_GROUPS.filter((gr) => curatedShown.some((c) => c.group === gr.key)).map((gr) => (
        <div className="section" key={gr.key}>
          <h2>{gr.label}</h2>
          <div className="packgrid">
            {curatedShown
              .filter((c) => c.group === gr.key)
              .map((c) => {
                const list = curatedItems(data, c.id);
                const mc = masteryCounts(list.map((it) => it.key));
                const known = mc.known + mc.mastered;
                void pv;
                return (
                  <button key={c.id} className="packcard curatedcard" onClick={() => setCuratedPick(c)}>
                    <span className="cc-top">
                      <span className="ic" style={{ background: c.tint, color: c.ink }}>
                        <Icon name={c.icon} size={18} />
                      </span>
                      <span className="n num">{known > 0 ? `${known}/${list.length}` : `${list.length} places`}</span>
                    </span>
                    <b>{c.name}</b>
                    <span className="d">{c.blurb}</span>
                    {known + mc.learning > 0 && (
                      <div style={{ width: '100%', marginTop: 4 }}>
                        <MasteryBar c={mc} total={list.length} />
                      </div>
                    )}
                  </button>
                );
              })}
          </div>
        </div>
      ))}

      {FAMILIES.filter((f) => shown.some((g) => g.family === f.key)).map((f) => (
        <div className="section" key={f.key}>
          <h2>{f.key === 'daily' ? 'Daily puzzles (practice)' : f.label}</h2>
          <div className="gamelist">
            {shown
              .filter((g) => g.family === f.key)
              .map((g) => (
                <GameRow key={g.id} g={g} onClick={g.daily ? () => go(`game/${g.id}?practice=1`) : undefined} />
              ))}
          </div>
        </div>
      ))}

      <PackList filter={fq} />
      {shown.length === 0 && curatedShown.length === 0 && fq && !packMatches && <div className="empty">No games or packs match “{q}”</div>}

      {activeCurated && (
        <Modal title={activeCurated.name} sub={`${activeItems.length} places · ${activeCurated.blurb}`} onClose={() => setCuratedPick(null)}>
          <div className="gamelist">
            {activeCurated.games.map((gid) => {
              const g = gameDef(gid);
              if (!g) return null;
              return (
                <button
                  key={g.id}
                  className="gamerow"
                  onClick={() => {
                    setCuratedPick(null);
                    const n = g.id === 'shape-up' ? Math.min(8, activeItems.length) : g.defaultN ? Math.min(10, activeItems.length) : 0;
                    go(`game/${g.id}?curated=${activeCurated.id}&set=${activeCurated.set}${n ? `&n=${n}` : ''}`);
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
              );
            })}
          </div>
        </Modal>
      )}
    </div>
  );
}

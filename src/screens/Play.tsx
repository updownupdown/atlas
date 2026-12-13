import { useEffect, useRef, useState } from 'react';
import { GAMES, FAMILIES, type GameDef } from '../games/registry';
import { Icon } from '../ui/Icon';
import { go } from '../lib/router';
import { fold } from '../data/match';

export function GameRow({ g, onClick }: { g: GameDef; onClick?: () => void }) {
  return (
    <button className="gamerow" onClick={onClick ?? (() => go(`setup/${g.id}`))}>
      <span className="ic" style={{ background: g.tint, color: g.ink }}>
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
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searching) input.current?.focus();
  }, [searching]);
  const fq = fold(q);
  const shown = GAMES.filter((g) => !fq || fold(g.name + ' ' + g.blurb).includes(fq));
  const close = () => {
    setQ('');
    setSearching(false);
  };
  return (
    <div className="page">
      <div className="page-head center-y">
        {searching ? (
          <label className="field grow searchfield">
            <Icon name="search" color="var(--ink-3)" />
            <span className="sr">Search games</span>
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games" autoComplete="off" enterKeyHint="search" onKeyDown={(e) => e.key === 'Escape' && close()} />
            <button className="iconbtn bare" aria-label="Close search" onClick={close}>
              <Icon name="close" size={20} />
            </button>
          </label>
        ) : (
          <>
            <h1>Play</h1>
            <button className="iconbtn" aria-label="Search games" onClick={() => setSearching(true)}>
              <Icon name="search" />
            </button>
          </>
        )}
      </div>
      {FAMILIES.filter((f) => shown.some((g) => g.family === f.key)).map((f) => (
        <div className="section" key={f.key}>
          <h2>{f.label}</h2>
          <div className="gamelist">
            {shown
              .filter((g) => g.family === f.key)
              .map((g) => (
                <GameRow key={g.id} g={g} onClick={g.daily ? () => go(`game/${g.id}?practice=1`) : undefined} />
              ))}
          </div>
          {f.key === 'daily' && <p className="muted small" style={{ margin: 0 }}>From here these are practice rounds. Today's shared puzzles are on the Atlas page.</p>}
        </div>
      ))}
      {shown.length === 0 && <div className="empty">No games match “{q}”</div>}
    </div>
  );
}

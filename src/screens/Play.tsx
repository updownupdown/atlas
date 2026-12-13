import { useState } from 'react';
import { GAMES, FAMILIES, type Family, type GameDef } from '../games/registry';
import { Icon } from '../ui/Icon';
import { go } from '../lib/router';
import { fold } from '../data/match';

export function GameTile({ g, onClick }: { g: GameDef; onClick?: () => void }) {
  return (
    <button className="tile" onClick={onClick ?? (() => go(`setup/${g.id}`))}>
      <span className="ic" style={{ background: g.tint, color: g.ink }}>
        <Icon name={g.icon} />
      </span>
      <b>{g.name}</b>
      <span className="d">{g.blurb}</span>
    </button>
  );
}

export function Play() {
  const [fam, setFam] = useState<Family | 'all'>('all');
  const [q, setQ] = useState('');
  const fq = fold(q);
  const shown = GAMES.filter((g) => (fam === 'all' || g.family === fam) && (!fq || fold(g.name + ' ' + g.blurb).includes(fq)));
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Play</h1>
          <p>{GAMES.length} games. Every one fills in the map.</p>
        </div>
      </div>
      <div className="section">
        <label className="field">
          <Icon name="search" color="var(--ink-3)" />
          <span className="sr">Search games</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games" autoComplete="off" />
          {q && (
            <button className="iconbtn" style={{ width: 32, height: 32, boxShadow: 'none', border: 0 }} aria-label="Clear search" onClick={() => setQ('')}>
              <Icon name="close" size={18} />
            </button>
          )}
        </label>
        <div className="chips">
          <button className={'chip' + (fam === 'all' ? ' on' : '')} onClick={() => setFam('all')}>
            All
          </button>
          {FAMILIES.map((f) => (
            <button key={f.key} className={'chip' + (fam === f.key ? ' on' : '')} onClick={() => setFam(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {FAMILIES.filter((f) => shown.some((g) => g.family === f.key)).map((f) => (
        <div className="section" key={f.key}>
          <h2>{f.label}</h2>
          <div className="grid2">
            {shown
              .filter((g) => g.family === f.key)
              .map((g) => (
                <GameTile key={g.id} g={g} onClick={g.daily ? () => go(`game/${g.id}?practice=1`) : undefined} />
              ))}
          </div>
          {f.key === 'daily' && <p className="muted" style={{ margin: 0 }}>From here these are practice rounds. Today's shared puzzles are on the Daily tab.</p>}
        </div>
      ))}
      {shown.length === 0 && <div className="empty">No games match “{q}”</div>}
    </div>
  );
}

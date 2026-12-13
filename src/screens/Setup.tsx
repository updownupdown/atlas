import { useState } from 'react';
import { gameDef, REGIONS } from '../games/registry';
import { setDef, type SetKey } from '../data/sets';
import { useRoute, go, back } from '../lib/router';
import { useSettings } from '../store/settings';
import { Icon } from '../ui/Icon';
import { Seg } from '../ui/kit';
import { useData } from '../data/useAtlas';
import { poolFor } from '../games/common';

const COUNTRYISH: SetKey[] = ['countries', 'flags', 'capitals'];

export function Setup({ id }: { id: string }) {
  const g = gameDef(id);
  const { q } = useRoute();
  const settings = useSettings();
  const data = useData()!;
  const saved = JSON.parse(localStorage.getItem('atlas.setup.' + id) || '{}') as { set?: SetKey; n?: number; region?: string };
  const [set, setSet] = useState<SetKey | undefined>(() => {
    const want = (q.get('set') as SetKey) || saved.set;
    return g && want && g.sets.includes(want) ? want : g?.defaultSet;
  });
  const [n, setN] = useState<number>(() => saved.n ?? g?.defaultN ?? 10);
  const [region, setRegion] = useState<string>(() => q.get('region') ?? saved.region ?? '');
  if (!g) return <div className="page"><div className="empty">That game could not be found.</div></div>;

  const showRegions = g.regions && set != null;
  const pool = set ? poolFor(data, { set, territories: settings.territories, region: region || undefined }) : [];
  const start = () => {
    localStorage.setItem('atlas.setup.' + id, JSON.stringify({ set, n, region }));
    const p = new URLSearchParams();
    if (set) p.set('set', set);
    if (g.counts) p.set('n', String(n));
    if (region && showRegions) p.set('region', region);
    go(`game/${id}?${p}`);
  };

  return (
    <div className="page">
      <div className="page-head" style={{ alignItems: 'center' }}>
        <button className="iconbtn" aria-label="Back" onClick={() => back('play')}>
          <Icon name="back" />
        </button>
        <div className="grow" />
      </div>
      <div className="section">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <span className="ic big" style={{ background: g.tint, color: g.ink, width: 56, height: 56, borderRadius: 16 }}>
            <Icon name={g.icon} size={28} />
          </span>
          <div className="grow">
            <h1 style={{ margin: 0, fontSize: 28, fontWeight: 600 }}>{g.name}</h1>
            <p className="muted" style={{ margin: '2px 0 0' }}>{g.blurb}</p>
          </div>
        </div>
      </div>

      {g.sets.length > 1 && (
        <div className="section">
          <h2>What to play with</h2>
          <div className="pills">
            {g.sets.map((k) => (
              <button key={k} className={'chip' + (set === k ? ' on' : '')} onClick={() => setSet(k)}>
                {setDef(k).label}
              </button>
            ))}
          </div>
        </div>
      )}

      {showRegions && (
        <div className="section">
          <h2>Where</h2>
          <div className="pills">
            <button className={'chip' + (!region ? ' on' : '')} onClick={() => setRegion('')}>
              Whole world
            </button>
            {REGIONS.map((r) => (
              <button key={r} className={'chip' + (region === r ? ' on' : '')} onClick={() => setRegion(r)}>
                {r}
              </button>
            ))}
          </div>
        </div>
      )}

      {g.counts && (
        <div className="section">
          <h2>How many</h2>
          <Seg value={n} onChange={setN} options={g.counts.map((c) => ({ v: c, label: c === 0 ? 'All' : String(c) }))} label="How many" />
        </div>
      )}

      {set && (
        <div className="section">
          <p className="muted" style={{ margin: 0 }}>
            {pool.length} {setDef(set).label.toLowerCase()}
            {showRegions && region ? ` in ${region}` : ''}
            {set && COUNTRYISH.includes(set) ? (settings.territories ? ', territories included' : ', without territories') : ''}.
            {g.id !== 'name-all' && ' Places you know less well turn up more often.'}
          </p>
        </div>
      )}

      <div className="section" style={{ marginTop: 24 }}>
        <button className="btn block amber" disabled={set != null && pool.length === 0} onClick={start}>
          <Icon name="play" /> Start
        </button>
      </div>
    </div>
  );
}

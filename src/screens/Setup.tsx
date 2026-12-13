import { useState } from 'react';
import { gameDef, REGIONS } from '../games/registry';
import { setDef, type SetKey } from '../data/sets';
import { useRoute, go, back } from '../lib/router';
import { useSettings } from '../store/settings';
import { Icon } from '../ui/Icon';
import { useData } from '../data/useAtlas';
import { poolFor } from '../games/common';
import { SET_ICON } from '../ui/setIcons';
import { RegionThumb } from '../ui/RegionThumb';

const COUNTRYISH: SetKey[] = ['countries', 'flags', 'capitals'];

export function Setup({ id }: { id: string }) {
  const g = gameDef(id);
  const { q } = useRoute();
  const settings = useSettings();
  const data = useData()!;
  const saved = JSON.parse(localStorage.getItem('atlas.setup.' + id) || '{}') as { set?: SetKey; region?: string; mode?: string };
  const [set, setSet] = useState<SetKey | undefined>(() => {
    const want = (q.get('set') as SetKey) || saved.set;
    return g && want && g.sets.includes(want) ? want : g?.defaultSet;
  });
  const [region, setRegion] = useState<string>(() => q.get('region') ?? saved.region ?? '');
  const [mode, setMode] = useState<string | undefined>(() => {
    const want = q.get('mode') || saved.mode;
    return g?.modes?.some((m) => m.key === want) ? want! : g?.defaultMode;
  });
  if (!g) return <div className="page"><div className="empty">That game could not be found.</div></div>;

  const showRegions = g.regions && (set != null || !!g.modes);
  const pool = set ? poolFor(data, { set, territories: settings.territories, region: region || undefined, mode }) : [];
  const start = () => {
    localStorage.setItem('atlas.setup.' + id, JSON.stringify({ set, region, mode }));
    const p = new URLSearchParams();
    if (set) p.set('set', set);
    if (region && showRegions) p.set('region', region);
    if (mode) p.set('mode', mode);
    go(`game/${id}?${p}`);
  };

  return (
    <div className="page setup">
      <div className="setuphead">
        <h1 style={{ color: g.ink }}>
          <Icon name={g.icon} size={28} />
          {g.name}
        </h1>
        <p>{g.about}</p>
      </div>
      <div className="setupbody">
      {g.modes && (
        <div className="section">
          <h2>{g.modeLabel ?? 'Options'}</h2>
          <div className="optlist" role="radiogroup" aria-label={g.modeLabel ?? 'Options'}>
            {g.modes.map((m) => {
              const on = mode === m.key;
              return (
                <button key={m.key} className={'opt' + (on ? ' on' : '')} role="radio" aria-checked={on} onClick={() => setMode(m.key)}>
                  <span className="ic">
                    <Icon name={m.icon} size={22} />
                  </span>
                  <span className="grow">
                    <b>{m.label}</b>
                    <span className="d">{m.d}</span>
                  </span>
                  <span className="radio" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {g.sets.length > 1 && (
        <div className="section">
          <h2>What to play with</h2>
          <div className="optlist" role="radiogroup" aria-label="What to play with">
            {g.sets.map((k) => {
              const on = set === k;
              const n = poolFor(data, { set: k, territories: settings.territories }).length;
              return (
                <button key={k} className={'opt' + (on ? ' on' : '')} role="radio" aria-checked={on} onClick={() => setSet(k)}>
                  <span className="ic">
                    <Icon name={SET_ICON[k]} size={22} />
                  </span>
                  <span className="grow">
                    <b>{setDef(k).label}</b>
                    <span className="d num">{n} to learn</span>
                  </span>
                  <span className="radio" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showRegions && (
        <div className="section">
          <h2>Where</h2>
          <div className="optlist" role="radiogroup" aria-label="Where">
            {['', ...REGIONS].map((r) => {
              const on = region === r;
              const n = set ? poolFor(data, { set, region: r || undefined, territories: settings.territories }).length : 0;
              return (
                <button key={r || 'world'} className={'opt' + (on ? ' on' : '')} role="radio" aria-checked={on} onClick={() => setRegion(r)}>
                  <span className="ic thumb">
                    <RegionThumb data={data} region={r} on={on} />
                  </span>
                  <span className="grow">
                    <b>{r || 'Whole world'}</b>
                    {set ? <span className="d num">{n} {setDef(set).label.toLowerCase()}</span> : null}
                  </span>
                  <span className="radio" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {set && (
        <div className="section">
          <p className="muted" style={{ margin: 0 }}>
            {pool.length} {setDef(set).label.toLowerCase()}
            {showRegions && region ? ` in ${region}` : ''}
            {set && COUNTRYISH.includes(set) && !(set === 'flags' && mode) ? (settings.territories ? ', territories included' : ', without territories') : ''}.
            {g.id !== 'name-all' && ' Places you know less well turn up more often.'}
          </p>
        </div>
      )}

      </div>
      <div className="startbar">
        <button className="btn ghost" onClick={() => back('play')}>
          <Icon name="back" /> Back
        </button>
        <button className="btn amber grow" disabled={set != null && pool.length === 0} onClick={start}>
          Start <Icon name="next" />
        </button>
      </div>
    </div>
  );
}

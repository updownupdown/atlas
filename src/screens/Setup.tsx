import { useMemo, useState } from 'react';
import { gameDef, REGIONS } from '../games/registry';
import { setDef, type SetKey } from '../data/sets';
import { useRoute, go, back } from '../lib/router';
import { useSettings } from '../store/settings';
import { Icon } from '../ui/Icon';
import { useData } from '../data/useAtlas';
import { poolFor } from '../games/common';
import { SET_ICON } from '../ui/setIcons';
import { RegionThumb } from '../ui/RegionThumb';
import { Seg } from '../ui/kit';

const COUNTRYISH: SetKey[] = ['countries', 'flags', 'capitals'];

function readSaved(id: string): { set?: SetKey; region?: string; mode?: string; n?: number } {
  try {
    return JSON.parse(localStorage.getItem('atlas.setup.' + id) || '{}') as { set?: SetKey; region?: string; mode?: string; n?: number };
  } catch {
    return {};
  }
}

export function Setup({ id }: { id: string }) {
  const g = gameDef(id);
  const { q } = useRoute();
  const settings = useSettings();
  const data = useData()!;
  const saved = useMemo(() => readSaved(id), [id]);
  const [set, setSet] = useState<SetKey | undefined>(() => {
    const want = (q.get('set') as SetKey) || saved.set;
    return g && want && g.sets.includes(want) ? want : g?.defaultSet;
  });
  const [region, setRegion] = useState<string>(() => q.get('region') ?? saved.region ?? '');
  const [mode, setMode] = useState<string | undefined>(() => {
    const want = q.get('mode') || saved.mode;
    return g?.modes?.some((m) => m.key === want) ? want! : g?.defaultMode;
  });
  const [roundN, setRoundN] = useState<number>(() => {
    const raw = q.get('n');
    if (raw != null && Number.isFinite(Number(raw))) return Number(raw);
    return typeof saved.n === 'number' ? saved.n : (g?.defaultN ?? 6);
  });

  const showRegions = !!g?.regions && (set != null || !!g?.modes);
  const pool = useMemo(
    () => (set ? poolFor(data, { set, territories: settings.territories, region: showRegions ? (region || undefined) : undefined, mode }) : []),
    [data, set, settings.territories, region, showRegions, mode],
  );
  const setCounts = useMemo(() => {
    if (!g) return new Map<SetKey, number>();
    return new Map(g.sets.map((k) => [k, poolFor(data, { set: k, territories: settings.territories, mode }).length]));
  }, [data, g, settings.territories, mode]);
  const regionCounts = useMemo(() => {
    if (!set || !showRegions) return new Map<string, number>();
    return new Map(['', ...REGIONS].map((r) => [r, poolFor(data, { set, region: r || undefined, territories: settings.territories, mode }).length]));
  }, [data, set, showRegions, settings.territories, mode]);

  if (!g) return <div className="page"><div className="empty">That game could not be found.</div></div>;

  const isShape = g.id === 'shape-up';
  const lengthOpts = g.defaultN
    ? (isShape
        ? [
            { v: 4, label: '4' },
            { v: 8, label: '8' },
            { v: 12, label: '12' },
            ...(set && pool.length > 0 && pool.length <= 40 ? [{ v: 0, label: 'All' }] : []),
          ]
        : [
            { v: 6, label: '6' },
            { v: 10, label: '10' },
            { v: 15, label: '15' },
            ...(set && pool.length > 0 && pool.length <= 60 ? [{ v: 0, label: 'All' }] : []),
          ])
    : [];
  const activeN = lengthOpts.some((o) => o.v === roundN) ? roundN : (g.defaultN ?? 6);

  const start = () => {
    try {
      localStorage.setItem('atlas.setup.' + id, JSON.stringify({ set, region, mode, n: activeN }));
    } catch {
      /* ignore quota errors */
    }
    const p = new URLSearchParams();
    if (set) p.set('set', set);
    if (region && showRegions) p.set('region', region);
    if (mode) p.set('mode', mode);
    if (g.defaultN) p.set('n', String(activeN));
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
              const n = setCounts.get(k) ?? 0;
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
              const n = regionCounts.get(r) ?? 0;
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

      {lengthOpts.length > 1 && (
        <div className="section">
          <h2>Round length</h2>
          <Seg value={activeN} options={lengthOpts} onChange={setRoundN} label="Round length" />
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

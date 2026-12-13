import { useMemo, useRef, useState } from 'react';
import { MapView, type MapHandle } from '../map/MapView';
import { layerScene, merge, HI } from '../map/scenes';
import { useData, useShapes } from '../data/useAtlas';
import { items, SETS, setDef, type Item, type SetKey } from '../data/sets';
import { counts, mastery, useProgressVersion } from '../store/progress';
import { setSettings, useSettings } from '../store/settings';
import { Icon, type IconName } from '../ui/Icon';
import { Flag, MasteryBar, Sheet } from '../ui/kit';
import { go } from '../lib/router';
import { distToShape, fmtKm, fmtNum } from '../map/geo';
import { byId, itemRegion } from '../games/common';
import { useDailyStatus, today } from '../store/daily';
import type { AtlasData, LonLat } from '../data/atlas';
import { REGIONS, GAMES } from '../games/registry';
import { prettyDate } from '../store/daily';
import { W, openWiki } from '../wiki/Wiki';
import { hintFor } from '../wiki/wiki';

const LAYER_KEY = 'atlas.layer';

export const SET_ICON: Record<SetKey, IconName> = {
  countries: 'globe',
  capitals: 'capital',
  flags: 'flag',
  cities: 'city',
  seas: 'wave',
  straits: 'strait',
  rivers: 'stream',
  lakes: 'water',
  ranges: 'mountain',
  islands: 'island',
  deserts: 'dune',
  provinces: 'map',
};

const STATE_LABEL = { unseen: 'Not met yet', learning: 'Learning', known: 'Known', mastered: 'Mastered' } as const;

export function AtlasHome() {
  const data = useData()!;
  const shapes = useShapes();
  const settings = useSettings();
  const v = useProgressVersion();
  const [layer, setLayer] = useState<SetKey>(() => (localStorage.getItem(LAYER_KEY) as SetKey) || 'countries');
  const [sel, setSel] = useState<Item | null>(null);
  const [picking, setPicking] = useState(false);
  const map = useRef<MapHandle>(null);
  const pick = (k: SetKey) => {
    setLayer(k);
    localStorage.setItem(LAYER_KEY, k);
    setSel(null);
  };
  const list = useMemo(() => items(data, layer, settings.territories), [data, layer, settings.territories]);
  const scene = useMemo(() => {
    const base = layerScene(data, layer, settings.territories);
    if (!sel) return merge(base);
    const outline =
      sel.shape === 'country'
        ? { lines: [] }
        : sel.shape === 'point' || sel.set === 'capitals'
          ? { pins: [{ at: sel.at, color: HI, kind: 'pin' as const }] }
          : { physical: [{ id: sel.id, stroke: HI, width: sel.shape === 'line' ? 5 : 3 }] };
    return merge(base, sel.shape === 'country' ? { countryFill: (id: string) => (id === sel.id ? HI : undefined) } : {}, outline);
  }, [data, layer, settings.territories, sel, v]);

  const onTap = (p: LonLat, hit: string | undefined) => {
    const set = layer;
    if (set === 'countries' || set === 'flags' || set === 'capitals') {
      const it = hit ? list.find((x) => x.id === hit) : undefined;
      setSel(it ?? null);
      return;
    }
    const z = map.current?.view().zoom ?? 1;
    const tol = Math.max(40, 500 / z);
    let best: Item | null = null;
    let bd = Infinity;
    for (const it of list) {
      let d: number;
      if (it.shape === 'point') d = distToShape(p, { type: 'Feature', properties: { id: it.id }, geometry: { type: 'Point', coordinates: it.at } });
      else {
        const g = shapes?.physical.get(it.id);
        if (!g) continue;
        d = distToShape(p, g);
      }
      if (d < bd) {
        bd = d;
        best = it;
      }
    }
    setSel(bd <= tol ? best : null);
  };

  const c = counts(list.map((it) => it.key));
  const knownish = c.known + c.mastered;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Atlas</h1>
          <p>Tap anywhere to explore. The map fills in as you learn.</p>
        </div>
        <button className="iconbtn" aria-label="Settings" onClick={() => go('settings')}>
          <Icon name="sliders" />
        </button>
      </div>
      <div className="section">
        <div className="globecard">
          <MapView ref={map} scene={scene} projection={settings.view} onTap={onTap} center={[10, 28]} zoom={settings.view === 'flat' ? 1 : 0.95} ariaLabel={`World map showing ${setDef(layer).label}`} />
          <div className="mapctl">
            <button className="iconbtn" aria-label={settings.view === 'globe' ? 'Show flat map' : 'Show globe'} onClick={() => setSettings({ view: settings.view === 'globe' ? 'flat' : 'globe' })}>
              <Icon name={settings.view === 'globe' ? 'map' : 'globe'} />
            </button>
            <button className="iconbtn" aria-label="Zoom in" onClick={() => { const vw = map.current!.view(); map.current!.flyTo(vw.center, vw.zoom * 1.8, 350); }}>
              <Icon name="plus" />
            </button>
            <button className="iconbtn" aria-label="Zoom out" onClick={() => { const vw = map.current!.view(); map.current!.flyTo(vw.center, vw.zoom / 1.8, 350); }}>
              <Icon name="minus" />
            </button>
          </div>
          <button className="layerbtn" onClick={() => setPicking(true)} aria-haspopup="dialog">
            <Icon name={SET_ICON[layer]} size={20} />
            <span>{setDef(layer).label}</span>
            <Icon name="down" size={18} />
          </button>
          <div className="legend">
            <span><i style={{ background: 'var(--m-learning)' }} />Learning</span>
            <span><i style={{ background: 'var(--m-known)' }} />Known</span>
            <span><i style={{ background: 'var(--m-mastered)' }} />Mastered</span>
          </div>
        </div>
        <div className="card tight">
          <div className="row">
            <div className="grow">
              <div className="eyebrow">{setDef(layer).label}</div>
              <div style={{ fontSize: 18, fontWeight: 600 }} className="num">
                {knownish} of {list.length} known
              </div>
            </div>
            <button className="btn small soft" onClick={() => go(`setup/${layer === 'flags' ? 'flag-call' : layer === 'capitals' ? 'capital-call' : 'find-it'}?set=${layer}`)}>
              <Icon name="play" size={20} /> Play
            </button>
          </div>
          <div style={{ marginTop: 10 }}>
            <MasteryBar c={c} total={list.length} />
          </div>
        </div>
      </div>

      <DailyList />
      <NextUp data={data} territories={settings.territories} v={v} />

      {picking && <LayerSheet data={data} territories={settings.territories} current={layer} onPick={(k) => { pick(k); setPicking(false); }} onClose={() => setPicking(false)} v={v} />}
      {sel && <FeatureSheet it={sel} data={data} onClose={() => setSel(null)} />}
    </div>
  );
}

function NextUp({ data, territories, v }: { data: AtlasData; territories: boolean; v: number }) {
  const next = useMemo(() => {
    const all = items(data, 'countries', territories);
    let best: { region: string; known: number; total: number; score: number } | null = null;
    for (const r of REGIONS) {
      const list = all.filter((it) => it.country!.region === r);
      if (!list.length) continue;
      const c = counts(list.map((it) => it.key));
      const known = c.known + c.mastered;
      const started = c.learning + known > 0;
      const left = (list.length - known) / list.length;
      // keep going where you started, otherwise the region with the most to discover
      const score = left > 0 ? (started ? 2 : 1) + left : 0;
      if (!best || score > best.score) best = { region: r, known, total: list.length, score };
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
            <div className="muted num">
              {next.known} of {next.total} known
            </div>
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
      <h2>Today's puzzles <span className="h2sub">{prettyDate(date)}</span></h2>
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

function LayerSheet({ data, territories, current, onPick, onClose, v }: { data: AtlasData; territories: boolean; current: SetKey; onPick: (k: SetKey) => void; onClose: () => void; v: number }) {
  void v;
  const groups = ['Human', 'Physical', 'Regional'] as const;
  return (
    <Sheet onClose={onClose}>
      <div className="row" style={{ marginBottom: 6 }}>
        <div className="title grow">Show on the map</div>
        <button className="iconbtn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      {groups.map((g) => (
        <div className="layergroup" key={g}>
          <h2>{g === 'Human' ? 'Countries and cities' : g === 'Physical' ? 'Land and water' : 'Provinces and states'}</h2>
          <div className="list">
            {SETS.filter((s) => s.group === g).map((s) => {
              const list = items(data, s.key, territories);
              const c = counts(list.map((it) => it.key));
              const on = s.key === current;
              return (
                <button key={s.key} className={'li layerrow' + (on ? ' on' : '')} aria-pressed={on} onClick={() => onPick(s.key)}>
                  <span className="ic" style={{ background: s.group === 'Physical' ? (s.colour === '#8A6A43' ? '#F1E7D8' : 'var(--sea-soft)') : 'var(--sea-soft)', color: s.colour }}>
                    <Icon name={SET_ICON[s.key]} size={22} />
                  </span>
                  <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <span className="grow">{s.label}</span>
                      <span className="sub num">
                        {c.known + c.mastered} / {list.length}
                      </span>
                    </div>
                    <MasteryBar c={c} total={list.length} />
                  </div>
                  {on && <Icon name="check" size={20} color="var(--sea)" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </Sheet>
  );
}

function FeatureSheet({ it, data, onClose }: { it: Item; data: AtlasData; onClose: () => void }) {
  const c = it.country;
  const ids = byId(data);
  const tags = c
    ? (['countries', 'flags', 'capitals'] as SetKey[]).map((s) => ({ s, m: mastery(`${s}:${c.id}`) }))
    : [{ s: it.set, m: mastery(it.key) }];
  const region = itemRegion(data, it);
  return (
    <Sheet onClose={onClose}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {c && <Flag iso2={c.iso2} width={72} alt={`Flag of ${c.name}`} />}
        <div className="grow">
          <div className="title">{c ? <W hint="country">{c.name}</W> : <W hint={hintFor(it.set)}>{it.name}</W>}</div>
          <div className="muted">{c ? (c.official !== c.name ? c.official : c.subregion) : `${it.kind}${region ? ' · ' + region : ''}`}</div>
        </div>
        <button className="iconbtn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="pills" style={{ marginTop: 14 }}>
        {tags.map((t) => (
          <span key={t.s} className={'tag ' + (t.m === 'unseen' ? '' : t.m === 'learning' ? 'soft' : 'good')}>
            {setDef(t.s).label}: {STATE_LABEL[t.m]}
          </span>
        ))}
      </div>
      {c ? (
        <div className="facts">
          <div className="stat"><span>Capital</span><b>{c.capital[0] ? <W hint="city">{c.capital[0]}</W> : 'None'}</b></div>
          <div className="stat"><span>People</span><b>{fmtNum(c.pop)}</b></div>
          <div className="stat"><span>Area</span><b>{fmtNum(c.area)} km²</b></div>
          <div className="stat"><span>Region</span><b>{c.subregion || c.region}</b></div>
          {c.neighbours.length > 0 && (
            <div style={{ gridColumn: '1 / -1' }}>
              <div className="eyebrow" style={{ marginBottom: 6 }}>Neighbours</div>
              <div className="pills">
                {c.neighbours.map((n) => (
                  <span className="tag" key={n}>{ids.get(n)?.name ?? n}</span>
                ))}
              </div>
            </div>
          )}
          {c.landlocked && <div className="muted" style={{ gridColumn: '1 / -1' }}>Landlocked</div>}
        </div>
      ) : (
        <div className="facts">
          {it.size > 0 && <div className="stat"><span>{it.shape === 'line' ? 'Length' : 'Across'}</span><b>{fmtKm(it.shape === 'line' ? it.size : it.size * 2)}</b></div>}
          {it.place?.joins && it.place.joins.length > 0 && <div className="stat"><span>Joins</span><b style={{ fontSize: 18 }}>{it.place.joins.join(' and ')}</b></div>}
          {it.place && it.place.countries.length > 0 && (
            <div style={{ gridColumn: '1 / -1' }}>
              <div className="eyebrow" style={{ marginBottom: 6 }}>{it.shape === 'line' ? 'Flows through' : 'Countries'}</div>
              <div className="pills">
                {it.place.countries.map((n) => (
                  <span className="tag" key={n}>{ids.get(n)?.name ?? n}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="row" style={{ marginTop: 16, gap: 10 }}>
        <button className="btn soft" style={{ flex: 1 }} onClick={() => (c ? openWiki(c.name, 'country') : openWiki(it.name, hintFor(it.set)))}>
          <Icon name="info" /> About
        </button>
        <button className="btn" style={{ flex: 1.4 }} onClick={() => go(c ? `setup/find-it?set=countries&region=${c.region}` : `setup/find-it?set=${it.set}`)}>
          <Icon name="target" /> {c ? `Practise ${c.region}` : 'Practise'}
        </button>
      </div>
    </Sheet>
  );
}

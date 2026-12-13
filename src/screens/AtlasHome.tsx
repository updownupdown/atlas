import { useMemo, useRef, useState } from 'react';
import { MapView, type MapHandle } from '../map/MapView';
import { layerScene, merge, HI } from '../map/scenes';
import { useData, useShapes } from '../data/useAtlas';
import { items, SETS, setDef, type Item, type SetKey } from '../data/sets';
import { counts, mastery, useProgressVersion } from '../store/progress';
import { setSettings, useSettings } from '../store/settings';
import { Icon } from '../ui/Icon';
import { SET_ICON } from '../ui/setIcons';
import { Flag, MasteryBar, Modal } from '../ui/kit';
import { go } from '../lib/router';
import { gameDef, type GameDef } from '../games/registry';
import { openSettings } from './Settings';
import { distToShape, fmtKm, fmtNum } from '../map/geo';
import { byId, itemRegion } from '../games/common';
import type { AtlasData, LonLat } from '../data/atlas';
import { W, openWiki } from '../wiki/Wiki';
import { hintFor } from '../wiki/wiki';

const LAYER_KEY = 'atlas.layer';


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
    <div className="atlaspage">
      <MapView ref={map} scene={scene} projection={settings.view} onTap={onTap} center={[10, 28]} zoom={settings.view === 'flat' ? 1 : 0.95} ariaLabel={`World map showing ${setDef(layer).label}`} />
      <div className="atlastop">
        <button className="layercard" onClick={() => setPicking(true)} aria-haspopup="dialog" aria-label={`Showing ${setDef(layer).label}, ${knownish} of ${list.length} known. Change`}>
          <span className="lc-top">
            <Icon name={SET_ICON[layer]} size={20} />
            <span className="grow">{setDef(layer).label}</span>
            <Icon name="down" size={18} />
          </span>
          <span className="lc-count num">{knownish} of {list.length} known</span>
          <MasteryBar c={c} total={list.length} />
        </button>
        <div className="atlasside">
          <button className="iconbtn glassbtn" aria-label="Settings" onClick={openSettings}>
            <Icon name="sliders" />
          </button>
          <button className="iconbtn glassbtn" aria-label={settings.view === 'globe' ? 'Show flat map' : 'Show globe'} onClick={() => setSettings({ view: settings.view === 'globe' ? 'flat' : 'globe' })}>
            <Icon name={settings.view === 'globe' ? 'map' : 'globe'} />
          </button>
          <button className="iconbtn glassbtn" aria-label="Zoom in" onClick={() => { const vw = map.current!.view(); map.current!.flyTo(vw.center, vw.zoom * 1.8, 350); }}>
            <Icon name="plus" />
          </button>
          <button className="iconbtn glassbtn" aria-label="Zoom out" onClick={() => { const vw = map.current!.view(); map.current!.flyTo(vw.center, vw.zoom / 1.8, 350); }}>
            <Icon name="minus" />
          </button>
        </div>
      </div>

      {picking && <LayerSheet data={data} territories={settings.territories} current={layer} onPick={(k) => { pick(k); setPicking(false); }} onClose={() => setPicking(false)} v={v} />}
      {sel ? <FeatureCard key={sel.key} it={sel} data={data} onClose={() => setSel(null)} /> : <PracticeStrip layer={layer} />}
    </div>
  );
}

/** The best games to practise one layer, most fitting first. */
const PRACTICE_ORDER = ['flag-call', 'capital-call', 'find-it', 'bare-earth', 'pin-drop', 'zoom-out', 'trace-pick', 'shape-up', 'name-all'];
export function practiceFor(set: SetKey): GameDef[] {
  if (set === 'flags') return [gameDef('flag-call')!];
  return PRACTICE_ORDER.map((id) => gameDef(id)!)
    .filter((g) => g && g.sets.includes(set))
    .slice(0, 3);
}

function PracticeStrip({ layer }: { layer: SetKey }) {
  const games = practiceFor(layer);
  if (!games.length) return null;
  return (
    <div className="practice" role="region" aria-label={`Practise ${setDef(layer).label.toLowerCase()}`}>
      <div className="pr-head">Practise {setDef(layer).label.toLowerCase()}</div>
      <div className="pr-row">
        {games.map((g) => (
          <button key={g.id} className="pr-chip" onClick={() => go(`setup/${g.id}?set=${layer}`)}>
            <Icon name={g.icon} size={18} color={g.ink} />
            <span>{g.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function LayerSheet({ data, territories, current, onPick, onClose, v }: { data: AtlasData; territories: boolean; current: SetKey; onPick: (k: SetKey) => void; onClose: () => void; v: number }) {
  void v;
  const groups = ['Human', 'Physical', 'Regional'] as const;
  return (
    <Modal title="Show on the map" onClose={onClose}>
      <div className="legendrow" style={{ marginBottom: 14 }}>
        <span><i style={{ background: 'var(--m-learning)' }} />Learning</span>
        <span><i style={{ background: 'var(--m-known)' }} />Known</span>
        <span><i style={{ background: 'var(--m-mastered)' }} />Mastered</span>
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
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <button className="btn block" style={{ marginTop: 8 }} onClick={() => go(`setup/${current === 'flags' ? 'flag-call' : current === 'capitals' ? 'capital-call' : 'find-it'}?set=${current}`)}>
        <Icon name="play" size={20} /> Practise {setDef(current).label.toLowerCase()}
      </button>
    </Modal>
  );
}

function FeatureCard({ it, data, onClose }: { it: Item; data: AtlasData; onClose: () => void }) {
  const c = it.country;
  const ids = byId(data);
  const tags = c
    ? (['countries', 'flags', 'capitals'] as SetKey[]).map((s) => ({ s, m: mastery(`${s}:${c.id}`) }))
    : [{ s: it.set, m: mastery(it.key) }];
  const region = itemRegion(data, it);
  return (
    <div className="featurecard" role="region" aria-label={c ? c.name : it.name}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {c && <Flag iso2={c.iso2} width={56} alt={`Flag of ${c.name}`} />}
        <div className="grow">
          <div className="title">{c ? <W hint="country">{c.name}</W> : <W hint={hintFor(it.set)}>{it.name}</W>}</div>
          <div className="muted">{c ? (c.official !== c.name ? c.official : c.subregion) : `${it.kind}${region ? ' · ' + region : ''}`}</div>
        </div>
        <button className="iconbtn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="pills" style={{ marginTop: 10 }}>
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
      <div className="row" style={{ marginTop: 12, gap: 10 }}>
        <button className="btn soft small" style={{ flex: 1 }} onClick={() => (c ? openWiki(c.name, 'country') : openWiki(it.name, hintFor(it.set)))}>
          <Icon name="info" /> About
        </button>
        <button className="btn small" style={{ flex: 1.4 }} onClick={() => go(c ? `setup/find-it?set=countries&region=${c.region}` : `setup/find-it?set=${it.set}`)}>
          <Icon name="target" /> {c ? `Practise ${c.region}` : 'Practise'}
        </button>
      </div>
    </div>
  );
}

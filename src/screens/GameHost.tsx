import { useMemo, useState, type ComponentType } from 'react';
import { useRoute, back } from '../lib/router';
import { useData } from '../data/useAtlas';
import { gameDef } from '../games/registry';
import { useSettings } from '../store/settings';
import type { SetKey } from '../data/sets';
import type { GameProps } from '../games/common';
import { NameAll, FindIt, FlagCall, CapitalCall } from '../games/quiz';
import { PinDrop, TracePick, BareEarth, ShapeUp } from '../games/mapgames';
import { AnchorPin, FurtherNorth, StraightLine, BorderRun, NeighbourRing, Joins, LineUp } from '../games/relations';
import { Bearing, Warmer, Clues, FiveTaps } from '../games/daily';
import { ZoomOut } from '../games/zoom';
import { CrossSection, LayOfTheLand, Runoff, InView, PaceIt, TakeBearing, TrueSize, Coordinates } from '../craft/games';
import { GameFrame, Loading } from '../ui/kit';
import { usePack } from '../data/packs';
import { ShadeCtx } from '../craft/view';

const COMPONENTS: Record<string, ComponentType<GameProps>> = {
  'name-all': NameAll,
  'find-it': FindIt,
  'flag-call': FlagCall,
  'capital-call': CapitalCall,
  'pin-drop': PinDrop,
  'trace-pick': TracePick,
  'bare-earth': BareEarth,
  'shape-up': ShapeUp,
  'zoom-out': ZoomOut,
  'anchor-pin': AnchorPin,
  'further-north': FurtherNorth,
  'straight-line': StraightLine,
  'border-run': BorderRun,
  'neighbour-ring': NeighbourRing,
  joins: Joins,
  'line-up': LineUp,
  bearing: Bearing,
  warmer: Warmer,
  clues: Clues,
  'five-taps': FiveTaps,
  'cross-section': CrossSection,
  landforms: LayOfTheLand,
  runoff: Runoff,
  'in-view': InView,
  'pace-it': PaceIt,
  'take-bearing': TakeBearing,
  'true-size': TrueSize,
  coordinates: Coordinates,
};

const newSeed = () => Math.random().toString(36).slice(2);

export default function GameHost({ id }: { id: string }) {
  const { q } = useRoute();
  const data = useData()!;
  const settings = useSettings();
  const def = gameDef(id);
  const [seed, setSeed] = useState(newSeed);
  const daily = q.get('daily') ?? undefined;
  const cfg = useMemo(
    () => {
      const rawN = Number(q.get('n'));
      const n = Number.isFinite(rawN) && q.get('n') !== null ? rawN : (def?.defaultN ?? 6);
      return {
        set: ((q.get('set') as SetKey) || def?.defaultSet || 'countries') as SetKey,
        n,
        territories: settings.territories,
        region: q.get('region') || undefined,
        mode: q.get('mode') || def?.defaultMode,
        pack: q.get('pack') || undefined,
        packSet: q.get('pset') || undefined,
        curated: q.get('curated') || undefined,
        daily,
        seed,
      };
    },
    [seed, q.toString(), settings.territories, def?.defaultN, def?.defaultSet, def?.defaultMode, daily],
  );
  const Comp = COMPONENTS[id];
  const pack = q.get('pack') || undefined;
  const { doc: packDoc, err: packErr } = usePack(pack);
  const exit = () => back(daily ? 'today' : pack ? `pack/${pack}` : 'play');
  if (pack && packErr) return <GameFrame title="Not found" onClose={exit}><div className="empty">This pack could not be loaded.</div></GameFrame>;
  if (pack && !packDoc) return <div className="game"><Loading /></div>;
  if (!Comp || !def) return <GameFrame title="Not found" onClose={exit}><div className="empty">That game could not be found.</div></GameFrame>;
  return (
    <ShadeCtx.Provider value={cfg.mode !== 'lines'}>
      <Comp key={seed} cfg={cfg} data={data} exit={exit} again={() => setSeed(newSeed())} />
    </ShadeCtx.Provider>
  );
}

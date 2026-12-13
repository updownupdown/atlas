import { GAMES } from '../games/registry';
import { GameRow } from './Play';

const GROUPS: { label: string; d: string; ids: string[] }[] = [
  { label: 'Reading relief', d: 'Contours, landforms and how water and sight move over the ground', ids: ['cross-section', 'landforms', 'runoff', 'in-view'] },
  { label: 'Finding your way', d: 'Scale, bearings and grid lines', ids: ['pace-it', 'take-bearing', 'coordinates'] },
  { label: 'Projections', d: 'How a round world goes onto a flat page', ids: ['true-size'] },
];

export function Craft() {
  return (
    <div className="page">
      <div className="page-head center-y">
        <h1>Craft</h1>
      </div>
      <p className="muted pagelede">How maps work. Every map here is made fresh, so no two rounds are the same.</p>
      {GROUPS.map((gr) => (
        <div className="section" key={gr.label}>
          <h2>{gr.label}</h2>
          <div className="gamelist">
            {gr.ids.map((id) => {
              const g = GAMES.find((x) => x.id === id)!;
              return <GameRow key={id} g={g} />;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

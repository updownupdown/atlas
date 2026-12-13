import { Icon, type IconName } from '../ui/Icon';

const CHAPTERS: { name: string; d: string; icon: IconName }[] = [
  { name: 'Projections', d: 'Why Greenland looks so big, and the maps that fix it', icon: 'globe' },
  { name: 'Scale and distance', d: 'Measure across the map and see how far things really are', icon: 'scale' },
  { name: 'Reading relief', d: 'Contours, shading and how mountains show on a map', icon: 'mountain' },
  { name: 'Coordinates', d: 'Latitude, longitude and finding any point on Earth', icon: 'locate' },
  { name: 'Borders and claims', d: 'How lines get drawn, and the places where they disagree', icon: 'map' },
  { name: 'Map your own', d: 'Make a small map of a place you know', icon: 'pin' },
];

export function Craft() {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Craft</h1>
          <p>Short chapters on how maps are made. Coming in a later update.</p>
        </div>
      </div>
      <div className="section">
        <div className="list">
          {CHAPTERS.map((c, i) => (
            <div key={c.name} className="li" aria-disabled="true">
              <span className="ic big" style={{ background: 'var(--surface-2)', color: 'var(--ink-2)' }}>
                <Icon name={c.icon} />
              </span>
              <div className="grow">
                <div style={{ fontWeight: 600 }}>
                  {i + 1}. {c.name}
                </div>
                <div className="sub">{c.d}</div>
              </div>
              <Icon name="lock" size={18} color="var(--ink-3)" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

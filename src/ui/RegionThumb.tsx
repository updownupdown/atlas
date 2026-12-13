import { useMemo } from 'react';
import { geoEqualEarth, geoEquirectangular, geoPath } from 'd3-geo';
import { useShapes } from '../data/useAtlas';
import type { AtlasData } from '../data/atlas';
import { REGION_BOX } from '../games/mapkit';

const W = 120;
const H = 72;

/** A small map of a region (or the whole world) for option tiles. */
export function RegionThumb({ data, region, on }: { data: AtlasData; region: string; on: boolean }) {
  const shapes = useShapes();
  const paths = useMemo(() => {
    if (!shapes) return null;
    let proj;
    if (!region) proj = geoEqualEarth().fitExtent([[2, 2], [W - 2, H - 2]], { type: 'Sphere' });
    else {
      const [w, s, e, n] = REGION_BOX[region];
      const k = Math.min(W / (((e - w) * Math.PI) / 180), H / (((n - s) * Math.PI) / 180)) * 0.96;
      proj = geoEquirectangular().scale(k).center([(w + e) / 2, (s + n) / 2]).translate([W / 2, H / 2]);
    }
    const path = geoPath(proj);
    const inR: string[] = [];
    const out: string[] = [];
    for (const c of data.countries) {
      const g = shapes.countries.get(c.id);
      if (!g) continue;
      const d = path(g);
      if (!d) continue;
      (!region || c.region === region ? inR : out).push(d);
    }
    return { inR: inR.join(''), out: out.join('') };
  }, [shapes, region, data]);
  return (
    <svg className="regionthumb" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {paths && (
        <>
          <path d={paths.out} fill="var(--surface-3)" />
          <path d={paths.inR} fill={on ? 'var(--sea)' : 'var(--ink-3)'} fillOpacity={on ? 0.9 : 0.55} />
        </>
      )}
    </svg>
  );
}

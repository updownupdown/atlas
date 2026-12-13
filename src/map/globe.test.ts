import { describe, it, expect } from 'vitest';
import { geoOrthographic } from 'd3-geo';
import { GlobeFrame } from './globe';

class Rec {
  pts: [number, number][] = [];
  moveTo(x: number, y: number) { this.pts.push([x, y]); }
  lineTo(x: number, y: number) { this.pts.push([x, y]); }
  closePath() {}
}

describe('globe painter', () => {
  it('lands points where d3 does', () => {
    for (const center of [[0, 0], [10, 25], [-100, 45], [140, -35], [179, 80]] as [number, number][]) {
      const r = 300, cx = 250, cy = 400;
      const proj = geoOrthographic().rotate([-center[0], -center[1]]).translate([cx, cy]).scale(r).clipAngle(90);
      const gf = new GlobeFrame({ center, r, cx, cy, halfDiag: 2000, exact: true });
      const pts: [number, number][] = [];
      // steps under a degree, so no extra points are added along the way
      for (let k = 0; k < 140; k++) pts.push([center[0] - 70 + k * 0.9, Math.max(-80, Math.min(80, center[1] - 20 + (k % 9) * 0.04))]);
      const line = new Rec();
      gf.add({ type: 'Feature', properties: { id: 'x' }, geometry: { type: 'LineString', coordinates: pts } } as never, null, line as unknown as Path2D);
      const want = pts.map((p) => proj(p)).filter((xy, i) => xy && Math.hypot(xy[0] - cx, xy[1] - cy) <= r && proj.invert!(xy) && Math.abs(proj.invert!(xy)![0] - ((pts[i][0] + 540) % 360 - 180)) < 1e-6) as [number, number][];
      expect(line.pts.length).toBe(want.length);
      line.pts.forEach((p, i) => {
        expect(p[0]).toBeCloseTo(want[i][0], 6);
        expect(p[1]).toBeCloseTo(want[i][1], 6);
      });
    }
  });
});

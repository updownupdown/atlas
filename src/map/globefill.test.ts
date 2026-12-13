import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import { GlobeFrame } from './globe';

/** Records sub-paths so they can be filled on a small grid. */
class Rec {
  subs: [number, number][][] = [];
  moveTo(x: number, y: number) { this.subs.push([[x, y]]); }
  lineTo(x: number, y: number) { if (!this.subs.length) this.subs.push([]); this.subs[this.subs.length - 1].push([x, y]); }
  closePath() {}
  arc() {}
  beginPath() {}
}

function winding(subs: [number, number][][], x: number, y: number) {
  let w = 0;
  for (const s of subs) {
    for (let i = 0; i < s.length; i++) {
      const [x0, y0] = s[i], [x1, y1] = s[(i + 1) % s.length];
      if (y0 <= y) { if (y1 > y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) > 0) w++; }
      else if (y1 <= y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) < 0) w--;
    }
  }
  return w;
}

const load = (f: string) => {
  const t = JSON.parse(readFileSync(new URL('../../public/data/' + f, import.meta.url), 'utf8'));
  const k = Object.keys(t.objects)[0];
  return (feature(t, t.objects[k]) as unknown as { features: never[] }).features;
};

describe('globe fill', () => {
  const sets = { land: load('world-lo.json'), depth: load('depth.json') };
  for (const [name, list] of Object.entries(sets)) for (const exact of [true, false]) {
    it(`fills ${name} like d3 from many sides${exact ? '' : ', drawn light'}`, () => {
      const N = 140;
      const views: [[number, number], number][] = [];
      for (const c of [[0, 0], [-40, 20], [100, 60], [-150, -40], [20, -75], [170, 80], [60, -20], [-80, -55], [135, 5]] as [number, number][]) views.push([c, 60]);
      // a small country just behind the rim, which once filled the whole globe
      views.push([[-79.4, -38.6], 64]);
      // zoomed in, so the rim is off screen
      for (const c of [[-30, 10], [150, -50], [0, 89], [-170, 30]] as [number, number][]) views.push([c, 400]);
      for (const [center, r] of views) {
        const cx = 70, cy = 70;
        const proj = geoOrthographic().rotate([-center[0], -center[1]]).translate([cx, cy]).scale(r).clipAngle(90).precision(0.3);
        const want = new Rec();
        const pp = geoPath(proj, want as unknown as CanvasRenderingContext2D);
        for (const g of list) pp(g);
        const got = new Rec();
        const gf = new GlobeFrame({ center, r, cx, cy, halfDiag: 100, w: N, h: N, exact });
        for (const g of list) gf.add(g, got as unknown as Path2D, null);
        let bad = 0, tot = 0;
        for (let y = 0.5; y < N; y += 2)
          for (let x = 0.5; x < N; x += 2) {
            if (Math.hypot(x - cx, y - cy) > r - 1.5) continue;
            tot++;
            if ((winding(want.subs, x, y) !== 0) !== (winding(got.subs, x, y) !== 0)) bad++;
          }
        expect(bad / tot, `${name} at ${center}, radius ${r}`).toBeLessThan(exact ? 0.004 : 0.02);
      }
    }, 120000);
  }
});

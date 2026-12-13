import { Component, Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, createContext, useContext, type ReactNode } from 'react';
import { drawTopo, type TopoOverlay, type UV } from './draw';
import type { Terrain } from './terrain';
import { Icon } from '../ui/Icon';

const Terrain3D = lazy(() => import('./Terrain3D'));

type Place = (u: number, v: number) => [number, number];

/**
 * A square topographic map that fills the space it is given. With `allow3D`
 * a button turns it into the same land in 3D.
 */
let gl: boolean | null = null;
/** Whether this device can draw 3D at all. */
function hasWebGL() {
  if (gl == null) {
    try {
      const c = document.createElement('canvas');
      gl = !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      gl = false;
    }
  }
  return gl;
}

/** If the 3D view fails, fall back to the flat map rather than losing the game. */
class Guard3D extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: Error) {
    console.error(err);
    gl = false;
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** False when the player chose contour lines without hill shading. */
export const ShadeCtx = createContext(true);

export function TopoView({
  t,
  overlay,
  allow3D,
  extra,
  label,
  round,
}: {
  t: Terrain;
  overlay: TopoOverlay;
  allow3D?: boolean;
  /** drawn over the map, given a function from map to screen position */
  extra?: (place: Place, size: number) => ReactNode;
  label: string;
  round?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  const [three, setThree] = useState(false);
  const [place, setPlace] = useState<{ f: Place } | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const set = () => setSize(Math.max(160, Math.floor(Math.min(el.clientWidth - 32, el.clientHeight - 8, 560))));
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!allow3D) setThree(false);
  }, [allow3D]);
  const shade = useContext(ShadeCtx);
  if (!shade && overlay.shade !== false) overlay = { ...overlay, shade: false };
  const key = JSON.stringify(overlay);
  useEffect(() => {
    if (!size || three || !cv.current) return;
    const r = drawTopo(cv.current, t, size, overlay);
    setPlace({ f: r.toScreen });
  }, [t, size, key, three]);
  const texture = useMemo(() => {
    if (!three) return null;
    const c = document.createElement('canvas');
    drawTopo(c, t, 1024, { ...overlay, rotate: 0, scaleBar: false, north: false }, 1);
    return c;
  }, [three, t, key]);
  return (
    <div className="topo" ref={box}>
      {size > 0 && (
        <div className={'topoframe' + (round && !three ? ' round' : '')} style={{ width: size, height: size }}>
          {three && texture ? (
            <Guard3D onFail={() => setThree(false)}>
              <Suspense fallback={<div className="center" style={{ height: '100%' }}><div className="spin" /></div>}>
                <Terrain3D t={t} texture={texture} label={`${label}, shown in 3D. Drag to turn it.`} />
              </Suspense>
            </Guard3D>
          ) : (
            <>
              <canvas ref={cv} role="img" aria-label={label} />
              {place && extra?.(place.f, size)}
            </>
          )}
          {allow3D && hasWebGL() && (
            <button className="iconbtn topo3d" aria-pressed={three} onClick={() => setThree((x) => !x)}>
              <Icon name={three ? 'contour' : 'cube'} size={20} />
              <span>{three ? 'Map' : '3D'}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** A small side view of the ground along a line. */
export function ProfileChart({
  vals,
  lo,
  hi,
  w = 150,
  h = 60,
  color = '#9A6A3C',
  sight,
  labels,
}: {
  vals: number[];
  lo: number;
  hi: number;
  w?: number;
  h?: number;
  color?: string;
  /** a line of sight from one end to the other, eye metres above the ground */
  sight?: { eye: number; blockedAt?: number };
  labels?: boolean;
}) {
  const pad = 4;
  const x = (i: number) => pad + (i / (vals.length - 1)) * (w - pad * 2);
  const y = (z: number) => h - pad - ((z - lo) / Math.max(1, hi - lo)) * (h - pad * 2 - 6);
  const d = vals.map((z, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(z).toFixed(1)}`).join('');
  const area = `${d}L${x(vals.length - 1)} ${h}L${x(0)} ${h}Z`;
  return (
    <div className="profilechart">
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
      <path d={area} fill={color} opacity={0.16} />
      <path d={d} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      {sight && (
        <>
          <line x1={x(0)} y1={y(vals[0] + sight.eye)} x2={x(vals.length - 1)} y2={y(vals[vals.length - 1] + sight.eye)} stroke={sight.blockedAt == null ? '#2B7A86' : '#B4463A'} strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
          {sight.blockedAt != null && (
            <circle cx={x(sight.blockedAt * (vals.length - 1))} cy={y(vals[Math.round(sight.blockedAt * (vals.length - 1))])} r={4} fill="#B4463A" />
          )}
        </>
      )}
    </svg>
      {labels && (
        <>
          <span className="profile-lab a">A</span>
          <span className="profile-lab b">B</span>
        </>
      )}
    </div>
  );
}

/** A compass dial you turn with a finger to set a bearing. */
export function Dial({ value, onChange, answer, disabled }: { value: number; onChange: (v: number) => void; answer?: number; disabled?: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const set = (e: React.PointerEvent) => {
    if (disabled) return;
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    if (Math.hypot(dx, dy) < 8) return;
    onChange((Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360);
  };
  const S = 200, c = S / 2, R = 88;
  const pt = (deg: number, r: number) => [c + Math.sin((deg * Math.PI) / 180) * r, c - Math.cos((deg * Math.PI) / 180) * r];
  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${S} ${S}`}
      className="dial"
      role="slider"
      aria-label="Bearing in degrees"
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={value}
      tabIndex={0}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange((value + 1) % 360);
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange((value + 359) % 360);
      }}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        set(e);
      }}
      onPointerMove={(e) => e.buttons && set(e)}
    >
      <circle cx={c} cy={c} r={R + 8} className="dial-face" />
      {Array.from({ length: 72 }, (_, i) => {
        const deg = i * 5;
        const long = deg % 30 === 0;
        const [x1, y1] = pt(deg, R + 4), [x2, y2] = pt(deg, R + 4 - (long ? 10 : 5));
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={long ? 'dial-tick long' : 'dial-tick'} />;
      })}
      {(['N', 'E', 'S', 'W'] as const).map((l, i) => {
        const [x, y] = pt(i * 90, R - 20);
        return (
          <text key={l} x={x} y={y} className={'dial-lab' + (l === 'N' ? ' n' : '')} textAnchor="middle" dominantBaseline="central">
            {l}
          </text>
        );
      })}
      {answer != null && (() => {
        const [x, y] = pt(answer, R - 2);
        return <line x1={c} y1={c} x2={x} y2={y} className="dial-answer" />;
      })()}
      {(() => {
        const [x, y] = pt(value, R - 2);
        const [bx, by] = pt(value + 180, 14);
        return (
          <>
            <line x1={bx} y1={by} x2={x} y2={y} className="dial-needle" />
            <circle cx={x} cy={y} r={7} className="dial-knob" />
            <circle cx={c} cy={c} r={5} className="dial-hub" />
          </>
        );
      })()}
    </svg>
  );
}

export const COMPASS8 = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compassWord = (deg: number) => COMPASS8[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
export const angleDiff = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
export type { UV };

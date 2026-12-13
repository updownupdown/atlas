/** One stroke icon set, 24px grid, 2px stroke, round caps. */
const P: Record<string, string> = {
  globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2c2.8 2.7 4 6.2 4 10s-1.2 7.3-4 10M12 2c-2.8 2.7-4 6.2-4 10s1.2 7.3 4 10',
  play: 'M4.5 3h6v6h-6zM13.5 3h6v6h-6zM4.5 12h6v6h-6zM13.5 12h6v6h-6z',
  daily: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  craft: 'M3 20 9.5 7l4 7.5L16 11l5 9zM9.5 7l1.8 3.6',
  sliders: 'M20 7h-9M14 17H5M17 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM7 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  close: 'M18 6 6 18M6 6l12 12',
  back: 'm15 18-6-6 6-6',
  next: 'm9 18 6-6-6-6',
  grip: 'M5 9h14M5 15h14',
  search: 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM21 21l-4.3-4.3',
  type: 'M4 7V4h16v3M9 20h6M12 4v16',
  target: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  flag: 'M4 22V4M4 4h13l-2.5 4.5L17 13H4',
  pin: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0zM12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  capital: 'M3 21h18M5 21V11M19 21V11M9 21v-6M15 21v-6M3 11l9-7 9 7z',
  layers: 'm12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  check: 'M20 6 9 17l-5-5',
  arrow: 'M12 19V5M5 12l7-7 7 7',
  compass: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM16.2 7.8l-2.1 6.3-6.3 2.1 2.1-6.3z',
  route: 'M6 16a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15',
  ring: 'M12 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM5 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 14a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM10 10.5l-3 4M14 10.5l3 4M8 17h8',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  sort: 'M3 6h11M3 12h8M3 18h5M17 4v16M14 17l3 3 3-3',
  anchor: 'M12 5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM12 5v17M5 12H2a10 10 0 0 0 20 0h-3',
  shapes: 'M8.5 2 3 11h11zM17 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM3 14h7v7H3z',
  river: 'M2 6c3 0 3 2 6 2s3-2 6-2 3 2 6 2 2 0 2 0M2 12c3 0 3 2 6 2s3-2 6-2 3 2 6 2M2 18c3 0 3 2 6 2s3-2 6-2 3 2 6 2',
  eyeoff: 'M10.7 5.1A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17.7 17.7 0 0 1-2.2 3.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 1 0 4.2 4.2M2 2l20 20',
  tap: 'M9 11V5.5a1.5 1.5 0 0 1 3 0V11M12 10.5V9a1.5 1.5 0 0 1 3 0v2M15 10.5a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.7L3.2 16a1.6 1.6 0 0 1 2.7-1.8L9 17',
  refresh: 'M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  upload: 'M12 21V9M7 14l5-5 5 5M5 3h14',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 16v-4M12 8h.01',
  share: 'M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13',
  hint: 'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V16h8v-1.3A7 7 0 0 0 12 2z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  locate: 'M12 2v3M12 19v3M2 12h3M19 12h3M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z',
  sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  north: 'M12 2 6 20l6-4 6 4z',
  thermo: 'M14 14.8V4a2 2 0 1 0-4 0v10.8a4 4 0 1 0 4 0z',
  clue: 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16',
  five: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM8 12h.01M12 8h.01M16 12h.01M12 16h.01M12 12h.01',
  mountain: 'm8 3 4 8 5-5 5 15H2L8 3z',
  island: 'M2 18c2.5 0 2.5 2 5 2s2.5-2 5-2 2.5 2 5 2 2.5-2 5-2M6 15c1-4 4-6 7-6s5 2 6 6M12 9V4M12 4c1.5-1.5 4-1.5 5 0M12 4c-1.5-1.5-4-1.5-5 0',
  city: 'M3 21h18M5 21V8l6-4v17M11 21V10h8v11M8 9v.01M8 12v.01M8 15v.01M14 13v.01M17 13v.01M14 16v.01M17 16v.01',
  water: 'M12 2.7s7 7.3 7 12.3a7 7 0 1 1-14 0c0-5 7-12.3 7-12.3z',
  dune: 'M2 18c4-6 8-6 12-2s6 3 8 1M2 13c3-3 6-3 9-1',
  map: 'M9 3 3 5v16l6-2 6 2 6-2V3l-6 2zM9 3v16M15 5v16',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v6l4 2',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',
  scale: 'M2 18h20M4 18v-4M8 18v-2M12 18v-4M16 18v-2M20 18v-4',
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 22, color = 'currentColor', width = 2, style }: { name: IconName; size?: number; color?: string; width?: number; style?: React.CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', ...style }}>
      <path d={P[name]} />
    </svg>
  );
}

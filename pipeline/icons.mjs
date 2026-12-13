// Draws the app icon as SVG and renders the PNG sizes the install needs.
import { Resvg } from '@resvg/resvg-js';
import { writeFileSync, mkdirSync } from 'node:fs';

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });

function icon({ rounded, scale = 1 }) {
  const c = 256, r = 168 * scale;
  const k = (v) => c + (v - c) * scale;
  const pin = `M${k(318)} ${k(232)}c0 ${36 * scale}-${44 * scale} ${74 * scale}-${44 * scale} ${74 * scale}s-${44 * scale}-${38 * scale}-${44 * scale}-${74 * scale}a${44 * scale} ${44 * scale} 0 0 1 ${88 * scale} 0z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="s" cx="38%" cy="32%" r="80%">
      <stop offset="0" stop-color="#3B83B5"/>
      <stop offset="0.6" stop-color="#1F5F8B"/>
      <stop offset="1" stop-color="#16466A"/>
    </radialGradient>
    <clipPath id="g"><circle cx="${c}" cy="${c}" r="${r}"/></clipPath>
  </defs>
  ${rounded ? '<rect width="512" height="512" rx="116" fill="#F6F4EF"/>' : '<rect width="512" height="512" fill="#F6F4EF"/>'}
  <ellipse cx="${c}" cy="${k(440)}" rx="${120 * scale}" ry="${14 * scale}" fill="#18222E" opacity="0.08"/>
  <circle cx="${c}" cy="${c}" r="${r}" fill="url(#s)"/>
  <g clip-path="url(#g)" fill="#F6F4EF">
    <path d="M${k(150)} ${k(160)}c${30 * scale}-${30 * scale} ${80 * scale}-${34 * scale} ${104 * scale}-${10 * scale}c${14 * scale} ${14 * scale} ${4 * scale} ${34 * scale}-${16 * scale} ${42 * scale}c-${22 * scale} ${10 * scale}-${18 * scale} ${36 * scale}-${44 * scale} ${44 * scale}c-${26 * scale} ${8 * scale}-${58 * scale}-${2 * scale}-${66 * scale}-${26 * scale}c-${6 * scale}-${20 * scale} ${4 * scale}-${32 * scale} ${22 * scale}-${50 * scale}z" opacity="0.95"/>
    <path d="M${k(214)} ${k(282)}c${26 * scale}-${8 * scale} ${50 * scale} ${10 * scale} ${52 * scale} ${36 * scale}c${2 * scale} ${30 * scale}-${16 * scale} ${66 * scale}-${38 * scale} ${84 * scale}c-${14 * scale} ${12 * scale}-${30 * scale} ${2 * scale}-${30 * scale}-${18 * scale}c0-${22 * scale}-${12 * scale}-${34 * scale}-${16 * scale}-${54 * scale}c-${4 * scale}-${22 * scale} ${10 * scale}-${42 * scale} ${32 * scale}-${48 * scale}z" opacity="0.95"/>
    <path d="M${k(330)} ${k(300)}c${22 * scale}-${6 * scale} ${48 * scale} ${4 * scale} ${56 * scale} ${22 * scale}c${6 * scale} ${16 * scale}-${8 * scale} ${30 * scale}-${26 * scale} ${30 * scale}c-${20 * scale} 0-${40 * scale}-${10 * scale}-${44 * scale}-${26 * scale}c-${2 * scale}-${12 * scale} ${4 * scale}-${22 * scale} ${14 * scale}-${26 * scale}z" opacity="0.95"/>
  </g>
  <g fill="none" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="${5 * scale}" clip-path="url(#g)">
    <ellipse cx="${c}" cy="${c}" rx="${72 * scale}" ry="${r}"/>
    <line x1="${c}" y1="${c - r}" x2="${c}" y2="${c + r}"/>
    <path d="M${c - r} ${c}h${2 * r}M${k(110)} ${k(176)}h${292 * scale}M${k(110)} ${k(336)}h${292 * scale}"/>
  </g>
  <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="#18222E" stroke-opacity="0.12" stroke-width="${3 * scale}"/>
  <g>
    <path d="${pin}" fill="#D9732B" stroke="#F6F4EF" stroke-width="${10 * scale}" stroke-linejoin="round"/>
    <circle cx="${k(274)}" cy="${k(232)}" r="${15 * scale}" fill="#F6F4EF"/>
  </g>
</svg>`;
}

const rounded = icon({ rounded: true });
writeFileSync(new URL('icon.svg', out), rounded);
const square = icon({ rounded: false });
const maskable = icon({ rounded: false, scale: 0.8 });
const png = (svg, size, name) => writeFileSync(new URL(name, out), new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng());
png(square, 192, 'icon-192.png');
png(square, 512, 'icon-512.png');
png(maskable, 512, 'maskable-512.png');
png(square, 180, 'apple-180.png');
console.log('icons written');

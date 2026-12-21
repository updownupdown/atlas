// Draws realistic shaded land relief (and optional bathymetric ocean) on a
// shared WebGL2 canvas. Runs the map projection backwards per pixel so terrain
// aligns precisely with d3/GlobeFrame vector coastlines at every rotation and
// zoom.
//
// Visual craft:
// - Multi-directional Swiss/Imhof hillshading (warm NW sun + cool SE sky fill)
// - Slope-based alpine rock tone & subtle cavity/ridge ambient occlusion
// - Below-sea-level land stays dry basin terrain (never falsely flooded)
// - Coarse WebP water bleed inside vector coastlines is replaced cleanly
// - Primary + fallback elevation textures stay live during zooms and pans

import { currentDetail, detailVersion, fallbackDetail, type DetailData } from './terrainDetail';

const VERT = `#version 300 es
in vec2 p;
void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `precision highp float;
uniform sampler2D tex;
uniform vec2 res;       // device pixels
uniform float dpr;
uniform int kind;       // 0 globe, 1 azimuthal, 2 equal earth
uniform vec2 tr;        // translate (css px)
uniform float k;        // scale
uniform vec3 rot;       // d3 rotate, radians
uniform vec2 c0;        // equal earth: raw coords of the centre
uniform float landOnly; // 1 = clip-friendly land pass (no blue WebP coast bleed)

uniform sampler2D dtex; // primary sharp elevation (biased R16F or R32F)
uniform sampler2D ctex; // tiny coarse reference for biome tint subtraction
uniform float dOn;
uniform float dN;
uniform vec2 dOrg;
uniform vec2 dSize;
uniform float dEx;
uniform float dBase;
uniform float dCs;

uniform sampler2D ftex; // fallback elevation (previous zoom/area)
uniform float fOn;
uniform float fN;
uniform vec2 fOrg;
uniform vec2 fSize;
uniform float fEx;
uniform float fBase;

out vec4 o;
const float PI = 3.141592653589793;
const float A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
const float M = 0.8660254037844386;

// Natural hypsometric land ramp (warmer and brighter than ocean & lakes so water always reads clearly)
vec3 landRamp(float e){
  float xs[9] = float[9](-450.0, 0.0, 220.0, 650.0, 1250.0, 2200.0, 3600.0, 4900.0, 6400.0);
  vec3 cs[9] = vec3[9](
    vec3(186, 208, 166), // dry depression / polder basin (never water!)
    vec3(192, 218, 174), // coastal lowland sage
    vec3(208, 225, 185), // fertile plain
    vec3(222, 224, 190), // rolling piedmont
    vec3(224, 212, 182), // warm upland / foothills
    vec3(212, 196, 170), // montane ochre-taupe
    vec3(202, 194, 184), // high alpine rock
    vec3(226, 228, 232), // snow-line scree
    vec3(245, 247, 250)  // glacial peak
  );
  if (e <= xs[0]) return cs[0] / 255.0;
  for (int i = 1; i < 9; i++) {
    if (e <= xs[i]) return mix(cs[i - 1], cs[i], (e - xs[i - 1]) / (xs[i] - xs[i - 1])) / 255.0;
  }
  return cs[8] / 255.0;
}

// Re-graded ocean ramp: noticeably richer and darker than lowland green
vec3 seaRamp(float depth01){
  vec3 shallow = vec3(141, 187, 213) / 255.0; // #8DBBD5
  vec3 mid     = vec3(111, 161, 196) / 255.0; // #6FA1C4
  vec3 deep    = vec3( 81, 134, 171) / 255.0; // #5186AB
  if (depth01 < 0.45) return mix(shallow, mid, depth01 / 0.45);
  return mix(mid, deep, (depth01 - 0.45) / 0.55);
}

// Multi-directional Swiss/Imhof hillshade returning warm-sun / cool-shadow RGB multiplier
vec3 imhofShade(float gx, float gy, out float slopeOut) {
  float g2 = gx * gx + gy * gy;
  float invLen = inversesqrt(g2 + 1.0);
  // Surface normal pointing east=+x, south=+y (screen down), up=+z
  vec3 n = vec3(gx, gy, 1.0) * invLen;
  slopeOut = clamp(sqrt(g2) * 0.65, 0.0, 1.0);

  // 4 azimuths: NW primary + W + N + subtle SW fill so no ridge ever disappears
  float sNW = clamp(dot(n, normalize(vec3( 0.55,  0.55, 0.63))), 0.0, 1.0);
  float sW  = clamp(dot(n, normalize(vec3( 0.72,  0.12, 0.68))), 0.0, 1.0);
  float sN  = clamp(dot(n, normalize(vec3( 0.12,  0.72, 0.68))), 0.0, 1.0);
  float sSW = clamp(dot(n, normalize(vec3( 0.45, -0.45, 0.77))), 0.0, 1.0);
  float s = 0.52 * sNW + 0.20 * sW + 0.18 * sN + 0.10 * sSW;
  // Normalize against flat ground luminance (~0.665)
  float d = clamp((s - 0.665) / 0.34, -1.0, 1.0);

  // Cool blue-slate shadow vs warm sunlit highlight
  vec3 shadow = vec3(0.76, 0.82, 0.90);
  vec3 light  = vec3(1.06, 1.03, 0.96);
  return d >= 0.0 ? mix(vec3(1.0), light, d) : mix(vec3(1.0), shadow, -d);
}

// Legacy grayscale factor matching terrain-4096.webp's baked shading for clean tint extraction
float legacyShade(float gx, float gy) {
  float s = clamp((0.5 * gx + 0.5 * gy + 0.7071) / sqrt(gx * gx + gy * gy + 1.0), 0.0, 1.2);
  return clamp(0.55 + 0.45 * s / 0.7071, 0.55, 1.12);
}

float sampleElev(sampler2D t, vec2 uv, float base, float fb) {
  float r = textureLod(t, uv, 0.0).r;
  float minValid = landOnly > 0.5 ? -600.0 : -12000.0;
  return (r + base < minValid || r < -15000.0) ? fb : r + base;
}

#ifdef DETAIL
// Evaluates detailed Imhof-shaded land colour from an elevation texture
vec4 evalLayer(sampler2D t, vec2 size, float N, vec2 org, float ex, float base, float u, float lat, vec3 baseCol, float wb, bool hasCoarse, float cStep) {
  float latc = clamp(lat, -1.4835, 1.4835);
  vec2 tc = vec2(
    mod(fract(u) * N - org.x, N) * 256.0,
    ((1.0 - log(tan(PI * 0.25 + latc * 0.5)) / PI) * 0.5 * N - org.y) * 256.0
  );
  float edge = min(min(tc.x, size.x - tc.x), min(tc.y, size.y - tc.y));
  if (edge < 1.5) return vec4(0.0);

  vec2 px = 1.0 / size;
  vec2 uv = tc * px;
  float r0 = textureLod(t, uv, 0.0).r;
  float e0 = r0 + base;
  float minValid = landOnly > 0.5 ? -600.0 : -12000.0;
  if (r0 < -15000.0 || e0 < minValid) return vec4(0.0);

  float m = max(8.0, 40075000.0 * max(0.15, cos(lat)) / (256.0 * N));
  float eE = sampleElev(t, uv + vec2(px.x, 0.0), base, e0);
  float eW = sampleElev(t, uv - vec2(px.x, 0.0), base, e0);
  float eS = sampleElev(t, uv + vec2(0.0, px.y), base, e0);
  float eN = sampleElev(t, uv - vec2(0.0, px.y), base, e0);

  float gx = (eE - eW) / (2.0 * m) * ex;
  float gy = (eS - eN) / (2.0 * m) * ex;
  float slope;
  vec3 shade = imhofShade(gx, gy, slope);

  // Subtle cavity / ridge micro-relief (local ambient occlusion)
  float avg = 0.25 * (eE + eW + eS + eN);
  float lap = clamp((e0 - avg) / max(12.0, m * 0.08), -1.0, 1.0);
  float ao = 1.0 + lap * 0.07;

  // Base hypsometric colour; blend cool weathered granite rock on steep slopes
  vec3 baseRamp = landRamp(e0);
  float rawLum = dot(baseCol, vec3(0.299, 0.587, 0.114));
  float chroma = abs(baseCol.b - baseCol.r);
  float gDiff = abs(baseCol.g - baseCol.r);

  // Preserve Greenland, Antarctica, Iceland & alpine ice/snow caps as crisp glacial white
  float iceMask = smoothstep(0.88, 0.945, rawLum)
                * (1.0 - smoothstep(0.025, 0.065, chroma))
                * (1.0 - smoothstep(0.03, 0.07, gDiff))
                * smoothstep(150.0, 750.0, max(e0, 0.0));
  // Preserve warm arid desert/plateau tones (Sahara, Arabia, Tibet, Outback)
  float warmDry = smoothstep(0.035, 0.085, baseCol.r - baseCol.b)
                * smoothstep(0.76, 0.87, rawLum)
                * (1.0 - wb);

  vec3 rock = vec3(162, 156, 146) / 255.0;
  float rockMix = smoothstep(0.30, 0.82, slope) * smoothstep(260.0, 1700.0, e0) * 0.36 * (1.0 - iceMask * 0.72);
  vec3 albedo = mix(baseRamp, rock, rockMix);
  albedo = mix(albedo, vec3(234, 224, 200) / 255.0, warmDry * 0.36 * (1.0 - rockMix));
  albedo = mix(albedo, vec3(246, 249, 252) / 255.0, iceMask * 0.90 * (1.0 - rockMix * 0.65));

  // Gentle biome tint from the world picture without leaking soft shading or coastal blue bleed
  vec3 tint = vec3(1.0);
  if (wb < 0.25 && iceMask < 0.85) {
    float cVal = hasCoarse ? textureLod(ctex, uv, 0.0).r : e0;
    float cx = hasCoarse ? (textureLod(ctex, uv + vec2(px.x * cStep, 0.0), 0.0).r - textureLod(ctex, uv - vec2(px.x * cStep, 0.0), 0.0).r) / (2.0 * cStep * m) * 12.0 : 0.0;
    float cy = hasCoarse ? (textureLod(ctex, uv + vec2(0.0, px.y * cStep), 0.0).r - textureLod(ctex, uv - vec2(0.0, px.y * cStep), 0.0).r) / (2.0 * cStep * m) * 12.0 : 0.0;
    float kc = legacyShade(cx, cy);
    vec3 worldEst = baseCol / max(landRamp(max(cVal, 0.0)) * kc, vec3(0.08));
    tint = clamp(mix(vec3(1.0), worldEst, 0.65 * (1.0 - wb * 3.0) * (1.0 - iceMask)), vec3(0.84), vec3(1.16));
  }

  // Keep glacial ice slightly cooler in shadow and luminous in sun
  vec3 iceShade = mix(vec3(0.83, 0.88, 0.95), vec3(1.04, 1.03, 1.01), clamp((shade.r - 0.76) / 0.30, 0.0, 1.0));
  vec3 finalShade = mix(shade, iceShade, iceMask * 0.55);

  vec3 lit = clamp(albedo * tint * finalShade * ao, 0.0, 1.0);

  // Only treat pixels as sea in non-landOnly pass when both elevation AND coarse WebP agree
  if (landOnly < 0.5) {
    float isSea = step(e0, 0.2) * smoothstep(0.25, 0.55, wb);
    vec3 sCol = seaRamp(clamp((-e0) / 3500.0, 0.0, 1.0));
    lit = mix(lit, sCol, isSea);
  }

  float fw = max(fwidth(tc.x), fwidth(tc.y));
  float resFade = 1.0 - smoothstep(2.2, 4.2, fw);
  float edgeFade = clamp((edge - 1.5) / 10.0, 0.0, 1.0);
  return vec4(lit, resFade * edgeFade);
}
#endif

void main(){
  float sx = gl_FragCoord.x / dpr;
  float sy = (res.y - gl_FragCoord.y) / dpr;
  float X = (sx - tr.x) / k;
  float Y = (tr.y - sy) / k;
  vec3 v; float a = 1.0;
  if (kind == 0) {
    float r2 = X * X + Y * Y;
    float r = sqrt(r2);
    a = clamp((1.0 - r) * k * dpr + 0.5, 0.0, 1.0);
    if (a <= 0.0) discard;
    v = vec3(sqrt(max(0.0, 1.0 - min(r2, 1.0))), X, Y);
  } else if (kind == 1) {
    float rho = sqrt(X * X + Y * Y);
    if (rho > PI) discard;
    float s = rho > 1e-6 ? sin(rho) / rho : 1.0;
    v = vec3(cos(rho), X * s, Y * s);
  } else {
    float x = X + c0.x, y = Y + c0.y;
    float l = y;
    for (int i = 0; i < 8; i++) {
      float l2 = l * l, l6 = l2 * l2 * l2;
      float fy = l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2)) - y;
      float fp = A1 + 3.0 * A2 * l2 + l6 * (7.0 * A3 + 9.0 * A4 * l2);
      l -= fy / fp;
    }
    float l2 = l * l, l6 = l2 * l2 * l2;
    float lam = M * x * (A1 + 3.0 * A2 * l2 + l6 * (7.0 * A3 + 9.0 * A4 * l2)) / cos(l);
    float sp = sin(l) / M;
    if (abs(lam) > PI || abs(sp) > 1.0) discard;
    float ph = asin(sp);
    v = vec3(cos(ph) * cos(lam), cos(ph) * sin(lam), sin(ph));
  }

  // Undo d3's rotation
  float cp = cos(rot.y), sp2 = sin(rot.y), cg = cos(rot.z), sg = sin(rot.z);
  float yy = v.y * cg + v.z * sg;
  float kk = v.z * cg - v.y * sg;
  float xx = v.x * cp + kk * sp2;
  float zz = kk * cp - v.x * sp2;
  float lat = asin(clamp(zz, -1.0, 1.0));
  float lon = atan(yy, xx) - rot.x;
  float u = lon / (2.0 * PI) + 0.5;
  float t = 0.5 - lat / PI;

  // Sample smoothly across the 180° seam
  float u1 = fract(u), u2 = fract(u + 0.5) - 0.5;
  vec2 dx1 = vec2(dFdx(u1), dFdx(t)), dy1 = vec2(dFdy(u1), dFdy(t));
  vec2 dx2 = vec2(dFdx(u2), dFdx(t)), dy2 = vec2(dFdy(u2), dFdy(t));
  bool use2 = abs(dx2.x) + abs(dy2.x) < abs(dx1.x) + abs(dy1.x);
  vec4 c = use2 ? textureGrad(tex, vec2(u2 < 0.0 ? u2 + 1.0 : u2, t), dx2, dy2)
                : textureGrad(tex, vec2(u1, t), dx1, dy1);

  // Detect baked water in terrain-4096.webp (ocean + pale lakes)
  float br = c.b - c.r;
  float wb = smoothstep(8.0 / 255.0, 24.0 / 255.0, br);
  float wbTight = smoothstep(10.0 / 255.0, 26.0 / 255.0, br);

  // Slightly refine WebP land contrast & warmth so reliefs pop cleanly
  vec3 webpLand = clamp((c.rgb - 0.78) * 1.08 + 0.765, 0.0, 1.0);
  // Subtle cool tint in deep land shadows of WebP (low luminance)
  float lum = dot(webpLand, vec3(0.299, 0.587, 0.114));
  webpLand = mix(webpLand * vec3(0.95, 0.98, 1.03), webpLand, smoothstep(0.62, 0.80, lum));

  // Re-grade WebP ocean into richer darker blue while keeping bathymetric variation
  float seaDepth01 = clamp((228.0 / 255.0 - lum) / (58.0 / 255.0), 0.0, 1.0);
  vec3 webpSea = seaRamp(seaDepth01);

  // When clipping strictly to vector land polygons, eliminate blue coastal bleed
  // (glacial shadows stay cool-white since chroma on ice is tiny, well below wbTight)
  vec3 baseCol = landOnly > 0.5
    ? mix(webpLand, vec3(196, 218, 178) / 255.0, wbTight)
    : mix(webpLand, webpSea, wb);
  vec3 col = baseCol;

#ifdef DETAIL
  // Layer 1: fallback (previous zoom/area) keeps panning & zooming seamless
  if (fOn > 0.5) {
    vec4 fb = evalLayer(ftex, fSize, fN, fOrg, fEx, fBase, u, lat, c.rgb, wb, false, 4.0);
    if (fb.a > 0.0) col = mix(col, fb.rgb, fb.a);
  }
  // Layer 2: primary sharp elevation area with full Imhof relief & biome tint
  if (dOn > 0.5) {
    vec4 pr = evalLayer(dtex, dSize, dN, dOrg, dEx, dBase, u, lat, c.rgb, wb, true, dCs);
    if (pr.a > 0.0) col = mix(col, pr.rgb, pr.a);
  }
#endif

  o = vec4(col * a, a);
}`;

export interface TerrainView {
  kind: 'globe' | 'azimuthal' | 'flat';
  w: number;
  h: number;
  dpr: number;
  translate: [number, number];
  scale: number;
  /** d3 rotate, degrees */
  rotate: [number, number, number];
  /** equal earth only: raw projected coords of the map centre */
  c0?: [number, number];
  /** true when MapView clips this output to crisp vector land polygons */
  landOnly?: boolean;
}

const URL_ = `${import.meta.env.BASE_URL}data/terrain-4096.webp`;

const UNIFORMS = [
  'res', 'dpr', 'kind', 'tr', 'k', 'rot', 'c0', 'landOnly', 'tex',
  'dtex', 'ctex', 'dOn', 'dN', 'dOrg', 'dSize', 'dEx', 'dBase', 'dCs',
  'ftex', 'fOn', 'fN', 'fOrg', 'fSize', 'fEx', 'fBase',
] as const;
type UniformName = (typeof UNIFORMS)[number];

let gl: WebGL2RenderingContext | null = null;
let useF32Linear = false;
let baseTex: WebGLTexture | null = null;
let baseImg: HTMLImageElement | null = null;
let dtex: WebGLTexture | null = null;
let ctex: WebGLTexture | null = null;
let ftex: WebGLTexture | null = null;
let uLoc: Record<UniformName, WebGLUniformLocation | null> | null = null;
let dVer = -1;
let uploadedPrimary: DetailData | null = null;
let uploadedFallback: DetailData | null = null;
let lastKey = '';
let cv: HTMLCanvasElement | null = null;
let prog: WebGLProgram | null = null;
let ready = false;
let failed = false;
let loading = false;
const waiting = new Set<() => void>();

function cacheUniforms(context: WebGL2RenderingContext, program: WebGLProgram) {
  const map = {} as Record<UniformName, WebGLUniformLocation | null>;
  for (const name of UNIFORMS) map[name] = context.getUniformLocation(program, name);
  return map;
}

function uploadBase(context: WebGL2RenderingContext, img: HTMLImageElement) {
  if (baseTex) context.deleteTexture(baseTex);
  const t = context.createTexture();
  context.activeTexture(context.TEXTURE0);
  context.bindTexture(context.TEXTURE_2D, t);
  context.texImage2D(context.TEXTURE_2D, 0, context.RGBA, context.RGBA, context.UNSIGNED_BYTE, img);
  context.generateMipmap(context.TEXTURE_2D);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR_MIPMAP_LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.REPEAT);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
  const aniso = context.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) context.texParameterf(context.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  baseTex = t;
}

function uploadR(context: WebGL2RenderingContext, unit: number, tex: WebGLTexture | null, w: number, h: number, data: Float32Array): WebGLTexture {
  const t = tex ?? context.createTexture()!;
  context.activeTexture(unit);
  context.bindTexture(context.TEXTURE_2D, t);
  context.pixelStorei(context.UNPACK_ALIGNMENT, 1);
  const fmt = useF32Linear ? context.R32F : context.R16F;
  context.texImage2D(context.TEXTURE_2D, 0, fmt, w, h, 0, context.RED, context.FLOAT, data);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
  context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);
  context.activeTexture(context.TEXTURE0);
  return t;
}

function smoothExaggeration(z: number) {
  // Smooth continuous taper from continental relief down to crisp alpine valleys
  return Math.max(1.35, 11.5 * Math.pow(2, -(z - 4) * 0.56));
}

function setupGL(): boolean {
  if (!cv) return false;
  gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false, alpha: true, preserveDrawingBuffer: false });
  if (!gl) return false;
  // R32F linear gives exact float32 precision in the highest peaks when supported
  useF32Linear = !!gl.getExtension('OES_texture_float_linear');
  const sh = (type: number, src: string) => {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) || 'shader');
    return s;
  };
  const build = (detail: boolean) => {
    const pr = gl!.createProgram()!;
    const vs = sh(gl!.VERTEX_SHADER, VERT);
    const fs = sh(gl!.FRAGMENT_SHADER, `#version 300 es\n${detail ? '#define DETAIL 1\n' : ''}${FRAG}`);
    gl!.attachShader(pr, vs);
    gl!.attachShader(pr, fs);
    gl!.linkProgram(pr);
    gl!.deleteShader(vs);
    gl!.deleteShader(fs);
    if (!gl!.getProgramParameter(pr, gl!.LINK_STATUS)) throw new Error('link');
    return pr;
  };
  try {
    prog = build(true);
  } catch {
    prog = build(false);
  }
  gl.useProgram(prog);
  uLoc = cacheUniforms(gl, prog);
  gl.uniform1i(uLoc.tex, 0);
  gl.uniform1i(uLoc.dtex, 1);
  gl.uniform1i(uLoc.ctex, 2);
  gl.uniform1i(uLoc.ftex, 3);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  dtex = null;
  ctex = null;
  ftex = null;
  uploadedPrimary = null;
  uploadedFallback = null;
  dVer = -1;
  lastKey = '';
  if (baseImg) uploadBase(gl, baseImg);
  return true;
}

function init(): boolean {
  if (gl || failed) return !!gl;
  try {
    cv = document.createElement('canvas');
    cv.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      gl = null;
      prog = null;
      uLoc = null;
      baseTex = null;
      dtex = null;
      ctex = null;
      ftex = null;
      uploadedPrimary = null;
      uploadedFallback = null;
      dVer = -1;
      lastKey = '';
    });
    cv.addEventListener('webglcontextrestored', () => {
      try {
        if (setupGL() && baseImg) {
          ready = true;
          waiting.forEach((f) => f());
          waiting.clear();
        }
      } catch {
        failed = true;
      }
    });
    if (!setupGL()) throw new Error('no webgl2');
    return true;
  } catch {
    failed = true;
    gl = null;
    return false;
  }
}

function load() {
  if (loading || ready || !gl) return;
  loading = true;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    baseImg = img;
    if (!gl) {
      loading = false;
      return;
    }
    uploadBase(gl, img);
    ready = true;
    waiting.forEach((f) => f());
    waiting.clear();
  };
  img.onerror = () => {
    failed = true;
    loading = false;
  };
  img.src = URL_;
}

/** True once the terrain picture can be drawn. Calls `onReady` later if not yet. */
export function terrainReady(onReady: () => void): boolean {
  if (!init()) return false;
  if (ready) return true;
  waiting.add(onReady);
  load();
  return false;
}

export function terrainAvailable() {
  return init();
}

export function terrainKey(v: TerrainView) {
  return `${v.kind}|${v.landOnly ? 1 : 0}|${v.w.toFixed(1)}|${v.h.toFixed(1)}|${v.dpr}|${v.translate[0].toFixed(2)}|${v.translate[1].toFixed(2)}|${v.scale.toFixed(3)}|${v.rotate[0].toFixed(4)}|${v.rotate[1].toFixed(4)}|${v.rotate[2].toFixed(4)}|${detailVersion()}`;
}

/** Paints the terrain for this view and returns the canvas to copy from. */
export function renderTerrain(v: TerrainView): HTMLCanvasElement | null {
  if (!gl || !ready || !prog || !cv || !uLoc) return null;
  const key = terrainKey(v);
  const W = Math.round(v.w * v.dpr);
  const H = Math.round(v.h * v.dpr);
  if (cv.width !== W || cv.height !== H) {
    cv.width = W;
    cv.height = H;
    lastKey = '';
  }
  if (key === lastKey) return cv;
  lastKey = key;

  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const R = Math.PI / 180;
  gl.uniform2f(uLoc.res, W, H);
  gl.uniform1f(uLoc.dpr, v.dpr);
  gl.uniform1i(uLoc.kind, v.kind === 'globe' ? 0 : v.kind === 'azimuthal' ? 1 : 2);
  gl.uniform2f(uLoc.tr, v.translate[0], v.translate[1]);
  gl.uniform1f(uLoc.k, v.scale);
  gl.uniform3f(uLoc.rot, v.rotate[0] * R, v.rotate[1] * R, v.rotate[2] * R);
  gl.uniform2f(uLoc.c0, v.c0?.[0] ?? 0, v.c0?.[1] ?? 0);
  gl.uniform1f(uLoc.landOnly, v.landOnly ? 1 : 0);

  const curVer = detailVersion();
  const d = currentDetail();
  const f = fallbackDetail();

  if (curVer !== dVer) {
    dVer = curVer;
    if (d && d !== uploadedPrimary) {
      dtex = uploadR(gl, gl.TEXTURE1, dtex, d.w, d.h, useF32Linear ? d.raw : d.e);
      ctex = uploadR(gl, gl.TEXTURE2, ctex, d.cw, d.ch, d.coarseElev);
      uploadedPrimary = d;
    }
    if (f && f !== uploadedFallback) {
      ftex = uploadR(gl, gl.TEXTURE3, ftex, f.w, f.h, useF32Linear ? f.raw : f.e);
      uploadedFallback = f;
    }
  }

  const dOn = !!d && !!dtex;
  gl.uniform1f(uLoc.dOn, dOn ? 1 : 0);
  if (dOn && d) {
    gl.uniform1f(uLoc.dN, 1 << d.z);
    gl.uniform2f(uLoc.dOrg, d.x0, d.y0);
    gl.uniform2f(uLoc.dSize, d.w, d.h);
    gl.uniform1f(uLoc.dEx, smoothExaggeration(d.z));
    gl.uniform1f(uLoc.dBase, useF32Linear ? 0 : d.baseElev);
    gl.uniform1f(uLoc.dCs, d.coarse);
  }

  const fOn = !!f && !!ftex;
  gl.uniform1f(uLoc.fOn, fOn ? 1 : 0);
  if (fOn && f) {
    gl.uniform1f(uLoc.fN, 1 << f.z);
    gl.uniform2f(uLoc.fOrg, f.x0, f.y0);
    gl.uniform2f(uLoc.fSize, f.w, f.h);
    gl.uniform1f(uLoc.fEx, smoothExaggeration(f.z));
    gl.uniform1f(uLoc.fBase, useF32Linear ? 0 : f.baseElev);
  }

  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return cv;
}

// Draws the terrain picture (relief, land colours, sea depth) under the map's
// shapes. One shared WebGL2 canvas does the work for every map on screen: each
// map asks it for a frame and copies the result into its own 2D canvas.
//
// The shader runs the map projection backwards for every screen pixel, so the
// picture lines up exactly with the shapes d3 draws, at any rotation or zoom.

const VERT = `#version 300 es
in vec2 p;
void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `precision highp float;
uniform sampler2D tex;
uniform vec2 res;      // device pixels
uniform float dpr;
uniform int kind;      // 0 globe, 1 azimuthal, 2 equal earth
uniform vec2 tr;       // translate (css px)
uniform float k;       // scale
uniform vec3 rot;      // d3 rotate, radians
uniform vec2 c0;       // equal earth: raw coords of the centre
uniform sampler2D dtex; // close-up elevation: r detail, g blurred to the world picture's scale
uniform float dOn;
uniform float dN;      // tiles round the world at this zoom
uniform vec2 dOrg;     // first tile x, y
uniform vec2 dSize;    // texels
uniform float dEx;     // relief exaggeration for the detail
uniform float dCs;     // detail texels per world picture texel
out vec4 o;
const float PI = 3.141592653589793;
const float A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
const float M = 0.8660254037844386;
vec3 ramp(float e){
  float xs[9] = float[9](-50.0,150.0,500.0,1000.0,1800.0,3000.0,4600.0,5800.0,7000.0);
  vec3 cs[9] = vec3[9](vec3(196,224,190),vec3(201,228,196),vec3(214,230,200),vec3(228,229,204),vec3(232,224,206),vec3(224,215,200),vec3(226,219,208),vec3(238,235,230),vec3(250,250,250));
  if (e <= xs[0]) return cs[0] / 255.0;
  for (int i = 1; i < 9; i++) if (e <= xs[i]) return mix(cs[i-1], cs[i], (e - xs[i-1]) / (xs[i] - xs[i-1])) / 255.0;
  return cs[8] / 255.0;
}
float shadeK(float gx, float gy){
  float s = clamp((0.5*gx + 0.5*gy + 0.7071) / sqrt(gx*gx + gy*gy + 1.0), 0.0, 1.2);
  return clamp(0.55 + 0.45 * s / 0.7071, 0.55, 1.12);
}
float elevAt(vec2 uv, float fb){ float e = textureLod(dtex, uv, 0.0).r; return e < -20000.0 ? fb : e; }
void main(){
  float sx = gl_FragCoord.x / dpr;
  float sy = (res.y - gl_FragCoord.y) / dpr;
  float X = (sx - tr.x) / k;
  float Y = (tr.y - sy) / k;
  vec3 v; float a = 1.0;
  if (kind == 0) {
    float r2 = X*X + Y*Y;
    float r = sqrt(r2);
    a = clamp((1.0 - r) * k * dpr + 0.5, 0.0, 1.0);
    if (a <= 0.0) discard;
    v = vec3(sqrt(max(0.0, 1.0 - min(r2, 1.0))), X, Y);
  } else if (kind == 1) {
    float rho = sqrt(X*X + Y*Y);
    if (rho > PI) discard;
    float s = rho > 1e-6 ? sin(rho) / rho : 1.0;
    v = vec3(cos(rho), X * s, Y * s);
  } else {
    float x = X + c0.x, y = Y + c0.y;
    float l = y;
    for (int i = 0; i < 8; i++) {
      float l2 = l*l, l6 = l2*l2*l2;
      float fy = l * (A1 + A2*l2 + l6*(A3 + A4*l2)) - y;
      float fp = A1 + 3.0*A2*l2 + l6*(7.0*A3 + 9.0*A4*l2);
      l -= fy / fp;
    }
    float l2 = l*l, l6 = l2*l2*l2;
    float lam = M * x * (A1 + 3.0*A2*l2 + l6*(7.0*A3 + 9.0*A4*l2)) / cos(l);
    float sp = sin(l) / M;
    if (abs(lam) > PI || abs(sp) > 1.0) discard;
    float ph = asin(sp);
    v = vec3(cos(ph)*cos(lam), cos(ph)*sin(lam), sin(ph));
  }
  // undo d3's rotation
  float cp = cos(rot.y), sp2 = sin(rot.y), cg = cos(rot.z), sg = sin(rot.z);
  float yy = v.y*cg + v.z*sg;
  float kk = v.z*cg - v.y*sg;
  float xx = v.x*cp + kk*sp2;
  float zz = kk*cp - v.x*sp2;
  float lat = asin(clamp(zz, -1.0, 1.0));
  float lon = atan(yy, xx) - rot.x;
  float u = lon / (2.0*PI) + 0.5;
  float t = 0.5 - lat / PI;
  // pick the smoother of two wrap points so the seam at 180° doesn't blur
  float u1 = fract(u), u2 = fract(u + 0.5) - 0.5;
  vec2 dx1 = vec2(dFdx(u1), dFdx(t)), dy1 = vec2(dFdy(u1), dFdy(t));
  vec2 dx2 = vec2(dFdx(u2), dFdx(t)), dy2 = vec2(dFdy(u2), dFdy(t));
  bool use2 = abs(dx2.x) + abs(dy2.x) < abs(dx1.x) + abs(dy1.x);
  vec4 c = use2 ? textureGrad(tex, vec2(u2 < 0.0 ? u2 + 1.0 : u2, t), dx2, dy2)
                : textureGrad(tex, vec2(u1, t), dx1, dy1);
  vec3 col = c.rgb;
#ifdef DETAIL
  if (dOn > 0.5) {
    float latc = clamp(lat, -1.4835, 1.4835);
    vec2 tc = vec2(mod(fract(u) * dN - dOrg.x, dN) * 256.0,
                   ((1.0 - log(tan(PI * 0.25 + latc * 0.5)) / PI) * 0.5 * dN - dOrg.y) * 256.0);
    float fw = max(fwidth(tc.x), fwidth(tc.y));
    float edge = min(min(tc.x, dSize.x - tc.x), min(tc.y, dSize.y - tc.y));
    float wb = smoothstep(10.0/255.0, 24.0/255.0, c.b - c.r);
    // only where the detail is finer than the world picture can show; the area
    // is fetched with a margin, so the soft edge sits off screen
    float f = (1.0 - smoothstep(1.5, 3.0, fw)) * clamp((edge - 2.0) / 10.0, 0.0, 1.0);
    if (f > 0.0) {
      vec2 px = 1.0 / dSize;
      vec2 uv = tc * px;
      vec2 e0 = textureLod(dtex, uv, 0.0).rg;
      if (e0.r > -20000.0) {
        float m = 40075000.0 * cos(lat) / (256.0 * dN);
        float gx = (elevAt(uv + vec2(px.x, 0.0), e0.r) - elevAt(uv - vec2(px.x, 0.0), e0.r)) / (2.0 * m) * dEx;
        float gy = (elevAt(uv + vec2(0.0, px.y), e0.r) - elevAt(uv - vec2(0.0, px.y), e0.r)) / (2.0 * m) * dEx;
        float kd = shadeK(gx, gy);
        // Land colour comes from the sharp elevation itself. The world picture
        // only lends a gentle tint (greener forests, paler deserts), so its
        // soft shading never shows through the sharp relief.
        vec2 q = px * dCs;
        float cx = (textureLod(dtex, uv + vec2(q.x, 0.0), 0.0).g - textureLod(dtex, uv - vec2(q.x, 0.0), 0.0).g) / (2.0 * dCs * m) * 12.0;
        float cy = (textureLod(dtex, uv + vec2(0.0, q.y), 0.0).g - textureLod(dtex, uv - vec2(0.0, q.y), 0.0).g) / (2.0 * dCs * m) * 12.0;
        float kc = shadeK(cx, cy);
        vec3 tint = mix(vec3(1.0), clamp(c.rgb / max(ramp(max(e0.g, 0.0)) * kc, vec3(0.05)), vec3(0.9), vec3(1.1)), 1.0 - wb);
        vec3 land = clamp(ramp(max(e0.r, 0.0)) * kd * tint, 0.0, 1.0);
        // Sea where the sharp elevation says so, with a clean edge; the world
        // picture's own soft coast is not used
        vec3 seaC = wb > 0.5 ? c.rgb : vec3(0.80, 0.89, 0.94);
        float onLand = smoothstep(-0.5, 0.5, e0.r);
        col = mix(c.rgb, mix(seaC, land, onLand), f);
      }
    }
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
}

import { currentDetail, detailVersion } from './terrainDetail';

const URL_ = `${import.meta.env.BASE_URL}data/terrain-4096.webp`;

const UNIFORMS = ['res', 'dpr', 'kind', 'tr', 'k', 'rot', 'c0', 'tex', 'dtex', 'dOn', 'dN', 'dOrg', 'dSize', 'dEx', 'dCs'] as const;
type UniformName = (typeof UNIFORMS)[number];

let gl: WebGL2RenderingContext | null = null;
let dtex: WebGLTexture | null = null;
let baseTex: WebGLTexture | null = null;
let baseImg: HTMLImageElement | null = null;
let uLoc: Record<UniformName, WebGLUniformLocation | null> | null = null;
let dVer = -1;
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

function setupGL(): boolean {
  if (!cv) return false;
  gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false, alpha: true, preserveDrawingBuffer: false });
  if (!gl) return false;
  const sh = (type: number, src: string) => {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) || 'shader');
    return s;
  };
  // with close-up relief if this device's GPU takes it, plain otherwise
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
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  dtex = null;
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
  return `${v.kind}|${v.w.toFixed(1)}|${v.h.toFixed(1)}|${v.dpr}|${v.translate[0].toFixed(2)}|${v.translate[1].toFixed(2)}|${v.scale.toFixed(3)}|${v.rotate[0].toFixed(4)}|${v.rotate[1].toFixed(4)}|${v.rotate[2].toFixed(4)}|${detailVersion()}`;
}

/** Paints the terrain for this view and returns the canvas to copy from. */
export function renderTerrain(v: TerrainView): HTMLCanvasElement | null {
  if (!gl || !ready || !prog || !cv || !uLoc) return null;
  const key = terrainKey(v);
  const W = Math.round(v.w * v.dpr), H = Math.round(v.h * v.dpr);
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

  // close-up relief, when this view has it
  const d = currentDetail();
  const curVer = detailVersion();
  if (d && curVer !== dVer) {
    dVer = curVer;
    if (!dtex) dtex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, dtex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, d.w, d.h, 0, gl.RG, gl.FLOAT, d.rg);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
  }
  const on = !!d && !!dtex;
  gl.uniform1f(uLoc.dOn, on ? 1 : 0);
  if (on && d) {
    gl.uniform1f(uLoc.dN, 1 << d.z);
    gl.uniform2f(uLoc.dOrg, d.x0, d.y0);
    gl.uniform2f(uLoc.dSize, d.w, d.h);
    gl.uniform1f(uLoc.dEx, Math.max(1.2, 12 * Math.pow(2, -(d.z - 4) * 0.6)));
    gl.uniform1f(uLoc.dCs, d.coarse);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return cv;
}

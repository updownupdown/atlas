// Draws the terrain picture (relief, land colours, sea depth) under the map's
// shapes. One shared WebGL2 canvas does the work for every map on screen: each
// map asks it for a frame and copies the result into its own 2D canvas.
//
// The shader runs the map projection backwards for every screen pixel, so the
// picture lines up exactly with the shapes d3 draws, at any rotation or zoom.

const VERT = `#version 300 es
in vec2 p;
void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D tex;
uniform vec2 res;      // device pixels
uniform float dpr;
uniform int kind;      // 0 globe, 1 azimuthal, 2 equal earth
uniform vec2 tr;       // translate (css px)
uniform float k;       // scale
uniform vec3 rot;      // d3 rotate, radians
uniform vec2 c0;       // equal earth: raw coords of the centre
out vec4 o;
const float PI = 3.141592653589793;
const float A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796;
const float M = 0.8660254037844386;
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
  o = vec4(c.rgb * a, a);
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

const URL_ = `${import.meta.env.BASE_URL}data/terrain-4096.webp`;

let gl: WebGL2RenderingContext | null = null;
let cv: HTMLCanvasElement | null = null;
let prog: WebGLProgram | null = null;
let ready = false;
let failed = false;
let loading = false;
const waiting = new Set<() => void>();

function init(): boolean {
  if (gl || failed) return !!gl;
  try {
    cv = document.createElement('canvas');
    gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false, alpha: true });
    if (!gl) throw new Error('no webgl2');
    const sh = (type: number, src: string) => {
      const s = gl!.createShader(type)!;
      gl!.shaderSource(s, src);
      gl!.compileShader(s);
      if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) || 'shader');
      return s;
    };
    prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    cv.addEventListener('webglcontextlost', () => {
      failed = true;
      gl = null;
    });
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
    if (!gl) return;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    ready = true;
    waiting.forEach((f) => f());
    waiting.clear();
  };
  img.onerror = () => {
    failed = true;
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

/** Paints the terrain for this view and returns the canvas to copy from. */
export function renderTerrain(v: TerrainView): HTMLCanvasElement | null {
  if (!gl || !ready || !prog || !cv) return null;
  const W = Math.round(v.w * v.dpr), H = Math.round(v.h * v.dpr);
  if (cv.width !== W || cv.height !== H) {
    cv.width = W;
    cv.height = H;
  }
  gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  const u = (n: string) => gl!.getUniformLocation(prog!, n);
  const R = Math.PI / 180;
  gl.uniform2f(u('res'), W, H);
  gl.uniform1f(u('dpr'), v.dpr);
  gl.uniform1i(u('kind'), v.kind === 'globe' ? 0 : v.kind === 'azimuthal' ? 1 : 2);
  gl.uniform2f(u('tr'), v.translate[0], v.translate[1]);
  gl.uniform1f(u('k'), v.scale);
  gl.uniform3f(u('rot'), v.rotate[0] * R, v.rotate[1] * R, v.rotate[2] * R);
  gl.uniform2f(u('c0'), v.c0?.[0] ?? 0, v.c0?.[1] ?? 0);
  gl.uniform1i(u('tex'), 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return cv;
}

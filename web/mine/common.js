/* Shorepaper · khung chung cho các chủ đề tự thiết kế (Snowfield, Dunes, Starlight).
   Giữ cùng giao thức với các trang Deskland: ?wallpaper=1 nhận tin từ host, ?preview=1 nhận tin từ trang cài đặt.
   share.js dùng các biến toàn cục: cv, draw(), icons, W, H, WALL, paused, frameN, cacheOK, TASKBAR, GRID_X0/Y0, CELL_W/H.

   Mỗi chủ đề gọi startTheme({ defaults, shader, uniforms, decorate, reset, relayout, step, overlay }) với:
   - shader: GLSL `vec3 paint(vec2 p, vec2 dp)` vẽ nền mỗi khung (xem phần WebGL2 bên dưới); uniforms: các khoá P đưa vào shader (u_<khoá>)
   - decorate(g, s): vẽ đồ vật tĩnh (cây, đá…) bằng 2D context g (đã scale theo s)
   - relayout(): khi dời icon, sắp lại vật chuyển động theo chỗ mới mà không tạo lại từ đầu (không có thì gọi reset)
   - step(dt, now): cập nhật chuyển động
   - overlay(g, now): vẽ phần chuyển động mỗi khung hình (toạ độ CSS px) */
'use strict';
const QS = new URLSearchParams(location.search);
const WALL = QS.has('wallpaper');
const PREVIEW = QS.has('preview');
const CELL_W = 76, CELL_H = 100, GRID_X0 = 4, GRID_Y0 = 6, TASKBAR = 0;
let W = innerWidth, H = innerHeight;
const cv = document.getElementById('art');
const g2 = cv.getContext('2d');
let icons = [];
let paused = false, frameN = 0;
let cacheOK = false;
let gotIcons = false;
let P = {};
let DEFAULTS = {};
let THEME = null;

/* ---------------- số ngẫu nhiên theo hạt giống ---------------- */
let seed = 1;
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let rnd = mulberry(seed);
function hash2(x, y, k) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul((k | 0) + seed * 31 + 7, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* ---------------- ô nhiễu lặp (tính một lần, lấy mẫu nhanh) ---------------- */
const NT = 256;
let NOISE = null;
function buildNoise() {
  const base = new Float32Array(NT * NT);
  const r = mulberry(seed * 9973 + 1);
  for (let i = 0; i < base.length; i++) base[i] = r();
  const smooth = (u, v, period) => {           // nhiễu giá trị lặp theo chu kỳ period ô
    const x = u * period / NT, y = v * period / NT, x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => base[((j % period + period) % period) * NT + ((i % period + period) % period)];
    const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  NOISE = new Float32Array(NT * NT);
  for (let v = 0; v < NT; v++) for (let u = 0; u < NT; u++)
    NOISE[v * NT + u] = (smooth(u, v, 8) * 0.5 + smooth(u, v, 16) * 0.27 + smooth(u, v, 32) * 0.15 + smooth(u, v, 64) * 0.08);
}
// tex(x, y): nhiễu 0..1, chu kỳ 256 đơn vị; nhân/chia toạ độ để đổi cỡ hạt
function tex(x, y) {
  x = ((x % NT) + NT) % NT; y = ((y % NT) + NT) % NT;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, x1 = (x0 + 1) & (NT - 1), y1 = (y0 + 1) & (NT - 1);
  const a = NOISE[y0 * NT + x0], b = NOISE[y0 * NT + x1], c = NOISE[y1 * NT + x0], d = NOISE[y1 * NT + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/* ---------------- trường quanh icon ----------------
   field = tổng Gauss theo khoảng cách tới hình chữ nhật của từng icon (0 bên trong), có méo theo nhiễu.
   ~1 sát icon, giảm dần ra xa; chủ đề tự chọn ngưỡng làm bờ. */
const FSTEP = 6;
let FIELD = null, FGW = 0, FGH = 0, fieldVer = 0;
function buildField() {
  FGW = Math.ceil(W / FSTEP) + 3; FGH = Math.ceil(H / FSTEP) + 3;
  FIELD = new Float32Array(FGW * FGH);
  const sg = Math.max(10, P.sigma || 80), k = 1 / (2 * sg * sg), warp = (P.warp == null ? 30 : P.warp) * 1.2;
  // chủ đề có thể thêm "vật" vào trường ngoài icon (ví dụ tảng đá trong vườn đá), cùng dạng {x,y,w,h}
  const srcs = THEME && THEME.fieldExtra ? icons.concat(THEME.fieldExtra()) : icons;
  for (let j = 0; j < FGH; j++) for (let i = 0; i < FGW; i++) {
    let x = i * FSTEP, y = j * FSTEP;
    x += (tex(x / 5.3, y / 5.3) - 0.5) * warp * 2; y += (tex(x / 5.3 + 97, y / 5.3 + 41) - 0.5) * warp * 2;
    let v = 0;
    for (const ic of srcs) {
      const dx = Math.max(ic.x - x, 0, x - ic.x - ic.w), dy = Math.max(ic.y - y, 0, y - ic.y - ic.h);
      v += Math.exp(-(dx * dx + dy * dy) * k);
    }
    FIELD[j * FGW + i] = Math.min(v, 2);
  }
  fieldVer++;
}
function fieldAt(x, y) {
  if (!FIELD) return 0;
  const fx = Math.max(0, Math.min(FGW - 1.001, x / FSTEP)), fy = Math.max(0, Math.min(FGH - 1.001, y / FSTEP));
  const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, o = j * FGW + i;
  const a = FIELD[o], b = FIELD[o + 1], c = FIELD[o + FGW], d = FIELD[o + FGW + 1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const insideIcon = (x, y, pad) => icons.some(ic => x > ic.x - pad && x < ic.x + ic.w + pad && y > ic.y - pad && y < ic.y + ic.h + pad);

/* ---------------- nền vẽ bằng card đồ hoạ (WebGL2), giống cách Beach/Meadow làm ----------------
   Có 2 trường: FA (trước) và FB (sau). Mỗi khung trộn FA→FB theo curMix rồi vẽ lại toàn bộ nền → đường bờ trượt liên tục.
   Chủ đề cung cấp THEME.shader: hàm GLSL `vec3 paint(vec2 p, vec2 dp)` (p: toạ độ CSS px, dp: pixel thật), trả màu 0..255.
   Đồ vật (cây, đá, nhà…) vẽ 2D theo trường đích, mờ dần lớp cũ và hiện dần lớp mới trong lúc trượt. */
const glc = document.createElement('canvas');
const gl = glc.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, premultipliedAlpha: false, alpha: false });
let prog = null, U = {}, texFA = null, texFB = null, texNoise = null, FA = null;
let morphT0 = -1e9, morphDur = 1800, curMix = 1, glKey = '', paramsVer = 0, noiseVer = 0, noiseUp = -1;
const GL_HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uFA, uFB, uNoise;
uniform vec2 uFG; uniform float uMix, uS, uW, uH, uHpx, uSeed, uT;
out vec4 outColor;
float fgrid(sampler2D t, vec2 p) {
  vec2 g = clamp(p / ${FSTEP}.0, vec2(0.0), uFG - 1.001); ivec2 i = ivec2(floor(g)); vec2 f = g - vec2(i);
  float a = texelFetch(t, i, 0).r, b = texelFetch(t, i + ivec2(1, 0), 0).r, c = texelFetch(t, i + ivec2(0, 1), 0).r, d = texelFetch(t, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fieldAt(vec2 p) { return mix(fgrid(uFA, p), fgrid(uFB, p), uMix); }
float tex(float x, float y) { return texture(uNoise, (vec2(x, y) + 0.5) / 256.0).r; }
float ss(float a, float b, float v) { float t = clamp((v - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float hash2(vec2 q, float k) {
  uint x = uint(int(q.x)), y = uint(int(q.y));
  uint h = (x * 374761393u) ^ (y * 668265263u) ^ (uint(int(k) + int(uSeed) * 31 + 7) * 2246822519u);
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
`;
const GL_MAIN = `
void main() {
  vec2 dp = vec2(floor(gl_FragCoord.x), uHpx - 1.0 - floor(gl_FragCoord.y));
  vec3 c = paint(dp / uS, dp);
  outColor = vec4(clamp(c / 255.0, 0.0, 1.0), 1.0);
}`;
function glCompile(type, src) {
  const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('GLSL: ' + gl.getShaderInfoLog(sh));
  return sh;
}
function glInit() {
  const vs = glCompile(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }');
  const uniDecl = (THEME.uniforms || []).map(k => `uniform float u_${k};`).join('\n') + '\n';
  const fs = glCompile(gl.FRAGMENT_SHADER, GL_HEAD + uniDecl + THEME.shader + GL_MAIN);
  prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('GL link: ' + gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  gl.bindVertexArray(gl.createVertexArray());
  for (const n of ['uFA', 'uFB', 'uNoise', 'uFG', 'uMix', 'uS', 'uW', 'uH', 'uHpx', 'uSeed', 'uT']) U[n] = gl.getUniformLocation(prog, n);
  for (const k of THEME.uniforms || []) U['u_' + k] = gl.getUniformLocation(prog, 'u_' + k);
  const mk = (filter, wrap) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap); return t; };
  texFA = mk(gl.NEAREST, gl.CLAMP_TO_EDGE); texFB = mk(gl.NEAREST, gl.CLAMP_TO_EDGE); texNoise = mk(gl.LINEAR, gl.REPEAT);
  gl.uniform1i(U.uFA, 0); gl.uniform1i(U.uFB, 1); gl.uniform1i(U.uNoise, 2);
  if (THEME.glSetup) THEME.glSetup(gl, prog);
}
function uploadField(t, arr) {
  gl.activeTexture(t === texFA ? gl.TEXTURE0 : gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, FGW, FGH, 0, gl.RED, gl.FLOAT, arr);
}
function uploadNoise() {
  const d = new Uint8Array(NT * NT); for (let i = 0; i < d.length; i++) d[i] = Math.round(NOISE[i] * 255);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texNoise);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, NT, NT, 0, gl.RED, gl.UNSIGNED_BYTE, d);
  noiseUp = noiseVer;
}
function renderGL(now) {
  const w = cv.width, h = cv.height, s = cv._scale || 1;
  const key = `${w}x${h}@${fieldVer}@${paramsVer}@${noiseVer}`;
  if (!THEME.animated && curMix >= 1 && key === glKey) return;
  glKey = curMix >= 1 ? key : '';
  if (glc.width !== w || glc.height !== h) { glc.width = w; glc.height = h; }
  if (noiseUp !== noiseVer) uploadNoise();
  gl.viewport(0, 0, w, h);
  gl.useProgram(prog);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texFA);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texFB);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texNoise);
  gl.uniform2f(U.uFG, FGW, FGH); gl.uniform1f(U.uMix, curMix); gl.uniform1f(U.uS, s);
  gl.uniform1f(U.uW, W); gl.uniform1f(U.uH, H); gl.uniform1f(U.uHpx, h); gl.uniform1f(U.uSeed, seed); gl.uniform1f(U.uT, now / 1000);
  for (const k of THEME.uniforms || []) gl.uniform1f(U['u_' + k], Number(P[k]) || 0);
  if (THEME.glUniforms) THEME.glUniforms(gl, prog);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// Đồ vật 2D (cây, đá, nhà, đường mạch…) theo trường đích; giữ lớp cũ để mờ dần khi trượt
const decors = new Map();
let decorPrev = null, decorVer = 0;
function decorFor(w, h) {
  if (!THEME.decorate) return null;
  const key = `${w}x${h}@${decorVer}`;
  let c = decors.get(key);
  if (!c) {
    c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), s = cv._scale || 1;
    g.scale(s, s); rnd = mulberry(seed * 7 + 3); THEME.decorate(g, s);
    decors.set(key, c);
    while (decors.size > 3) decors.delete(decors.keys().next().value);
  }
  return c;
}

let ovT0 = 0, ovFrom = 1;
const OV_MS = 1600;
function sampleArr(arr, gw, gh, x, y) {
  const fx = Math.max(0, Math.min(gw - 1.001, x / FSTEP)), fy = Math.max(0, Math.min(gh - 1.001, y / FSTEP));
  const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, o = j * gw + i;
  return arr[o] + (arr[o + 1] - arr[o]) * u + (arr[o + gw] - arr[o]) * v + (arr[o] - arr[o + 1] - arr[o + gw] + arr[o + gw + 1]) * u * v;
}
// kind: 'resize' (không trượt), 'intro' (lần đầu nhận icon: đất mọc từ biển, 2,6 giây), 'icons' (dời icon, 1,8 giây), 'params'
function invalidate(fade, kind = 'resize') {
  const oldB = FIELD, oldA = FA, ogw = FGW, ogh = FGH, mixNow = curMix;
  const curDecor = cv.width ? decorFor(cv.width, cv.height) : null;
  buildField();
  if (fade && oldB && ogw === FGW && ogh === FGH && !paused) {
    // điểm xuất phát = đúng hình đang hiện (đang trượt dở thì lấy bản trộn hiện tại)
    const start = new Float32Array(FIELD.length);
    for (let i = 0; i < start.length; i++) start[i] = oldA && mixNow < 1 ? oldA[i] + (oldB[i] - oldA[i]) * mixNow : oldB[i];
    FA = start;
    morphT0 = performance.now(); morphDur = kind === 'intro' ? 2600 : kind === 'icons' ? 1800 : 900;
    decorPrev = curDecor;
  } else { FA = FIELD; morphT0 = -1e9; decorPrev = null; }
  curMix = fade && !paused ? 0 : 1;
  decorVer++;
  if (prog) { uploadField(texFA, FA); uploadField(texFB, FIELD); }
  glKey = '';
  if (kind === 'icons' && THEME.relayout) THEME.relayout();         // giữ vật đang bay/chạy, chỉ sắp lại theo chỗ mới
  else if (THEME.reset) {
    rnd = mulberry(seed * 13 + 5); THEME.reset();
    ovT0 = performance.now(); ovFrom = kind === 'resize' || kind === 'intro' ? 0 : 0.8;
  }
}

/* ---------------- vẽ ---------------- */
function drawBase(alpha) {
  const w = cv.width, h = cv.height;
  g2.setTransform(1, 0, 0, 1, 0, 0);
  g2.globalAlpha = alpha;
  g2.drawImage(glc, 0, 0, w, h);
  const dc = decorFor(w, h);
  if (decorPrev && curMix < 1 && decorPrev.width === w) {
    g2.globalAlpha = alpha * (1 - curMix); g2.drawImage(decorPrev, 0, 0);
    if (dc) { g2.globalAlpha = alpha * curMix; g2.drawImage(dc, 0, 0); }
  } else if (dc) { g2.globalAlpha = alpha; g2.drawImage(dc, 0, 0); }
  g2.globalAlpha = 1;
}
function draw(now) {
  const s = cv._scale || 1;
  if (!cacheOK) cacheOK = true;
  const e = Math.min(1, (now - morphT0) / morphDur);
  curMix = e >= 1 ? 1 : e < 0.5 ? 2 * e * e : 1 - Math.pow(-2 * e + 2, 2) / 2;
  if (curMix >= 1) decorPrev = null;
  renderGL(now);
  drawBase(1);
  g2.setTransform(s, 0, 0, s, 0, 0);
  if (THEME.overlay) THEME.overlay(g2, now);
  g2.setTransform(1, 0, 0, 1, 0, 0);
  // vật chuyển động hiện dần: phủ lại nền với độ mờ giảm dần (giữ đúng kiểu hoà màu của từng chủ đề)
  const k = Math.min(1, (now - ovT0) / OV_MS), a = ovFrom + (1 - ovFrom) * k * k * (3 - 2 * k);
  if (a < 1) drawBase(1 - a);
}

function resize() {
  W = innerWidth; H = innerHeight;
  const scale = PREVIEW ? 0.45 : Math.min(devicePixelRatio || 1, 2);
  const box = cv.getBoundingClientRect();
  cv.width = Math.round((box.width || W) * scale); cv.height = Math.round((box.height || H) * scale); cv._scale = scale;
  invalidate(false, 'resize');
}

let lastT = 0, lowPower = false;
// chạy pin hay cắm điện: host gửi tin { t: 'power', battery } (lấy từ hệ thống, đúng cả khi máy cắm điện mà tạm ngưng sạc)
function frame(now) {
  requestAnimationFrame(frame);
  if (paused) { lastT = 0; return; }
  if (now - lastT < (lowPower ? 31 : 15)) return;   // cắm điện: ~60 khung/giây; chạy pin: ~30 khung/giây
  const dt = lastT ? Math.min((now - lastT) / 1000, 0.1) : 0.016;
  lastT = now;
  if (THEME.step) THEME.step(dt, now);
  draw(now);
  frameN++;
}

/* ---------------- thông số ---------------- */
function applySettings(v, reset) {
  let changed = false, live = false;
  if (typeof v.seed === 'number' && v.seed !== seed) { seed = v.seed; buildNoise(); noiseVer++; changed = true; }
  for (const k in v) {
    if (!(k in DEFAULTS) || typeof v[k] !== typeof DEFAULTS[k] || P[k] === v[k]) continue;
    P[k] = v[k];
    if (THEME.live && THEME.live.includes(k)) live = true; else changed = true;
  }
  if (reset) changed = true;
  if (changed) { paramsVer++; invalidate(true, 'params'); }
  else if (live && THEME.reset) { rnd = mulberry(seed * 13 + 5); THEME.reset(); }
}

/* ---------------- nhận tin ---------------- */
function startHosted() {
  const handle = m => {
    if (m.t === 'pause') { paused = PREVIEW ? false : !!m.v; if (paused) { morphT0 = -1e9; ovFrom = 1; draw(performance.now()); } return; }
    if (m.t === 'power') { lowPower = !!m.battery; return; }
    if (m.t === 'settings') { applySettings(m.v || {}); return; }
    if (m.t === 'reset') { P = { ...DEFAULTS }; applySettings(m.v || {}, true); return; }
    if (m.t !== 'icons') return;
    const k = window.devicePixelRatio || 1;
    const firstIcons = !gotIcons; gotIcons = true;
    icons = m.vis ? m.r.map(([l, t, r, b]) => ({ x: l / k, y: t / k, w: (r - l) / k, h: (b - t) / k })) : [];
    if (PREVIEW) drawGhosts();
    invalidate(true, firstIcons ? 'intro' : 'icons');
    if (paused) { morphT0 = -1e9; ovFrom = 1; draw(performance.now()); }
  };
  if (PREVIEW) {
    const gh = document.createElement('div'); gh.id = 'ghosts'; document.body.appendChild(gh);
    addEventListener('message', ev => { if (ev.source === parent) handle(typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data); });
    parent.postMessage(JSON.stringify({ t: 'ready' }), '*');
    return;
  }
  const host = window.chrome && window.chrome.webview;
  if (!host) { demoIcons(); return; }
  host.addEventListener('message', ev => handle(JSON.parse(ev.data)));
  host.postMessage('ready');
}
function drawGhosts() {
  const box = document.getElementById('ghosts');
  if (box) box.innerHTML = icons.map(ic => `<div class="ghost" style="left:${ic.x}px;top:${ic.y}px;width:${ic.w}px;height:${ic.h}px"><i></i><b></b></div>`).join('');
}
// Mở trang riêng trong trình duyệt (không có host): đặt vài icon mẫu để xem thử
function demoIcons() {
  const list = [];
  for (let r = 0; r < 5; r++) list.push({ x: W - 110, y: 40 + r * 100, w: 90, h: 92 });
  for (let r = 0; r < 3; r++) list.push({ x: W - 200, y: 40 + r * 100, w: 90, h: 92 });
  list.push({ x: W * 0.3, y: H * 0.45, w: 90, h: 92 });
  icons = list; gotIcons = true;
  if (QS.has('ghosts')) { const gh = document.createElement('div'); gh.id = 'ghosts'; document.body.appendChild(gh); drawGhosts(); }
  invalidate(!QS.has('thumb'), 'intro');
}

function startTheme(theme) {
  THEME = theme;
  DEFAULTS = { ...theme.defaults };
  P = { ...DEFAULTS };
  buildNoise();
  glInit();
  document.body.classList.add('wall');
  if (PREVIEW) document.body.classList.add('preview');
  resize();
  addEventListener('resize', () => { resize(); });
  startHosted();
  requestAnimationFrame(frame);
}

/* ---------------- tiện ích màu và vẽ ---------------- */
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const smoothstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
function hex(c) { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function mixc(a, b, t, out) { out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t; return out; }

/* ---------------- hiệu ứng chuyển động dùng chung ---------------- */
// Ảnh mềm tròn (dùng cho bóng mây, quầng sáng), lưu sẵn theo màu
const _soft = new Map();
function softSprite(col, size = 128) {
  const key = col + size;
  if (_soft.has(key)) return _soft.get(key);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  _soft.set(key, c); return c;
}
// Bóng mây trôi ngang màn hình: mỗi đám là vài quầng mềm chồng lên nhau
function makeCloudShadows(n, color, speed, size) {
  const r = Math.random, list = [];
  const spawn = (c, anywhere) => {
    c.x = anywhere ? r() * (W + 600) - 300 : -size * 2.2; c.y = r() * H;
    c.k = 0.6 + r() * 0.8; c.v = speed * (0.7 + r() * 0.6);
    c.puffs = Array.from({ length: 4 + (r() * 4 | 0) }, () => [(r() - 0.5) * size * 1.6, (r() - 0.5) * size * 0.7, size * (0.5 + r() * 0.6)]);
  };
  for (let i = 0; i < n; i++) { const c = {}; spawn(c, true); list.push(c); }
  return {
    step(dt) { for (const c of list) { c.x += c.v * dt; c.y += c.v * 0.15 * dt; if (c.x - size * 2.2 > W) spawn(c, false); } },
    draw(g) {
      const sp = softSprite(color);
      for (const c of list) for (const [dx, dy, s] of c.puffs) { const ss = s * c.k * 2; g.drawImage(sp, c.x + dx * c.k - ss / 2, c.y + dy * c.k - ss / 2, ss, ss); }
    },
  };
}
// Mặt nạ vùng theo trường (ví dụ chỉ vùng dung nham): canvas cỡ CSS × scale, alpha = test(f, x, y) (0..1)
function makeMask(test, scale = 0.5) {
  let key = '', c = null;
  return () => {
    const k = `${W}x${H}@${fieldVer}@${scale}`;
    if (k === key && c) return c;
    key = k;
    c = c || document.createElement('canvas');
    const w = Math.ceil(W * scale), h = Math.ceil(H * scale);
    c.width = w; c.height = h;
    const g = c.getContext('2d'), img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const X = x / scale, Y = y / scale, a = clamp01(test(fieldAt(X, Y), X, Y));
      const o = (y * w + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = 255; img.data[o + 3] = a * 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  };
}
// Lớp sáng chuyển động trong một vùng: hoa văn đốm sáng trôi theo hướng (vx, vy), chỉ hiện trong mặt nạ
function makeFlowGlow(mask, colors, blob = 90, scale = 0.5) {
  const tile = document.createElement('canvas'); tile.width = tile.height = 512;
  const tg = tile.getContext('2d'), r = mulberry(seed * 41 + 9);
  for (let i = 0; i < 46; i++) {
    const x = r() * 512, y = r() * 512, s = blob * (0.5 + r()), hh = s * (0.5 + r() * 0.6), col = colors[(r() * colors.length) | 0];
    for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) tg.drawImage(softSprite(col), x + ox - s / 2, y + oy - hh / 2, s, hh);
  }
  const off = document.createElement('canvas');
  return (g, ox, oy, alpha, mode = 'lighter') => {
    const m = mask();
    if (off.width !== m.width || off.height !== m.height) { off.width = m.width; off.height = m.height; }
    const o = off.getContext('2d');
    o.globalCompositeOperation = 'source-over'; o.clearRect(0, 0, off.width, off.height);
    o.save(); o.scale(scale, scale);
    const pat = o.createPattern(tile, 'repeat');
    o.translate(((ox % 512) + 512) % 512 - 512, ((oy % 512) + 512) % 512 - 512);
    o.fillStyle = pat; o.fillRect(0, 0, W + 1024, H + 1024);
    o.restore();
    o.globalCompositeOperation = 'destination-in'; o.drawImage(m, 0, 0);
    g.save(); g.globalAlpha = alpha; g.globalCompositeOperation = mode; g.drawImage(off, 0, 0, W, H); g.restore();
  };
}

/* ---------------- chuyển động tự nhiên ---------------- */
// Hướng tăng của trường (dùng để đẩy vật ra khỏi bờ một cách mềm mại thay vì bật ngược)
function fieldGrad(x, y, h = 8) { return [(fieldAt(x + h, y) - fieldAt(x - h, y)) / (2 * h), (fieldAt(x, y + h) - fieldAt(x, y - h)) / (2 * h)]; }
// Gió thổi từng đợt: tổng vài sóng chậm lệch pha, giá trị khoảng -1..1
function windAt(t, k = 0) { return Math.sin(t * 0.23 + k) * 0.6 + Math.sin(t * 0.61 + 1.3 + k * 2) * 0.3 + Math.sin(t * 1.7 + 0.4 + k * 3) * 0.1; }
// Tiến dần tới giá trị đích (không phụ thuộc số khung hình/giây)
const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

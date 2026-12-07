/* Shorepaper · Four Seasons: rừng nhìn từ trên cao, icon nằm trong các bãi trống giữa rừng.
   Cùng một khung cảnh, màu tán cây / mặt đất và chuyển động đổi theo mùa (SEASON khai báo ở trang HTML).
   Tự thiết kế, GPL-3.0. */
'use strict';
const T = 0.5;
const SI = { spring: 0, summer: 1, autumn: 2, winter: 3 }[SEASON];

const SHADER = `
const float T = 0.5;
// bảng màu theo mùa: 0 xuân, 1 hè, 2 thu, 3 đông
vec3 groundA() { return u_season < 0.5 ? vec3(150.0, 196.0, 96.0) : u_season < 1.5 ? vec3(118.0, 168.0, 70.0) : u_season < 2.5 ? vec3(178.0, 150.0, 92.0) : vec3(240.0, 244.0, 248.0); }
vec3 groundB() { return u_season < 0.5 ? vec3(122.0, 176.0, 80.0) : u_season < 1.5 ? vec3(96.0, 146.0, 56.0) : u_season < 2.5 ? vec3(150.0, 118.0, 70.0) : vec3(214.0, 224.0, 236.0); }
vec3 leaf(float r) {
  if (u_season < 0.5) return r < 0.72 ? mix(vec3(110.0, 176.0, 74.0), vec3(150.0, 204.0, 96.0), r) : r < 0.9 ? vec3(250.0, 214.0, 228.0) : vec3(255.0, 246.0, 240.0);
  if (u_season < 1.5) return mix(vec3(44.0, 104.0, 46.0), vec3(78.0, 142.0, 60.0), r);
  if (u_season < 2.5) return r < 0.3 ? vec3(214.0, 92.0, 38.0) : r < 0.55 ? vec3(234.0, 156.0, 46.0) : r < 0.75 ? vec3(196.0, 54.0, 40.0) : r < 0.9 ? vec3(240.0, 196.0, 70.0) : vec3(110.0, 120.0, 52.0);
  return r < 0.55 ? vec3(236.0, 242.0, 248.0) : r < 0.93 ? vec3(212.0, 224.0, 236.0) : vec3(96.0, 120.0, 108.0);
}
vec3 paint(vec2 p, vec2 dp) {
  float x = p.x, y = p.y, t = uT;
  float f = fieldAt(p) + (tex(x / 3.0, y / 3.0) - 0.5) * 0.1;
  float n = tex(x / 1.3, y / 1.3);
  // mặt đất (bãi trống và nền dưới tán)
  vec3 g = mix(groundA(), groundB(), ss(0.35, 0.75, tex(x / 3.5 + 11.0, y / 3.5)));
  g *= 0.93 + 0.07 * n;
  if (u_season > 1.5 && u_season < 2.5) g = mix(g, vec3(206.0, 120.0, 52.0), ss(0.62, 0.8, tex(x / 0.7, y / 0.7)) * 0.5);   // lá rụng
  if (u_season < 0.5) {                                                                                                // hoa dại
    float fl = hash2(floor(dp / (3.0 * uS)), 31.0);
    if (fl > 0.985) g = fl > 0.993 ? vec3(255.0, 230.0, 80.0) : vec3(255.0, 255.0, 255.0);
  }
  vec3 c = g;
  // tán cây: ô Voronoi, mỗi ô một tán tròn có sáng/tối; mật độ tán giảm dần vào bãi trống
  float density = 1.0 - ss(T - 0.16, T, f);
  if (density > 0.0) {
    float size = 26.0;
    vec2 q = p / size, ip = floor(q);
    float best = 9.0, rr = 0.0, hl = 0.0; vec2 bc = vec2(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 cell = ip + vec2(float(i), float(j));
      float h1 = hash2(cell + 4000.0, 41.0), h2 = hash2(cell + 4000.0, 42.0), h3 = hash2(cell + 4000.0, 43.0);
      vec2 cc = cell + 0.5 + (vec2(h1, h2) - 0.5) * 0.45;
      float keep = hash2(cell + 4000.0, 44.0);
      float fc = fieldAt(cc * size) + (tex(cc.x * size / 3.0, cc.y * size / 3.0) - 0.5) * 0.1;
      if (keep > 1.0 - ss(T - 0.2, T, fc) * 1.0 && fc > T - 0.2) continue;        // gần bãi trống thì thưa dần
      if (fc > T) continue;
      float rad = 0.46 + h3 * 0.2;
      float d = length(q - cc) / rad;
      if (d < best) { best = d; rr = hash2(cell + 4000.0, 45.0); bc = cc; }
    }
    if (best < 1.0) {
      vec3 lc = leaf(rr);
      vec2 dir = normalize(q - bc + 1e-4);
      float light = 0.5 + 0.5 * dot(dir, vec2(-0.6, -0.7)) * best;
      lc *= 0.72 + 0.4 * light;
      lc *= 0.92 + 0.12 * tex(x / 0.5, y / 0.5);                                // lá lấm tấm
      lc = mix(lc, lc * 0.75, ss(0.75, 1.0, best));                             // mép tán tối hơn
      c = lc;
    } else if (best < 1.35) {
      c = mix(g * 0.62, g * 0.5, 1.0 - ss(1.0, 1.35, best));                          // bóng tán đổ xuống đất
    } else c = mix(g, g * 0.62, density * 0.85);
  }
  // viền bãi trống: bóng rừng đổ vào
  c = mix(c, c * 0.8, ss(T - 0.02, T + 0.04, f) * (1.0 - ss(T + 0.04, T + 0.12, f)) * 0.6);
  return c + (hash2(dp, 30.0) - 0.5) * 5.0;
}
`;

// đồ vật trong bãi trống: đá, bụi, đống cỏ khô (thu), người tuyết (đông), luống hoa (xuân)
function decorate(g) {
  for (let i = 0; i < 90; i++) {
    const x = rnd() * W, y = rnd() * H, f = fieldAt(x, y);
    if (f < T + 0.06 || insideIcon(x, y, 10)) continue;
    const k = rnd();
    if (SI === 3 && k < 0.05) { snowman(g, x, y); continue; }
    if (SI === 2 && k < 0.08) { hay(g, x, y); continue; }
    if (k < 0.3) {
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(x + 2, y + 2, 5, 3, 0, 0, 7); g.fill();
      g.fillStyle = SI === 3 ? '#e8eef4' : '#8a8a84'; g.beginPath(); g.ellipse(x, y, 4.5, 3, 0.3, 0, 7); g.fill();
    } else if (k < 0.55) {
      const col = SI === 0 ? '#5aa04a' : SI === 1 ? '#3f8a3a' : SI === 2 ? '#c46a2a' : '#f4f7fa';
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(x + 2, y + 2, 5, 0, 7); g.fill();
      g.fillStyle = col; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
      if (SI === 0) { g.fillStyle = '#ff9ec4'; for (let j = 0; j < 3; j++) { g.beginPath(); g.arc(x + (rnd() - 0.5) * 6, y + (rnd() - 0.5) * 6, 1.2, 0, 7); g.fill(); } }
    }
  }
}
function snowman(g, x, y) {
  g.fillStyle = 'rgba(60,80,110,0.2)'; g.beginPath(); g.ellipse(x + 4, y + 6, 8, 4, 0, 0, 7); g.fill();
  g.fillStyle = '#fbfdff'; g.beginPath(); g.arc(x, y + 2, 6, 0, 7); g.fill(); g.beginPath(); g.arc(x, y - 6, 4, 0, 7); g.fill();
  g.fillStyle = '#f08a2a'; g.fillRect(x, y - 6.5, 4, 1.2); g.fillStyle = '#c0392b'; g.fillRect(x - 4, y - 3, 8, 1.6);
}
function hay(g, x, y) {
  g.fillStyle = 'rgba(60,40,20,0.25)'; g.beginPath(); g.ellipse(x + 4, y + 4, 9, 5, 0, 0, 7); g.fill();
  g.fillStyle = '#d9b45a'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill();
  g.strokeStyle = 'rgba(150,110,40,0.6)'; g.lineWidth = 0.8; for (let r = 2; r < 7; r += 2) { g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); }
}

/* ---- chuyển động theo mùa ---- */
let parts = [], flyers = [], clouds = null;
function reset() {
  const area = (W * H) / (1920 * 1080), amt = P.amount;
  clouds = makeCloudShadows(Math.round(3 * area) + 1, SI === 3 ? 'rgba(90,110,140,0.12)' : 'rgba(30,50,20,0.15)', 15, 260);
  parts = [];
  const n = Math.round(amt * (SI === 3 ? 500 : SI === 2 ? 110 : SI === 0 ? 70 : 30) * area);
  for (let i = 0; i < n; i++) parts.push(newPart(true));
  flyers = [];
  const nf = SI === 1 ? 4 : SI === 0 ? 5 : 0;              // hè: chuồn chuồn, xuân: bướm
  for (let i = 0; i < Math.round(nf * amt); i++) flyers.push({ x: Math.random() * W, y: Math.random() * H, tx: Math.random() * W, ty: Math.random() * H, ph: Math.random() * 6, wait: 0, col: ['#ffd23f', '#ff9ec4', '#9ad0ff', '#ffffff'][i % 4] });
}
function newPart(anywhere) {
  const r = Math.random;
  if (SI === 3) return { x: r() * W, y: anywhere ? r() * H : -5, z: 0.3 + r() * 0.9, ph: r() * 6 };                                  // tuyết
  if (SI === 2) return { x: anywhere ? r() * W : -10, y: r() * H * (anywhere ? 1 : 0.9), z: 0.6 + r() * 0.7, a: r() * 6, va: (r() - 0.5) * 4, flip: r() * 6, col: ['#d65c26', '#eaa02e', '#c4362a', '#f0c446'][(r() * 4) | 0], ph: r() * 6 };   // lá thu
  if (SI === 0) return { x: anywhere ? r() * W : -8, y: r() * H, z: 0.5 + r() * 0.6, a: r() * 6, flip: r() * 6, ph: r() * 6 };     // cánh hoa
  return { x: r() * W, y: r() * H, z: 0.5 + r() * 0.5, ph: r() * 6 };                                                               // hè: hạt bụi nắng
}
function step(dt, now) {
  const t = now / 1000, wind = windAt(t) * P.wind;
  if (clouds) clouds.step(dt);
  for (let i = 0; i < parts.length; i++) {
    const q = parts[i];
    if (SI === 3) { q.y += (14 + 22 * q.z) * dt; q.x += (Math.sin(t * 0.7 + q.ph) * 8 + wind * 26) * q.z * dt; if (q.y > H + 5) parts[i] = newPart(false); if (q.x > W + 5) q.x = -5; if (q.x < -5) q.x = W + 5; }
    else if (SI === 2) {
      // lá thu: xoay, lật, bay ngang theo gió rồi rơi dần
      q.x += (18 + wind * 40 + Math.sin(t * 1.3 + q.ph) * 14) * q.z * dt; q.y += (10 + Math.sin(t * 2 + q.ph) * 12) * q.z * dt;
      q.a += q.va * dt; q.flip += dt * 3;
      if (q.x > W + 12 || q.y > H + 12) parts[i] = newPart(false);
    } else if (SI === 0) { q.x += (14 + wind * 24 + Math.sin(t + q.ph) * 10) * q.z * dt; q.y += (8 + Math.sin(t * 1.7 + q.ph) * 8) * q.z * dt; q.flip += dt * 2.5; if (q.x > W + 10 || q.y > H + 10) parts[i] = newPart(false); }
    else { q.x += Math.sin(t * 0.3 + q.ph) * 4 * dt; q.y += Math.cos(t * 0.25 + q.ph) * 3 * dt; }
  }
  for (const f of flyers) {
    if (f.wait > 0) { f.wait -= dt; continue; }
    const dx = f.tx - f.x, dy = f.ty - f.y, d = Math.hypot(dx, dy), v = SI === 1 ? 120 : 32;
    if (d < 8) { f.tx = Math.random() * W; f.ty = Math.random() * H; f.wait = SI === 1 ? 0.5 + Math.random() * 1.5 : 0; continue; }
    f.x += dx / d * v * dt + (SI === 0 ? Math.sin(t * 3 + f.ph) * 18 * dt : 0); f.y += dy / d * v * dt + (SI === 0 ? Math.cos(t * 2.4 + f.ph) * 18 * dt : 0); f.dir = Math.atan2(dy, dx);
  }
}
function overlay(g, now) {
  const t = now / 1000;
  if (clouds) clouds.draw(g);
  if (SI === 3) {
    for (const q of parts) { g.globalAlpha = 0.5 + 0.45 * q.z; g.fillStyle = '#fff'; g.beginPath(); g.arc(q.x, q.y, 0.6 + q.z * 1.3, 0, 7); g.fill(); }
  } else if (SI === 2) {
    for (const q of parts) {
      const fl = Math.cos(q.flip);
      g.save(); g.translate(q.x, q.y); g.rotate(q.a); g.scale(1, 0.25 + Math.abs(fl) * 0.75);
      g.fillStyle = 'rgba(60,30,10,0.18)'; g.beginPath(); g.ellipse(4, 6, 5 * q.z, 3 * q.z, 0, 0, 7); g.fill();
      g.fillStyle = q.col; g.beginPath(); g.moveTo(-6 * q.z, 0); g.quadraticCurveTo(0, -4 * q.z, 6 * q.z, 0); g.quadraticCurveTo(0, 4 * q.z, -6 * q.z, 0); g.fill();
      g.strokeStyle = 'rgba(90,40,10,0.5)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-6 * q.z, 0); g.lineTo(6 * q.z, 0); g.stroke();
      g.restore();
    }
  } else if (SI === 0) {
    for (const q of parts) {
      const fl = Math.abs(Math.cos(q.flip));
      g.save(); g.translate(q.x, q.y); g.rotate(q.a + t * 0.5); g.scale(1, 0.3 + fl * 0.7);
      g.fillStyle = fl > 0.5 ? '#ffd6e4' : '#f7b8cf'; g.beginPath(); g.ellipse(0, 0, 3.5 * q.z, 2 * q.z, 0, 0, 7); g.fill();
      g.restore();
    }
  } else {
    // hè: hạt nắng lấp lánh
    g.globalCompositeOperation = 'lighter';
    for (const q of parts) { g.globalAlpha = 0.25 + 0.25 * Math.sin(t * 1.5 + q.ph); g.drawImage(softSprite('rgba(255,250,200,0.8)', 32), q.x - 6, q.y - 6, 12, 12); }
    g.globalCompositeOperation = 'source-over';
  }
  g.globalAlpha = 1;
  for (const f of flyers) {
    g.save(); g.translate(f.x, f.y);
    if (SI === 0) {
      const w = 0.25 + 0.75 * Math.abs(Math.sin(t * 9 + f.ph));
      g.fillStyle = 'rgba(30,50,20,0.15)'; g.beginPath(); g.ellipse(10, 14, 6 * w, 3, 0, 0, 7); g.fill();
      g.fillStyle = f.col; g.beginPath(); g.ellipse(-4 * w, -1, 5 * w, 4, -0.4, 0, 7); g.fill(); g.beginPath(); g.ellipse(4 * w, -1, 5 * w, 4, 0.4, 0, 7); g.fill();
      g.fillStyle = '#3a2f25'; g.fillRect(-0.6, -3, 1.2, 6);
    } else {
      g.rotate((f.dir || 0) + Math.PI / 2);
      const fl = Math.sin(t * 40) * 0.2;
      g.fillStyle = 'rgba(200,230,255,0.55)';
      for (const [yy, s2] of [[-2, 1], [2, 0.85]]) { g.beginPath(); g.ellipse(-7 * s2, yy, 7 * s2, 1.8, fl, 0, 7); g.fill(); g.beginPath(); g.ellipse(7 * s2, yy, 7 * s2, 1.8, -fl, 0, 7); g.fill(); }
      g.fillStyle = '#c0392b'; g.fillRect(-1, -6, 2, 16);
    }
    g.restore();
  }
}

startTheme({
  shader: SHADER, uniforms: ['season'], animated: false,
  defaults: { sigma: 80, warp: 30, season: SI, amount: 1, wind: 1 },
  live: ['amount', 'wind'],
  decorate, reset, relayout: () => {}, step, overlay,
});

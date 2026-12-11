/* Shorepaper · Scenes: ảnh nền tranh vẽ + hiệu ứng chuyển động (mưa, tuyết, lá, đom đóm, cánh hoa).
   Giao thức giống mine/common.js: ?wallpaper=1 nhận tin từ host, ?preview=1 nhận tin từ trang cài đặt.
   Mỗi trang scene-*.html khai báo SCENE rồi nạp file này. Tự thiết kế, GPL-3.0. */
'use strict';
const QS = new URLSearchParams(location.search);
const WALL = QS.has('wallpaper'), PREVIEW = QS.has('preview');
const img = document.getElementById('bg'), cv = document.getElementById('fx'), g = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, paused = false, lowPower = false, last = 0;
let P = { amount: 1, speed: 1 };
const R = Math.random;
img.src = 'scenes/' + SCENE + '.webp';
let iw = 2560, ih = 1600;
img.onload = () => { iw = img.naturalWidth || iw; ih = img.naturalHeight || ih; };

// toạ độ chuẩn hoá của ảnh (0..1) → toạ độ màn hình, theo kiểu object-fit: cover
function px(nx, ny) {
  const s = Math.max(W / iw, H / ih), ox = (W - iw * s) / 2, oy = (H - ih * s) / 2;
  return [ox + nx * iw * s, oy + ny * ih * s, s];
}
function resize() {
  DPR = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR); cv.style.width = W + 'px'; cv.style.height = H + 'px';
  init();
}
addEventListener('resize', resize);

let parts = [];
const N = (n) => Math.max(0, Math.round(n * P.amount * (lowPower ? 0.5 : 1) * Math.max(0.6, Math.min(1.6, W * H / 2073600))));

const FX = {
  rain: {
    init() {   // mưa chạy trên kính cửa sổ (khung cửa sổ ở nửa trên bên trái ảnh)
      parts = []; const n = N(130);
      for (let i = 0; i < n; i++) parts.push({ x: R(), y: R(), v: 0.9 + R() * 0.9, l: 0.012 + R() * 0.03, a: 0.25 + R() * 0.4 });
    },
    step(dt, t) {
      const [x0, y0, s] = px(0.185, 0.0), [x1, y1] = px(0.82, 0.43);
      g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
      g.lineWidth = Math.max(1, s * 1.1); g.lineCap = 'round';
      for (const p of parts) {
        p.y += p.v * dt * 0.9 * P.speed; p.x -= p.v * dt * 0.08 * P.speed;
        if (p.y > 1.05) { p.y = -0.05; p.x = R() * 1.1; }
        if (p.x < -0.05) p.x += 1.1;
        const X = x0 + p.x * (x1 - x0), Y = y0 + p.y * (y1 - y0), L = p.l * (y1 - y0);
        g.strokeStyle = `rgba(200,220,240,${p.a})`; g.beginPath(); g.moveTo(X, Y); g.lineTo(X - L * 0.1, Y + L); g.stroke();
      }
      g.restore();
      // đèn bàn nhấp nháy rất nhẹ
      const [lx, ly, s2] = px(0.095, 0.3), k = 0.12 + 0.03 * Math.sin(t * 1.3) + 0.02 * Math.sin(t * 3.1);
      const gr = g.createRadialGradient(lx, ly, 0, lx, ly, s2 * 260); gr.addColorStop(0, `rgba(255,214,120,${k})`); gr.addColorStop(1, 'rgba(255,214,120,0)');
      g.fillStyle = gr; g.fillRect(lx - s2 * 260, ly - s2 * 260, s2 * 520, s2 * 520);
    },
  },
  snow(cfg) {
    return {
      init() { parts = []; const n = N(cfg.n); for (let i = 0; i < n; i++) parts.push({ x: R(), y: R(), r: 1 + R() * 2.6, v: 0.04 + R() * 0.07, ph: R() * 6.28 }); },
      step(dt, t) {
        g.fillStyle = 'rgba(255,255,255,0.88)';
        for (const p of parts) {
          p.y += p.v * dt * P.speed; p.x += Math.sin(t * 0.7 + p.ph) * 0.012 * dt + 0.006 * dt;
          if (p.y > 1.03) { p.y = -0.03; p.x = R(); } if (p.x > 1.02) p.x = -0.02;
          g.beginPath(); g.arc(p.x * W, p.y * H, p.r * (W / 1920 + 0.4), 0, 7); g.fill();
        }
        if (cfg.star) {   // sao trên ngọn cây thông lấp lánh
          const [sx, sy, s] = px(cfg.star[0], cfg.star[1]), a = 0.5 + 0.5 * Math.sin(t * 2.2);
          const gr = g.createRadialGradient(sx, sy, 0, sx, sy, s * 40); gr.addColorStop(0, `rgba(255,240,170,${0.55 * a})`); gr.addColorStop(1, 'rgba(255,240,170,0)');
          g.fillStyle = gr; g.fillRect(sx - s * 40, sy - s * 40, s * 80, s * 80);
        }
        if (cfg.smoke) smoke(cfg.smoke[0], cfg.smoke[1], t);
        if (cfg.sparkle) sparkle(cfg.sparkle, t);
      },
    };
  },
  leaves: {
    init() { parts = []; const n = N(26); for (let i = 0; i < n; i++) parts.push({ x: R(), y: R(), s: 5 + R() * 7, v: 0.05 + R() * 0.07, ph: R() * 6.28, rot: R() * 6.28, c: ['#d9731f', '#c4491c', '#e8a02c', '#b5651d'][i % 4] }); },
    step(dt, t) {
      for (const p of parts) {
        p.y += p.v * dt * P.speed; p.x += (0.02 + Math.sin(t * 0.9 + p.ph) * 0.025) * dt * P.speed; p.rot += dt * 1.4;
        if (p.y > 1.04) { p.y = -0.04; p.x = R() * 0.9; } if (p.x > 1.04) p.x = -0.04;
        g.save(); g.translate(p.x * W, p.y * H); g.rotate(p.rot); g.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.rot * 0.7)));
        g.fillStyle = p.c; g.beginPath(); g.ellipse(0, 0, p.s * (W / 1920 + 0.3), p.s * 0.55 * (W / 1920 + 0.3), 0, 0, 7); g.fill(); g.restore();
      }
      smoke(0.285, 0.205, t);
    },
  },
  fireflies: {
    init() { parts = []; const n = N(46); for (let i = 0; i < n; i++) parts.push({ x: R(), y: 0.4 + R() * 0.6, ph: R() * 6.28, f: 0.6 + R() * 1.4, dx: (R() - 0.5) * 0.02, dy: (R() - 0.5) * 0.015, r: 1.6 + R() * 2 }); },
    step(dt, t) {
      for (const p of parts) {
        p.x += (p.dx + Math.sin(t * 0.4 + p.ph) * 0.006) * dt * P.speed; p.y += (p.dy + Math.cos(t * 0.35 + p.ph) * 0.005) * dt * P.speed;
        if (p.x < -0.02) p.x = 1.02; if (p.x > 1.02) p.x = -0.02; if (p.y < 0.35) p.y = 0.98; if (p.y > 1) p.y = 0.4;
        const a = Math.max(0, Math.sin(t * p.f + p.ph)) ** 2, X = p.x * W, Y = p.y * H, r = p.r * (W / 1920 + 0.4);
        if (a < 0.02) continue;
        const gr = g.createRadialGradient(X, Y, 0, X, Y, r * 7); gr.addColorStop(0, `rgba(230,255,140,${0.8 * a})`); gr.addColorStop(1, 'rgba(230,255,140,0)');
        g.fillStyle = gr; g.fillRect(X - r * 7, Y - r * 7, r * 14, r * 14);
        g.fillStyle = `rgba(255,255,210,${a})`; g.beginPath(); g.arc(X, Y, r * 0.7, 0, 7); g.fill();
      }
    },
  },
  petals: {
    init() { parts = []; const n = N(34); for (let i = 0; i < n; i++) parts.push({ x: 0.55 + R() * 0.6, y: R() * 0.8, s: 4 + R() * 4, v: 0.04 + R() * 0.06, ph: R() * 6.28, rot: R() * 6.28, c: ['#ffc1d9', '#ffb0cd', '#ffd9e6', '#fff0f5'][i % 4] }); },
    step(dt, t) {
      for (const p of parts) {
        p.y += p.v * dt * P.speed; p.x -= (0.03 + Math.sin(t * 0.8 + p.ph) * 0.02) * dt * P.speed; p.rot += dt * 1.1;
        if (p.y > 1.04 || p.x < -0.04) { p.y = -0.04; p.x = 0.5 + R() * 0.6; }
        g.save(); g.translate(p.x * W, p.y * H); g.rotate(p.rot); g.fillStyle = p.c; g.globalAlpha = 0.9;
        g.beginPath(); g.ellipse(0, 0, p.s * (W / 1920 + 0.3), p.s * 0.6 * (W / 1920 + 0.3), 0, 0, 7); g.fill(); g.restore();
      }
      const [lx, ly, s] = px(0.675, 0.46), k = 0.1 + 0.03 * Math.sin(t * 1.6);   // đèn tường
      const gr = g.createRadialGradient(lx, ly, 0, lx, ly, s * 120); gr.addColorStop(0, `rgba(255,220,130,${k + 0.12})`); gr.addColorStop(1, 'rgba(255,220,130,0)');
      g.fillStyle = gr; g.fillRect(lx - s * 120, ly - s * 120, s * 240, s * 240);
    },
  },
};
function smoke(nx, ny, t) {
  const [sx, sy, s] = px(nx, ny);
  for (let i = 0; i < 6; i++) {
    const k = ((t * 0.18 * P.speed + i / 6) % 1), X = sx + Math.sin(k * 5 + i) * s * 10 + k * s * 26, Y = sy - k * s * 120, r = s * (8 + k * 26);
    g.fillStyle = `rgba(235,235,240,${0.28 * (1 - k)})`; g.beginPath(); g.arc(X, Y, r, 0, 7); g.fill();
  }
}
function sparkle(pts, t) {   // mặt hồ, mặt băng lấp lánh
  for (let i = 0; i < pts.length; i++) {
    const a = Math.max(0, Math.sin(t * 1.4 + i * 2.1)) ** 6; if (a < 0.05) continue;
    const [x, y, s] = px(pts[i][0], pts[i][1]);
    g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(x - s * 4, y - s * 0.7, s * 8, s * 1.4); g.fillRect(x - s * 0.7, y - s * 4, s * 1.4, s * 8);
  }
}
const SCENES = {
  rain: FX.rain,
  christmas: FX.snow({ n: 110, star: [0.4, 0.075] }),
  autumnfield: FX.leaves,
  winterlake: FX.snow({ n: 90, smoke: [0.235, 0.262], sparkle: [[0.45, 0.78], [0.55, 0.7], [0.3, 0.86], [0.62, 0.82], [0.4, 0.64], [0.7, 0.9]] }),
  fireflies: FX.fireflies,
  springwall: FX.petals,
};
const FXI = SCENES[SCENE];
function init() { g.setTransform(DPR, 0, 0, DPR, 0, 0); FXI.init(); }
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0.016);
  if (paused && !PREVIEW) return;
  if (lowPower && now - last < 66) return;     // pin yếu: ~15 hình/giây
  if (!lowPower && now - last < 30) return;    // ~30 hình/giây
  last = now;
  g.clearRect(0, 0, W, H);
  FXI.step(dt, now / 1000);
}
function handle(m) {
  if (m.t === 'pause') paused = !!m.v;
  else if (m.t === 'power') lowPower = !!m.battery;
  else if (m.t === 'settings' || m.t === 'reset') {
    const v = m.v || {};
    if (typeof v.amount === 'number') P.amount = v.amount;
    if (typeof v.speed === 'number') P.speed = v.speed;
    if (m.t === 'reset') P = { amount: 1, speed: 1 };
    init();
  }
}
function startHosted() {
  if (PREVIEW) { addEventListener('message', ev => { if (ev.source === parent) handle(typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data); }); parent.postMessage(JSON.stringify({ t: 'ready' }), '*'); return; }
  const host = window.chrome && window.chrome.webview;
  if (!host) return;
  host.addEventListener('message', ev => handle(JSON.parse(ev.data)));
  host.postMessage('ready');
}
resize(); startHosted(); requestAnimationFrame(frame);

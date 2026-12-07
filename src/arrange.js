// Shorepaper · xếp icon desktop theo hình (trái tim, dấu X, ngôi sao, hình tròn, chữ/số).
// Phần toán chọn điểm nằm ở đây; việc đọc/ghi vị trí icon thật làm ở main.js (Mac: Finder, Windows: ListView của desktop).

// ---- hình học
function polyLen(pts, closed) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  if (closed) L += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  return L;
}
// n điểm cách đều theo chiều dài đường; đường kín thì bắt đầu ở điểm đầu, hở thì trải từ đầu tới cuối
function resample(pts, n, closed) {
  const path = closed ? [...pts, pts[0]] : pts;
  const L = polyLen(path, false);
  const out = [];
  let seg = 0, acc = 0;
  for (let k = 0; k < n; k++) {
    const target = closed ? (k * L) / n : n === 1 ? L / 2 : (k * L) / (n - 1);
    while (seg < path.length - 2 && acc + Math.hypot(path[seg + 1].x - path[seg].x, path[seg + 1].y - path[seg].y) < target) {
      acc += Math.hypot(path[seg + 1].x - path[seg].x, path[seg + 1].y - path[seg].y); seg++;
    }
    const a = path[seg], b = path[seg + 1], d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const t = Math.min(1, Math.max(0, (target - acc) / d));
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}
function fit(pts, area, keepAspect = true) {              // co giãn cho vừa khung area {x,y,w,h}, giữ tỉ lệ, căn giữa
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const w = x1 - x0 || 1, h = y1 - y0 || 1;
  const sx = area.w / w, sy = area.h / h;
  const kx = keepAspect ? Math.min(sx, sy) : sx, ky = keepAspect ? Math.min(sx, sy) : sy;
  const ox = area.x + (area.w - w * kx) / 2, oy = area.y + (area.h - h * ky) / 2;
  return pts.map((p) => ({ x: ox + (p.x - x0) * kx, y: oy + (p.y - y0) * ky }));
}

function heartPath() {
  const pts = [];
  for (let i = 0; i < 360; i++) {
    const t = (i / 360) * Math.PI * 2;
    pts.push({ x: 16 * Math.pow(Math.sin(t), 3), y: -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) });
  }
  return pts;
}
function starPath() {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 1 : 0.4, a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push({ x: r * Math.cos(a), y: r * Math.sin(a) });
  }
  return pts;
}
function circlePath() {
  const pts = [];
  for (let i = 0; i < 180; i++) { const a = (i / 180) * Math.PI * 2 - Math.PI / 2; pts.push({ x: Math.cos(a), y: Math.sin(a) }); }
  return pts;
}

// n điểm của hình cố định, nằm trong khung area
function shapePoints(shape, n, area) {
  if (n <= 0) return [];
  if (shape === 'heart') return resample(fit(heartPath(), area), n, true);
  if (shape === 'star') return resample(fit(starPath(), area), n, true);
  if (shape === 'circle') return resample(fit(circlePath(), area), n, true);
  if (shape === 'x') {                                      // 4 nhánh từ tâm ra bốn góc; tâm có icon nếu số icon lẻ
    const [a, b] = fit([{ x: 0, y: 0 }, { x: 1, y: 1 }], area);
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const corners = [{ x: a.x, y: a.y }, { x: b.x, y: b.y }, { x: b.x, y: a.y }, { x: a.x, y: b.y }];   // 0↔1 và 2↔3 là hai đường chéo
    const out = [], c = n % 2 === 1 ? 1 : 0, m = n - c, k = Math.floor(m / 4), r = m % 4;
    if (c) out.push({ x: cx, y: cy });
    [0, 1, 2, 3].forEach((arm, idx) => {
      const cnt = k + (idx < r ? 1 : 0), q = corners[arm];
      for (let j = 1; j <= cnt; j++) { const t = j / cnt; out.push({ x: cx + (q.x - cx) * t, y: cy + (q.y - cy) * t }); }
    });
    return out;
  }
  return [];
}

// Chọn n điểm trải đều trong tập điểm cho trước (xa nhất trước), dùng cho chữ/số
function spread(cands, n) {
  if (!cands.length) return [];
  if (cands.length <= n) return cands.slice();
  const pick = [cands[0]];
  const dist = cands.map((c) => Math.hypot(c.x - cands[0].x, c.y - cands[0].y));
  while (pick.length < n) {
    let bi = 0, bd = -1;
    for (let i = 0; i < dist.length; i++) if (dist[i] > bd) { bd = dist[i]; bi = i; }
    const p = cands[bi]; pick.push(p);
    for (let i = 0; i < cands.length; i++) { const d = Math.hypot(cands[i].x - p.x, cands[i].y - p.y); if (d < dist[i]) dist[i] = d; }
  }
  return pick;
}


// Điểm dày dọc theo hình (không phải icon): để vùng đất liền chạy liền thành hình, kể cả khi ít icon
function thin(cands, gap) {
  const keep = [];
  for (const c of cands) if (keep.every((k) => Math.hypot(k.x - c.x, k.y - c.y) >= gap)) keep.push(c);
  return keep;
}
function denseShape(shape, area, gap, cands) {
  if (shape === 'text') return thin(fit(cands || [], area), gap).slice(0, 260);
  const guide = { heart: heartPath(), star: starPath(), circle: circlePath() }[shape];
  if (guide) {
    const path = fit(guide, area);
    return resample(path, Math.max(8, Math.ceil(polyLen(path, true) / gap)), true);
  }
  if (shape === 'x') {
    const [a, b] = fit([{ x: 0, y: 0 }, { x: 1, y: 1 }], area);
    const d = Math.hypot(b.x - a.x, b.y - a.y), k = Math.max(3, Math.ceil(d / gap)), out = [];
    for (let i = 0; i <= k; i++) {
      const t = i / k;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      out.push({ x: b.x - (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    return out;
  }
  return [];
}

// Chạy trong một cửa sổ ẩn có canvas: vẽ chữ rồi lấy các điểm nằm trong nét chữ
const TEXT_SCRIPT = (text) => `(() => {
  const text = ${JSON.stringify(text)};
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  const H = 240; ctx.font = 'bold ' + H + 'px Arial, Helvetica, sans-serif';
  const W = Math.ceil(ctx.measureText(text).width) + 40; c.width = W; c.height = H + 60;
  ctx.font = 'bold ' + H + 'px Arial, Helvetica, sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#000';
  ctx.fillText(text, 20, H);
  const d = ctx.getImageData(0, 0, c.width, c.height).data, out = [], step = 4, R = 11;
  const on = (x, y) => x >= 0 && y >= 0 && x < c.width && y < c.height && d[(y * c.width + x) * 4 + 3] > 128;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]];
  // chỉ giữ điểm nằm sâu trong nét chữ (cách mép ít nhất R) → còn lại là đường giữa nét, đất mọc theo nét mảnh
  for (let y = 0; y < c.height; y += step) for (let x = 0; x < c.width; x += step) if (on(x, y) && dirs.every(([dx, dy]) => on(Math.round(x + dx * R), Math.round(y + dy * R)))) out.push({ x, y });
  return out;
})()`;

module.exports = { shapePoints, denseShape, fit, spread, TEXT_SCRIPT, resample };

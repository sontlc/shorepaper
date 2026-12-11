// Shorepaper: host cho các trang chủ đề (Deskland Preview 0.1.3, GPL-3.0, cùng chủ đề tự thiết kế), chạy trên Mac và Windows.
// Mac: cửa sổ Electron kiểu "desktop" (tầng hình nền, dưới icon của Finder), vị trí icon đọc từ Finder.
// Windows: cửa sổ được gắn vào lớp hình nền của Explorer, ngay dưới lớp icon (src/win-desktop.js).
const { app, BrowserWindow, Tray, Menu, nativeImage, protocol, net, ipcMain, screen, shell,
  clipboard, powerMonitor, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile, spawn } = require('child_process');
const { pathToFileURL } = require('url');

const APP_NAME = 'Shorepaper';
const WEB_DIR = path.join(__dirname, '..', 'web');
const VERSION = app.getVersion();
const ICON_POLL_MS = IS_WIN_EARLY() ? 250 : 1500;      // Windows đọc ListView rất nhẹ; Mac có tiến trình theo dõi Finder riêng (bên dưới)
function IS_WIN_EARLY() { return process.platform === 'win32'; }
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const plat = IS_WIN ? require('./win-desktop') : null;
if (IS_WIN) {
  // cửa sổ hình nền nằm dưới lớp icon phủ kín màn hình → đừng để Chromium coi là bị che rồi ngừng vẽ
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.setAppUserModelId('vn.local.shorepaper');
}

if (process.env.SHOREPAPER_DATA) app.setPath('userData', process.env.SHOREPAPER_DATA);
const DATA_DIR = app.getPath('userData');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const LOG_FILE = path.join(DATA_DIR, 'host.log');
const SHARE_DIR = path.join(app.getPath('pictures'), APP_NAME);

function log(msg) {
  const line = `${new Date().toISOString()} ${msg}\n`;
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.appendFileSync(LOG_FILE, line); } catch {}
  if (!app.isPackaged) process.stdout.write(line);
}

// ---------------------------------------------------------------- cài đặt (cùng định dạng settings.json bản Windows)
const settings = { theme: 'beach', lang: 'auto', params: {}, rotate: 0, tod: 0 };
function loadSettings() {
  try {
    const j = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    if (typeof j.theme === 'string') settings.theme = j.theme;
    if (typeof j.lang === 'string') settings.lang = j.lang;
    if (j.params && typeof j.params === 'object') settings.params = j.params;
    if (typeof j.rotate === 'number') settings.rotate = j.rotate;
    if (typeof j.tod === 'number') settings.tod = j.tod;
  } catch {}
}
let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ version: 1, ...settings }, null, 2));
    } catch (e) { log('Lưu cài đặt lỗi: ' + e.message); }
  }, 600);
}
const paramsFor = (theme) => (settings.params[theme] ||= {});

// ---------------------------------------------------------------- chủ đề (themes.json, chỉ chủ đề ready + free)
function themeInfo(id) {
  try {
    const reg = JSON.parse(fs.readFileSync(path.join(WEB_DIR, 'themes.json'), 'utf8'));
    return reg.themes.find((t) => t.id === id && t.status === 'ready' && t.product === 'free' && t.page) || null;
  } catch { return null; }
}
const pageFor = (id) => (themeInfo(id) || themeInfo('beach')).page;
function readyThemes() {
  try { return JSON.parse(fs.readFileSync(path.join(WEB_DIR, 'themes.json'), 'utf8')).themes.filter((t) => t.status === 'ready' && t.product === 'free' && t.page); } catch { return []; }
}

// ---------------------------------------------------------------- tự đổi chủ đề sau mỗi khoảng thời gian (phút; 0 = tắt)
let lastSwitch = Date.now();
// Chủ đề dạng tranh (scene-*) không chừa chỗ trống quanh icon: Mac tự xếp icon desktop theo loại (Kind)
function sortIconsForScene(id) {
  if (!IS_MAC || !/^(rain|christmas|autumnfield|winterlake|fireflies|springwall)$/.test(id)) return;
  execFile('/usr/bin/osascript', ['-e', 'tell application "Finder" to set arrangement of icon view options of window of desktop to arranged by kind'], { timeout: 15000 }, (err) => log(err ? 'Không xếp icon theo loại được: ' + String(err.message).slice(0, 120) : 'Đã xếp icon desktop theo loại'));
}
function switchTheme(id, why) {
  if (!themeInfo(id) || id === settings.theme) return;
  settings.theme = id;
  sortIconsForScene(id);
  saveSoon();
  reloadWalls();
  postSettings(JSON.stringify({ t: 'themeChanged', id }));
  lastSwitch = Date.now();
  log(`Đổi chủ đề: ${id}${why ? ' (' + why + ')' : ''}`);
  updateTray();
}
function nextTheme(why) {
  const list = readyThemes().map((t) => t.id).filter((id) => id !== settings.theme);
  if (list.length) switchTheme(list[Math.floor(Math.random() * list.length)], why);
}
setInterval(() => {
  if (!settings.rotate || settings.tod === 2 || manualPause || locked || sleeping) return;
  if (Date.now() - lastSwitch >= settings.rotate * 60000) nextTheme('tự đổi sau ' + settings.rotate + ' phút');
}, 15000);


// ---------------------------------------------------------------- theo giờ trong ngày (kiểu KoiArt: bình minh → đêm)
// settings.tod: 0 = tắt, 1 = chỉnh màu theo giờ, 2 = chỉnh màu + tự đổi cảnh theo giờ và mùa
const TOD_KEYS = [   // [giờ thập phân, màu nhân (r,g,b), tên giai đoạn]
  [0, [62, 76, 128], 'Night'], [4.5, [70, 84, 140], 'Night'], [5.5, [205, 198, 236], 'Dawn'], [6.75, [255, 222, 196], 'Sunrise'],
  [9, [255, 252, 246], 'Morning'], [12, [255, 255, 252], 'Midday'], [15.5, [255, 244, 222], 'Midday'], [17, [255, 226, 180], 'Golden hour'],
  [18.25, [255, 188, 148], 'Sunset'], [19.25, [168, 148, 206], 'Dusk'], [21, [84, 96, 150], 'Night'], [24, [62, 76, 128], 'Night'],
];
function todNow(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  for (let i = 1; i < TOD_KEYS.length; i++) {
    const a = TOD_KEYS[i - 1], b = TOD_KEYS[i];
    if (h <= b[0]) {
      const k = (h - a[0]) / Math.max(1e-6, b[0] - a[0]);
      return { rgb: a[1].map((v, j) => Math.round(v + (b[1][j] - v) * k)), name: k < 0.5 ? a[2] : b[2], h };
    }
  }
  return { rgb: TOD_KEYS[0][1], name: 'Night', h };
}
const SEASON_BY_MONTH = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
function todThemeFor(d = new Date()) {   // cảnh theo giờ và mùa
  const { name } = todNow(d), season = SEASON_BY_MONTH[d.getMonth()];
  const cold = season === 'winter';
  switch (name) {
    case 'Night': return cold ? 'snowfield' : 'starlight';
    case 'Dusk': return 'neoncity';
    case 'Sunset': case 'Golden hour': return cold ? 'snowfield' : 'seaside';
    case 'Dawn': case 'Sunrise': return season === 'spring' ? 'spring' : 'meadow';
    default: return season;                        // sáng, trưa: cảnh theo mùa
  }
}
const TOD_JS = (rgb, on) => `(function(){var o=document.getElementById('__tod');if(!${on}){if(o)o.remove();return}
if(!o){o=document.createElement('div');o.id='__tod';o.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;pointer-events:none;z-index:999;mix-blend-mode:multiply;transition:background-color 20s linear';document.body.appendChild(o)}
o.style.backgroundColor='rgb(${rgb.join(',')})'})()`;
function applyTod(w) {
  if (!w || !w.win || w.win.isDestroyed()) return;
  const t = todNow();
  w.win.webContents.executeJavaScript(TOD_JS(t.rgb, !!settings.tod)).catch(() => {});
}
const applyTodAll = () => { for (const w of walls.values()) if (w.ready) applyTod(w); };
setInterval(() => {
  if (!settings.tod || manualPause || locked || sleeping) return;
  applyTodAll();
  if (settings.tod === 2) { const id = todThemeFor(); if (id !== settings.theme && themeInfo(id)) switchTheme(id, 'theo giờ'); }
}, 30000);

// ---------------------------------------------------------------- ngôn ngữ giao diện: chỉ tiếng Anh
const sysLang = () => 'en';
const effLang = () => 'en';

// ---------------------------------------------------------------- app:// phục vụ file trong web/ (và ảnh/video chia sẻ)
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);
function serveFile(root, rel) {
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root + path.sep)) return new Response('forbidden', { status: 403 });
  return net.fetch(pathToFileURL(file).toString());
}

// ---------------------------------------------------------------- vị trí icon trên desktop (Finder)
const primary = () => screen.getPrimaryDisplay();
function run(cmd, args) {
  return new Promise((resolve) => execFile(cmd, args, { timeout: 5000 }, (err, out, errOut) => resolve({ err, out: String(out || ''), errOut: String(errOut || '') })));
}
let finderView = { iconSize: 64, textSize: 12, at: 0, desktopShown: true };
async function readFinderView() {
  if (Date.now() - finderView.at < 30000) return finderView;
  const v = { ...finderView, at: Date.now() };
  const dv = await run('/usr/bin/defaults', ['read', 'com.apple.finder', 'DesktopViewSettings']);
  const icon = /iconSize\s*=\s*(\d+)/.exec(dv.out); if (icon) v.iconSize = Number(icon[1]);
  const text = /textSize\s*=\s*(\d+)/.exec(dv.out); if (text) v.textSize = Number(text[1]);
  const cd = await run('/usr/bin/defaults', ['read', 'com.apple.finder', 'CreateDesktop']);
  v.desktopShown = !/^(0|false|no)$/i.test(cd.out.trim());
  finderView = v;
  return v;
}

// Mỗi màn hình một cửa sổ hình nền; icon của Finder chia theo màn hình chứa tâm icon
const walls = new Map();                 // displayId → { win, ready, display, lastIcons }
let iconsDenied = false;
const primaryWall = () => walls.get(primary().id) || null;

// Windows: hình chữ nhật pixel thật của từng màn hình
const physRect = (d) => (IS_WIN ? screen.dipToScreenRect(null, d.bounds) : d.bounds);
function readIconsWin() {
  const displays = screen.getAllDisplays();
  let res = null;
  try { res = plat.readIcons(); } catch (e) { log('Đọc icon lỗi: ' + e.message); }
  if (!res) return null;
  const out = new Map(displays.map((d) => [d.id, { t: 'icons', vis: res.vis, r: [] }]));
  const rects = displays.map((d) => [d.id, physRect(d)]);
  // ListView trả hình chữ nhật (icon + chữ) theo pixel thật, toạ độ màn hình → chia theo màn hình chứa tâm icon
  for (const [l, t, r, b] of res.rects) {
    const cx = (l + r) / 2, cy = (t + b) / 2;
    const hit = rects.find(([, q]) => cx >= q.x && cx < q.x + q.width && cy >= q.y && cy < q.y + q.height);
    if (!hit) continue;
    const q = hit[1];
    out.get(hit[0]).r.push([l - q.x, t - q.y, r - q.x, b - q.y]);
  }
  if (res.vis) {
    const h = SHAPE_BOX / 2;
    for (const [id, ov] of overlays) {
      const o = out.get(id), q = (rects.find(([i]) => i === id) || [])[1];
      if (!o || !q) continue;
      o.r = ov.pts.map((p) => [p.x - q.x - h, p.y - q.y - h, p.x - q.x + h, p.y - q.y + h].map(Math.round));
    }
  }
  return out;
}

async function readIcons() {
  if (IS_WIN) return readIconsWin();
  const view = await readFinderView();
  const displays = screen.getAllDisplays();
  const out = new Map(displays.map((d) => [d.id, { t: 'icons', vis: view.desktopShown, r: [] }]));
  if (!view.desktopShown) return out;
  if (!finderLine) return null;
  if (finderLine.startsWith('ERR')) {
    if (!iconsDenied) log('Không đọc được icon desktop từ Finder: ' + finderLine);
    iconsDenied = /-1743|not allowed|not authori[sz]ed|không được phép/i.test(finderLine);
    return null;
  }
  iconsDenied = false;
  let pts = [];
  try { pts = JSON.parse(finderLine); } catch { return null; }
  const nums = pts.flatMap((p) => [p.x, p.y]);
  const half = view.iconSize / 2;
  const label = view.textSize * 2 + 10;
  const padX = Math.max(14, (view.iconSize * 1.4 - view.iconSize) / 2 + 8);
  // Finder trả toạ độ tâm ảnh icon theo điểm (point), gốc là góc trên trái màn hình chính — cùng hệ toạ độ với Electron
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const cx = nums[i], cy = nums[i + 1];
    const d = displays.find((x) => cx >= x.bounds.x && cx < x.bounds.x + x.bounds.width && cy >= x.bounds.y && cy < x.bounds.y + x.bounds.height);
    if (!d) continue;
    const lx = cx - d.bounds.x, ly = cy - d.bounds.y, k = d.scaleFactor;
    out.get(d.id).r.push([lx - half - padX, ly - half - 4, lx + half + padX, ly + half + label].map((n) => Math.round(n * k)));
  }
  for (const [id, ov] of overlays) {
    const d = displays.find((x) => x.id === id), o = out.get(id);
    if (!d || !o) continue;
    const h = SHAPE_BOX / 2, k = d.scaleFactor;
    o.r = ov.pts.map((p) => [p.x - d.bounds.x - h, p.y - d.bounds.y - h, p.x - d.bounds.x + h, p.y - d.bounds.y + h].map((n) => Math.round(n * k)));
  }
  return out;
}

// Mac: một tiến trình osascript chạy liên tục, đọc vị trí icon từ Finder 5 lần mỗi giây (mỗi lần ~30 ms)
let finderLine = '', finderProc = null;
const FINDER_WATCH = `
ObjC.import('Foundation');
const finder = Application('Finder');
const out = $.NSFileHandle.fileHandleWithStandardOutput;
let last = '';
for (;;) {
  let line;
  try { line = JSON.stringify(finder.desktop.items.desktopPosition()); } catch (e) { line = 'ERR ' + e.message; }
  if (line !== last) { last = line; out.writeData($.NSString.alloc.initWithUTF8String(line + '\\n').dataUsingEncoding($.NSUTF8StringEncoding)); }
  delay(0.2);
}`;
function startFinderWatch() {
  if (!IS_MAC || finderProc) return;
  finderProc = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', FINDER_WATCH], { stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  finderProc.stdout.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split('\n'); buf = lines.pop();
    if (lines.length) { finderLine = lines[lines.length - 1].trim(); pollIcons(false); }
  });
  finderProc.stderr.on('data', (d) => log('Theo dõi Finder: ' + d.toString().trim().slice(0, 300)));
  finderProc.on('exit', (code) => { finderProc = null; log('Tiến trình theo dõi Finder dừng (' + code + '), chạy lại sau 3 giây'); setTimeout(startFinderWatch, 3000); });
}
app.on('will-quit', () => { if (finderProc) { finderProc.removeAllListeners('exit'); finderProc.kill(); } });

let polling = false;
async function pollIcons(force) {
  if (polling || !walls.size) return;
  polling = true;
  try {
    const all = await readIcons();
    if (!all) return;
    for (const [id, w] of walls) {
      const m = all.get(id);
      if (!m) continue;
      const json = JSON.stringify(m);
      if (!force && json === w.lastIcons) continue;
      w.lastIcons = json;
      postWallTo(w, json);
      if (id === primary().id) postSettings(json);
      log(`Icon thay đổi ở màn hình ${id}: ${m.r.length} icon, hiện=${m.vis}`);
    }
  } finally { polling = false; }
}

// ---------------------------------------------------------------- tạm dừng
// Chung: tạm dừng bằng tay, khoá máy, máy ngủ. Windows: thêm từng màn hình bị cửa sổ toàn màn hình / phóng to che kín.
let manualPause = false, locked = false, sleeping = false;
const pausedFor = (w) => manualPause || locked || sleeping || !!(w && w.covered);
const pauseMsg = (w) => JSON.stringify({ t: 'pause', v: pausedFor(w) });
const powerMsg = () => { let battery = false; try { battery = powerMonitor.isOnBatteryPower(); } catch {} return JSON.stringify({ t: 'power', battery }); };
function pushPause(force) {
  for (const w of walls.values()) {
    const v = pausedFor(w);
    if (!force && v === w.lastPause) continue;
    w.lastPause = v;
    postWallTo(w, pauseMsg(w));
  }
  updateTray();
}
function checkForeground() {
  if (!IS_WIN || !walls.size) return;
  let fg = null;
  try {
    const own = [...walls.values()].map((w) => plat.hwndOf(w.win));
    if (settingsWin && !settingsWin.isDestroyed()) own.push(plat.hwndOf(settingsWin));
    fg = plat.foreground(own);
  } catch (e) { return; }
  for (const w of walls.values()) {
    const q = physRect(w.display);
    let covered = false;
    if (fg) {
      const covers = fg.left <= q.x && fg.top <= q.y && fg.right >= q.x + q.width && fg.bottom >= q.y + q.height;
      const cx = (fg.left + fg.right) / 2, cy = (fg.top + fg.bottom) / 2;
      covered = cx >= q.x && cx < q.x + q.width && cy >= q.y && cy < q.y + q.height && (covers || fg.zoomed);
    }
    w.covered = covered;
  }
  pushPause();
}

// ---------------------------------------------------------------- cửa sổ hình nền
const postWallTo = (w, s) => { if (w && w.ready && !w.win.isDestroyed()) w.win.webContents.send('host-msg', s); };
const postWall = (s) => { for (const w of walls.values()) postWallTo(w, s); };
const wallReady = () => !!(primaryWall() && primaryWall().ready);

function createWall(display) {
  const b = display.bounds;
  const win = new BrowserWindow({
    ...b,
    ...(IS_MAC ? { type: 'desktop' } : { opacity: 0, thickFrame: false }),
    frame: false,
    show: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    focusable: false,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    backgroundColor: '#8fc3d1',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  const w = { win, ready: false, display, lastIcons: '', lastPause: null, covered: false };
  walls.set(display.id, w);
  if (IS_MAC) {
    win.setIgnoreMouseEvents(true);
    win.setVisibleOnAllWorkspaces(true);
    win.setBounds(b);
  }
  lockNavigation(win.webContents);
  win.webContents.on('render-process-gone', (_e, d) => {
    log(`Trang hình nền màn hình ${display.id} dừng: ${d.reason}, mở lại sau 1 giây`);
    setTimeout(() => { if (!win.isDestroyed()) { w.ready = false; win.reload(); } }, 1000);
  });
  win.on('closed', () => { if (walls.get(display.id) === w) walls.delete(display.id); });
  loadWallPage(w);
  win.once('ready-to-show', () => {
    if (!IS_WIN) { win.showInactive(); return; }
    // hiện ở độ mờ 0, gắn xuống lớp hình nền rồi mới cho hiện rõ (không chớp lên trên các cửa sổ khác)
    win.showInactive();
    win.setOpacity(1);
    let ok = false;
    try { ok = plat.attach(win, physRect(display)); } catch (e) { log('Gắn hình nền lỗi: ' + (e.stack || e.message)); }
    if (!ok) { log('Không gắn được hình nền vào desktop, đóng cửa sổ màn hình ' + display.id); win.destroy(); attachFailed(); }
  });
}
let failNotified = false;
function attachFailed() {
  if (failNotified) return;
  failNotified = true;
  dialog.showMessageBox({ type: 'warning', message: `${APP_NAME} chưa gắn được hình nền vào desktop`,
    detail: 'Windows Explorer chưa sẵn sàng hoặc không cho gắn. Thử "Tải lại hình nền" ở biểu tượng khay hệ thống, hoặc khởi động lại máy. Nhật ký: ' + LOG_FILE });
}

function loadWallPage(w) {
  w.ready = false;
  w.lastIcons = '';
  w.win.loadURL(`app://local/${pageFor(settings.theme)}?wallpaper=1&v=${VERSION}`);
}
const reloadWalls = () => { for (const w of walls.values()) loadWallPage(w); };

// Đồng bộ cửa sổ với các màn hình đang cắm: thêm, bớt, đổi kích thước
function syncWalls() {
  const displays = screen.getAllDisplays();
  for (const [id, w] of walls) {
    if (!displays.some((d) => d.id === id)) { walls.delete(id); if (!w.win.isDestroyed()) w.win.destroy(); log('Bỏ màn hình ' + id); }
  }
  for (const d of displays) {
    const w = walls.get(d.id);
    if (!w) { createWall(d); log(`Thêm màn hình ${d.id} (${d.bounds.width}x${d.bounds.height})`); continue; }
    const sizeChanged = w.display.bounds.width !== d.bounds.width || w.display.bounds.height !== d.bounds.height || w.display.scaleFactor !== d.scaleFactor;
    w.display = d;
    if (IS_WIN) { try { plat.place(w.win, physRect(d)); } catch (e) { log('Đặt lại vị trí lỗi: ' + e.message); } }
    else w.win.setBounds(d.bounds);
    if (sizeChanged) loadWallPage(w);           // trang vẽ theo kích thước lúc tải, đổi độ phân giải thì vẽ lại
  }
  finderView.at = 0;
  pollIcons(true);
}
let syncTimer = null;
const syncSoon = () => { clearTimeout(syncTimer); syncTimer = setTimeout(syncWalls, 500); };
function guardWin() {
  if (!IS_WIN || !walls.size) return;
  const attached = [...walls.values()].filter((w) => !w.win.isDestroyed() && w.win.isVisible());
  let ok = true;
  try { ok = plat.keepOrder(attached.map((w) => w.win)); } catch (e) { log('Giữ thứ tự lớp lỗi: ' + e.message); }
  if (!ok) {
    log('Lớp hình nền của Explorer đã đổi (Explorer khởi động lại?), gắn lại');
    for (const w of walls.values()) if (!w.win.isDestroyed()) w.win.destroy();
    walls.clear();
    setTimeout(syncWalls, 1500);
  }
}

// ---------------------------------------------------------------- cửa sổ cài đặt
let settingsWin = null;
const postSettings = (s) => { if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('host-msg', s); };

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show(); settingsWin.focus(); app.focus({ steal: true });
    return;
  }
  app.dock?.show();
  settingsWin = new BrowserWindow({
    width: 1120, height: 800, minWidth: 940, minHeight: 680,
    title: APP_NAME,
    show: false,
    backgroundColor: '#f4f1ea',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  lockNavigation(settingsWin.webContents);
  settingsWin.on('page-title-updated', (e) => e.preventDefault());
  settingsWin.loadURL(`app://local/settings.html?v=${VERSION}`);
  settingsWin.once('ready-to-show', () => { settingsWin.show(); app.focus({ steal: true }); });
  settingsWin.on('closed', () => { settingsWin = null; app.dock?.hide(); });
}

function lockNavigation(wc) {
  wc.on('will-navigate', (e, url) => { if (!url.startsWith('app://local/')) { e.preventDefault(); openExternal(url); } });
  wc.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
}
function openExternal(url) { if (/^https:\/\//.test(url)) shell.openExternal(url); }

// ---------------------------------------------------------------- tin nhắn từ trang
let snapshotDone = null, recordDone = null, lastShare = null;

ipcMain.on('page-msg', (e, msg) => {
  if (typeof msg !== 'string') return;
  for (const w of walls.values()) if (!w.win.isDestroyed() && e.sender === w.win.webContents) return onWallMessage(w, msg);
  if (settingsWin && e.sender === settingsWin.webContents) return onSettingsMessage(msg);
  if (arrangeWin && e.sender === arrangeWin.webContents) return onArrangeMessage(msg);
});

function onWallMessage(w, msg) {
  const fromPrimary = w === primaryWall();       // chia sẻ ảnh/video chỉ lấy từ màn hình chính
  if (msg.startsWith('snapshot|')) {
    if (!fromPrimary) return;
    const p = splitN(msg, '|', 3);
    return finishSnapshot(p.length < 3 ? { err: 'Dữ liệu ảnh không hợp lệ' } : p[1] === 'error' ? { err: p[2] } : { thumb: p[1], png: p[2] });
  }
  if (msg.startsWith('recprogress|')) return fromPrimary && postSettings(`{"t":"recProgress","p":${Number(msg.slice(12)) || 0}}`);
  if (msg.startsWith('record|')) {
    if (!fromPrimary) return;
    const p = splitN(msg, '|', 4);
    if (p.length >= 3 && p[1] === 'error') return finishRecord({ err: msg.slice(13) });
    return finishRecord(p.length < 4 ? { err: 'Dữ liệu video không hợp lệ' } : { mime: p[1], poster: p[2], video: p[3] });
  }
  // "ready": gửi cài đặt trước, rồi icon và trạng thái tạm dừng
  w.ready = true;
  postWallTo(w, JSON.stringify({ t: 'settings', v: wallSettings(w.display.id) })); w.sigmaOverride = overlays.has(w.display.id);
  w.lastPause = pausedFor(w);
  postWallTo(w, pauseMsg(w));
  postWallTo(w, powerMsg());
  w.lastIcons = '';
  pollIcons(true);
  applyTod(w);
}

function splitN(s, sep, n) {
  const out = [];
  let rest = s;
  while (out.length < n - 1) {
    const i = rest.indexOf(sep);
    if (i < 0) break;
    out.push(rest.slice(0, i)); rest = rest.slice(i + 1);
  }
  out.push(rest);
  return out;
}

function onSettingsMessage(s) {
  let m;
  try { m = JSON.parse(s); } catch { return; }
  switch (m && m.t) {
    case 'hello': {
      const d = primary();
      postSettings(JSON.stringify({
        t: 'init', theme: settings.theme, params: settings.params,
        screen: { w: Math.round(d.bounds.width * d.scaleFactor), h: Math.round(d.bounds.height * d.scaleFactor) },
        tod: settings.tod || 0, autostart: isAutoStart(), autostartWarn: false, autostartSw: '',
        lang: settings.lang, langEff: effLang(), langSys: sysLang(),
      }));
      if (primaryWall()?.lastIcons) postSettings(primaryWall().lastIcons);
      break;
    }
    case 'set':
      if (typeof m.theme !== 'string' || typeof m.key !== 'string') return;
      paramsFor(m.theme)[m.key] = m.value;
      if (m.theme === settings.theme) postWall(JSON.stringify({ t: 'settings', v: { [m.key]: m.value } }));
      saveSoon();
      break;
    case 'reset':
      if (typeof m.theme !== 'string') return;
      delete settings.params[m.theme];
      if (m.theme === settings.theme) postWall('{"t":"reset"}');
      saveSoon();
      break;
    case 'theme': {
      const info = themeInfo(m.id);
      if (!info) { postSettings(JSON.stringify({ t: 'themeChanged', id: settings.theme })); return; }
      if (m.id === settings.theme) return;
      settings.theme = m.id;
      sortIconsForScene(m.id);
      saveSoon();
      reloadWalls();
      lastSwitch = Date.now();
      log('Đổi chủ đề: ' + m.id);
      updateTray();
      break;
    }
    case 'lang':
      if (typeof m.v !== 'string') return;
      settings.lang = m.v;
      saveSoon();
      postSettings(JSON.stringify({ t: 'lang', v: settings.lang, eff: effLang(), sys: sysLang() }));
      break;
    case 'tod': {
      settings.tod = [0, 1, 2].includes(m.v) ? m.v : 0; saveSoon(); log('Theo giờ trong ngày: ' + settings.tod);
      if (settings.tod === 2) { const id = todThemeFor(); if (id !== settings.theme && themeInfo(id)) switchTheme(id, 'theo giờ'); }
      applyTodAll(); updateTray();
      break;
    }
    case 'autostart':
      setAutoStart(!!m.v);
      postSettings(JSON.stringify({ t: 'autostart', v: isAutoStart() }));
      break;
    case 'openArrange': openArrange(); break;
    case 'share': requestSnapshot(); break;
    case 'shareVideo': requestRecord(); break;
    case 'openShare': if (lastShare && fs.existsSync(lastShare)) shell.openPath(lastShare); break;
    case 'revealShare': if (lastShare && fs.existsSync(lastShare)) shell.showItemInFolder(lastShare); break;
    case 'openWebsite': shell.openExternal('https://deskland.app/'); break;
    default: break;
  }
}


// ---------------------------------------------------------------- xếp icon theo hình
const arrangeLib = require('./arrange');
let arrangeWin = null, arrangeBusy = false;
// Kế hoạch hình theo màn hình: màn chính, và (tuỳ chọn) màn phụ giống màn chính hoặc hình riêng.
// Đất ảo dựng riêng cho từng màn đang cắm nên cắm hay rút màn phụ là tự đổi theo.
let plan = { main: null, second: { on: false, same: true, shape: 'heart', text: '', size: 84, sigma: null } };
const overlays = new Map();               // displayId → { sigma, pts:[{x,y}] } theo toạ độ gốc của nền tảng (Mac: point, Windows: pixel màn hình)
const textCache = new Map();
const PLAN_FILE = () => path.join(app.getPath('userData'), 'shape-plan.json');
const wallSettings = (displayId) => ({ ...paramsFor(settings.theme), ...(overlays.has(displayId) ? { sigma: overlays.get(displayId).sigma } : {}) });
function pushWallSettings() {
  for (const w of walls.values()) {
    const has = overlays.has(w.display.id);
    if (!has && w.sigmaOverride) postWallTo(w, '{"t":"reset"}');
    postWallTo(w, JSON.stringify({ t: 'settings', v: wallSettings(w.display.id) }));
    w.sigmaOverride = has;
  }
}
function savePlan() { try { fs.writeFileSync(PLAN_FILE(), JSON.stringify(plan)); } catch { /* bỏ qua */ } }
function loadPlan() { try { const p = JSON.parse(fs.readFileSync(PLAN_FILE(), 'utf8')); if (p && p.second) plan = { main: p.main || null, second: { ...plan.second, ...p.second } }; } catch { /* chưa có */ } }
const SHAPE_SIGMA = 42;                   // khi đang có hình: thu nhỏ độ lan của đất quanh icon để hình có lỗ hổng, thấy rõ nét (không lưu vào cài đặt)
const SHAPE_BOX = 24;                     // cạnh hình chữ nhật của mỗi điểm ảo (nhỏ hơn icon để dải đất mảnh gọn)
const LAYOUT_FILE = () => path.join(app.getPath('userData'), 'icon-layout.json');
const JX_READ = `function run(){const f=Application('Finder');const it=f.desktop.items;const n=it.name(),p=it.desktopPosition();return JSON.stringify(n.map((x,i)=>({name:x,x:p[i].x,y:p[i].y})));}`;
const JX_SET = `function run(argv){const list=JSON.parse(argv[0]);const f=Application('Finder');const it=f.desktop.items;const names=it.name();let ok=0;for(const o of list){const i=names.indexOf(o.name);if(i<0)continue;try{it[i].desktopPosition={x:o.x,y:o.y};ok++;}catch(e){}}return String(ok);}`;
function osa(script, arg) {
  return new Promise((resolve) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...(arg ? [arg] : [])], { timeout: 60000, maxBuffer: 1 << 24 }, (err, out, errOut) => resolve({ err, out: String(out || '').trim(), errOut: String(errOut || '') })));
}
// Đọc bố cục hiện tại: { items:[{name?,x,y}], area:{x,y,w,h}, cell:{w,h}, autoArrange }
async function readLayout() {
  const d = primary();
  if (IS_WIN) {
    const g = plat.getIconPositions();
    if (!g) return null;
    const wa = screen.dipToScreenRect(null, d.workArea);
    const cell = { w: g.cell.w || 75, h: g.cell.h || 100 };
    winCell = cell;
    const area = { x: wa.x - g.origin.x + cell.w / 2, y: wa.y - g.origin.y + cell.h / 2, w: wa.width - cell.w, h: wa.height - cell.h };
    return { items: g.pos, area, cell, autoArrange: g.autoArrange, origin: g.origin };
  }
  const r = await osa(JX_READ);
  if (r.err) { log('Đọc icon để xếp lỗi: ' + (r.errOut || r.err.message).slice(0, 300)); return null; }
  let items; try { items = JSON.parse(r.out); } catch { return null; }
  const v = await readFinderView();
  const m = v.iconSize * 0.8;
  const wa = d.workArea;
  return { items, area: { x: wa.x + m, y: wa.y + m, w: wa.width - 2 * m, h: wa.height - 2 * m - 24 }, cell: { w: v.iconSize * 1.5, h: v.iconSize + v.textSize * 2 + 10 }, autoArrange: false };
}
async function writeLayout(items) {
  if (IS_WIN) return plat.setIconPositions(items);
  const r = await osa(JX_SET, JSON.stringify(items));
  if (r.err) { log('Đặt vị trí icon lỗi: ' + (r.errOut || r.err.message).slice(0, 300)); return false; }
  return true;
}
function loadBackup() { try { return JSON.parse(fs.readFileSync(LAYOUT_FILE(), 'utf8')); } catch { return null; } }
function sameLayout(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((p, i) => { const q = IS_WIN ? b[i] : b.find((x) => x.name === p.name); return q && Math.abs(p.x - q.x) <= 6 && Math.abs(p.y - q.y) <= 6; });
}
async function textCands(text) {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await w.loadURL('data:text/html,<meta charset=utf-8><title>t</title>');
    const cands = await w.webContents.executeJavaScript(arrangeLib.TEXT_SCRIPT(text));
    return cands && cands.length ? cands : null;
  } finally { w.destroy(); }
}
const SHAPE_NAME = { heart: 'hình trái tim', x: 'dấu X', star: 'ngôi sao', circle: 'hình tròn', text: 'chữ' };
const cleanText = (t) => String(t || '').toUpperCase().replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 12);
async function cachedCands(text) {
  if (!textCache.has(text)) textCache.set(text, await textCands(text));
  return textCache.get(text);
}
let winCell = null;
async function currentCell() {
  if (IS_WIN) return winCell || { w: 75, h: 100 };
  const v = await readFinderView();
  return { w: v.iconSize * 1.5, h: v.iconSize + v.textSize * 2 + 10 };
}
// Khung vẽ hình của một màn hình, theo toạ độ gốc (Mac: point; Windows: pixel màn hình)
async function globalArea(d) {
  const cell = await currentCell();
  if (IS_WIN) { const wa = screen.dipToScreenRect(null, d.workArea); return { x: wa.x + cell.w / 2, y: wa.y + cell.h / 2, w: wa.width - cell.w, h: wa.height - cell.h }; }
  const v = await readFinderView(), m = v.iconSize * 0.8, wa = d.workArea;
  return { x: wa.x + m, y: wa.y + m, w: wa.width - 2 * m, h: wa.height - 2 * m - 24 };
}
const shrinkArea = (a, pct) => { const k = Math.min(0.95, Math.max(0.4, (Number(pct) || 84) / 100)); return { x: a.x + a.w * (1 - k) / 2, y: a.y + a.h * (1 - k) / 2, w: a.w * k, h: a.h * k }; };
const sigmaOf = (spec) => Math.min(120, Math.max(10, Number(spec.sigma) || (spec.shape === 'text' ? 16 : SHAPE_SIGMA)));
function specFor(d) {
  if (d.id === primary().id) return plan.main;
  if (!plan.second.on) return null;
  return plan.second.same ? plan.main : plan.second;
}
const allDisplays = () => (process.env.SHOREPAPER_FAKE_SECOND ? screen.getAllDisplays().concat([{ id: 999999, bounds: { x: 1470, y: 0, width: 1920, height: 1080 }, workArea: { x: 1470, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }]) : screen.getAllDisplays());   // biến môi trường chỉ để kiểm thử
// Dựng lại đất ảo cho từng màn hình đang cắm theo kế hoạch hiện tại
async function buildOverlays() {
  overlays.clear();
  const cell = await currentCell();
  for (const d of allDisplays()) {
    const spec = specFor(d);
    if (!spec) continue;
    const sigma = sigmaOf(spec), gap = Math.max(16, Math.min(cell.w * 0.8, sigma * 1.3));
    const area = shrinkArea(await globalArea(d), spec.size);
    let cands = null;
    if (spec.shape === 'text') { cands = await cachedCands(spec.text); if (!cands) continue; }
    overlays.set(d.id, { sigma, pts: arrangeLib.denseShape(spec.shape, area, gap, cands) });
  }
}
async function refreshShapes() {
  await buildOverlays();
  pushWallSettings();
  finderView.at = 0;
  pollIcons(true);
  postArrange({ t: 'state', plan, displays: allDisplays().length });
}
let rebuildTimer = null;
const rebuildSoon = () => { clearTimeout(rebuildTimer); rebuildTimer = setTimeout(() => { if (plan.main || plan.second.on) refreshShapes(); else postArrange({ t: 'state', plan, displays: allDisplays().length }); }, 1500); };
async function applyShape(shape, text, opts = {}) {
  if (!SHAPE_NAME[shape]) return { ok: false, msg: 'Hình này chưa có.' };
  const cur = await readLayout();
  if (!cur) return { ok: false, msg: IS_MAC ? 'Không đọc được icon trên desktop. Hãy cho phép Shorepaper điều khiển Finder (Cài đặt hệ thống → Quyền riêng tư → Tự động hoá).' : 'Không đọc được icon trên desktop.' };
  if (cur.autoArrange) return { ok: false, msg: 'Desktop đang bật "Tự động sắp xếp icon". Bấm chuột phải vào desktop → Xem → bỏ tick "Auto arrange icons", rồi thử lại.' };
  const n = cur.items.length;
  if (n < 2) return { ok: false, msg: 'Desktop cần có ít nhất 2 icon.' };
  let t = '';
  if (shape === 'text') {
    t = cleanText(text);
    if (!t) return { ok: false, msg: 'Hãy nhập chữ hoặc số muốn xếp.' };
    if (!(await cachedCands(t))) return { ok: false, msg: 'Không tạo được hình từ chữ này.' };
  }
  plan.main = { shape, text: t, size: Number(opts.size) || 84, sigma: Number(opts.sigma) || null };
  savePlan();
  // Icon thật luôn xếp ở màn chính (Windows chỉ có icon ở màn chính); màn phụ chỉ vẽ đất theo hình
  const areaG = shrinkArea(await globalArea(primary()), plan.main.size);
  let pts;
  if (shape === 'text') pts = arrangeLib.spread(arrangeLib.fit(await cachedCands(t), areaG), n);
  else pts = arrangeLib.shapePoints(shape, n, areaG);
  const ox = IS_WIN ? cur.origin.x : 0, oy = IS_WIN ? cur.origin.y : 0;      // Windows: toạ độ ListView = toạ độ màn hình − gốc ListView
  let minD = Infinity;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) minD = Math.min(minD, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
  // lưu bố cục gốc (giữ bản gốc nếu bố cục hiện tại đúng là bố cục do app vừa xếp)
  const bk = loadBackup();
  const keepOrig = bk && bk.platform === process.platform && sameLayout(bk.applied, cur.items);
  const target = cur.items.map((it, i) => (IS_WIN ? { x: pts[i].x - ox - cur.cell.w / 2, y: pts[i].y - oy - cur.cell.h / 2 } : { name: it.name, x: Math.round(pts[i].x), y: Math.round(pts[i].y) }));
  fs.writeFileSync(LAYOUT_FILE(), JSON.stringify({ platform: process.platform, at: Date.now(), orig: keepOrig ? bk.orig : cur.items, applied: target }));
  if (!(await writeLayout(target))) return { ok: false, msg: 'Không đặt được vị trí icon.' };
  await buildOverlays();
  pushWallSettings();
  let snapped = false;
  if (IS_MAC) {
    await new Promise((r) => setTimeout(r, 700));
    const after = await readLayout();
    if (after) { const moved = target.filter((q) => { const a = after.items.find((x) => x.name === q.name); return !a || Math.hypot(a.x - q.x, a.y - q.y) > 20; }).length; snapped = moved > target.length * 0.3; }
  }
  finderView.at = 0; setTimeout(() => pollIcons(true), 500);
  postArrange({ t: 'state', plan, displays: allDisplays().length });
  log(`Đã xếp ${n} icon thành ${SHAPE_NAME[shape]}; màn có hình: ${[...overlays.keys()].join(',')}`);
  const tight = minD < cur.cell.w * 0.75;
  if (snapped) return { ok: true, msg: `Hình ${SHAPE_NAME[shape]} đã hiện trên hình nền, nhưng Finder đang tự xếp lại icon (do đang bật "Sắp xếp theo…" hoặc "Gióng theo lưới"). Bấm chuột phải vào desktop → Sắp xếp theo → Không có (Sort By → None), rồi bấm lại hình để icon nằm đúng trên hình.` };
  return { ok: true, msg: `Đã xếp ${n} icon thành ${SHAPE_NAME[shape]}.` + (overlays.size > 1 ? ' Màn phụ cũng đã có hình.' : '') + (tight ? ' Icon hơi sát nhau vì nhiều icon quá; bớt icon hoặc chọn hình đơn giản hơn sẽ thoáng hơn.' : '') };
}
// Bật/tắt vẽ hình cho màn phụ và chọn hình riêng cho màn phụ (không động tới icon)
async function setSecond(m) {
  const s = plan.second;
  if (typeof m.on === 'boolean') s.on = m.on;
  if (typeof m.same === 'boolean') s.same = m.same;
  if (typeof m.shape === 'string' && SHAPE_NAME[m.shape]) s.shape = m.shape;
  if (typeof m.text === 'string') s.text = cleanText(m.text);
  if (m.size != null) s.size = Number(m.size) || 84;
  if (m.sigma != null) s.sigma = Number(m.sigma) || null;
  if (s.on && !s.same && s.shape === 'text' && !s.text) s.text = 'A';
  savePlan();
  await refreshShapes();
  updateTray();
  const sec = allDisplays().length > 1;
  return { ok: true, msg: !s.on ? 'Màn phụ không vẽ hình, chỉ màn chính.' : sec ? 'Màn phụ đã vẽ hình.' : 'Đã bật vẽ hình cho màn phụ. Hình sẽ tự hiện khi anh cắm màn hình thứ hai, rút ra thì tự bỏ.' };
}
async function turnOffShapes() {                                                  // bỏ hết hình nhưng giữ nguyên icon ở chỗ hiện tại
  plan.main = null; plan.second.on = false; savePlan();
  await refreshShapes(); updateTray();
  return { ok: true, msg: 'Đã tắt hình, icon giữ nguyên chỗ hiện tại.' };
}
async function restoreLayout() {
  const bk = loadBackup();
  if (!bk || bk.platform !== process.platform) return { ok: false, msg: 'Chưa có bản lưu vị trí cũ. App chỉ lưu khi anh xếp icon lần đầu.' };
  const cur = await readLayout();
  if (!cur) return { ok: false, msg: 'Không đọc được icon trên desktop.' };
  if (IS_WIN && cur.items.length !== bk.orig.length) return { ok: false, msg: 'Số icon trên desktop đã thay đổi so với lúc lưu nên không trả về chỗ cũ chính xác được.' };
  if (!(await writeLayout(bk.orig))) return { ok: false, msg: 'Không đặt được vị trí icon.' };
  try { fs.unlinkSync(LAYOUT_FILE()); } catch { /* bỏ qua */ }
  plan.main = null; plan.second.on = false; savePlan();
  await buildOverlays(); pushWallSettings();
  finderView.at = 0; setTimeout(() => pollIcons(true), 500);
  log('Đã trả icon về chỗ cũ');
  return { ok: true, msg: 'Đã trả icon về chỗ cũ.' };
}
async function runArrange(job) {
  if (arrangeBusy) return;
  arrangeBusy = true;
  postArrange({ t: 'busy', v: true });
  let res;
  try { res = job.restore ? await restoreLayout() : job.second ? await setSecond(job.second) : job.off ? await turnOffShapes() : await applyShape(job.shape, job.text, job); } catch (e) { log('Xếp icon lỗi: ' + e.message); res = { ok: false, msg: 'Có lỗi khi xếp icon: ' + e.message }; }
  arrangeBusy = false;
  log('Xếp icon: ' + res.msg);
  postArrange({ t: 'busy', v: false });
  postArrange({ t: 'result', ...res });
  if (!res.ok && !(arrangeWin && !arrangeWin.isDestroyed())) dialog.showMessageBox({ type: 'warning', message: res.msg });
}
const postArrange = (m) => { if (arrangeWin && !arrangeWin.isDestroyed()) arrangeWin.webContents.send('host-msg', JSON.stringify(m)); };
function onArrangeMessage(s) {
  let m; try { m = JSON.parse(s); } catch { return; }
  if (m.t === 'hello') postArrange({ t: 'state', plan, displays: allDisplays().length });
  else if (m.t === 'arrange' && typeof m.shape === 'string') runArrange({ shape: m.shape, text: m.text, size: m.size, sigma: m.sigma });
  else if (m.t === 'second') runArrange({ second: m });
  else if (m.t === 'off') runArrange({ off: true });
  else if (m.t === 'thickness') {                                                 // chỉnh độ dày dải đất ngay khi kéo
    const v = Math.min(120, Math.max(10, Number(m.v) || SHAPE_SIGMA));
    if (m.which === 'second') plan.second.sigma = v; else if (plan.main) plan.main.sigma = v;
    savePlan(); buildOverlays().then(() => pushWallSettings());
  } else if (m.t === 'restore') runArrange({ restore: true });
}
function openArrange() {
  if (arrangeWin && !arrangeWin.isDestroyed()) { arrangeWin.show(); arrangeWin.focus(); return; }
  arrangeWin = new BrowserWindow({
    width: 460, height: 940, resizable: false, title: APP_NAME + ' · Xếp icon', show: false, backgroundColor: '#f4f1ea',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: false, sandbox: true, spellcheck: false },
  });
  lockNavigation(arrangeWin.webContents);
  arrangeWin.setMenuBarVisibility(false);
  arrangeWin.loadURL(`app://local/arrange.html?v=${VERSION}`);
  arrangeWin.once('ready-to-show', () => { arrangeWin.show(); app.focus({ steal: true }); });
  arrangeWin.on('closed', () => { arrangeWin = null; });
}

// ---------------------------------------------------------------- chia sẻ ảnh / video
const stamp = () => {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const fromDataUrl = (u) => Buffer.from(u.slice(u.indexOf(',') + 1), 'base64');
const shareFail = (kind, msg) => (log(`Chia sẻ ${kind} lỗi: ${msg}`), postSettings(JSON.stringify({ t: 'shareResult', ok: false, kind, path: null, msg })));

function requestSnapshot() {
  if (!wallReady()) return shareFail('image', 'Hình nền chưa sẵn sàng');
  if (snapshotDone) return shareFail('image', 'Đang tạo ảnh, đợi xong rồi thử lại');
  const timer = setTimeout(() => finishSnapshot({ err: 'Quá thời gian tạo ảnh' }), 20000);
  snapshotDone = (r) => { clearTimeout(timer); onShareImage(r); };
  postWallTo(primaryWall(), '{"t":"snapshot"}');
}
function finishSnapshot(r) { const done = snapshotDone; snapshotDone = null; if (done) done(r); }
function onShareImage({ thumb, png, err }) {
  if (err || !png) return shareFail('image', err || 'Không có ảnh');
  try {
    const bytes = fromDataUrl(png);
    fs.mkdirSync(SHARE_DIR, { recursive: true });
    const file = path.join(SHARE_DIR, `${APP_NAME} ${stamp()}.png`);
    fs.writeFileSync(file, bytes);
    lastShare = file;
    try { clipboard.write({ image: nativeImage.createFromBuffer(bytes) }); } catch (e) { log('Không chép được ảnh vào clipboard: ' + e.message); }
    log('Đã lưu ảnh chia sẻ: ' + file);
    postSettings(JSON.stringify({ t: 'shareResult', ok: true, thumb, path: file }));
  } catch (e) { shareFail('image', e.message); }
}

function requestRecord() {
  if (!wallReady()) return shareFail('video', 'Hình nền chưa sẵn sàng');
  if (recordDone) return shareFail('video', 'Đang quay, đợi xong rồi thử lại');
  if (snapshotDone) return shareFail('video', 'Đang tạo ảnh, đợi xong rồi thử lại');
  const timer = setTimeout(() => finishRecord({ err: 'Quá thời gian quay' }), 45000);
  recordDone = (r) => { clearTimeout(timer); onShareVideo(r); };
  postWallTo(primaryWall(), '{"t":"record"}');
}
function finishRecord(r) { const done = recordDone; recordDone = null; if (done) done(r); }
function onShareVideo({ mime, poster, video, err }) {
  if (err || !video) return shareFail('video', err || 'Không có video');
  try {
    fs.mkdirSync(SHARE_DIR, { recursive: true });
    const name = `${APP_NAME} ${stamp()}${mime === 'video/webm' ? '.webm' : '.mp4'}`;
    const file = path.join(SHARE_DIR, name);
    fs.writeFileSync(file, fromDataUrl(video));
    lastShare = file;
    // Đặt file vào clipboard để dán thẳng vào ô chat
    if (IS_MAC) run('/usr/bin/osascript', ['-e', 'on run argv', '-e', 'set the clipboard to (POSIX file (item 1 of argv))', '-e', 'end run', file])
      .then((r) => { if (r.err) log('Không chép được video vào clipboard: ' + (r.errOut.trim() || r.err.message)); });
    log('Đã lưu video chia sẻ: ' + file);
    postSettings(JSON.stringify({ t: 'shareResult', ok: true, kind: 'video', thumb: poster, path: file, url: 'app://local/__share/' + encodeURIComponent(name) }));
  } catch (e) { shareFail('video', e.message); }
}

// ---------------------------------------------------------------- mở cùng máy
const LOGIN_ARGS = IS_WIN ? { args: ['--autostart'] } : {};
function isAutoStart() { try { return app.getLoginItemSettings(LOGIN_ARGS).openAtLogin; } catch { return false; } }
function setAutoStart(v) {
  try { app.setLoginItemSettings({ openAtLogin: v, ...LOGIN_ARGS }); log('Mở cùng máy: ' + v); } catch (e) { log('Không đặt được mở cùng máy: ' + e.message); }
}

// ---------------------------------------------------------------- tự cập nhật (chỉ Windows, bản đã cài)
let updater = null, updateReady = null, updateManual = false;
function initUpdater() {
  if (!IS_WIN || !app.isPackaged) return;
  try {
    updater = require('electron-updater').autoUpdater;
    updater.logger = { info: log, warn: log, error: log, debug() {} };
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.on('update-available', (i) => log('Có bản mới ' + i.version));
    updater.on('update-not-available', () => {
      log('Đang dùng bản mới nhất');
      if (updateManual) dialog.showMessageBox({ type: 'info', message: `${APP_NAME} đã là bản mới nhất (${VERSION})` });
      updateManual = false;
    });
    updater.on('update-downloaded', (i) => {
      updateReady = i.version; updateTray(); updateManual = false;
      dialog.showMessageBox({
        type: 'info', message: `${APP_NAME} ${i.version} đã tải xong`,
        detail: 'Khởi động lại để dùng bản mới. Chọn "Để sau" thì bản mới tự cài khi anh thoát app.',
        buttons: ['Khởi động lại ngay', 'Để sau'], defaultId: 0,
      }).then(({ response }) => { if (response === 0) updater.quitAndInstall(); });
    });
    updater.on('error', (e) => {
      log('Lỗi cập nhật: ' + (e && e.message));
      if (updateManual) dialog.showMessageBox({ type: 'warning', message: 'Chưa kiểm tra được bản mới', detail: String(e && e.message || e).slice(0, 300) });
      updateManual = false;
    });
    const check = () => updater.checkForUpdates().catch(() => {});
    setTimeout(check, 15000);
    setInterval(check, 4 * 3600 * 1000);
  } catch (e) { log('Không bật được cập nhật: ' + e.message); updater = null; }
}

// ---------------------------------------------------------------- menu thanh trạng thái
let tray = null;
function trayImage() {
  if (!IS_MAC) return nativeImage.createFromPath(path.join(__dirname, 'tray-win.png'));
  const img = nativeImage.createFromPath(path.join(__dirname, 'trayTemplate.png'));
  img.setTemplateImage(true);
  return img;
}
function updateTray() {
  if (!tray) return;
  const paused = manualPause || locked || sleeping;
  tray.setToolTip(paused ? `${APP_NAME} · đang tạm dừng` : APP_NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Cài đặt hình nền…', click: openSettings },
    { type: 'separator' },
    { label: manualPause ? 'Tiếp tục chuyển động' : 'Tạm dừng chuyển động', click: () => { manualPause = !manualPause; pushPause(); } },
    {
      label: 'Tự đổi chủ đề', submenu: [[0, 'Tắt'], [5, 'Mỗi 5 phút'], [15, 'Mỗi 15 phút'], [30, 'Mỗi 30 phút'], [60, 'Mỗi 1 giờ'], [180, 'Mỗi 3 giờ']].map(([m, label]) => ({
        label, type: 'radio', checked: (settings.rotate || 0) === m,
        click: () => { settings.rotate = m; lastSwitch = Date.now(); saveSoon(); log('Tự đổi chủ đề: ' + (m ? m + ' phút' : 'tắt')); updateTray(); },
      })),
    },
    {
      label: 'Theo giờ trong ngày', submenu: [[0, 'Tắt'], [1, 'Chỉnh màu theo giờ (bình minh → đêm)'], [2, 'Chỉnh màu + đổi cảnh theo giờ và mùa']].map(([m, label]) => ({
        label, type: 'radio', checked: (settings.tod || 0) === m,
        click: () => {
          settings.tod = m; saveSoon(); log('Theo giờ trong ngày: ' + m);
          if (m === 2) { const id = todThemeFor(); if (id !== settings.theme && themeInfo(id)) switchTheme(id, 'theo giờ'); }
          applyTodAll(); updateTray(); postSettings(JSON.stringify({ t: 'todChanged', v: m }));
        },
      })),
    },
    { label: 'Đổi chủ đề khác ngay', click: () => nextTheme('bấm tay') },
    { label: 'Tải lại hình nền', click: () => { reloadWalls(); syncWalls(); } },
    {
      label: 'Xếp icon theo hình', submenu: [
        { label: 'Trái tim ♥', click: () => runArrange({ shape: 'heart' }) },
        { label: 'Dấu X ✕', click: () => runArrange({ shape: 'x' }) },
        { label: 'Ngôi sao ★', click: () => runArrange({ shape: 'star' }) },
        { label: 'Hình tròn ○', click: () => runArrange({ shape: 'circle' }) },
        { label: 'Chữ hoặc số…', click: openArrange },
        { type: 'separator' },
        { label: 'Vẽ hình cả trên màn phụ', type: 'checkbox', checked: plan.second.on, click: (i) => runArrange({ second: { on: i.checked } }) },
        { label: 'Tắt hình (giữ nguyên icon)', click: () => runArrange({ off: true }) },
        { type: 'separator' },
        { label: 'Trả icon về chỗ cũ', click: () => runArrange({ restore: true }) },
      ],
    },
    { label: 'Đọc lại vị trí icon', click: () => { finderView.at = 0; IS_MAC && iconsDenied ? openAutomationHelp() : pollIcons(true); } },
    { type: 'separator' },
    { label: 'Mở cùng máy', type: 'checkbox', checked: isAutoStart(), click: (i) => { setAutoStart(i.checked); updateTray(); } },
    { label: 'Mở thư mục ảnh chia sẻ', click: () => { fs.mkdirSync(SHARE_DIR, { recursive: true }); shell.openPath(SHARE_DIR); } },
    { type: 'separator' },
    ...(updater ? [updateReady
      ? { label: `Cài bản ${updateReady} và khởi động lại`, click: () => updater.quitAndInstall() }
      : { label: 'Kiểm tra cập nhật', click: () => { updateManual = true; updater.checkForUpdates().catch(() => {}); } }] : []),
    { label: `Thoát ${APP_NAME}`, click: () => app.quit() },
  ]));
}

function openAutomationHelp() {
  dialog.showMessageBox({
    type: 'info',
    message: `${APP_NAME} chưa được phép đọc icon desktop`,
    detail: 'Vào Cài đặt hệ thống › Quyền riêng tư & Bảo mật › Tự động hoá, bật Finder cho ' + APP_NAME +
      '. Chưa bật thì hình nền vẫn chạy nhưng không vẽ đất liền quanh icon.',
    buttons: ['Mở Cài đặt', 'Để sau'],
  }).then(({ response }) => {
    if (response === 0) shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation');
  });
}

// ---------------------------------------------------------------- khởi động
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openSettings());
  app.whenReady().then(() => {
    app.dock?.hide();
    loadSettings();
    log(`${APP_NAME} ${VERSION} khởi động trên ${process.platform}; chủ đề ${settings.theme}`);
    if (IS_WIN) plat.init(log);
    startFinderWatch();
    loadPlan();
    protocol.handle('app', (req) => {
      const u = new URL(req.url);
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (u.host !== 'local') return new Response('not found', { status: 404 });
      if (rel.startsWith('__share/')) return serveFile(SHARE_DIR, rel.slice(8));
      return serveFile(WEB_DIR, rel);
    });
    initUpdater();
    tray = new Tray(trayImage());
    updateTray();
    syncWalls();
    if (plan.main || plan.second.on) setTimeout(() => refreshShapes(), 1500);       // nạp lại hình đã chọn từ lần trước
    if (process.env.SHOREPAPER_TEST_ARRANGE) setTimeout(async () => {      // kiểm thử nội bộ: xếp rồi trả về
      if (process.env.SHOREPAPER_TEST_SECOND) { await runArrange({ second: { on: true, same: true } }); log('Màn có hình (chỉ phụ): ' + [...overlays.keys()].join(',')); }
      await runArrange({ shape: process.env.SHOREPAPER_TEST_ARRANGE, text: process.env.SHOREPAPER_TEST_TEXT || 'A1' });
      await new Promise((r) => setTimeout(r, 5000));
      try { for (const [id, w] of walls) { const img = await w.win.webContents.capturePage(); fs.writeFileSync('/tmp/wall-' + process.env.SHOREPAPER_TEST_ARRANGE + '-' + id + '.png', img.toPNG()); } } catch (e) { log('capture lỗi ' + e.message); }
      await runArrange({ restore: true });
      setTimeout(() => app.quit(), 1500);
    }, 4000);
    setInterval(() => pollIcons(false), ICON_POLL_MS);
    if (IS_WIN) setInterval(() => { guardWin(); checkForeground(); }, 1000);
    screen.on('display-metrics-changed', () => { syncSoon(); rebuildSoon(); });
    screen.on('display-added', () => { syncSoon(); rebuildSoon(); });
    screen.on('display-removed', () => { syncSoon(); rebuildSoon(); });
    powerMonitor.on('lock-screen', () => { locked = true; pushPause(); });
    powerMonitor.on('unlock-screen', () => { locked = false; pushPause(); });
    powerMonitor.on('suspend', () => { sleeping = true; pushPause(); });
    powerMonitor.on('resume', () => { sleeping = false; pushPause(); syncSoon(); });
    powerMonitor.on('on-ac', () => postWall(powerMsg()));            // cắm điện: ~60 khung/giây
    powerMonitor.on('on-battery', () => postWall(powerMsg()));       // chạy pin: ~30 khung/giây cho đỡ hao
    const atLogin = IS_WIN ? process.argv.includes('--autostart')
      : (() => { try { return app.getLoginItemSettings().wasOpenedAtLogin; } catch { return false; } })();
    if (!atLogin && !process.env.SHOREPAPER_NO_SETTINGS) openSettings();
  });
  app.on('activate', () => openSettings());
  app.on('window-all-closed', (e) => e.preventDefault());
}

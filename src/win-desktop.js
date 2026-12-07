// Shorepaper · phần riêng cho Windows: gắn cửa sổ hình nền xuống dưới lớp icon desktop, đọc vị trí icon,
// biết cửa sổ phía trước có đang toàn màn hình không. Chuyển từ host/DesktopHost.cs của Deskland Preview 0.1.3 (GPL-3.0),
// gọi Win32 trực tiếp qua koffi (không cần biên dịch, không chạy PowerShell).
//   · Windows 11 24H2 trở đi: lớp icon (SHELLDLL_DefView) nằm thẳng trong Progman → làm cửa sổ con có lớp (layered) của Progman,
//     đứng ngay dưới lớp icon, trên WorkerW của hình nền hệ thống; giữ thứ tự này mỗi lần dò.
//   · Bản cũ hơn: làm cửa sổ con của WorkerW nằm sau lớp icon.
const path = require('path');
const Module = require('module');

// koffi tìm bản native theo tên gói @koromix/koffi-win32-x64 → trỏ về bản đi kèm app (vendor/, được giải nén khỏi asar)
const VENDOR = path.join(__dirname, '..', 'vendor', 'koffi-win32-x64', 'index.js');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  if (req === '@koromix/koffi-win32-x64') return VENDOR;
  return origResolve.call(this, req, ...rest);
};
const koffi = require('koffi');

const RECT = koffi.struct('SP_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
const POINT = koffi.struct('SP_POINT', { x: 'int32', y: 'int32' });
const EnumProc = koffi.proto('bool __stdcall SP_EnumProc(intptr_t hwnd, intptr_t lp)');

// Khai báo hàm (cũng dùng để kiểm cú pháp trên máy không phải Windows)
const DECL = {
  user32: [
    'intptr_t __stdcall FindWindowW(str16 cls, str16 title)',
    'intptr_t __stdcall FindWindowExW(intptr_t parent, intptr_t after, str16 cls, str16 title)',
    'bool __stdcall EnumWindows(SP_EnumProc *cb, intptr_t lp)',
    'intptr_t __stdcall SendMessageTimeoutW(intptr_t h, uint32 msg, uintptr_t w, intptr_t l, uint32 flags, uint32 timeout, _Out_ uintptr_t *res)',
    'intptr_t __stdcall SendMessageW(intptr_t h, uint32 msg, uintptr_t w, intptr_t l)',
    'intptr_t __stdcall SetParent(intptr_t child, intptr_t parent)',
    'int32 __stdcall GetWindowLongW(intptr_t h, int32 index)',
    'int32 __stdcall SetWindowLongW(intptr_t h, int32 index, int32 value)',
    'bool __stdcall SetWindowPos(intptr_t h, intptr_t after, int32 x, int32 y, int32 cx, int32 cy, uint32 flags)',
    'bool __stdcall ScreenToClient(intptr_t h, _Inout_ SP_POINT *p)',
    'bool __stdcall ClientToScreen(intptr_t h, _Inout_ SP_POINT *p)',
    'bool __stdcall IsWindow(intptr_t h)',
    'bool __stdcall IsWindowVisible(intptr_t h)',
    'bool __stdcall IsZoomed(intptr_t h)',
    'intptr_t __stdcall GetWindow(intptr_t h, uint32 cmd)',
    'intptr_t __stdcall GetForegroundWindow()',
    'int32 __stdcall GetClassNameW(intptr_t h, void *buf, int32 max)',
    'bool __stdcall GetWindowRect(intptr_t h, _Out_ SP_RECT *r)',
    'uint32 __stdcall GetWindowThreadProcessId(intptr_t h, _Out_ uint32_t *pid)',
    'bool __stdcall SetLayeredWindowAttributes(intptr_t h, uint32 key, uint8 alpha, uint32 flags)',
  ],
  dwmapi: [
    'int32 __stdcall DwmGetWindowAttribute(intptr_t h, uint32 attr, _Out_ int32_t *value, uint32 size)',
  ],
  kernel32: [
    'intptr_t __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)',
    'bool __stdcall CloseHandle(intptr_t h)',
    'intptr_t __stdcall VirtualAllocEx(intptr_t proc, intptr_t addr, uintptr_t size, uint32 type, uint32 protect)',
    'bool __stdcall VirtualFreeEx(intptr_t proc, intptr_t addr, uintptr_t size, uint32 type)',
    'bool __stdcall WriteProcessMemory(intptr_t proc, intptr_t addr, SP_RECT *buf, uintptr_t size, _Out_ uintptr_t *written)',
    'bool __stdcall ReadProcessMemory(intptr_t proc, intptr_t addr, _Out_ SP_RECT *buf, uintptr_t size, _Out_ uintptr_t *read)',
  ],
};
const W = {};
function loadApi() {
  for (const [dll, list] of Object.entries(DECL)) {
    const lib = koffi.load(dll + '.dll');
    for (const sig of list) { const name = /(\w+)\(/.exec(sig)[1]; W[name] = lib.func(sig); }
  }
}

const GWL_STYLE = -16, GWL_EXSTYLE = -20, WS_EX_LAYERED = 0x00080000, LWA_ALPHA = 0x2;
const WS_CHILD = 0x40000000, WS_VISIBLE = 0x10000000, WS_POPUP = 0x80000000 | 0, WS_CAPTION = 0x00C00000, WS_THICKFRAME = 0x00040000;
const SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOACTIVATE = 0x10, SWP_FRAMECHANGED = 0x20, SWP_SHOWWINDOW = 0x40;
const GW_HWNDNEXT = 2, HWND_BOTTOM = 1;

let log = () => {};
const hwndOf = (win) => { const b = win.getNativeWindowHandle(); return Number(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0)); };
const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function findClassicWorker() {
  let host = 0;
  const cb = koffi.register((h) => { if (W.FindWindowExW(h, 0, 'SHELLDLL_DefView', null)) { host = h; return false; } return true; }, koffi.pointer(EnumProc));
  try { W.EnumWindows(cb, 0); } finally { koffi.unregister(cb); }
  return host ? W.FindWindowExW(0, host, 'WorkerW', null) : 0;
}
// Nhờ Explorer tạo lớp WorkerW (0x052C, 0xD, 1), đợi tối đa 2 giây
function requestWorkerW(progman, ready) {
  W.SendMessageTimeoutW(progman, 0x052C, 0xD, 1, 0, 1000, [0]);
  for (let i = 0; i < 20 && !ready(); i++) sleepMs(100);
}

// Trạng thái gắn: parent (Progman hoặc WorkerW), raised (kiểu 24H2), defView (lớp icon để giữ thứ tự)
let mode = null;
function desktopLayout() {
  const progman = W.FindWindowW('Progman', null);
  if (!progman) return null;
  const defView = W.FindWindowExW(progman, 0, 'SHELLDLL_DefView', null);
  if (defView) {
    if (!W.FindWindowExW(progman, 0, 'WorkerW', null)) requestWorkerW(progman, () => !!W.FindWindowExW(progman, 0, 'WorkerW', null));
    return { raised: true, parent: progman, after: defView, defView };
  }
  let worker = findClassicWorker();
  if (!worker) { requestWorkerW(progman, () => !!findClassicWorker()); worker = findClassicWorker(); }
  if (!worker) return null;
  return { raised: false, parent: worker, after: 0, defView: 0 };
}

// Gắn một cửa sổ Electron vào lớp hình nền, phủ đúng hình chữ nhật rect (pixel thật, toạ độ màn hình)
function attach(win, rect) {
  if (!mode || !W.IsWindow(mode.parent)) mode = desktopLayout();
  if (!mode) { log('Không tìm thấy lớp hình nền của Explorer'); return false; }
  const h = hwndOf(win);
  let style = W.GetWindowLongW(h, GWL_STYLE);
  style = (style & ~(WS_POPUP | WS_CAPTION | WS_THICKFRAME)) | WS_CHILD | WS_VISIBLE;
  W.SetWindowLongW(h, GWL_STYLE, style);
  if (mode.raised) {
    W.SetWindowLongW(h, GWL_EXSTYLE, W.GetWindowLongW(h, GWL_EXSTYLE) | WS_EX_LAYERED);
    W.SetLayeredWindowAttributes(h, 0, 255, LWA_ALPHA);
  }
  W.SetParent(h, mode.parent);
  place(win, rect);
  log(`Đã gắn hình nền (${mode.raised ? 'Progman, dưới lớp icon' : 'WorkerW'}) tại ${rect.x},${rect.y} ${rect.width}x${rect.height}`);
  return true;
}
function place(win, rect) {
  if (!mode) return;
  const pt = { x: rect.x, y: rect.y };
  W.ScreenToClient(mode.parent, pt);
  W.SetWindowPos(hwndOf(win), mode.after, pt.x, pt.y, rect.width, rect.height, SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED);
}
// Giữ thứ tự: các cửa sổ hình nền đứng liền ngay dưới lớp icon; WorkerW của hình nền hệ thống bị đẩy xuống đáy.
// Trả về false nếu lớp hình nền của Explorer đã mất (Explorer khởi động lại) → cần gắn lại.
function keepOrder(wins) {
  if (!mode) return false;
  if (!W.IsWindow(mode.parent)) { mode = null; return false; }
  if (!mode.raised) return true;
  if (!W.IsWindow(mode.defView)) { mode = null; return false; }
  const ours = new Set(wins.map(hwndOf));
  const seen = new Set();
  for (let h = W.GetWindow(mode.defView, GW_HWNDNEXT); h && ours.has(h); h = W.GetWindow(h, GW_HWNDNEXT)) seen.add(h);
  for (const h of ours) if (!seen.has(h)) W.SetWindowPos(h, mode.defView, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  for (let w = W.FindWindowExW(mode.parent, 0, 'WorkerW', null); w; w = W.FindWindowExW(mode.parent, w, 'WorkerW', null)) {
    if (W.GetWindow(w, GW_HWNDNEXT)) W.SetWindowPos(w, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  }
  return true;
}

// ---- đọc icon desktop: hỏi ListView của Explorer qua bộ nhớ trong tiến trình Explorer (LVM_GETITEMRECT) ----
const reader = { list: 0, proc: 0, mem: 0 };
function findListView() {
  let defView = 0;
  const progman = W.FindWindowW('Progman', null);
  if (progman) defView = W.FindWindowExW(progman, 0, 'SHELLDLL_DefView', null);
  if (!defView) {
    const cb = koffi.register((h) => { const d = W.FindWindowExW(h, 0, 'SHELLDLL_DefView', null); if (d) { defView = d; return false; } return true; }, koffi.pointer(EnumProc));
    try { W.EnumWindows(cb, 0); } finally { koffi.unregister(cb); }
  }
  return defView ? W.FindWindowExW(defView, 0, 'SysListView32', null) : 0;
}
function closeReader() {
  if (reader.mem && reader.proc) W.VirtualFreeEx(reader.proc, reader.mem, 0, 0x8000);
  if (reader.proc) W.CloseHandle(reader.proc);
  reader.mem = reader.proc = 0;
}
function openReader() {
  closeReader();
  reader.list = findListView();
  if (!reader.list) return false;
  const pid = [0];
  W.GetWindowThreadProcessId(reader.list, pid);
  reader.proc = W.OpenProcess(0x0008 | 0x0010 | 0x0020, false, pid[0]);
  if (!reader.proc) return false;
  reader.mem = W.VirtualAllocEx(reader.proc, 0, 64, 0x1000 | 0x2000, 0x04);
  return !!reader.mem;
}
// Trả về { vis, rects: [[l,t,r,b], ...] } theo pixel thật, toạ độ màn hình; null nếu chưa đọc được
function readIcons() {
  if (!reader.list || !reader.mem || !W.IsWindow(reader.list)) { if (!openReader()) return null; }
  const vis = W.IsWindowVisible(reader.list);
  if (!vis) return { vis: false, rects: [] };
  const count = Number(W.SendMessageW(reader.list, 0x1004, 0, 0));
  const origin = { x: 0, y: 0 };
  W.ClientToScreen(reader.list, origin);
  const rects = [], n = [0];
  for (let i = 0; i < count; i++) {
    const r = { left: 0, top: 0, right: 0, bottom: 0 };            // left = LVIR_BOUNDS (0): cả icon và chữ
    if (!W.WriteProcessMemory(reader.proc, reader.mem, r, 16, n)) { closeReader(); return null; }
    W.SendMessageW(reader.list, 0x100E, i, reader.mem);
    const out = {};
    if (!W.ReadProcessMemory(reader.proc, reader.mem, out, 16, n)) { closeReader(); return null; }
    rects.push([out.left + origin.x, out.top + origin.y, out.right + origin.x, out.bottom + origin.y]);
  }
  return { vis: true, rects };
}

// ---- xếp icon: đọc / đặt vị trí từng icon trên desktop (toạ độ pixel trong ListView, gốc là góc trên trái ListView)
function ensureReader() {
  if (!reader.list || !reader.mem || !W.IsWindow(reader.list)) return openReader();
  return true;
}
function getIconPositions() {
  if (!ensureReader()) return null;
  const count = Number(W.SendMessageW(reader.list, 0x1004, 0, 0));            // LVM_GETITEMCOUNT
  const pos = [], n = [0];
  for (let i = 0; i < count; i++) {
    const z = { left: 0, top: 0, right: 0, bottom: 0 };
    if (!W.WriteProcessMemory(reader.proc, reader.mem, z, 16, n)) { closeReader(); return null; }
    W.SendMessageW(reader.list, 0x1010, i, reader.mem);                       // LVM_GETITEMPOSITION (POINT nằm trong tiến trình explorer)
    const out = {};
    if (!W.ReadProcessMemory(reader.proc, reader.mem, out, 16, n)) { closeReader(); return null; }
    pos.push({ x: out.left, y: out.top });                                    // 8 byte đầu là x, y
  }
  const sp = Number(W.SendMessageW(reader.list, 0x1033, 0, 0));               // LVM_GETITEMSPACING (icon lớn): LOWORD = ngang, HIWORD = dọc
  const origin = { x: 0, y: 0 };
  W.ClientToScreen(reader.list, origin);
  const style = W.GetWindowLongW(reader.list, GWL_STYLE);
  return { pos, cell: { w: sp & 0xffff, h: (sp >>> 16) & 0xffff }, origin, autoArrange: !!(style & 0x0100) };   // LVS_AUTOARRANGE
}
function setIconPositions(pos) {
  if (!ensureReader()) return false;
  const SNAP = 0x00080000;                                                    // LVS_EX_SNAPTOGRID: tạm tắt để icon đứng đúng chỗ
  const ex = Number(W.SendMessageW(reader.list, 0x1037, 0, 0));
  W.SendMessageW(reader.list, 0x1036, SNAP, 0);
  for (let i = 0; i < pos.length; i++) {
    const x = Math.max(0, Math.round(pos[i].x)) & 0xffff, y = Math.max(0, Math.round(pos[i].y)) & 0x7fff;
    W.SendMessageW(reader.list, 0x100F, i, (y << 16) | x);                    // LVM_SETITEMPOSITION
  }
  W.SendMessageW(reader.list, 0x1036, SNAP, ex & SNAP);
  return true;
}

// Cửa sổ phía trước đang phủ kín (hoặc phóng to trên) màn hình nào: trả về hình chữ nhật của nó, hoặc null
const SKIP = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd']);
function foreground(ownHwnds) {
  const fg = W.GetForegroundWindow();
  if (!fg || ownHwnds.includes(fg) || !W.IsWindowVisible(fg)) return null;
  const cloaked = [0];
  if (W.DwmGetWindowAttribute(fg, 14, cloaked, 4) === 0 && cloaked[0]) return null;
  const buf = Buffer.alloc(128);
  const len = W.GetClassNameW(fg, buf, 64);
  if (SKIP.has(buf.toString('utf16le', 0, len * 2))) return null;
  const r = {};
  W.GetWindowRect(fg, r);
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, zoomed: W.IsZoomed(fg) };
}

function init(logger) { log = logger || log; loadApi(); }

module.exports = { init, attach, place, keepOrder, readIcons, getIconPositions, setIconPositions, foreground, hwndOf, DECL };

// Giả lập window.chrome.webview của WebView2 để các trang Deskland chạy nguyên bản trên Electron.
// Trang chỉ là file cục bộ của app (không tải web ngoài), nên chạy không cách ly ngữ cảnh.
const { ipcRenderer } = require('electron');

const listeners = new Set();
ipcRenderer.on('host-msg', (_e, data) => {
  for (const fn of listeners) {
    try { fn({ data }); } catch (err) { console.error(err); }
  }
});

window.chrome = window.chrome || {};
window.chrome.webview = {
  postMessage(m) { ipcRenderer.send('page-msg', typeof m === 'string' ? m : JSON.stringify(m)); },
  addEventListener(type, fn) { if (type === 'message') listeners.add(fn); },
  removeEventListener(type, fn) { if (type === 'message') listeners.delete(fn); },
};

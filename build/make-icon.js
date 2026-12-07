// Vẽ biểu tượng riêng cho Shorepaper (không dùng icon Deskland): electron build/make-icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
<defs>
<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5fc4d8"/><stop offset="1" stop-color="#1f7fa8"/></linearGradient>
<linearGradient id="sand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7e3b0"/><stop offset="1" stop-color="#e8c47e"/></linearGradient>
<clipPath id="c"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath>
</defs>
<g clip-path="url(#c)">
<rect x="100" y="100" width="824" height="824" fill="url(#sea)"/>
<path d="M100 560 C 260 470, 380 640, 560 560 S 820 470, 924 540 L 924 924 L 100 924 Z" fill="#bfeaf0" opacity=".55"/>
<path d="M100 610 C 270 520, 400 690, 580 610 S 830 520, 924 590 L 924 924 L 100 924 Z" fill="url(#sand)"/>
<circle cx="700" cy="310" r="92" fill="#fff3c4"/>
<path d="M300 620 C 310 520, 330 440, 380 370" stroke="#6b4a2b" stroke-width="22" fill="none" stroke-linecap="round"/>
<path d="M380 370 C 320 330, 250 340, 210 390 M380 370 C 420 310, 490 300, 540 330 M380 370 C 360 300, 300 270, 250 280 M380 370 C 440 360, 500 400, 520 450" stroke="#2f8a4a" stroke-width="34" fill="none" stroke-linecap="round"/>
</g>
</svg>`;

const TRAY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="36" height="36">
<path d="M3 24 C 9 19, 14 28, 20 23 S 30 19, 33 22" stroke="#000" stroke-width="3" fill="none" stroke-linecap="round"/>
<path d="M3 31 C 9 26, 14 35, 20 30 S 30 26, 33 29" stroke="#000" stroke-width="3" fill="none" stroke-linecap="round"/>
<circle cx="25" cy="10" r="5.5" fill="#000"/>
</svg>`;

let win = null;
async function render(svg, size, file, out = size) {
  win ||= new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true,
    useContentSize: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent">${svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`)}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
  fs.writeFileSync(file, img.resize({ width: out, height: out, quality: 'best' }).toPNG());
}

process.on('unhandledRejection', (e) => { console.error('ERR', e); app.exit(1); });
app.whenReady().then(async () => {
  await render(ICON, 1024, path.join(__dirname, 'icon.png'));
  await render(TRAY, 288, path.join(__dirname, '..', 'src', 'trayTemplate.png'), 18);
  await render(TRAY, 288, path.join(__dirname, '..', 'src', 'trayTemplate@2x.png'), 36);
  app.quit();
});

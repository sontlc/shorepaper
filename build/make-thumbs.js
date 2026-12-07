// Vẽ ảnh nhỏ cho các chủ đề tự thiết kế: electron build/make-thumbs.js
const { app, BrowserWindow, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const WEB = path.join(__dirname, '..', 'web');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
process.on('unhandledRejection', (e) => { console.error('ERR', e); app.exit(1); });
app.whenReady().then(async () => {
  protocol.handle('app', (req) => net.fetch(pathToFileURL(path.join(WEB, decodeURIComponent(new URL(req.url).pathname))).toString()));
  const win = new BrowserWindow({ width: 1280, height: 680, show: false, useContentSize: true, webPreferences: { offscreen: true } });
  for (const id of ['snowfield', 'dunes', 'starlight', 'neoncity', 'circuit', 'zen', 'magma', 'pixel', 'terraces', 'topo', 'deepsea', 'spring', 'summer', 'autumn', 'winter', 'seaside']) {
    await win.loadURL(`app://local/${id}.html?thumb=1`);
    await new Promise((r) => setTimeout(r, 2500));
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(WEB, 'thumbs', id + '.jpg'), img.resize({ width: 640, quality: 'best' }).toJPEG(86));
    console.log('thumb', id, img.getSize());
  }
  app.quit();
});

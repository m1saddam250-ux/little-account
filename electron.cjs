const { app, BrowserWindow, shell, ipcMain } = require('electron');
const { createLanServer } = require('./lan-server.cjs');
let lanServer = null;
ipcMain.handle('lan:qr', async (_event, value) => require('qrcode').toDataURL(value, { width: 280, margin: 2 }));
ipcMain.handle('lan:start', async () => { if (!lanServer) lanServer = createLanServer(require('path').join(app.getPath('userData'), 'lan-events.json')); return lanServer.start(); });
ipcMain.handle('lan:stop', async () => { if (lanServer) { await lanServer.stop(); lanServer = null; } return true; });
const path = require('path');
function createWindow() {
  const win = new BrowserWindow({
    width: 1180, height: 820, minWidth: 760, minHeight: 620,
    backgroundColor: '#f1f5f9',
    webPreferences: { preload: require('path').join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, 'www', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://wa.me/')) shell.openExternal(url);
    return { action: 'deny' };
  });
}
app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

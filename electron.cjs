const { app, BrowserWindow, shell, ipcMain, dialog } = require('electron');
const fs = require('fs');
const { createLanServer } = require('./lan-server.cjs');
let lanServer = null;

ipcMain.handle('report:save-pdf', async (event, payload) => {
  const html = String(payload?.html || '');
  if (!html || html.length > 15 * 1024 * 1024) throw new Error('محتوى التقرير غير صالح أو كبير جداً');
  const owner = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showSaveDialog(owner, {
    title: 'حفظ التقرير بصيغة PDF',
    defaultPath: String(payload?.filename || 'تقرير_المحاسب_الصغير.pdf'),
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  const printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  try {
    await printWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdf = await printWindow.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.35, bottom: 0.35, left: 0.35, right: 0.35 } });
    fs.writeFileSync(result.filePath, pdf);
    return { canceled: false, filePath: result.filePath };
  } finally { if (!printWindow.isDestroyed()) printWindow.close(); }
});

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

const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktopBridge',{
  startLanServer:()=>ipcRenderer.invoke('lan:start'),
  stopLanServer:()=>ipcRenderer.invoke('lan:stop'),
  makeQr:(value)=>ipcRenderer.invoke('lan:qr',value)
});

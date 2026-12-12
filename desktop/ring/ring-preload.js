// The ringing window's only bridge: what to show, and which button was pressed (one of four words).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sharikRing', {
  info: () => ipcRenderer.invoke('ring:info'),
  act: a => ipcRenderer.send('ring:act', ['accept', 'acceptVideo', 'decline', 'silence'].includes(a) ? a : 'silence'),
});

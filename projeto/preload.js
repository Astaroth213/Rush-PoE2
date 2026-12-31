const { contextBridge, ipcRenderer } = require('electron');

// Baixar o código do PoB pelos links (pobb.in, pastebin, poe.ninja)
contextBridge.exposeInMainWorld('pobNet', { get: (url) => ipcRenderer.invoke('pob-get', url) });

// Log do jogo, overlay e atalhos
contextBridge.exposeInMainWorld('poeApp', {
  onLog: (cb) => ipcRenderer.on('log', (_e, d) => cb(d)),
  onCmd: (cb) => ipcRenderer.on('cmd', (_e, c) => cb(c)),
  status: () => ipcRenderer.invoke('log-status'),
  pickLog: () => ipcRenderer.invoke('pick-log'),
  toggleOverlay: () => ipcRenderer.invoke('toggle-overlay'),
  cmd: (c) => ipcRenderer.invoke('cmd', c),
  installPage: () => ipcRenderer.invoke('install-page'),
  resetPage: () => ipcRenderer.invoke('reset-page'),
  pageCustom: () => ipcRenderer.sendSync('page-custom'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  onPageUpdated: (cb) => ipcRenderer.on('page-updated', (_e, d) => cb(d)),
  overlayOpts: (o) => ipcRenderer.invoke('overlay-opts', o),
  overlayGet: () => ipcRenderer.invoke('overlay-get'),
  onOvCt: (cb) => ipcRenderer.on('ov-ct', (_e, v) => cb(v)),
  appVersion: () => ipcRenderer.sendSync('app-version'),
  installUpdate: (silencioso) => ipcRenderer.invoke('install-update', !!silencioso),
  tokenStatus: () => ipcRenderer.invoke('token-status'),
  tokenSet: (t) => ipcRenderer.invoke('token-set', t),
  tokenClear: () => ipcRenderer.invoke('token-clear'),
  reportSend: (r) => ipcRenderer.invoke('report-send', r),
  saveFilter: (nome, texto) => ipcRenderer.invoke('save-filter', nome, texto),
  saveBuild: (nome, texto) => ipcRenderer.invoke('save-build', nome, texto),
  onInstProg: (cb) => { ipcRenderer.removeAllListeners('inst-prog'); ipcRenderer.on('inst-prog', (_e, d) => cb(d)); }
});

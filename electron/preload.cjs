const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('luxrentDesktop', {
  isElectron: true,

  exportPDF: (report) =>
    ipcRenderer.invoke('reports:export-pdf', report),

  exportExcel: (report) =>
    ipcRenderer.invoke('reports:export-excel', report),
});
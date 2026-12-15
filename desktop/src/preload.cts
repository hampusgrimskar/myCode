import electron = require("electron")

const { contextBridge, ipcRenderer } = electron

// Only present in the desktop app; the web UI checks for it (see directory-picker.tsx).
contextBridge.exposeInMainWorld("myCodeDesktop", {
  /** Opens the system's folder dialog; resolves to the chosen path, or null if cancelled. */
  pickDirectory: (defaultPath: string | null): Promise<string | null> =>
    ipcRenderer.invoke("pick-directory", defaultPath),
})

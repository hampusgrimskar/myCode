import electron = require("electron")

const { contextBridge, ipcRenderer } = electron

// Only present in the desktop app; the web UI checks for it (see directory-picker.tsx).
contextBridge.exposeInMainWorld("myCodeDesktop", {
  /** Opens the system's folder dialog; resolves to the chosen path, or null if cancelled. */
  pickDirectory: (defaultPath: string | null): Promise<string | null> =>
    ipcRenderer.invoke("pick-directory", defaultPath),
  /** Opens a file with its default app; resolves to "" or the system's error message. */
  openPath: (file: string): Promise<string> => ipcRenderer.invoke("open-path", file),
  /** Shows a file in Finder (or the system's file manager). */
  showItemInFolder: (file: string): Promise<void> => ipcRenderer.invoke("show-item-in-folder", file),
})

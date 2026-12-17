import { existsSync } from "node:fs"
import path from "node:path"
import { loadOrCreateToken, copyOldDataDir, startServer } from "./index.js"

// Serve the built web UI if it exists (browser mode: `npm start` from the repo root).
const webDist = path.resolve(import.meta.dirname, "../../web/dist")
const staticDir = existsSync(webDist) ? webDist : undefined

const port = Number(process.env.PORT ?? 3001)
if (copyOldDataDir()) console.log("Copied ~/.my-code to ~/.tango")
const token = await loadOrCreateToken()
const server = await startServer({ port, staticDir, token })

console.log(`Server listening on ${server.url}`)
if (!staticDir) {
  console.log("web/dist not found: serving /api and /ws only")
}

// The UI reads the token from the URL fragment once and keeps it (see web/src/lib/api.ts).
// TANGO_UI_URL is set in dev, where the UI is served by Vite instead of this server.
const uiUrl = process.env.TANGO_UI_URL ?? (staticDir ? server.url : undefined)
if (uiUrl) {
  console.log(`Open ${uiUrl}/#token=${token}`)
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void server.close().then(() => process.exit(0))
  })
}

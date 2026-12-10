import { existsSync } from "node:fs"
import path from "node:path"
import { startServer } from "./index.js"

// Serve the built web UI if it exists (browser mode: `npm start` from the repo root).
const webDist = path.resolve(import.meta.dirname, "../../web/dist")
const staticDir = existsSync(webDist) ? webDist : undefined

const port = Number(process.env.PORT ?? 3001)
const server = await startServer({ port, staticDir })

console.log(`Server listening on ${server.url}`)
if (!staticDir) {
  console.log("web/dist not found: serving /api and /ws only")
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void server.close().then(() => process.exit(0))
  })
}

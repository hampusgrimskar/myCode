// Builds the installable desktop app for the system it runs on: `npm run package`.
// Linux: AppImage and .deb; macOS: .dmg. Output in out/release/.
//
// The app is first assembled in out/app as a plain project of its own (built UI, server, its
// runtime dependencies), so electron-builder does not have to make sense of the npm workspaces.
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"

const BUILDER = "electron-builder@26.18.0"
const root = path.resolve(import.meta.dirname, "..")
const staged = path.join(root, "out/app")
const read = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"))
const rootManifest = read("package.json")
const server = read("server/package.json")
const desktop = read("desktop/package.json")
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: "inherit" })

rmSync(staged, { recursive: true, force: true })
mkdirSync(path.join(staged, "desktop/dist"), { recursive: true })
for (const dir of ["desktop/assets", "web/dist", "server/dist", "server/prompts"]) {
  cpSync(path.join(root, dir), path.join(staged, dir), { recursive: true })
}
mkdirSync(path.join(staged, "build"))
// Linux (and Windows) show the icon as it is: the logo on its rounded plate. macOS adds its own plate
// to an app icon, so its bundle gets the logo alone (a plated one would end up plate in plate).
cpSync(path.join(root, "desktop/assets/icon.png"), path.join(staged, "build/icon.png"))
cpSync(path.join(root, "desktop/assets/icon-black.png"), path.join(staged, "build/icon-mac.png"))
const main = readFileSync(path.join(root, "desktop/dist/main.js"), "utf8")
writeFileSync(
  path.join(staged, "desktop/dist/main.js"),
  main.replace('"@my-code/server"', '"../../server/dist/index.js"')
)
cpSync(path.join(root, "desktop/dist/preload.cjs"), path.join(staged, "desktop/dist/preload.cjs"))

const manifest = {
  name: "my-code",
  productName: "MyCode",
  version: desktop.version,
  description: "A UI for coding agents",
  homepage: "https://github.com/hampusgrimskar/myCode",
  author: { name: "MyCode", email: "noreply@example.com" },
  type: "module",
  main: "desktop/dist/main.js",
  // Lets Linux desktops tie the window to the launcher entry.
  desktopName: "my-code.desktop",
  dependencies: server.dependencies,
  // npm blocks dependencies' install scripts unless approved. node-pty needs its own on Linux,
  // where it has no prebuilt binary and must be compiled, so pass on the root's approvals.
  allowScripts: rootManifest.allowScripts,
  build: {
    appId: "dev.mycode.app",
    electronVersion: desktop.devDependencies.electron,
    // The agents' programs are started as processes of their own, which cannot run from an archive.
    asar: false,
    // node-pty is built for Node's stable ABI, which Electron shares.
    npmRebuild: false,
    directories: { output: "../release", buildResources: "build" },
    files: ["desktop/**", "server/**", "web/**", "package.json"],
    linux: { target: ["AppImage", "deb"], category: "Development", syncDesktopName: true },
    // Signed ad hoc (no Apple developer account): macOS asks before the first start.
    mac: { target: ["dmg"], icon: "build/icon-mac.png", category: "public.app-category.developer-tools", identity: "-", hardenedRuntime: false },
  },
}
writeFileSync(path.join(staged, "package.json"), JSON.stringify(manifest, null, 2) + "\n")

run("npm", ["install", "--omit=dev", "--workspaces=false", "--no-audit", "--no-fund"], staged)
run("npx", ["--yes", BUILDER, "--publish", "never"], staged)

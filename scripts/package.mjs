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
// The app icons of the Aurora kit (brand/kit-aurora/icons/app): the symbol on its rounded plate,
// with the margin macOS expects. electron-builder picks build/icon.png (Linux), icon.icns (macOS)
// and icon.ico (Windows) by their names. Linux gets a folder of sizes up to 512 px instead: from a
// single 1024 px PNG it installs only hicolor/1024x1024, a size the hicolor theme does not list, so
// GNOME cannot find the icon and shows a gear.
for (const file of ["icon.png", "icon.icns", "icon.ico"]) {
  cpSync(path.join(root, "desktop/assets", file), path.join(staged, "build", file))
}
cpSync(path.join(root, "desktop/assets/linux"), path.join(staged, "build/icons"), { recursive: true })
const main = readFileSync(path.join(root, "desktop/dist/main.js"), "utf8")
writeFileSync(
  path.join(staged, "desktop/dist/main.js"),
  main.replace('"@tango/server"', '"../../server/dist/index.js"')
)
cpSync(path.join(root, "desktop/dist/preload.cjs"), path.join(staged, "desktop/dist/preload.cjs"))

const manifest = {
  name: "tango",
  productName: "Tango",
  version: desktop.version,
  description: "A UI for coding agents",
  homepage: "https://github.com/hampusgrimskar/myCode",
  author: { name: "Tango", email: "noreply@example.com" },
  type: "module",
  main: "desktop/dist/main.js",
  // Lets Linux desktops tie the window to the launcher entry.
  desktopName: "tango.desktop",
  dependencies: server.dependencies,
  // npm blocks dependencies' install scripts unless approved. node-pty needs its own on Linux,
  // where it has no prebuilt binary and must be compiled, so pass on the root's approvals.
  allowScripts: rootManifest.allowScripts,
  build: {
    appId: "dev.tango.app",
    electronVersion: desktop.devDependencies.electron,
    // The agents' programs are started as processes of their own, which cannot run from an archive.
    asar: false,
    // node-pty is built for Node's stable ABI, which Electron shares.
    npmRebuild: false,
    directories: { output: "../release", buildResources: "build" },
    files: ["desktop/**", "server/**", "web/**", "package.json"],
    linux: { target: ["AppImage", "deb"], category: "Development", syncDesktopName: true, icon: "build/icons" },
    // Signed ad hoc (no Apple developer account): macOS asks before the first start.
    mac: { target: ["dmg"], category: "public.app-category.developer-tools", identity: "-", hardenedRuntime: false },
  },
}
writeFileSync(path.join(staged, "package.json"), JSON.stringify(manifest, null, 2) + "\n")

run("npm", ["install", "--omit=dev", "--workspaces=false", "--no-audit", "--no-fund"], staged)
run("npx", ["--yes", BUILDER, "--publish", "never"], staged)

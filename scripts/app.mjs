#!/usr/bin/env node
// Background controller for the running app, so agents can start it, wait until it is
// ready, and stop it again without keeping a terminal attached.
//
//   node scripts/app.mjs start [web|desktop]   start in the background and wait until ready
//   node scripts/app.mjs stop                  stop whatever is running
//   node scripts/app.mjs status                show what is running
//
// Only one mode runs at a time: both use Vite on :5173 and the backend on :3001.
import { spawn } from "node:child_process"
import { mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const stateDir = path.join(root, ".agent")
const stateFile = path.join(stateDir, "app.json")
// Created by the server on first start (same path as DEFAULT_TOKEN_FILE in server/src/token.ts).
const tokenFile = path.join(os.homedir(), ".my-code", "token")

const WEB_URL = "http://localhost:5173"
const API_URL = "http://127.0.0.1:3001/api/health"
const CDP_PORT = 9222
const CDP_URL = `http://127.0.0.1:${CDP_PORT}`

const MODES = {
  web: {
    script: "dev",
    env: {},
    checks: [WEB_URL, API_URL],
    info: { url: WEB_URL },
  },
  desktop: {
    script: "dev:desktop",
    // Read by desktop/src/main.ts: exposes the Chrome DevTools Protocol on 127.0.0.1.
    env: { MY_CODE_REMOTE_DEBUGGING_PORT: String(CDP_PORT) },
    checks: [WEB_URL, API_URL, `${CDP_URL}/json/version`],
    info: { url: WEB_URL, cdp: CDP_URL },
  },
}

function readState() {
  try {
    return JSON.parse(readFileSync(stateFile, "utf8"))
  } catch {
    return undefined
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function isUp(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1000) })
    return res.ok
  } catch {
    return false
  }
}

function tail(file, lines = 30) {
  try {
    return readFileSync(file, "utf8").split("\n").slice(-lines).join("\n")
  } catch {
    return ""
  }
}

/** Adds the access token to the UI url, so the printed url can be opened directly. */
function withToken(state) {
  try {
    const token = readFileSync(tokenFile, "utf8").trim()
    return { ...state, url: `${state.url}/#token=${token}` }
  } catch {
    return state
  }
}

async function start(mode) {
  const config = MODES[mode]
  if (!config) throw new Error(`Unknown mode "${mode}". Use: web | desktop`)

  const current = readState()
  if (current && isAlive(current.pid)) {
    if (current.mode === mode) {
      console.log(JSON.stringify({ status: "already-running", ...withToken(current) }))
      return
    }
    throw new Error(`"${current.mode}" is running. Run "stop" first.`)
  }

  for (const url of config.checks) {
    if (await isUp(url)) {
      throw new Error(`${url} is already in use by another process. Stop it first.`)
    }
  }

  mkdirSync(path.join(stateDir, "logs"), { recursive: true })
  const log = path.join(stateDir, "logs", `${mode}.log`)
  const out = openSync(log, "w")

  // detached: own process group, so "stop" can kill npm and all its children together.
  const child = spawn("npm", ["run", config.script], {
    cwd: root,
    detached: true,
    stdio: ["ignore", out, out],
    env: { ...process.env, ...config.env, FORCE_COLOR: "0" },
  })
  child.unref()

  const state = { mode, pid: child.pid, log: path.relative(root, log), ...config.info }
  writeFileSync(stateFile, JSON.stringify(state, null, 2))

  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (!isAlive(child.pid)) {
      rmSync(stateFile, { force: true })
      throw new Error(`App exited during startup. Last log lines:\n${tail(log)}`)
    }
    const results = await Promise.all(config.checks.map(isUp))
    if (results.every(Boolean)) {
      console.log(JSON.stringify({ status: "ready", ...withToken(state) }))
      return
    }
    await new Promise((r) => setTimeout(r, 500))
  }

  await stop()
  throw new Error(`App not ready after 60s. Last log lines:\n${tail(log)}`)
}

async function stop() {
  const current = readState()
  if (!current) {
    console.log(JSON.stringify({ status: "not-running" }))
    return
  }
  if (isAlive(current.pid)) {
    try {
      process.kill(-current.pid, "SIGTERM") // whole process group
    } catch {
      process.kill(current.pid, "SIGTERM")
    }
    const deadline = Date.now() + 10_000
    while (isAlive(current.pid) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 200))
    }
    if (isAlive(current.pid)) process.kill(-current.pid, "SIGKILL")
  }
  rmSync(stateFile, { force: true })
  console.log(JSON.stringify({ status: "stopped", mode: current.mode }))
}

async function status() {
  const current = readState()
  if (!current || !isAlive(current.pid)) {
    console.log(JSON.stringify({ status: "not-running" }))
    return
  }
  const ready = (await Promise.all(MODES[current.mode].checks.map(isUp))).every(Boolean)
  console.log(JSON.stringify({ status: ready ? "ready" : "starting", ...withToken(current) }))
}

const [command, mode = "web"] = process.argv.slice(2)
const commands = { start: () => start(mode), stop, status }

if (!commands[command]) {
  console.error("Usage: node scripts/app.mjs <start [web|desktop] | stop | status>")
  process.exit(2)
}

commands[command]().catch((error) => {
  console.error(error.message)
  process.exit(1)
})

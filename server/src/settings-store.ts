import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import { DATA_DIR } from "./data-dir.js"

import { parseAutoApprove, type AutoApprove } from "./auto-approve.js"

/** Where the app settings are kept. */
export const DEFAULT_SETTINGS_FILE = path.join(DATA_DIR, "settings.json")

/**
 * The app's own settings, for all conversations and agents (the settings dialog). The UI keeps
 * them; the server only stores them, so the browser and the app share them, whatever their port.
 * A setting that is not stored yet is missing.
 */
export interface AppSettings {
  theme?: "system" | "light" | "dark" | "rounded-dark" | "rounded-light" | "darcula" | "rounded-darcula"
  notifications?: "on" | "off"
  autoApprove?: AutoApprove
  /** Starred models by connector id. */
  favouriteModels?: Record<string, string[]>
  /** Starred agent configs by connector id. */
  favouriteAgents?: Record<string, string[]>
  interactiveReplies?: boolean
  /** The agent chosen last, for the next conversation. */
  lastConnector?: string
  /** Keys the user set for actions: an action's id and its key, "" for none (web/src/lib/keybinds.ts). */
  keybinds?: Record<string, string>
  /** The font size of code (diffs and code blocks), in px. */
  codeSize?: number
  /** Where new empty projects get their folder: absolute, or "~/..."; ~/TangoProjects if unset. */
  projectsFolder?: string
}

const THEMES = new Set(["system", "light", "dark", "rounded-dark", "rounded-light", "darcula", "rounded-darcula"])
const CODE_SIZES = new Set([8, 9, 10, 11, 12, 13, 14])

/** The known settings of `value` that have the right shape; the rest is dropped. */
export function readSettings(value: unknown): AppSettings {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>
  const settings: AppSettings = {}
  if (typeof v.theme === "string" && THEMES.has(v.theme)) settings.theme = v.theme as AppSettings["theme"]
  if (v.notifications === "on" || v.notifications === "off") settings.notifications = v.notifications
  const rules = v.autoApprove === undefined ? null : parseAutoApprove(v.autoApprove)
  if (rules) settings.autoApprove = rules
  for (const key of ["favouriteModels", "favouriteAgents"] as const) {
    const value = v[key]
    if (!value || typeof value !== "object" || Array.isArray(value)) continue
    const favourites: Record<string, string[]> = {}
    for (const [id, ids] of Object.entries(value)) {
      const kept = Array.isArray(ids) ? ids.filter((m): m is string => typeof m === "string") : []
      if (kept.length > 0) favourites[id] = kept
    }
    settings[key] = favourites
  }
  if (typeof v.interactiveReplies === "boolean") settings.interactiveReplies = v.interactiveReplies
  if (typeof v.lastConnector === "string" && v.lastConnector) settings.lastConnector = v.lastConnector
  if (typeof v.codeSize === "number" && CODE_SIZES.has(v.codeSize)) settings.codeSize = v.codeSize
  if (
    typeof v.projectsFolder === "string" &&
    v.projectsFolder.length <= 1024 &&
    (v.projectsFolder.startsWith("/") || v.projectsFolder === "~" || v.projectsFolder.startsWith("~/"))
  ) {
    settings.projectsFolder = v.projectsFolder
  }
  const keybinds = v.keybinds
  if (keybinds && typeof keybinds === "object" && !Array.isArray(keybinds)) {
    settings.keybinds = Object.fromEntries(
      Object.entries(keybinds).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length <= 64)
    )
  }
  return settings
}

/**
 * The app settings in one JSON file. The file is read again for every change, so two servers
 * (the installed app and a dev server) do not undo each other's changes. Writes are atomic and in
 * order; the file is readable only by the user.
 */
export class SettingsStore {
  private writing: Promise<unknown> = Promise.resolve()
  private readonly listeners = new Set<(settings: AppSettings) => void>()

  constructor(private readonly file: string = DEFAULT_SETTINGS_FILE) {}

  /** The stored settings; none when the file is missing or unreadable. */
  async get(): Promise<AppSettings> {
    try {
      return readSettings(JSON.parse(await readFile(this.file, "utf8")))
    } catch {
      return {}
    }
  }

  /** Stores the settings in `changes` (the others stay); returns all of them. */
  async update(changes: AppSettings): Promise<AppSettings> {
    const write = async () => {
      const settings = { ...(await this.get()), ...readSettings(changes) }
      await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 })
      const temp = `${this.file}.${process.pid}.tmp`
      await writeFile(temp, JSON.stringify(settings, null, 2) + "\n", { mode: 0o600 })
      await rename(temp, this.file)
      return settings
    }
    const done = this.writing.then(write, write)
    this.writing = done.catch(() => {})
    const settings = await done
    for (const listener of this.listeners) listener(settings)
    return settings
  }

  /** Calls `listener` after every change; returns a function that stops it. */
  subscribe(listener: (settings: AppSettings) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

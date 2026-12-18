import { useSyncExternalStore } from "react"

import { readAutoApprove, type AutoApproveRules } from "@/lib/auto-approve"

/**
 * The app's own settings (the settings dialog), kept by the server in ~/.tango/settings.json
 * (server/src/settings-store.ts), so the browser and the app share them whatever their port, and
 * a restart keeps them. `localStorage` holds a copy under the keys these settings had before the
 * file, so the page shows them at once, before the server has answered. A setting changed while
 * the server cannot be reached is sent when it can.
 */
/** Keys the user set for actions (lib/keybinds.ts): an action's id and its key, "" for none. */
export type StoredKeybinds = Record<string, string>

export interface AppSettings {
  theme?: "system" | "light" | "dark" | "rounded-dark" | "rounded-light" | "darcula" | "rounded-darcula"
  notifications?: "on" | "off"
  autoApprove?: AutoApproveRules
  /** Starred models by connector id. */
  favouriteModels?: Record<string, string[]>
  /** Starred agent configs by connector id. */
  favouriteAgents?: Record<string, string[]>
  interactiveReplies?: boolean
  /** The agent chosen last, for the next conversation. */
  lastConnector?: string
  keybinds?: StoredKeybinds
  /** The font size of code (diffs and code blocks), in px. */
  codeSize?: number
  /** Where new empty projects get their folder (absolute or "~/..."); DEFAULT_PROJECTS_FOLDER if unset. */
  projectsFolder?: string
}

/** Where new empty projects get their folder without the setting (server: DEFAULT_PROJECTS_DIR). */
export const DEFAULT_PROJECTS_FOLDER = "~/TangoProjects"

type Key = keyof AppSettings

/** How each setting is kept in `localStorage`: its key there and its text form. */
const CACHE: { [K in Key]-?: { storageKey: string; read: (text: string) => AppSettings[K]; write: (value: NonNullable<AppSettings[K]>) => string } } = {
  theme: {
    storageKey: "theme",
    read: (text) =>
      text === "system" ||
      text === "light" ||
      text === "dark" ||
      text === "rounded-dark" ||
      text === "rounded-light" ||
      text === "darcula" ||
      text === "rounded-darcula"
        ? text
        : undefined,
    write: (value) => value,
  },
  notifications: {
    storageKey: "tango:notifications",
    read: (text) => (text === "on" || text === "off" ? text : undefined),
    write: (value) => value,
  },
  autoApprove: {
    storageKey: "tango.auto-approve",
    read: (text) => readAutoApprove(parseJson(text)),
    write: (value) => JSON.stringify(value),
  },
  favouriteModels: {
    storageKey: "tango.favourite-models",
    read: (text) => readFavourites(parseJson(text)),
    write: (value) => JSON.stringify(value),
  },
  favouriteAgents: {
    storageKey: "tango.favourite-agents",
    read: (text) => readFavourites(parseJson(text)),
    write: (value) => JSON.stringify(value),
  },
  interactiveReplies: {
    storageKey: "tango.choices",
    read: (text) => (text === "on" ? true : text === "off" ? false : undefined),
    write: (value) => (value ? "on" : "off"),
  },
  lastConnector: {
    storageKey: "tango.connector",
    read: (text) => text || undefined,
    write: (value) => value,
  },
  keybinds: {
    storageKey: "tango.keybinds",
    read: (text) => readStrings(parseJson(text)),
    write: (value) => JSON.stringify(value),
  },
  projectsFolder: {
    storageKey: "tango.projects-folder",
    read: (text) => (text.startsWith("/") || text === "~" || text.startsWith("~/") ? text : undefined),
    write: (value) => value,
  },
  codeSize: {
    storageKey: "tango.code-size",
    read: (text) => (CODE_SIZES.includes(Number(text)) ? Number(text) : undefined),
    write: (value) => String(value),
  },
}

/** The font sizes code can have, in px; 12 is the default. */
export const CODE_SIZES = [8, 9, 10, 11, 12, 13, 14]

const KEYS = Object.keys(CACHE) as Key[]

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function readFavourites(value: unknown): Record<string, string[]> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const result: Record<string, string[]> = {}
  for (const [id, models] of Object.entries(value)) {
    const ids = Array.isArray(models) ? models.filter((m): m is string => typeof m === "string") : []
    if (ids.length > 0) result[id] = ids
  }
  return result
}

function readStrings(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
}

/** One setting from text in its cache form, or from the server's JSON value. */
function readValue<K extends Key>(key: K, value: unknown): AppSettings[K] {
  if (value === undefined || value === null) return undefined
  if (key === "autoApprove") return readAutoApprove(value) as AppSettings[K]
  if (key === "favouriteModels" || key === "favouriteAgents") return readFavourites(value) as AppSettings[K]
  if (key === "keybinds") return readStrings(value) as AppSettings[K]
  if (key === "interactiveReplies") return (typeof value === "boolean" ? value : undefined) as AppSettings[K]
  if (key === "codeSize") return (typeof value === "number" ? CACHE.codeSize.read(String(value)) : undefined) as AppSettings[K]
  return typeof value === "string" ? (CACHE[key].read(value) as AppSettings[K]) : undefined
}

function loadCache(): AppSettings {
  const settings: AppSettings = {}
  for (const key of KEYS) {
    const text = localStorage.getItem(CACHE[key].storageKey)
    const value = text === null ? undefined : CACHE[key].read(text)
    if (value !== undefined) Object.assign(settings, { [key]: value })
  }
  return settings
}

function saveCache(key: Key, value: AppSettings[Key]) {
  const { storageKey, write } = CACHE[key]
  if (value === undefined) localStorage.removeItem(storageKey)
  else localStorage.setItem(storageKey, (write as (v: unknown) => string)(value))
}

let current: AppSettings = loadCache()
const listeners = new Set<() => void>()
/** Changed here but not sent to the server yet (no connection). */
const unsent = new Set<Key>()
/**
 * Sent and not yet echoed back, with the value sent last: an echo of an earlier change of the
 * same setting (a star toggled twice) must not undo the later one on screen.
 */
const inFlight = new Map<Key, { count: number; value: string }>()
/** Sends changes to the server; false when there is no connection. Set by useAgent. */
let sender: ((changes: AppSettings) => boolean) | null = null

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Another window of the same page changed one.
window.addEventListener("storage", (event) => {
  const key = KEYS.find((k) => CACHE[k].storageKey === event.key)
  if (!key) return
  current = { ...current, [key]: event.newValue === null ? undefined : CACHE[key].read(event.newValue) }
  notify()
})

export function getSetting<K extends Key>(key: K): AppSettings[K] {
  return current[key]
}

/** Changes a setting: at once on the page, then in the file. */
export function setSetting<K extends Key>(key: K, value: NonNullable<AppSettings[K]>) {
  current = { ...current, [key]: value }
  saveCache(key, value)
  notify()
  if (sender?.({ [key]: value })) {
    inFlight.set(key, { count: (inFlight.get(key)?.count ?? 0) + 1, value: JSON.stringify(value) })
  } else {
    unsent.add(key)
  }
}

/** A setting, kept up to date. */
export function useSetting<K extends Key>(key: K): AppSettings[K] {
  return useSyncExternalStore(subscribe, () => current[key])
}

/** Where changes go (useAgent's connection); null to stop. */
export function setSettingsSender(send: ((changes: AppSettings) => boolean) | null) {
  sender = send
}

/**
 * Takes the server's settings (`hello`: with "hello" of a new connection; else after a change).
 * A setting changed here while offline wins and is sent now, as is one sent while the connection
 * was lost. A setting the file does not have yet, but this page does (from before the file
 * existed), is sent to it.
 */
export function applyServerSettings(server: unknown, hello = false) {
  if (hello) {
    for (const key of inFlight.keys()) unsent.add(key)
    inFlight.clear()
  }
  const stored = (server && typeof server === "object" ? server : {}) as Record<string, unknown>
  const next: AppSettings = { ...current }
  const missing: AppSettings = {}
  for (const key of KEYS) {
    const value = readValue(key, stored[key])
    // Waiting for the echo of a change made here: only the echo of the latest one counts.
    const sent = inFlight.get(key)
    if (sent) {
      if (JSON.stringify(value) !== sent.value && sent.count > 1) {
        sent.count--
        continue
      }
      inFlight.delete(key)
    }
    if (unsent.has(key) || (value === undefined && current[key] !== undefined)) {
      Object.assign(missing, { [key]: current[key] })
    } else if (value !== undefined && JSON.stringify(value) !== JSON.stringify(current[key])) {
      Object.assign(next, { [key]: value })
      saveCache(key, value)
    }
  }
  current = next
  notify()
  if (Object.keys(missing).length > 0 && sender?.(missing)) {
    unsent.clear()
    for (const [key, value] of Object.entries(missing)) {
      inFlight.set(key as Key, { count: 1, value: JSON.stringify(value) })
    }
  }
}

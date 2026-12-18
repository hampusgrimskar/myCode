import { useMemo } from "react"

import { useSetting, type StoredKeybinds } from "@/lib/settings"

/** What a key can be set for. */
export type KeybindAction =
  | "search"
  | "git"
  | "files"
  | "terminal"
  | "outline"
  | "subagent"
  | "previousTab"
  | "nextTab"
  | "closeTab"
  | "theme"

export interface KeybindInfo {
  id: KeybindAction
  name: string
  description: string
}

/** In the order the settings list them. */
export const KEYBIND_ACTIONS: KeybindInfo[] = [
  { id: "search", name: "Search", description: "Sessions, messages, folders, branches and settings." },
  { id: "git", name: "Git panel", description: "Changes, History and Stash." },
  { id: "files", name: "Files panel", description: "The files the agent wrote and read, and pinned ones." },
  { id: "terminal", name: "Terminal", description: "A shell in the conversation's folder." },
  { id: "outline", name: "Outline", description: "The prompts of the conversation." },
  { id: "subagent", name: "Subagents", description: "The work of the subagents." },
  { id: "previousTab", name: "Previous tab", description: "In the pane you are in; from the first, the last." },
  { id: "nextTab", name: "Next tab", description: "In the pane you are in; from the last, the first." },
  { id: "closeTab", name: "Close tab", description: "The tab shown in the pane you are in; not the chat." },
  { id: "theme", name: "Switch light and dark", description: "Not while typing in a field." },
]

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

/**
 * A key combination as text: the modifiers in the order Ctrl, Alt, Shift, Meta, then the key's
 * `code` (the key's place on the keyboard, whatever the layout), joined by "+", e.g. "Ctrl+Shift+KeyG".
 * An empty text (as stored) means the action has no key.
 */
export type Binding = string

/** Cmd on macOS, Ctrl elsewhere. */
const MOD = isMac ? "Meta" : "Ctrl"

/**
 * The keys before the user changes them: Cmd on macOS, Ctrl elsewhere, and D for the theme. The
 * tabs: Cmd+Left/Right on macOS (line start and end are Ctrl+A/E there); elsewhere Ctrl+Left/Right
 * moves by word in text, so Ctrl+PageUp/PageDown, as in browsers.
 */
export const DEFAULT_KEYBINDS: Record<KeybindAction, Binding> = {
  search: `${MOD}+KeyK`,
  git: `${MOD}+KeyG`,
  files: `${MOD}+KeyU`,
  terminal: `${MOD}+KeyJ`,
  outline: `${MOD}+KeyB`,
  subagent: `${MOD}+KeyI`,
  previousTab: isMac ? "Meta+ArrowLeft" : "Ctrl+PageUp",
  nextTab: isMac ? "Meta+ArrowRight" : "Ctrl+PageDown",
  closeTab: `${MOD}+KeyW`,
  theme: "KeyD",
}

/** The key of every action: the user's, else the default; null for an action with no key. */
export function resolveKeybinds(stored: StoredKeybinds | undefined): Record<KeybindAction, Binding | null> {
  const result = {} as Record<KeybindAction, Binding | null>
  for (const { id } of KEYBIND_ACTIONS) {
    const own = stored?.[id]
    result[id] = own === undefined ? DEFAULT_KEYBINDS[id] : own || null
  }
  return result
}

/** The keys now in use, kept up to date. */
export function useKeybinds() {
  const stored = useSetting("keybinds")
  return useMemo(() => resolveKeybinds(stored), [stored])
}

/** Chrome on macOS reports the key left of 1 as IntlBackslash on ISO keyboards. */
const normalizeCode = (code: string) => (code === "IntlBackslash" ? "Backquote" : code)

/** The combination a key press makes, or null while only modifiers are held. */
export function bindingOf(event: KeyboardEvent): Binding | null {
  if (/^(Control|Alt|Shift|Meta|OS)(Left|Right)$/.test(event.code) || !event.code) return null
  const parts = []
  if (event.ctrlKey) parts.push("Ctrl")
  if (event.altKey) parts.push("Alt")
  if (event.shiftKey) parts.push("Shift")
  if (event.metaKey) parts.push("Meta")
  parts.push(normalizeCode(event.code))
  return parts.join("+")
}

/** The action whose key this press is, if any. Nothing while a key is being recorded. */
export function actionForEvent(event: KeyboardEvent, keys: Record<KeybindAction, Binding | null>) {
  if (recording || event.repeat) return null
  const binding = bindingOf(event)
  if (!binding) return null
  return KEYBIND_ACTIONS.find((action) => keys[action.id] === binding)?.id ?? null
}

/** True if the key needs Ctrl, Alt or Cmd, so it does not clash with typing. */
export const hasCommandModifier = (binding: Binding) => /(^|\+)(Ctrl|Alt|Meta)\+/.test(binding)

/** A plain letter, digit or function key may be a key without a modifier; other plain keys may not. */
export function isAllowed(binding: Binding) {
  return hasCommandModifier(binding) || /(^|\+)(Key[A-Z]|Digit\d|F\d{1,2})$/.test(binding)
}

// While the settings wait for a new key, the keys of the actions must not run.
let recording = false
export function setRecording(on: boolean) {
  recording = on
}

const KEY_NAMES: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Space: "Space",
  Enter: "Enter",
  Tab: "Tab",
  Escape: "Esc",
  Backspace: "Backspace",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  PageUp: "PgUp",
  PageDown: "PgDn",
}

function keyName(code: string) {
  return KEY_NAMES[code] ?? code.replace(/^Key|^Digit/, "")
}

/** How a key is written: "⌃⇧G" on macOS, "Ctrl+Shift+G" elsewhere. */
export function formatBinding(binding: Binding) {
  const parts = binding.split("+")
  const key = keyName(parts.pop() ?? "")
  if (isMac) {
    const symbols = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Meta: "⌘" } as Record<string, string>
    return parts.map((part) => symbols[part] ?? part).join("") + key
  }
  return [...parts.map((part) => (part === "Meta" ? "Win" : part)), key].join("+")
}

/** Whether a field, where typing a plain key must not run an action. */
export function isEditableTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']") !== null)
  )
}

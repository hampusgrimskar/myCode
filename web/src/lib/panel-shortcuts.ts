import type { RightPanel } from "@/components/right-bar"

/**
 * Keys that open and close the right panels, like VS Code's (⌃⇧G source control, ⌃` terminal).
 * Ctrl on every system, also on macOS, where Cmd+letter belongs to the browser and the app.
 */
const SHORTCUTS: Record<RightPanel, { code: string[]; shift: boolean; label: string }> = {
  git: { code: ["KeyG"], shift: true, label: "G" },
  // The key left of 1 (Chrome on macOS reports it as IntlBackslash on ISO keyboards, where `
  // is elsewhere), so it is the same key on every layout.
  terminal: { code: ["Backquote", "IntlBackslash"], shift: false, label: "`" },
  outline: { code: ["KeyO"], shift: true, label: "O" },
  subagent: { code: ["KeyB"], shift: true, label: "B" },
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

/** How the shortcut of a panel is written in its tooltip, e.g. "⌃⇧G" or "Ctrl+Shift+G". */
export function shortcutLabel(panel: RightPanel) {
  const { shift, label } = SHORTCUTS[panel]
  if (isMac) return `⌃${shift ? "⇧" : ""}${label}`
  return `Ctrl+${shift ? "Shift+" : ""}${label}`
}

/** The panel whose shortcut this key press is, if any. */
export function panelForKey(event: KeyboardEvent): RightPanel | null {
  if (!event.ctrlKey || event.altKey || event.metaKey || event.repeat) return null
  for (const [panel, shortcut] of Object.entries(SHORTCUTS) as [RightPanel, (typeof SHORTCUTS)[RightPanel]][]) {
    if (shortcut.shift === event.shiftKey && shortcut.code.includes(event.code)) return panel
  }
  return null
}

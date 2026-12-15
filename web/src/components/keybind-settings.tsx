import { useEffect, useState } from "react"
import { RotateCcwIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  bindingOf,
  DEFAULT_KEYBINDS,
  formatBinding,
  isAllowed,
  KEYBIND_ACTIONS,
  setRecording,
  useKeybinds,
  type KeybindAction,
} from "@/lib/keybinds"
import { getSetting, setSetting } from "@/lib/settings"
import { cn } from "@/lib/utils"

/** The Keybinds tab: each action with its key; click a key, then press the new one. */
export function KeybindSettings() {
  const keys = useKeybinds()
  const [recording, setRecordingId] = useState<KeybindAction | null>(null)
  const [error, setError] = useState<string | null>(null)

  /** Stores the key of an action; null puts the default back. */
  const save = (id: KeybindAction, binding: string | null) => {
    const next = { ...getSetting("keybinds") }
    if (binding === null || binding === DEFAULT_KEYBINDS[id]) delete next[id]
    else next[id] = binding
    setSetting("keybinds", next)
  }

  useEffect(() => {
    if (!recording) return
    setRecording(true)
    const onKeyDown = (event: KeyboardEvent) => {
      // The dialog and the actions must not see the keys being recorded.
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      const plain = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey
      if (plain && event.key === "Escape") {
        setRecordingId(null)
        setError(null)
        return
      }
      if (plain && (event.key === "Backspace" || event.key === "Delete")) {
        save(recording, "")
        setRecordingId(null)
        setError(null)
        return
      }
      const binding = bindingOf(event)
      if (!binding) return // only modifiers so far
      if (!isAllowed(binding)) {
        setError("Add Ctrl, Alt or Cmd, or use a letter, digit or function key.")
        return
      }
      const other = KEYBIND_ACTIONS.find((action) => action.id !== recording && keys[action.id] === binding)
      if (other) {
        setError(`${formatBinding(binding)} is used for "${other.name}". Press another key.`)
        return
      }
      save(recording, binding)
      setRecordingId(null)
      setError(null)
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      setRecording(false)
    }
    // `keys` is read when a key is pressed; the listener is renewed with it.
  }, [recording, keys])

  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">
        Click a key, then press the new one. Esc cancels, Backspace removes the key. The browser and the system
        keep some keys for themselves (Cmd+W, Cmd+T), which cannot be used.
      </p>
      <ul className="flex flex-col gap-3">
        {KEYBIND_ACTIONS.map((action) => {
          const binding = keys[action.id]
          const isRecording = recording === action.id
          const changed = binding !== DEFAULT_KEYBINDS[action.id]
          return (
            <li key={action.id} className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="font-medium">{action.name}</div>
                <div className="text-xs text-muted-foreground">{action.description}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Reset ${action.name} to ${formatBinding(DEFAULT_KEYBINDS[action.id])}`}
                  title={`Reset to ${formatBinding(DEFAULT_KEYBINDS[action.id])}`}
                  onClick={() => {
                    save(action.id, null)
                    setError(null)
                  }}
                  className={cn(!changed && "invisible")}
                  tabIndex={changed ? 0 : -1}
                >
                  <RotateCcwIcon />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${action.name} key: ${binding ? formatBinding(binding) : "none"}. Click to change.`}
                  aria-pressed={isRecording}
                  onClick={() => {
                    setRecordingId(isRecording ? null : action.id)
                    setError(null)
                  }}
                  onBlur={() => {
                    if (isRecording) {
                      setRecordingId(null)
                      setError(null)
                    }
                  }}
                  className="w-36 justify-center font-sans"
                >
                  {isRecording ? (
                    <span className="text-muted-foreground">Press keys…</span>
                  ) : binding ? (
                    formatBinding(binding)
                  ) : (
                    <span className="text-muted-foreground">Not set</span>
                  )}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from "react"

import type { SavedSession } from "@/lib/agent"

const CHOICE_KEY = "my-code:notifications"

/**
 * Whether to notify: the user's choice in MyCode ("on" / "off", none yet) and the browser's
 * permission. The browser is asked only when the user turns them on (it wants a click for it).
 */
export function useNotificationSetting() {
  const supported = typeof Notification !== "undefined"
  const [choice, setChoice] = useState(() => localStorage.getItem(CHOICE_KEY))
  const [permission, setPermission] = useState<NotificationPermission>(
    supported ? Notification.permission : "denied"
  )
  const choose = useCallback((value: "on" | "off") => {
    localStorage.setItem(CHOICE_KEY, value)
    setChoice(value)
  }, [])
  const enable = useCallback(async () => {
    choose("on")
    if (supported && Notification.permission === "default") {
      setPermission(await Notification.requestPermission())
    }
  }, [choose, supported])
  const disable = useCallback(() => choose("off"), [choose])
  return {
    supported,
    enabled: choice !== "off" && permission === "granted",
    /** The browser refuses them; only its settings can change that. */
    blocked: supported && permission === "denied",
    /** Not chosen yet, and the browser would still ask. */
    undecided: supported && choice === null && permission === "default",
    enable,
    disable,
  }
}

export type NotificationSetting = ReturnType<typeof useNotificationSetting>

/**
 * Tells the user, while the window is not in front, when a session's reply is done or its agent
 * waits for an answer (also a session in the background). The title carries a dot until the
 * window is in front again.
 */
export function useNotifications(
  sessions: SavedSession[],
  onOpen: (connectorId: string, sessionId: string) => void,
  enabled: boolean
) {
  const before = useRef(new Map<string, SavedSession["state"]>())
  useEffect(() => {
    const previous = before.current
    before.current = new Map(sessions.map((s) => [`${s.connectorId}/${s.id}`, s.state]))
    if (document.hasFocus()) return
    for (const session of sessions) {
      const key = `${session.connectorId}/${session.id}`
      const was = previous.get(key)
      const message =
        session.state === "waiting" && was !== "waiting"
          ? "Waiting for your answer"
          : !session.state && was === "running"
            ? "The reply is done"
            : null
      if (!message) continue
      if (!document.title.startsWith("● ")) document.title = `● ${document.title}`
      if (!enabled) continue
      const notification = new Notification(session.title || "MyCode", { body: message, tag: key })
      notification.onclick = () => {
        window.focus()
        onOpen(session.connectorId, session.id)
        notification.close()
      }
    }
  }, [sessions, onOpen, enabled])

  useEffect(() => {
    const clear = () => {
      document.title = document.title.replace(/^● /, "")
    }
    window.addEventListener("focus", clear)
    return () => window.removeEventListener("focus", clear)
  }, [])
}

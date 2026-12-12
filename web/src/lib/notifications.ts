import { useEffect, useRef } from "react"

import type { SavedSession } from "@/lib/agent"

/** Asks to show notifications, once; browsers want this to follow a user's action. */
export function allowNotifications() {
  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    void Notification.requestPermission()
  }
}

/**
 * Tells the user, while the window is not in front, when a session's reply is done or its agent
 * waits for an answer (also a session in the background). The title carries a dot until the
 * window is in front again.
 */
export function useNotifications(
  sessions: SavedSession[],
  onOpen: (connectorId: string, sessionId: string) => void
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
      if (typeof Notification === "undefined" || Notification.permission !== "granted") continue
      const notification = new Notification(session.title || "MyCode", { body: message, tag: key })
      notification.onclick = () => {
        window.focus()
        onOpen(session.connectorId, session.id)
        notification.close()
      }
    }
  }, [sessions, onOpen])

  useEffect(() => {
    const clear = () => {
      document.title = document.title.replace(/^● /, "")
    }
    window.addEventListener("focus", clear)
    return () => window.removeEventListener("focus", clear)
  }, [])
}

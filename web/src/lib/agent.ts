import { useCallback, useEffect, useRef, useState } from "react"

import { token, wsUrl } from "@/lib/api"

// Mirrors the /ws messages in server/src/agent-socket.ts.
export interface ConnectorInfo {
  id: string
  name: string
}

type ServerMessage =
  | { type: "hello"; connectors: ConnectorInfo[]; cwd: string }
  | { type: "cwd"; path: string }
  | { type: "agent_text"; text: string }
  | { type: "permission_declined"; title: string }
  | { type: "turn_end"; stopReason: string }
  | { type: "error"; message: string }

export type ChatEntry =
  | { role: "user"; text: string; connectorName: string }
  | { role: "agent"; text: string }
  | { role: "notice"; text: string }
  | { role: "error"; text: string }

export type Status = "connecting" | "connected" | "offline" | "no token"

/** One WebSocket to the backend = one conversation. */
export function useAgent() {
  const socketRef = useRef<WebSocket | null>(null)
  const [status, setStatus] = useState<Status>(token ? "connecting" : "no token")
  const [connectors, setConnectors] = useState<ConnectorInfo[]>([])
  /** The agent's working directory, as reported by the server. */
  const [cwd, setCwdState] = useState<string | null>(null)
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [running, setRunning] = useState(false)

  useEffect(() => {
    if (!token) return
    const socket = new WebSocket(wsUrl("/ws"))
    socketRef.current = socket
    socket.onopen = () => setStatus("connected")
    socket.onclose = () => {
      setStatus("offline")
      setRunning(false)
    }
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data) as ServerMessage
      switch (message.type) {
        case "hello":
          setConnectors(message.connectors)
          setCwdState(message.cwd)
          break
        case "cwd":
          setCwdState(message.path)
          setEntries((prev) =>
            prev.length === 0
              ? prev
              : [
                  ...prev,
                  {
                    role: "notice",
                    text: `Working directory changed to ${message.path}. The next prompt starts a new conversation.`,
                  },
                ]
          )
          break
        case "agent_text":
          // Chunks of one reply are appended to the same entry.
          setEntries((prev) => {
            const last = prev.at(-1)
            if (last?.role === "agent") {
              return [...prev.slice(0, -1), { ...last, text: last.text + message.text }]
            }
            return [...prev, { role: "agent", text: message.text }]
          })
          break
        case "permission_declined":
          setEntries((prev) => [
            ...prev,
            {
              role: "notice",
              text: `Declined "${message.title}": tool permissions are not supported yet.`,
            },
          ])
          break
        case "turn_end":
          setRunning(false)
          break
        case "error":
          setEntries((prev) => [...prev, { role: "error", text: message.message }])
          setRunning(false)
          break
      }
    }
    return () => socket.close()
  }, [])

  const send = useCallback(
    (connector: ConnectorInfo, text: string) => {
      const socket = socketRef.current
      if (!socket || socket.readyState !== WebSocket.OPEN || running) return false
      socket.send(JSON.stringify({ type: "prompt", connectorId: connector.id, text }))
      setEntries((prev) => [...prev, { role: "user", text, connectorName: connector.name }])
      setRunning(true)
      return true
    },
    [running]
  )

  /** Asks the server to switch directory; the reply arrives as a "cwd" (or "error") message. */
  const setCwd = useCallback((path: string) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    socket.send(JSON.stringify({ type: "set_cwd", path }))
  }, [])

  return { status, connectors, cwd, setCwd, entries, running, send }
}

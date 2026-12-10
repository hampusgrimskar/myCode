import { useCallback, useEffect, useRef, useState } from "react"

import { token, wsUrl } from "@/lib/api"

// Mirrors the /ws messages in server/src/agent-socket.ts.
export interface ConnectorInfo {
  id: string
  name: string
}

/** One value of a setting (or a connector). */
export interface Choice {
  id: string
  name: string
  description?: string
}

/** A setting of the session (one picker), labelled by the agent. */
export interface ConfigOption {
  id: string
  /** The agent's label, e.g. "Mode", "Model", "Fast mode". */
  name: string
  description?: string
  /** ACP category: "mode", "model", "thought_level", ... or null. */
  category: string | null
  choices: Choice[]
  currentId: string | null
}

/** What the current session offers, in the agent's order. */
export interface SessionInfo {
  connectorId: string
  /** The agent's id for this conversation. */
  sessionId: string
  options: ConfigOption[]
}

/**
 * Model and effort: changed often, so in the prompt bar, and clear from the value alone. The
 * agent's other settings (Mode, Fast mode, ...) are in the settings dialog and need their name
 * in front of the value ("Auto", "Off").
 */
export const isMainOption = (option: ConfigOption) =>
  option.category === "model" || option.category === "thought_level"

/** "Opus 5.5", "High effort", "Mode: Auto"; null when nothing is selected. */
export function describeOption(option: ConfigOption) {
  const value = option.choices.find((c) => c.id === option.currentId)?.name
  if (!value) return null
  if (option.category === "thought_level") return `${value} effort`
  return isMainOption(option) ? value : `${option.name}: ${value}`
}

/** A session started in MyCode, of any connector (for the sidebar). */
export interface SavedSession {
  connectorId: string
  id: string
  /** The folder it opens in. */
  cwd: string
  title: string | null
  /** ISO 8601 time of the last turn. */
  updatedAt: string
}

/** A tool call as the server reports it (server/src/tool-calls.ts). */
export interface ToolCallInfo {
  id: string
  title: string
  kind: string | null
  status: "pending" | "in_progress" | "completed" | "failed"
  command: string | null
  path: string | null
  output: string
  exitCode: number | null
  diffs: Array<{ path: string; oldText: string | null; newText: string }>
  truncated: boolean
}

/** A tool call the agent wants to run (from the server's permission_request). */
export interface PermissionInfo {
  id: string
  toolCallId: string
  title: string
  kind: string | null
  command: string | null
  options: Array<{ id: string; name: string; kind: string }>
}

type ServerMessage =
  | { type: "hello"; connectors: ConnectorInfo[]; cwd: string }
  | ({ type: "session" } & SessionInfo)
  | { type: "sessions"; sessions: SavedSession[] }
  | { type: "conversation"; sessionId: string | null }
  | { type: "cwd"; path: string }
  | { type: "git"; branch: string | null; branches: string[] }
  | { type: "user_text"; text: string }
  | { type: "agent_text"; text: string }
  | ({ type: "tool_call" } & ToolCallInfo)
  | ({ type: "permission_request" } & PermissionInfo)
  | { type: "permission_closed"; id: string }
  | { type: "turn_end"; stopReason: string }
  /** connectorId: that connector could not start. */
  | { type: "error"; message: string; connectorId?: string }

export type ChatEntry =
  /**
   * `target`: who the prompt went to, e.g. "Kiro CLI · kiro_default · claude-sonnet-5.5 · high";
   * empty for messages replayed from a saved session.
   */
  | { role: "user"; text: string; target: string }
  | { role: "agent"; text: string }
  /** `answer`: name of the chosen option; "withdrawn" when the agent no longer waits. */
  | { role: "permission"; request: PermissionInfo; answer: string | null }
  /** A tool call; its permission request (if any) is shown inside it. */
  | {
      role: "tool"
      call: ToolCallInfo
      permission: { request: PermissionInfo; answer: string | null } | null
    }
  | { role: "notice"; text: string }
  | { role: "error"; text: string }

export type Status = "connecting" | "connected" | "offline" | "no token"

/**
 * The note the server puts before the first prompt after a session moved to another folder
 * (folderNote in server/src/agent-socket.ts); hidden when the history is replayed.
 */
const FOLDER_NOTE = /^<my-code-context>[\s\S]*?<\/my-code-context>\s*/

/** The connector chosen last, for the next conversation. */
const CONNECTOR_KEY = "my-code.connector"

function withoutKey<T>(record: Record<string, T>, key: string) {
  if (!(key in record)) return record
  const copy = { ...record }
  delete copy[key]
  return copy
}

/** Sets the answer of an unanswered permission request, wherever it is shown. */
function setPermissionAnswer(
  entries: ChatEntry[],
  id: string,
  answerFor: (request: PermissionInfo) => string
): ChatEntry[] {
  return entries.map((entry) => {
    if (entry.role === "permission" && entry.request.id === id && !entry.answer) {
      return { ...entry, answer: answerFor(entry.request) }
    }
    if (entry.role === "tool" && entry.permission?.request.id === id && !entry.permission.answer) {
      const request = entry.permission.request
      return { ...entry, permission: { request, answer: answerFor(request) } }
    }
    return entry
  })
}

/** True while the agent waits for the user to answer a permission request. */
export function isWaitingForAnswer(entries: ChatEntry[]) {
  return entries.some(
    (e) =>
      (e.role === "permission" && e.answer === null) ||
      (e.role === "tool" && e.permission !== null && e.permission.answer === null)
  )
}

/** One WebSocket to the backend = one conversation at a time (new or opened from `sessions`). */
export function useAgent() {
  const socketRef = useRef<WebSocket | null>(null)
  const [status, setStatus] = useState<Status>(token ? "connecting" : "no token")
  const [connectors, setConnectors] = useState<ConnectorInfo[]>([])
  const [connectorId, setConnectorId] = useState<string | null>(null)
  const connectorIdRef = useRef<string | null>(null)
  /** Settings of the session for the selected connector; null while it starts. */
  const [session, setSession] = useState<SessionInfo | null>(null)
  /**
   * The server has a session for the selected connector (it then restarts it after a folder
   * change). False after a connector failed to start: a folder change then brings no session.
   */
  const hasSessionRef = useRef(false)
  /** Waiting for the server to start a session or apply a change. */
  const [pending, setPending] = useState(false)
  /** A saved session is being opened: its history follows (the conversation is not new). */
  const [opening, setOpening] = useState(false)
  /** Why a connector could not start, by connector id; cleared when it starts. */
  const [startErrors, setStartErrors] = useState<Record<string, string>>({})
  /** The agent's working directory, as reported by the server. */
  const [cwd, setCwdState] = useState<string | null>(null)
  /** Git branch of the working directory (short hash when detached); null outside a repo. */
  const [gitBranch, setGitBranch] = useState<string | null>(null)
  /** Local branches of the repository, to switch to. */
  const [gitBranches, setGitBranches] = useState<string[]>([])
  const [entries, setEntries] = useState<ChatEntry[]>([])
  /** The sessions started in MyCode, of all connectors, newest first. */
  const [sessions, setSessions] = useState<SavedSession[]>([])
  const [running, setRunning] = useState(false)
  /** Stop was clicked; waiting for the agent to end the turn. */
  const [stopping, setStopping] = useState(false)

  const post = (message: object) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return false
    socket.send(JSON.stringify(message))
    return true
  }

  /** Makes the connector the selected one (and the one the next conversation starts with). */
  const chooseConnector = (id: string) => {
    connectorIdRef.current = id
    hasSessionRef.current = false
    setConnectorId(id)
    setSession(null)
    localStorage.setItem(CONNECTOR_KEY, id)
    setStartErrors((prev) => withoutKey(prev, id))
  }

  /** Selects a connector and starts its session, so its models and settings are known. */
  const selectConnector = useCallback((id: string) => {
    chooseConnector(id)
    if (post({ type: "start", connectorId: id })) setPending(true)
  }, [])

  useEffect(() => {
    if (!token) return
    const socket = new WebSocket(wsUrl("/ws"))
    socketRef.current = socket
    socket.onopen = () => setStatus("connected")
    socket.onclose = () => {
      setStatus("offline")
      setRunning(false)
      setPending(false)
    }
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data) as ServerMessage
      switch (message.type) {
        case "hello":
          setConnectors(message.connectors)
          setCwdState(message.cwd)
          {
            const last = localStorage.getItem(CONNECTOR_KEY)
            const first = message.connectors.find((c) => c.id === last) ?? message.connectors[0]
            if (first) selectConnector(first.id)
          }
          break
        case "session": {
          // Ignore a late reply for a connector that is no longer selected.
          if (message.connectorId !== connectorIdRef.current) break
          const { connectorId, sessionId, options } = message
          hasSessionRef.current = true
          setSession({ connectorId, sessionId, options })
          setPending(false)
          setOpening(false)
          setStartErrors((prev) => withoutKey(prev, connectorId))
          break
        }
        case "git":
          setGitBranch(message.branch)
          setGitBranches(message.branches)
          break
        case "sessions":
          setSessions(message.sessions)
          break
        case "conversation":
          // A new or opened session follows; an opened one replays its history first.
          setSession(null)
          setPending(true)
          setOpening(message.sessionId !== null)
          setEntries([])
          break
        case "cwd":
          // The session restarts in the new folder (the same one, or a new one after a
          // "conversation" message).
          setCwdState(message.path)
          if (hasSessionRef.current) {
            setSession(null)
            setPending(true)
          }
          break
        case "user_text":
          // Chunks of one replayed message are appended to the same entry.
          setEntries((prev) => {
            const last = prev.at(-1)
            if (last?.role === "user") {
              const text = (last.text + message.text).replace(FOLDER_NOTE, "")
              return [...prev.slice(0, -1), { ...last, text }]
            }
            const text = message.text.replace(FOLDER_NOTE, "")
            return [...prev, { role: "user", text, target: "" }]
          })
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
        case "tool_call": {
          const { id, title, kind, status, command, path, output, exitCode, diffs, truncated } =
            message
          const call = { id, title, kind, status, command, path, output, exitCode, diffs, truncated }
          setEntries((prev) => {
            const index = prev.findIndex((e) => e.role === "tool" && e.call.id === call.id)
            if (index === -1) return [...prev, { role: "tool", call, permission: null }]
            return prev.map((e, i) => (i === index && e.role === "tool" ? { ...e, call } : e))
          })
          break
        }
        case "permission_request": {
          const { id, toolCallId, title, kind, command, options } = message
          const request = { id, toolCallId, title, kind, command, options }
          setEntries((prev) => {
            // Shown inside the tool call it is about; on its own if that is unknown.
            const index = prev.findIndex((e) => e.role === "tool" && e.call.id === toolCallId)
            if (index === -1) return [...prev, { role: "permission", request, answer: null }]
            return prev.map((e, i) =>
              i === index && e.role === "tool" ? { ...e, permission: { request, answer: null } } : e
            )
          })
          break
        }
        case "permission_closed":
          setEntries((prev) => setPermissionAnswer(prev, message.id, () => "withdrawn"))
          break
        case "turn_end":
          setRunning(false)
          setStopping(false)
          if (message.stopReason === "cancelled") {
            setEntries((prev) => [...prev, { role: "notice", text: "Stopped." }])
          }
          break
        case "error": {
          const { connectorId, message: text } = message
          if (connectorId) setStartErrors((prev) => ({ ...prev, [connectorId]: text }))
          // An agent that could not start: in an empty conversation its card shows why.
          setEntries((prev) =>
            connectorId && prev.length === 0 ? prev : [...prev, { role: "error", text }]
          )
          setRunning(false)
          setStopping(false)
          setPending(false)
          setOpening(false)
          break
        }
      }
    }
    return () => socket.close()
  }, [selectConnector])

  const connector = connectors.find((c) => c.id === connectorId)

  const send = useCallback(
    (text: string) => {
      if (!connector || running) return false
      if (!post({ type: "prompt", connectorId: connector.id, text })) return false
      const target = [
        connector.name,
        ...(session?.options.map(describeOption) ?? []),
      ]
        .filter(Boolean)
        .join(" · ")
      setEntries((prev) => [...prev, { role: "user", text, target }])
      setRunning(true)
      return true
    },
    [connector, running, session]
  )

  /** Picks a value of one of the session's options; the server answers with "session". */
  // Not "pending": the picker shows the value at once and nothing else locks (the server handles
  // messages in order, so a prompt sent right after uses the new value). Its "session" answer
  // brings the real state, also when the agent refused or one change changed other options.
  const setOption = useCallback((optionId: string, value: string) => {
    if (!post({ type: "set_option", optionId, value })) return
    setSession(
      (prev) =>
        prev && {
          ...prev,
          options: prev.options.map((o) => (o.id === optionId ? { ...o, currentId: value } : o)),
        }
    )
  }, [])

  /** Stops the running reply (ACP session/cancel); the server answers with turn_end. */
  const stop = useCallback(() => {
    if (post({ type: "cancel" })) setStopping(true)
  }, [])

  /** Sends the user's choice for a permission request (null = cancel). */
  const answerPermission = useCallback((id: string, optionId: string | null) => {
    if (!post({ type: "permission_response", id, optionId })) return
    setEntries((prev) =>
      setPermissionAnswer(
        prev,
        id,
        (request) => request.options.find((o) => o.id === optionId)?.name ?? "Cancelled"
      )
    )
  }, [])

  /** Starts a new conversation with the same option values. */
  const newSession = useCallback(() => {
    if (connectorIdRef.current) post({ type: "new_session", connectorId: connectorIdRef.current })
  }, [])

  /** Opens a saved session with its own connector; the server replays its history. */
  const openSession = useCallback((connectorId: string, sessionId: string) => {
    if (connectorId !== connectorIdRef.current) chooseConnector(connectorId)
    post({ type: "open_session", connectorId, sessionId })
  }, [])

  /** git switch in the working directory; the server answers with "git" (or "error"). */
  const switchBranch = useCallback((branch: string) => {
    post({ type: "switch_branch", branch })
  }, [])

  /** Asks the server to switch directory; the reply arrives as a "cwd" (or "error") message. */
  const setCwd = useCallback((path: string) => {
    post({ type: "set_cwd", path })
  }, [])

  return {
    status,
    connectors,
    connector,
    selectConnector,
    session,
    pending,
    opening,
    startErrors,
    setOption,
    answerPermission,
    cwd,
    setCwd,
    gitBranch,
    gitBranches,
    switchBranch,
    sessions,
    newSession,
    openSession,
    entries,
    running,
    stopping,
    stop,
    send,
  }
}

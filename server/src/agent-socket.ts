import type { WebSocket } from "ws"
import {
  AgentSession,
  UserError,
  type PermissionRequest,
  type SavedSession,
} from "./acp-session.js"
import { publicConnector, type Connector } from "./connectors.js"
import { DirectoryError, resolveDirectory } from "./dirs.js"
import { GitError, gitBranch, gitBranches, gitSwitch } from "./git.js"
import type { SessionFolders } from "./session-folders.js"

/**
 * Messages on /ws (JSON).
 *
 * UI → server:
 *   { type: "start", connectorId }             start (or keep) a session, to learn its options
 *   { type: "prompt", connectorId, text }      starts a session first if needed
 *   { type: "set_option", optionId, value }    pick a value of one of the session's options;
 *                                              answered with "session" (also after an error)
 *   { type: "set_cwd", path }                  change the working directory: the open session
 *                                              continues there if the agent can open sessions,
 *                                              otherwise a new one starts ("conversation")
 *   { type: "new_session", connectorId }       start a new conversation (keeps the option values)
 *   { type: "switch_branch", branch }          git switch to a local branch of the directory
 *   { type: "open_session", connectorId, sessionId }   open a saved session from "sessions", in
 *                                              its folder ("cwd" first if that differs)
 *   { type: "permission_response", id, optionId }   answer a permission_request (null = cancel);
 *                                              handled at once, not after the running prompt
 *   { type: "cancel" }                         stop the running prompt (handled at once); it
 *                                              ends with turn_end { stopReason: "cancelled" }
 * Server → UI:
 *   { type: "hello", connectors: [{ id, name }], cwd }
 *   { type: "session", connectorId, sessionId,
 *     options: [{ id, name, description?, category, choices: [{ id, name, description? }],
 *                 currentId }] }
 *                                              after start and whenever a value changes: the
 *                                              agent's settings in its order, labelled by it
 *                                              (category: ACP "mode", "model", "thought_level",
 *                                              ... or null); none = the agent offers none
 *   { type: "sessions", sessions: [{ id, cwd, title, updatedAt }] }
 *                                              the agent's saved sessions in all folders (named
 *                                              ones plus the open one; cwd = where it opens);
 *                                              after start, each turn and title change. Empty if
 *                                              the agent cannot list
 *   { type: "conversation", sessionId }        a new (null) or opened session replaces the
 *                                              conversation; an opened one replays its history
 *                                              (user_text, agent_text, tool_call), then "session"
 *   { type: "cwd", path }                      the directory changed; the session restarts there
 *   { type: "git", branch, branches }          git branch of the directory (short hash when
 *                                              detached, null outside a repo) and its local
 *                                              branches; after hello, each directory change, each
 *                                              turn and switch_branch
 *   { type: "user_text", text }                user message chunk (only in a replay)
 *   { type: "agent_text", text }               streamed reply chunk
 *   { type: "tool_call", id, title, kind, status, command, output, exitCode, diffs, truncated }
 *                                              a tool call started or changed (whole state)
 *   { type: "permission_request", id, toolCallId, title, kind, command,
 *     options: [{ id, name, kind }] }
 *                                              the agent waits until the UI answers
 *   { type: "permission_closed", id }          the request was withdrawn (e.g. session ended)
 *   { type: "turn_end", stopReason }           the reply is complete
 *   { type: "error", message }
 */
export type ClientMessage =
  | { type: "start"; connectorId: string }
  | { type: "prompt"; connectorId: string; text: string }
  | { type: "set_option"; optionId: string; value: string }
  | { type: "set_cwd"; path: string }
  | { type: "new_session"; connectorId: string }
  | { type: "open_session"; connectorId: string; sessionId: string }
  | { type: "switch_branch"; branch: string }
  | { type: "permission_response"; id: string; optionId: string | null }
  | { type: "cancel" }

export interface AgentSocketOptions {
  connectors: Connector[]
  /** Initial working directory the agents are started in. */
  cwd: string
  /** Where moved sessions open next time. */
  sessionFolders: SessionFolders
}

/**
 * Put before the first prompt after a session was moved to another folder: agents keep the
 * folder a session was created in in its context (Kiro: "The workspace root is: …"), and there
 * is no request to change it. The UI hides it in replayed history (web/src/lib/agent.ts).
 */
export function folderNote(folder: string) {
  return (
    `<my-code-context>The working directory is now ${folder}. Use it as the workspace root; ` +
    `the workspace root in your session context is out of date.</my-code-context>\n\n`
  )
}

/** Kiro's title for a session until its first prompt; such sessions are empty. */
const UNTITLED = "New Session"

/**
 * One WebSocket = one conversation: the agent session is reused until the connector, the
 * working directory or the session (new / opened) changes. Messages are handled one at a time, in order, so a prompt sent
 * right after `start` waits for the session instead of starting a second one.
 */
export function handleAgentSocket(socket: WebSocket, options: AgentSocketOptions) {
  const { connectors, sessionFolders } = options
  let cwd = options.cwd
  let session: AgentSession | undefined
  let queue = Promise.resolve()
  /** Unanswered permission requests by id; calling one answers it (null = cancel). */
  const pendingPermissions = new Map<string, (optionId: string | null) => void>()
  let nextPermissionId = 1
  /** Folders the agent recorded for its sessions, from the last list (for open_session). */
  const recordedFolders = new Map<string, string>()
  /** Set when the open session runs in another folder than its context says (see folderNote). */
  let pendingFolderNote: string | null = null

  const send = (message: object) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
  }
  /** Sends the git branch of the working directory (the agent may switch it during a turn). */
  async function sendGit() {
    const folder = cwd
    const [branch, branches] = await Promise.all([gitBranch(folder), gitBranches(folder)])
    if (folder === cwd) send({ type: "git", branch, branches })
  }

  const sendSession = (active: AgentSession) =>
    send({ type: "session", connectorId: active.connector.id, sessionId: active.id, ...active.config })

  /** Sends the saved sessions in the folder: named ones and the open one. Best effort. */
  async function sendSessions() {
    const active = session
    if (!active) return
    let saved: SavedSession[]
    try {
      saved = await active.listSessions()
    } catch {
      return
    }
    if (active !== session) return
    for (const s of saved) recordedFolders.set(s.id, s.cwd)
    const shown = saved.filter((s) => s.id === active.id || (s.title && s.title !== UNTITLED))
    // Where each one opens: the open one runs in the current folder; moved ones where they went.
    const sessions = await Promise.all(
      shown.map(async (s) => ({
        ...s,
        cwd: s.id === active.id ? active.cwd : ((await sessionFolders.get(s.id)) ?? s.cwd),
      }))
    )
    if (active === session) send({ type: "sessions", sessions })
  }
  const endSession = () => {
    for (const [id, answer] of pendingPermissions) {
      answer(null)
      send({ type: "permission_closed", id })
    }
    session?.close()
    session = undefined
  }

  /** Stops the running prompt; open permission requests are answered "cancelled", as ACP asks. */
  async function cancel() {
    const active = session
    if (!active) return
    try {
      if (!(await active.cancel())) return
    } catch (error) {
      send({ type: "error", message: error instanceof Error ? error.message : String(error) })
      return
    }
    for (const [id, answer] of pendingPermissions) {
      answer(null)
      send({ type: "permission_closed", id })
    }
  }

  function askPermission(request: PermissionRequest, signal: AbortSignal) {
    return new Promise<string | null>((resolve) => {
      const id = `p${nextPermissionId++}`
      const answer = (optionId: string | null) => {
        if (pendingPermissions.delete(id)) resolve(optionId)
      }
      pendingPermissions.set(id, answer)
      signal.addEventListener(
        "abort",
        () => {
          if (!pendingPermissions.has(id)) return
          answer(null)
          send({ type: "permission_closed", id })
        },
        { once: true }
      )
      send({ type: "permission_request", id, ...request })
    })
  }

  /**
   * Returns a session for the connector, starting one if needed; with `openId`, always starts
   * the agent with that saved session. `quiet`: its replayed history is not sent (it is already
   * on screen).
   */
  async function ensureSession(connectorId: unknown, openId?: string, quiet = false) {
    const connector = connectors.find((c) => c.id === connectorId)
    if (!connector) throw new UserError(`Unknown connector "${String(connectorId)}"`)
    if (openId === undefined && session?.connector.id === connector.id) return session

    endSession()
    let started: AgentSession | undefined
    session = await AgentSession.start(
      connector,
      cwd,
      (event) => {
        if (quiet && !started && event.type !== "config_changed" && event.type !== "title") return
        if (event.type === "config_changed") {
          if (started) sendSession(started)
        } else if (event.type === "tool_call") send({ type: "tool_call", ...event.call })
        else if (event.type === "title") {
          if (started) void sendSessions()
        } else send(event)
      },
      askPermission,
      openId
    )
    started = session
    // Moved (now or earlier): its context names another folder, so tell it with the next prompt.
    pendingFolderNote = null
    if (openId !== undefined) {
      const moved =
        (await sessionFolders.get(openId)) !== undefined ||
        (recordedFolders.has(openId) && recordedFolders.get(openId) !== cwd)
      if (moved) pendingFolderNote = cwd
    }
    await session.whenEffortsKnown() // so the first "session" message has them
    sendSession(session)
    await sendSessions()
    return session
  }

  /**
   * Applies the previous session's values to a new one, where it offers the same option and
   * value. Options that may bring their own model or effort go first (an agent brings its
   * model), then the model, which decides the effort levels, then effort.
   */
  async function restoreSelection(previous: AgentSession, next: AgentSession) {
    const rank = (category: string | null) =>
      category === "thought_level" ? 2 : category === "model" ? 1 : 0
    const wanted = previous.config.options
      .filter((o) => o.currentId !== null)
      .sort((a, b) => rank(a.category) - rank(b.category))
    const before = JSON.stringify(next.config)
    for (const { id, currentId } of wanted) {
      // Read again after each change: one change may change other options.
      const option = next.config.options.find((o) => o.id === id)
      if (!option || option.currentId === currentId) continue
      if (option.choices.some((c) => c.id === currentId)) await next.setOption(id, currentId!)
    }
    if (JSON.stringify(next.config) !== before) sendSession(next)
  }

  function requireSession() {
    if (!session) throw new UserError("No agent session yet: pick a connector first")
    return session
  }

  const handlers: Record<string, (message: Record<string, unknown>) => Promise<void>> = {
    async start({ connectorId }) {
      const current = session
      const next = await ensureSession(connectorId)
      // Already running for this connector: report the current state again.
      if (next === current) sendSession(next)
    },

    async prompt({ connectorId, text }) {
      if (typeof text !== "string" || !text.trim()) {
        throw new UserError("Expected { type: 'prompt', connectorId, text }")
      }
      const active = await ensureSession(connectorId)
      const note = pendingFolderNote
      const stopReason = await active.prompt(note ? folderNote(note) + text : text)
      if (active === session && pendingFolderNote === note) pendingFolderNote = null
      send({ type: "turn_end", stopReason })
      await sendGit()
      await sendSessions() // new or changed title, newer updatedAt
    },

    async set_option({ optionId, value }) {
      if (typeof optionId !== "string" || typeof value !== "string") {
        throw new UserError("Expected { type: 'set_option', optionId, value }")
      }
      const active = requireSession()
      try {
        await active.setOption(optionId, value)
      } finally {
        // Also after a failure: the UI already shows the value it asked for.
        sendSession(active)
      }
    },

    async set_cwd({ path }) {
      if (typeof path !== "string") throw new UserError("Expected { type: 'set_cwd', path }")
      try {
        cwd = await resolveDirectory(path)
      } catch (error) {
        if (error instanceof DirectoryError) throw new UserError(error.message)
        throw error
      }
      const previous = session
      send({ type: "cwd", path: cwd })
      void sendGit()
      if (!previous) return
      // Same connector, agent and model in the new folder, so the pickers do not reset.
      if (previous.canLoad) {
        // The same conversation continues in the new folder; it is remembered for next time.
        try {
          const next = await ensureSession(previous.connector.id, previous.id, true)
          await sessionFolders.set(previous.id, cwd)
          await restoreSelection(previous, next)
          return
        } catch (error) {
          if (error instanceof UserError) throw error
          // Could not reopen it here: start a new one instead.
        }
      }
      endSession()
      send({ type: "conversation", sessionId: null })
      await restoreSelection(previous, await ensureSession(previous.connector.id))
    },

    async new_session({ connectorId }) {
      const previous = session
      endSession()
      send({ type: "conversation", sessionId: null })
      const next = await ensureSession(connectorId)
      if (previous && previous.connector.id === next.connector.id) {
        await restoreSelection(previous, next)
      }
    },

    async switch_branch({ branch }) {
      if (typeof branch !== "string" || !branch) {
        throw new UserError("Expected { type: 'switch_branch', branch }")
      }
      try {
        await gitSwitch(cwd, branch)
      } catch (error) {
        if (error instanceof GitError) throw new UserError(error.message)
        throw error
      } finally {
        await sendGit() // the current state either way
      }
    },

    async open_session({ connectorId, sessionId }) {
      if (typeof sessionId !== "string" || !sessionId) {
        throw new UserError("Expected { type: 'open_session', connectorId, sessionId }")
      }
      if (session?.id === sessionId) return // already open
      const folder = (await sessionFolders.get(sessionId)) ?? recordedFolders.get(sessionId)
      if (!folder) throw new UserError(`Unknown session "${sessionId}"`)
      let target: string
      try {
        target = await resolveDirectory(folder)
      } catch (error) {
        if (error instanceof DirectoryError) {
          throw new UserError(`The folder of this session no longer exists: ${folder}`)
        }
        throw error
      }
      if (target !== cwd) {
        cwd = target
        send({ type: "cwd", path: cwd })
        void sendGit()
      }
      send({ type: "conversation", sessionId })
      await ensureSession(connectorId, sessionId)
    },
  }

  send({ type: "hello", connectors: connectors.map(publicConnector), cwd })
  void sendGit()

  socket.on("message", (data) => {
    let message: Record<string, unknown>
    try {
      message = JSON.parse(data.toString())
    } catch {
      send({ type: "error", message: "Invalid JSON" })
      return
    }
    // Cancel and permission answers go straight to the agent: the prompt they concern is still
    // running in the queue.
    if (message?.type === "cancel") {
      void cancel()
      return
    }
    if (message?.type === "permission_response") {
      const answer = pendingPermissions.get(String(message.id))
      const { optionId } = message
      if (!answer) send({ type: "error", message: "No such permission request" })
      else if (optionId !== null && typeof optionId !== "string") {
        send({ type: "error", message: "Expected { type: 'permission_response', id, optionId }" })
      } else answer(optionId)
      return
    }

    const handler = typeof message?.type === "string" ? handlers[message.type] : undefined
    if (!handler) {
      send({ type: "error", message: "Unknown message type" })
      return
    }

    queue = queue.then(async () => {
      try {
        await handler(message)
      } catch (error) {
        // Only invalid input keeps the session; anything else may have broken it (e.g. the
        // process died), so start a fresh one next time.
        if (!(error instanceof UserError)) endSession()
        send({ type: "error", message: error instanceof Error ? error.message : String(error) })
      }
    })
  })

  socket.on("close", endSession)
}

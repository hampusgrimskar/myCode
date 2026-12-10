import type { WebSocket } from "ws"
import {
  AgentSession,
  UserError,
  type PermissionRequest,
  type SessionConfig,
} from "./acp-session.js"
import { publicConnector, type Connector } from "./connectors.js"
import { DirectoryError, resolveDirectory } from "./dirs.js"

/**
 * Messages on /ws (JSON).
 *
 * UI → server:
 *   { type: "start", connectorId }             start (or keep) a session, to learn its agents/models
 *   { type: "prompt", connectorId, text }      starts a session first if needed
 *   { type: "set_agent", agentId }
 *   { type: "set_model", modelId }
 *   { type: "set_effort", effortId }           reasoning effort for the current model
 *   { type: "set_cwd", path }                  change the working directory (restarts the session)
 *   { type: "permission_response", id, optionId }   answer a permission_request (null = cancel);
 *                                              handled at once, not after the running prompt
 *   { type: "cancel" }                         stop the running prompt (handled at once); it
 *                                              ends with turn_end { stopReason: "cancelled" }
 * Server → UI:
 *   { type: "hello", connectors: [{ id, name }], cwd }
 *   { type: "session", connectorId, agents, currentAgentId, models, currentModelId,
 *     efforts, currentEffortId }
 *                                              after start and whenever the selection changes;
 *                                              empty lists = the connector does not offer them
 *   { type: "cwd", path }                      the directory changed; a new session follows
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
  | { type: "set_agent"; agentId: string }
  | { type: "set_model"; modelId: string }
  | { type: "set_effort"; effortId: string }
  | { type: "set_cwd"; path: string }
  | { type: "permission_response"; id: string; optionId: string | null }
  | { type: "cancel" }

export interface AgentSocketOptions {
  connectors: Connector[]
  /** Initial working directory the agents are started in. */
  cwd: string
}

/**
 * One WebSocket = one conversation: the agent session is reused until the connector or the
 * working directory changes. Messages are handled one at a time, in order, so a prompt sent
 * right after `start` waits for the session instead of starting a second one.
 */
export function handleAgentSocket(socket: WebSocket, options: AgentSocketOptions) {
  const { connectors } = options
  let cwd = options.cwd
  let session: AgentSession | undefined
  let queue = Promise.resolve()
  /** Unanswered permission requests by id; calling one answers it (null = cancel). */
  const pendingPermissions = new Map<string, (optionId: string | null) => void>()
  let nextPermissionId = 1

  const send = (message: object) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
  }
  const sendSession = (connectorId: string, config: SessionConfig) =>
    send({ type: "session", connectorId, ...config })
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

  /** Returns a session for the connector, starting one if needed. */
  async function ensureSession(connectorId: unknown) {
    const connector = connectors.find((c) => c.id === connectorId)
    if (!connector) throw new UserError(`Unknown connector "${String(connectorId)}"`)
    if (session?.connector.id === connector.id) return session

    endSession()
    session = await AgentSession.start(
      connector,
      cwd,
      (event) => {
        if (event.type === "config_changed") sendSession(connector.id, event.config)
        else if (event.type === "tool_call") send({ type: "tool_call", ...event.call })
        else send(event)
      },
      askPermission
    )
    await session.whenEffortsKnown() // so the first "session" message has them
    sendSession(connector.id, session.config)
    return session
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
      if (next === current) sendSession(next.connector.id, next.config)
    },

    async prompt({ connectorId, text }) {
      if (typeof text !== "string" || !text.trim()) {
        throw new UserError("Expected { type: 'prompt', connectorId, text }")
      }
      const active = await ensureSession(connectorId)
      const stopReason = await active.prompt(text)
      send({ type: "turn_end", stopReason })
    },

    async set_agent({ agentId }) {
      const active = requireSession()
      await active.setAgent(String(agentId))
      sendSession(active.connector.id, active.config)
    },

    async set_model({ modelId }) {
      const active = requireSession()
      await active.setModel(String(modelId))
      sendSession(active.connector.id, active.config)
    },

    async set_effort({ effortId }) {
      const active = requireSession()
      await active.setEffort(String(effortId))
      sendSession(active.connector.id, active.config)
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
      endSession()
      send({ type: "cwd", path: cwd })
      if (!previous) return
      // Same connector, agent and model in the new folder, so the pickers do not reset.
      const next = await ensureSession(previous.connector.id)
      const { currentAgentId, currentModelId, currentEffortId } = previous.config
      const before = { ...next.config }
      if (currentAgentId && currentAgentId !== next.config.currentAgentId) {
        if (next.config.agents.some((a) => a.id === currentAgentId)) await next.setAgent(currentAgentId)
      }
      // After the agent, which may bring its own model.
      if (currentModelId && currentModelId !== next.config.currentModelId) {
        if (next.config.models.some((m) => m.id === currentModelId)) await next.setModel(currentModelId)
      }
      // After the model, which decides the levels.
      if (currentEffortId && currentEffortId !== next.config.currentEffortId) {
        if (next.config.efforts.some((e) => e.id === currentEffortId)) await next.setEffort(currentEffortId)
      }
      if (
        before.currentAgentId !== next.config.currentAgentId ||
        before.currentModelId !== next.config.currentModelId ||
        before.currentEffortId !== next.config.currentEffortId
      ) {
        sendSession(next.connector.id, next.config)
      }
    },
  }

  send({ type: "hello", connectors: connectors.map(publicConnector), cwd })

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

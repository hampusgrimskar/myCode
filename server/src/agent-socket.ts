import type { WebSocket } from "ws"
import { AgentSession } from "./acp-session.js"
import { publicConnector, type Connector } from "./connectors.js"
import { DirectoryError, resolveDirectory } from "./dirs.js"

/**
 * Messages on /ws (JSON).
 *
 * UI → server:
 *   { type: "prompt", connectorId, text }
 *   { type: "set_cwd", path }                  change the agent's working directory
 * Server → UI:
 *   { type: "hello", connectors: [{ id, name }], cwd }
 *   { type: "cwd", path }                      the directory changed; the next prompt starts a new session
 *   { type: "agent_text", text }               streamed reply chunk
 *   { type: "permission_declined", title }     the agent asked to run a tool; declined for now
 *   { type: "turn_end", stopReason }           the reply is complete
 *   { type: "error", message }
 */
export type ClientMessage =
  | { type: "prompt"; connectorId: string; text: string }
  | { type: "set_cwd"; path: string }

export interface AgentSocketOptions {
  connectors: Connector[]
  /** Initial working directory the agents are started in. */
  cwd: string
}

/**
 * One WebSocket = one conversation: the agent session is reused until the connector or the
 * working directory changes.
 */
export function handleAgentSocket(socket: WebSocket, options: AgentSocketOptions) {
  const { connectors } = options
  let cwd = options.cwd
  let session: AgentSession | undefined
  let busy = false

  const send = (message: object) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
  }
  const endSession = () => {
    session?.close()
    session = undefined
  }

  send({ type: "hello", connectors: connectors.map(publicConnector), cwd })

  async function setCwd(input: unknown) {
    if (typeof input !== "string") {
      send({ type: "error", message: "Expected { type: 'set_cwd', path }" })
      return
    }
    if (busy) {
      send({ type: "error", message: "Wait for the current reply to finish" })
      return
    }
    try {
      busy = true
      cwd = await resolveDirectory(input)
      endSession()
      send({ type: "cwd", path: cwd })
    } catch (error) {
      if (!(error instanceof DirectoryError)) throw error
      send({ type: "error", message: error.message })
    } finally {
      busy = false
    }
  }

  async function prompt(connectorId: unknown, text: unknown) {
    if (typeof text !== "string" || !text.trim()) {
      send({ type: "error", message: "Expected { type: 'prompt', connectorId, text }" })
      return
    }
    const connector = connectors.find((c) => c.id === connectorId)
    if (!connector) {
      send({ type: "error", message: `Unknown connector "${String(connectorId)}"` })
      return
    }
    if (busy) {
      send({ type: "error", message: "Wait for the current reply to finish" })
      return
    }

    busy = true
    try {
      if (session?.connector.id !== connector.id) {
        endSession()
        session = await AgentSession.start(connector, cwd, send)
      }
      const stopReason = await session.prompt(text)
      send({ type: "turn_end", stopReason })
    } catch (error) {
      // The session may be unusable now (e.g. the process died); start a fresh one next time.
      endSession()
      send({ type: "error", message: error instanceof Error ? error.message : String(error) })
    } finally {
      busy = false
    }
  }

  socket.on("message", (data) => {
    let message: ClientMessage
    try {
      message = JSON.parse(data.toString())
    } catch {
      send({ type: "error", message: "Invalid JSON" })
      return
    }
    if (message?.type === "prompt") void prompt(message.connectorId, message.text)
    else if (message?.type === "set_cwd") void setCwd(message.path)
    else send({ type: "error", message: "Unknown message type" })
  })

  socket.on("close", endSession)
}

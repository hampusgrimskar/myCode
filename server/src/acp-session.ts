import { spawn } from "node:child_process"
import { Readable, Writable } from "node:stream"
import * as acp from "@agentclientprotocol/sdk"
import type { Connector } from "./connectors.js"

/** What a session reports back while a prompt runs. Sent to the UI as-is. */
export type AgentEvent =
  | { type: "agent_text"; text: string }
  | { type: "permission_declined"; title: string }

const CLIENT_INFO = { name: "my-code", version: "0.0.1" }

/**
 * One ACP agent process with one ACP session. Prompts sent to the same AgentSession continue
 * the same conversation.
 *
 * We advertise no client capabilities (no fs/*, no terminal/*), and decline every permission
 * request until the UI can ask the user.
 */
export class AgentSession {
  private constructor(
    readonly connector: Connector,
    private readonly connection: acp.ClientConnection,
    private readonly sessionId: string,
    private readonly kill: () => void
  ) {}

  static async start(
    connector: Connector,
    cwd: string,
    onEvent: (event: AgentEvent) => void
  ): Promise<AgentSession> {
    const child = spawn(connector.command, connector.args, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
    })
    child.stderr.on("data", (data: Buffer) => {
      process.stderr.write(`[${connector.id}] ${data.toString()}`)
    })

    // Fails the pending requests if the process cannot start or dies.
    const exited = new Promise<never>((_, reject) => {
      child.once("error", (error) =>
        reject(new Error(`Could not start "${connector.command}": ${error.message}`))
      )
      child.once("exit", (code, signal) =>
        reject(new Error(`${connector.name} exited (${signal ?? `code ${code}`})`))
      )
    })
    exited.catch(() => {}) // only observed through Promise.race below

    const app = acp
      .client({ name: CLIENT_INFO.name })
      .onNotification(acp.methods.client.session.update, ({ params }) => {
        const { update } = params
        if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
          onEvent({ type: "agent_text", text: update.content.text })
        }
      })
      .onRequest(acp.methods.client.session.requestPermission, ({ params }) => {
        onEvent({ type: "permission_declined", title: params.toolCall.title ?? "a tool call" })
        return { outcome: { outcome: "cancelled" } }
      })

    const connection = app.connect(
      acp.ndJsonStream(
        Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
        Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>
      )
    )
    const kill = () => {
      connection.close()
      child.kill()
    }
    child.once("exit", () => connection.close())

    try {
      await Promise.race([
        connection.agent.request(acp.methods.agent.initialize, {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: {},
          clientInfo: CLIENT_INFO,
        }),
        exited,
      ])
      const { sessionId } = await Promise.race([
        connection.agent.request(acp.methods.agent.session.new, { cwd, mcpServers: [] }),
        exited,
      ])
      return new AgentSession(connector, connection, sessionId, kill)
    } catch (error) {
      kill()
      throw error
    }
  }

  /** Sends one prompt; resolves when the agent ends its turn. */
  async prompt(text: string): Promise<acp.StopReason> {
    const response = await this.connection.agent.request(acp.methods.agent.session.prompt, {
      sessionId: this.sessionId,
      prompt: [{ type: "text", text }],
    })
    return response.stopReason
  }

  close() {
    this.kill()
  }
}

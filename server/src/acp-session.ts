import { spawn } from "node:child_process"
import { Readable, Writable } from "node:stream"
import * as acp from "@agentclientprotocol/sdk"
import type { Connector } from "./connectors.js"
import { summarizeToolCall, type ToolCallInfo } from "./tool-calls.js"

/** An agent (ACP "mode") or a model the user can pick. */
export interface Choice {
  id: string
  name: string
  description?: string
}

/**
 * What the session offers and what is selected. Empty lists = the agent does not support it.
 *
 * Two ways agents report these, both handled:
 * - Standard ACP config options (Kiro CLI V3): `configOptions` with categories `mode`, `model`
 *   and `thought_level`, changed with `session/set_config_option`.
 * - Older (Kiro CLI V2): `modes` (`session/set_mode`), unstable `models` (`session/set_model`)
 *   and Kiro's `_kiro.dev/metadata` + `/effort` for effort.
 */
export interface SessionConfig {
  agents: Choice[]
  currentAgentId: string | null
  models: Choice[]
  currentModelId: string | null
  /** Reasoning effort levels for the current model (Kiro extension). */
  efforts: Choice[]
  currentEffortId: string | null
}

/** What a session reports back. Sent to the UI as-is. */
/** A tool call the agent wants to run; the user picks one of `options`. */
export interface PermissionRequest {
  /** The tool call this is about (also sent as a `tool_call` event). */
  toolCallId: string
  title: string
  /** ACP tool kind, e.g. "execute", "edit", "read". */
  kind: string | null
  /** The shell command, for `execute` tools. */
  command: string | null
  options: Array<{ id: string; name: string; kind: string }>
}

/**
 * Asks the user. Resolves with the chosen option id, or null to cancel. `signal` aborts when the
 * agent withdraws the request or the connection closes.
 */
export type AskPermission = (request: PermissionRequest, signal: AbortSignal) => Promise<string | null>

export type AgentEvent =
  | { type: "agent_text"; text: string }
  /** A user message; only sent while an opened session replays its history. */
  | { type: "user_text"; text: string }
  /** The agent named or renamed the session. */
  | { type: "title"; title: string }
  /** A tool call started or changed; the whole current state. */
  | { type: "tool_call"; call: ToolCallInfo }
  /** The agent changed the selection itself (e.g. a new agent brings its own model). */
  | { type: "config_changed"; config: SessionConfig }

/** A saved session of the agent (ACP `session/list`). */
export interface SavedSession {
  id: string
  /** The folder the agent recorded for it (where it was created). */
  cwd: string
  title: string | null
  /** ISO 8601 time of the last change. */
  updatedAt: string | null
}

/** Pages of `session/list` read at most (Kiro sends all sessions in one page). */
const MAX_LIST_PAGES = 10

const CLIENT_INFO = { name: "my-code", version: "0.0.1" }

/** Pause before the next prompt after a cancel (see prompt()). */
const CANCEL_SETTLE_MS = 500

/** Invalid input from the user (unknown agent, model, ...). The session stays usable. */
export class UserError extends Error {}

// `models` / `session/set_model` are an unstable ACP feature (not typed in the stable SDK).
interface SessionModelState {
  currentModelId: string
  availableModels: Array<{ modelId: string; name: string; description?: string | null }>
}

// Kiro extension notification: sent after the agent changes, with the agent's model.
const KIRO_AGENT_SWITCHED = "_kiro.dev/agent/switched"
interface KiroAgentSwitched {
  sessionId: string
  agentName: string
  model?: string | null
}

// Kiro extension notification: session metadata, sent after session/new and after model changes.
// `reasoning.support` is "unavailable" (no levels) for models without effort, e.g. haiku and auto.
const KIRO_METADATA = "_kiro.dev/metadata"
interface KiroMetadata {
  sessionId: string
  reasoning?: { support?: string; effort?: string | null; effortLevels?: string[] } | null
}

// Kiro extension request: runs a slash command. Used for `/effort <level>`.
const KIRO_EXECUTE_COMMAND = "_kiro.dev/commands/execute"
interface KiroCommandResult {
  success: boolean
  message?: string
}

const choice = (id: string, name: string, description?: string | null): Choice =>
  description ? { id, name, description } : { id, name }

/** Config option ids by what they control (set when the agent uses standard config options). */
interface ConfigIds {
  agent?: string
  model?: string
  effort?: string
}

/** The select options of a config option, with groups flattened. */
function selectChoices(option: acp.SessionConfigOption): Choice[] {
  if (option.type !== "select") return []
  return option.options.flatMap((entry) =>
    "group" in entry
      ? entry.options.map((o) => choice(o.value, o.name, o.description))
      : [choice(entry.value, entry.name, entry.description)]
  )
}

/**
 * One ACP agent process with one ACP session, new or opened from the agent's saved sessions.
 * Prompts sent to the same AgentSession continue the same conversation.
 *
 * We advertise no client capabilities (no fs/*, no terminal/*): the agent runs its tools itself,
 * after asking the user through `askPermission`.
 */
export class AgentSession {
  private sessionId = ""
  private prompting = false
  private cancelledAt = 0
  readonly config: SessionConfig = {
    agents: [],
    currentAgentId: null,
    models: [],
    currentModelId: null,
    efforts: [],
    currentEffortId: null,
  }
  /**
   * True while a request (session/new, set_model, set_effort) waits for the
   * metadata that follows it. That request reports the result itself, so the metadata handler
   * only reports changes that arrive while nothing is waiting.
   */
  private awaitingReasoning = true
  private effortWaiters: Array<() => void> = []
  /** Set when the agent reports standard config options; then those are used for changes. */
  private configIds: ConfigIds | null = null

  /** The agent supports `session/list`. */
  private canList = false
  /** The agent supports `session/load` (opening a saved session, also in another folder). */
  canLoad = false

  private constructor(
    readonly connector: Connector,
    /** The folder the agent runs in. */
    readonly cwd: string,
    private readonly connection: acp.ClientConnection,
    private readonly kill: () => void
  ) {}

  /** The ACP session id. */
  get id() {
    return this.sessionId
  }

  /**
   * Starts the agent in `cwd` with a new session, or with the saved session `openId`
   * (ACP `session/load`; the agent replays its history as events before this resolves).
   */
  static async start(
    connector: Connector,
    cwd: string,
    onEvent: (event: AgentEvent) => void,
    askPermission: AskPermission,
    openId?: string
  ): Promise<AgentSession> {
    const child = spawn(connector.command, connector.args, {
      cwd,
      env: connector.env ? { ...process.env, ...connector.env } : process.env,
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

    // Assigned once session/new has answered. Kiro may send its metadata before that, so the
    // latest reasoning info is kept and applied when the session exists.
    let session: AgentSession | undefined
    let earlyReasoning: KiroMetadata["reasoning"] | undefined
    // Latest known state of each tool call. Kiro's permission request repeats only part of it
    // (no `kind`), so it is completed from the `tool_call` update sent just before.
    const toolCalls = new Map<string, acp.ToolCallUpdate>()

    const app = acp
      .client({ name: CLIENT_INFO.name })
      .onNotification(acp.methods.client.session.update, ({ params }) => {
        const { update } = params
        if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
          onEvent({ type: "agent_text", text: update.content.text })
        } else if (update.sessionUpdate === "user_message_chunk" && update.content.type === "text") {
          onEvent({ type: "user_text", text: update.content.text })
        } else if (update.sessionUpdate === "session_info_update" && update.title) {
          onEvent({ type: "title", title: update.title })
        } else if (
          update.sessionUpdate === "tool_call" ||
          update.sessionUpdate === "tool_call_update"
        ) {
          const { sessionUpdate: _, ...change } = update
          const previous = toolCalls.get(change.toolCallId)
          // Kiro's "failed" update renames the call to its bare tool name ("shell"); keep the
          // descriptive title ("Running: echo hi") from the earlier tool_call.
          const toolName = (previous?._meta as { kiro?: { toolName?: string } } | null | undefined)
            ?.kiro?.toolName
          if (previous?.title && toolName && change.title === toolName) delete change.title
          const call = { ...previous, ...change }
          toolCalls.set(call.toolCallId, call)
          onEvent({ type: "tool_call", call: summarizeToolCall(call) })
        } else if (update.sessionUpdate === "current_mode_update" && session) {
          session.config.currentAgentId = update.currentModeId
          onEvent({ type: "config_changed", config: session.config })
        } else if (update.sessionUpdate === "config_option_update" && session?.configIds) {
          // Kiro sends one before the session/new answer too; that answer is used instead.
          if (session.applyConfigOptions(update.configOptions)) {
            onEvent({ type: "config_changed", config: session.config })
          }
        }
      })
      .onNotification(
        KIRO_AGENT_SWITCHED,
        (params) => params as KiroAgentSwitched,
        ({ params }) => {
          if (!session || params.sessionId !== session.sessionId) return
          session.config.currentAgentId = params.agentName
          if (params.model && params.model !== session.config.currentModelId) {
            session.config.currentModelId = params.model
            // Kiro sends no effort metadata after an agent switch (only with the next prompt),
            // so the old model's levels no longer apply and the new ones are not known yet.
            session.config.efforts = []
            session.config.currentEffortId = null
          }
          onEvent({ type: "config_changed", config: session.config })
        }
      )
      .onNotification(
        KIRO_METADATA,
        (params) => params as KiroMetadata,
        ({ params }) => {
          if (!params.reasoning) return
          if (!session) {
            earlyReasoning = params.reasoning
            return
          }
          if (params.sessionId !== session.sessionId) return
          const unsolicited = !session.awaitingReasoning
          if (session.applyReasoning(params.reasoning) && unsolicited) {
            onEvent({ type: "config_changed", config: session.config })
          }
        }
      )
      .onRequest(acp.methods.client.session.requestPermission, async ({ params, signal }) => {
        const call = { ...toolCalls.get(params.toolCall.toolCallId), ...params.toolCall }
        const input = call.rawInput as { command?: unknown } | null | undefined
        const optionId = await askPermission(
          {
            toolCallId: call.toolCallId,
            title: call.title ?? "Run a tool",
            kind: call.kind ?? null,
            // Only shell tools: Kiro's file tool also has a `command` ("create", "append", ...).
            command:
              call.kind === "execute" && typeof input?.command === "string" ? input.command : null,
            options: params.options.map((o) => ({ id: o.optionId, name: o.name, kind: o.kind })),
          },
          signal
        )
        // Only an option the agent offered counts; anything else cancels.
        return optionId && params.options.some((o) => o.optionId === optionId)
          ? { outcome: { outcome: "selected", optionId } }
          : { outcome: { outcome: "cancelled" } }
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
      // Typed as unknown by the SDK here (the untyped overload is picked).
      const init = (await Promise.race([
        connection.agent.request(acp.methods.agent.initialize, {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: {},
          clientInfo: CLIENT_INFO,
        }),
        exited,
      ])) as acp.InitializeResponse
      if (openId !== undefined && !init.agentCapabilities?.loadSession) {
        throw new UserError(`${connector.name} cannot open saved sessions`)
      }
      const response =
        openId === undefined
          ? await Promise.race([
              connection.agent.request(acp.methods.agent.session.new, { cwd, mcpServers: [] }),
              exited,
            ])
          : {
              sessionId: openId,
              ...(await Promise.race([
                connection.agent.request(acp.methods.agent.session.load, {
                  sessionId: openId,
                  cwd,
                  mcpServers: [],
                }),
                exited,
              ])),
            }

      session = new AgentSession(connector, cwd, connection, kill)
      session.sessionId = response.sessionId
      session.canList = Boolean(init.agentCapabilities?.sessionCapabilities?.list)
      session.canLoad = Boolean(init.agentCapabilities?.loadSession)
      if (response.modes) {
        session.config.agents = response.modes.availableModes.map((m) =>
          choice(m.id, m.name, m.description)
        )
        session.config.currentAgentId = response.modes.currentModeId
      }
      const models = (response as { models?: SessionModelState | null }).models
      if (models) {
        session.config.models = models.availableModels.map((m) =>
          choice(m.modelId, m.name, m.description)
        )
        session.config.currentModelId = models.currentModelId
      }
      if (response.configOptions?.length) {
        session.applyConfigOptions(response.configOptions)
        session.settleReasoning() // no Kiro metadata to wait for
      } else if (earlyReasoning) {
        session.applyReasoning(earlyReasoning)
      }
      return session
    } catch (error) {
      kill()
      throw error
    }
  }

  /**
   * Reads agents, models and effort from standard config options; returns true if anything
   * changed. Each list is taken from the option with that category, if any: a model without an
   * effort setting has no `thought_level` option, which empties the effort list.
   */
  private applyConfigOptions(options: acp.SessionConfigOption[]) {
    const byCategory = (category: string) => options.find((o) => o.category === category)
    const agent = byCategory("mode")
    const model = byCategory("model")
    const effort = byCategory("thought_level")
    // Which kinds the agent supports is decided by the first answer; later updates may only
    // drop the effort option (model without effort levels).
    this.configIds ??= { agent: agent?.id, model: model?.id, effort: effort?.id }
    if (effort) this.configIds.effort = effort.id

    const before = JSON.stringify(this.config)
    const current = (o: acp.SessionConfigOption | undefined) =>
      o && o.type === "select" ? o.currentValue : null
    if (this.configIds.agent) {
      this.config.agents = agent ? selectChoices(agent) : this.config.agents
      this.config.currentAgentId = current(agent) ?? this.config.currentAgentId
    }
    if (this.configIds.model) {
      this.config.models = model ? selectChoices(model) : this.config.models
      this.config.currentModelId = current(model) ?? this.config.currentModelId
    }
    this.config.efforts = effort ? selectChoices(effort) : []
    this.config.currentEffortId = current(effort)
    return JSON.stringify(this.config) !== before
  }

  /** Changes a standard config option and takes the agent's answer as the new state. */
  private async setConfigOption(configId: string, value: string) {
    const response = await this.connection.agent.request(
      acp.methods.agent.session.setConfigOption,
      { sessionId: this.sessionId, configId, value }
    )
    this.applyConfigOptions(response.configOptions)
  }

  /**
   * Updates the effort levels from Kiro metadata; returns true if anything changed.
   * `effort` is missing when the model uses its default level (currentEffortId stays null).
   */
  private applyReasoning(reasoning: NonNullable<KiroMetadata["reasoning"]>) {
    const levels = reasoning.effortLevels ?? []
    const current = levels.length > 0 ? (reasoning.effort ?? null) : null
    const changed =
      current !== this.config.currentEffortId ||
      levels.join() !== this.config.efforts.map((e) => e.id).join()
    this.config.efforts = levels.map((level) => choice(level, level))
    this.config.currentEffortId = current
    this.settleReasoning()
    return changed
  }

  private settleReasoning() {
    this.awaitingReasoning = false
    for (const resolve of this.effortWaiters.splice(0)) resolve()
  }

  /**
   * Waits for the effort metadata that follows a request, or until the timeout passes (agents
   * other than Kiro never send it; later metadata is then reported as a normal change).
   */
  whenEffortsKnown(timeoutMs = 1000): Promise<void> {
    if (!this.awaitingReasoning) return Promise.resolve()
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.settleReasoning()
        resolve()
      }, timeoutMs)
      this.effortWaiters.push(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  /** Sets the reasoning effort for the current model (Kiro `/effort <level>`). */
  async setEffort(effortId: string) {
    if (!this.config.efforts.some((e) => e.id === effortId)) {
      throw new UserError(`Effort "${effortId}" is not available for this model`)
    }
    if (this.configIds?.effort) return this.setConfigOption(this.configIds.effort, effortId)
    this.awaitingReasoning = true
    const result = await this.connection.agent.request<KiroCommandResult>(KIRO_EXECUTE_COMMAND, {
      sessionId: this.sessionId,
      command: { command: "effort", args: { value: effortId } },
    })
    if (!result?.success) {
      this.settleReasoning()
      throw new UserError(result?.message ?? "Could not set effort")
    }
    this.config.currentEffortId = effortId
    await this.whenEffortsKnown()
  }

  /** Switches the agent (ACP `session/set_mode`). */
  async setAgent(agentId: string) {
    if (!this.config.agents.some((a) => a.id === agentId)) {
      throw new UserError(`Unknown agent "${agentId}"`)
    }
    if (this.configIds?.agent) return this.setConfigOption(this.configIds.agent, agentId)
    await this.connection.agent.request(acp.methods.agent.session.setMode, {
      sessionId: this.sessionId,
      modeId: agentId,
    })
    this.config.currentAgentId = agentId
  }

  /**
   * Switches the model (ACP `session/set_model`). Checked against the list first: Kiro accepts
   * unknown ids and only fails on the next prompt.
   */
  async setModel(modelId: string) {
    if (!this.config.models.some((m) => m.id === modelId)) {
      throw new UserError(`Unknown model "${modelId}"`)
    }
    if (this.configIds?.model) return this.setConfigOption(this.configIds.model, modelId)
    this.awaitingReasoning = true
    await this.connection.agent.request("session/set_model", {
      sessionId: this.sessionId,
      modelId,
    })
    this.config.currentModelId = modelId
    await this.whenEffortsKnown() // effort levels depend on the model
  }

  /** Sends one prompt; resolves when the agent ends its turn. */
  async prompt(text: string): Promise<acp.StopReason> {
    // Kiro answers a prompt sent right after a cancelled turn with "cancelled" and shifts its
    // replies by one turn; a short pause after a cancel avoids that (200 ms was enough in tests).
    const sinceCancel = Date.now() - this.cancelledAt
    if (sinceCancel < CANCEL_SETTLE_MS) {
      await new Promise((resolve) => setTimeout(resolve, CANCEL_SETTLE_MS - sinceCancel))
    }
    this.prompting = true
    try {
      const response = await this.connection.agent.request(acp.methods.agent.session.prompt, {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      })
      return response.stopReason
    } finally {
      this.prompting = false
    }
  }

  /**
   * Stops the running prompt (ACP `session/cancel`). The agent ends the turn with
   * `stopReason: "cancelled"`; text sent so far stays. Does nothing when no prompt runs.
   */
  async cancel() {
    if (!this.prompting) return false
    this.cancelledAt = Date.now()
    await this.connection.agent.notify(acp.methods.agent.session.cancel, {
      sessionId: this.sessionId,
    })
    return true
  }

  /** All saved sessions of the agent, in every folder; empty if it cannot list them. */
  async listSessions(): Promise<SavedSession[]> {
    if (!this.canList) return []
    const sessions: SavedSession[] = []
    let cursor: string | null | undefined
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const response = await this.connection.agent.request(acp.methods.agent.session.list, {
        cursor,
      })
      for (const s of response.sessions) {
        sessions.push({
          id: s.sessionId,
          cwd: s.cwd,
          title: s.title ?? null,
          updatedAt: s.updatedAt ?? null,
        })
      }
      cursor = response.nextCursor
      if (!cursor) break
    }
    return sessions
  }

  close() {
    this.kill()
  }
}

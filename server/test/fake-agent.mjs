#!/usr/bin/env node
// A tiny ACP agent for tests. Replies "echo: <prompt> (session …, cwd …, agent …, model …)" in
// two chunks. "crash" makes it exit. "permission" makes it ask to run a command (like Kiro: a
// `tool_call` update, then the request without `kind`) and reply with the outcome;
// "permission-mcp" asks like "permission", for a Claude Code MCP tool (server "jira", kind "other").
// "reply: <text>" replies with exactly <text>. "permission-withdraw" asks and withdraws the request after 100 ms. "slow" streams "chunk N "
// every 50 ms for 2 s. `session/cancel` ends the running prompt with stopReason "cancelled".
// "tools" runs a shell tool the way Kiro reports it (tool_call, streamed output, then completed
// with rawOutput and exit status 1). "think" sends reasoning (agent_thought_chunk) before its reply.
// Offers two agents (ACP modes) and two models; with --plain it offers neither.
// Like Kiro, reports effort levels in `_kiro.dev/metadata` (model "big": low/medium/high,
// "small": none) and sets them with `_kiro.dev/commands/execute` (`/effort`).
// Agents "fast" and "deep" bring their own model ("small" / "big"), like Kiro agents with their
// own model (reported through the Kiro `_kiro.dev/agent/switched` extension notification).
// "subagent" runs a helper agent the way Claude Code does when the client declares
// `clientCapabilities.subagents` (else it says "no subagents"): `subagent_update` and the task as
// `session_message` on both sessions, the child's own work (settings, reasoning, a tool call) with
// the child's session id, then its result and idle state. Also sends an update of an unknown
// session. "subagent-permission": the child asks to run a command first. "subagent-slow": the
// child works until it is cancelled on its own (`session/cancel` with its id), then the parent
// replies "after cancel". "subagent-background": like Claude Code moving a subagent to the
// background on its own, the launch's "Async agent launched…" answer comes as the child's message
// first (claude-agent-acp 0.117), the real result later.
// --fork=cursors (with --v3): forks sessions like Claude Code's adapter, at session cursors it
// announces to a client that declares `session.cursors` (one after each reply, and in a replay one
// before each user message after the first and one at the end); messages carry ids.
// --fork=kiro (with --v3): forks like Kiro V3, at the id each prompt's message gets live
// (`user_message_id_assigned`), never named in a replay; the fork keeps the ids.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Readable, Writable } from "node:stream"
// The unstable entry point: it knows session/fork and cursor_update.
import * as acp from "@agentclientprotocol/sdk/unstable"

const plain = process.argv.includes("--plain")
// --slow-start=<ms>: answers initialize only after this long (like Kiro, which takes seconds).
const slowStart = Number(process.argv.find((a) => a.startsWith("--slow-start="))?.slice("--slow-start=".length) ?? 0)
// --v3: like Kiro CLI V3, agents/models/effort as standard config options (session/set_config_option,
// config_option_update) instead of modes/models/Kiro metadata. Also like V3, saves sessions
// (in --store=<file>, default .fake-agent-sessions.json in its working directory) for
// session/list and session/load: a new session is titled "New Session" until its first prompt
// names it after the prompt; like Kiro, it keeps the folder it was created in, also when it is
// opened in another one.
/** The plan's limits it reports, like Claude Code's. */
const QUOTA = [
  {
    poolId: "plan",
    label: "Plan usage",
    state: "available",
    meters: [
      { meterId: "five_hour", label: "5-hour limit", usedPercent: 85, resetsAt: "2030-01-01T10:00:00.000Z" },
      { meterId: "seven_day", label: "Weekly limit", usedPercent: 20, resetsAt: "2030-01-05T10:00:00.000Z" },
    ],
  },
]
const v3 = process.argv.includes("--v3")
const forkStyle = process.argv.find((a) => a.startsWith("--fork="))?.slice("--fork=".length) ?? null
let cursorsDeclared = false // the client declared clientCapabilities.session.cursors
let nextMessage = 1
const STORE =
  process.argv.find((a) => a.startsWith("--store="))?.slice("--store=".length) ??
  path.join(process.cwd(), ".fake-agent-sessions.json")
const loadStore = () => (existsSync(STORE) ? JSON.parse(readFileSync(STORE, "utf8")) : {})
const saveSession = (saved) => writeFileSync(STORE, JSON.stringify({ ...loadStore(), [saved.id]: saved }))
let nextSession = 1
let agent = "default"
let model = "big"
let effort = "medium"
let autopilot = "on"
const EFFORTS = { big: ["low", "medium", "high"], small: [] }
let cancelled = false // set by session/cancel for the running prompt
let subagentsDeclared = false // the client declared clientCapabilities.subagents
const cancelledChildren = new Set() // child sessions stopped with session/cancel
let nextChild = 1
/** The extra folders a session was started or loaded with (ACP additionalDirectories). */
const extraDirs = new Map()
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function metadata(sessionId) {
  const levels = EFFORTS[model]
  return {
    sessionId,
    reasoning: levels.length
      ? { support: "alwaysOn", effort, effortLevels: levels }
      : { support: "unavailable", effortLevels: [] },
  }
}

/** Kiro V3 style config options; "small" has no effort levels, so no effortLevel option. */
function configOptions() {
  const select = (id, category, currentValue, values) => ({
    type: "select",
    id,
    name: id,
    category,
    currentValue,
    options: values.map((value) => ({ value, name: value.toUpperCase() })),
  })
  return [
    select("mode", "mode", agent, ["default", "fast", "deep"]),
    select("model", "model", model, ["big", "small"]),
    ...(EFFORTS[model].length ? [select("effortLevel", "thought_level", effort, EFFORTS[model])] : []),
    select("autopilot", null, autopilot, ["on", "off"]),
  ]
}

/** Sends Kiro-style metadata shortly after the current request's response, like Kiro does. */
function sendMetadata(client, sessionId) {
  if (plain || v3) return
  setTimeout(() => void client.notify("_kiro.dev/metadata", metadata(sessionId)), 20)
}

/** Announces a session cursor that session/fork takes (--fork=cursors). */
function cursor(client, sessionId, cursorId, anchor) {
  return client.notify(acp.methods.client.session.update, {
    sessionId,
    update: { sessionUpdate: "cursor_update", cursorId, capabilities: { fork: {} }, anchor },
  })
}

const app = acp
  .agent({ name: "fake-agent" })
  .onRequest(acp.methods.agent.initialize, async ({ params }) => {
    if (slowStart) await sleep(slowStart)
    subagentsDeclared = Boolean(params.clientCapabilities?.subagents)
    cursorsDeclared = Boolean(params.clientCapabilities?.session?.cursors)
    const fork = forkStyle === "kiro" ? { fork: { _meta: { kiro: { messageId: true } } } } : forkStyle ? { fork: {} } : {}
    return {
      protocolVersion: acp.PROTOCOL_VERSION,
      agentCapabilities: {
        promptCapabilities: { image: true },
        ...(v3
          ? {
              loadSession: true,
              sessionCapabilities: { list: {}, delete: {}, ...fork },
              // Like Kiro V3: its own compact method.
              _meta: { kiro: { extensionMethods: ["_kiro/session/compact"] } },
              // Like Claude Code: the plan's limits (quota/status).
              quota: {},
            }
          : {}),
      },
      authMethods: [],
    }
  })
  .onRequest(acp.methods.agent.session.new, async ({ params, client }) => {
    const sessionId = v3 ? `v3-${process.pid}-${nextSession++}` : `s${nextSession++}`
    if (params.additionalDirectories?.length) extraDirs.set(sessionId, params.additionalDirectories)
    if (v3) {
      const now = new Date().toISOString()
      saveSession({ id: sessionId, cwd: params.cwd, title: "New Session", updatedAt: now, history: [] })
      // Like Kiro V3: a tool call of its own shortly after the session started (no prompt).
      setTimeout(async () => {
        const update = (u) =>
          client.notify(acp.methods.client.session.update, { sessionId, update: u })
        await update({ sessionUpdate: "tool_call", toolCallId: `boot-${sessionId}`, title: "Fetching your cloud config", kind: "other", status: "in_progress", _meta: { kiro: { toolId: "fetch_cloud_config" } } })
        await update({ sessionUpdate: "tool_call_update", toolCallId: `boot-${sessionId}`, status: "completed" })
      }, 30)
      // Like Kiro V3: an early config_option_update (before the answer), then the answer.
      await client.notify(acp.methods.client.session.update, {
        sessionId,
        update: { sessionUpdate: "config_option_update", configOptions: configOptions() },
      })
      return { sessionId, configOptions: configOptions() }
    }
    sendMetadata(client, sessionId)
    return {
    sessionId,
    ...(plain
      ? {}
      : {
          modes: {
            currentModeId: agent,
            availableModes: [
              { id: "default", name: "Default", description: "The default agent" },
              { id: "fast", name: "Fast" },
              { id: "deep", name: "Deep" },
            ],
          },
          models: {
            currentModelId: model,
            availableModels: [
              { modelId: "big", name: "Big model" },
              { modelId: "small", name: "Small model", description: "Cheaper" },
            ],
          },
        }),
    }
  })
  .onRequest(acp.methods.agent.session.list, ({ params }) => ({
    sessions: Object.values(loadStore())
      .filter((saved) => !params.cwd || saved.cwd === params.cwd)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ id, cwd, title, updatedAt }) => ({ sessionId: id, cwd, title, updatedAt })),
  }))
  .onRequest(acp.methods.agent.session.load, async ({ params, client }) => {
    const saved = loadStore()[params.sessionId]
    if (!saved) throw new Error(`Session ${params.sessionId} not found`)
    if (params.additionalDirectories?.length) extraDirs.set(saved.id, params.additionalDirectories)
    // Like Kiro: the history is replayed as session updates before the answer, starting with
    // its startup tool call.
    const update = (u) => client.notify(acp.methods.client.session.update, { sessionId: saved.id, update: u })
    await update({ sessionUpdate: "tool_call", toolCallId: `boot-${saved.id}`, title: "Fetching your cloud config", kind: "other", status: "in_progress", _meta: { kiro: { toolId: "fetch_cloud_config" } } })
    await update({ sessionUpdate: "tool_call_update", toolCallId: `boot-${saved.id}`, status: "completed" })
    for (const [index, { role, text, id }] of saved.history.entries()) {
      // Like Claude Code's adapter: the messages' ids (not Kiro's: it names none in a replay).
      const messageId = forkStyle === "cursors" && id ? { messageId: id } : {}
      await client.notify(acp.methods.client.session.update, {
        sessionId: saved.id,
        update: {
          sessionUpdate: role === "user" ? "user_message_chunk" : "agent_message_chunk",
          content: { type: "text", text },
          ...messageId,
        },
      })
      // Its cursors: after each user message but the first, the one before it.
      if (forkStyle === "cursors" && cursorsDeclared && role === "user" && index > 0) {
        await cursor(client, saved.id, `before:${id}`, { type: "user_message", messageId: id, position: "before" })
      }
    }
    const last = saved.history.at(-1)
    if (forkStyle === "cursors" && cursorsDeclared && last?.role === "agent") {
      await cursor(client, saved.id, `end:${last.id}`, { type: "agent_message", messageId: last.id, position: "after" })
    }
    return { configOptions: configOptions() }
  })
  .onRequest(acp.methods.agent.session.fork, async ({ params }) => {
    const saved = loadStore()[params.sessionId]
    if (!saved) throw new Error(`Session ${params.sessionId} not found`)
    const history = saved.history
    let end = history.length // the history up to (not including) this index is copied
    if (forkStyle === "kiro") {
      const messageId = params._meta?.kiro?.messageId
      const at = history.findIndex((m) => m.role === "user" && m.id === messageId)
      // Like Kiro: an unknown id is an error, not a fork of the whole session.
      if (at === -1) throw new acp.RequestError(-32603, "Internal error", { details: `Message "${messageId}" not found` })
      end = history[at + 1]?.role === "agent" ? at + 2 : at + 1
    } else if (params.cursorId != null) {
      const [kind, id] = params.cursorId.split(":")
      const at = history.findIndex((m) => m.id === id)
      if (at === -1 || (kind !== "before" && kind !== "end")) throw acp.RequestError.invalidParams({ cursorId: params.cursorId })
      end = kind === "before" ? at : at + 1
    }
    const sessionId = `v3-${process.pid}-${nextSession++}`
    const now = new Date().toISOString()
    saveSession({ id: sessionId, cwd: params.cwd, title: "New Session", updatedAt: now, history: history.slice(0, end) })
    return { sessionId, configOptions: configOptions() }
  })
  .onRequest(acp.methods.agent.session.setMode, async ({ params, client }) => {
    agent = params.modeId
    const own = { fast: "small", deep: "big" }[agent]
    if (own) {
      model = own
      await client.notify("_kiro.dev/agent/switched", {
        sessionId: params.sessionId,
        agentName: agent,
        model,
      })
      // Like Kiro: no metadata after an agent switch.
    }
    return {}
  })
  .onRequest(
    "session/set_model",
    (params) => params,
    ({ params, client }) => {
      model = params.modelId
      if (EFFORTS[model].length && !EFFORTS[model].includes(effort)) effort = "medium"
      sendMetadata(client, params.sessionId)
      return {}
    }
  )
  .onRequest(acp.methods.agent.session.setConfigOption, async ({ params, client }) => {
    const { configId, value } = params
    if (configId === "mode") {
      agent = value
      const own = { fast: "small", deep: "big" }[agent]
      if (own) model = own
    } else if (configId === "model") {
      model = value
      if (EFFORTS[model].length && !EFFORTS[model].includes(effort)) effort = "medium"
    } else if (configId === "effortLevel") {
      effort = value
    } else if (configId === "autopilot") {
      autopilot = value
    }
    await client.notify(acp.methods.client.session.update, {
      sessionId: params.sessionId,
      update: { sessionUpdate: "config_option_update", configOptions: configOptions() },
    })
    return { configOptions: configOptions() }
  })
  .onRequest(
    "_kiro.dev/commands/execute",
    (params) => params,
    ({ params, client }) => {
      const value = params.command?.args?.value
      if (params.command?.command !== "effort") return { success: false, message: "unknown command" }
      if (!EFFORTS[model].includes(value)) {
        return { success: false, message: `Effort is not available on ${model}` }
      }
      effort = value
      sendMetadata(client, params.sessionId)
      return { success: true, message: `Effort set to ${value}` }
    }
  )
  .onRequest(
    "quota/status",
    (params) => params,
    () => ({ pools: QUOTA })
  )
  .onRequest(
    "_kiro/session/compact",
    (params) => params,
    () => ({ success: true })
  )
  .onRequest(acp.methods.agent.session.delete, async ({ params }) => {
    const store = loadStore()
    delete store[params.sessionId]
    writeFileSync(STORE, JSON.stringify(store))
    return {}
  })
  .onNotification(acp.methods.agent.session.cancel, ({ params }) => {
    if (params.sessionId.startsWith("child-")) cancelledChildren.add(params.sessionId)
    else cancelled = true
  })
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    cancelled = false
    const sent = params.prompt.map((block) => (block.type === "text" ? block.text : "")).join("")
    // Tango's notes on behaviour and the Files panel come with every prompt; the commands below are read without it.
    const text = sent.replace(/<tango-context>(?:How to work and reply|Tango, the app)[\s\S]*?<\/tango-context>\n\n/g, "")
    if (text === "files-note") {
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: [sent.includes("Write every reply following these rules") && "behaviour", sent.includes("has a Files panel") && "files", sent.includes("started you in the project's own folder") && "project"].filter(Boolean).join(" ") || "no notes" } },
      })
      return { stopReason: "end_turn" }
    }
    if (text.startsWith("/files-note")) {
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: sent.startsWith("/") ? "no notes" : "notes" } },
      })
      return { stopReason: "end_turn" }
    }
    const say = (chunk) =>
      client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: chunk } },
      })

    // "reply: <text>": replies with exactly <text> (to send blocks such as ```title).
    if (text.startsWith("reply:")) {
      await say(text.slice("reply:".length).replace(/^ /, ""))
      return { stopReason: "end_turn" }
    }

    // "think": reasoning chunks first (agent_thought_chunk), then the reply.
    if (text === "think") {
      for (const chunk of ["Let me ", "think about ", "**this**."]) {
        await client.notify(acp.methods.client.session.update, {
          sessionId: params.sessionId,
          update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: chunk } },
        })
        await sleep(30)
      }
      await say("The answer.")
      return { stopReason: "end_turn" }
    }

    if (text === "subagent" || text === "subagent-permission" || text === "subagent-slow" || text === "subagent-background") {
      if (!subagentsDeclared) {
        await say("no subagents")
        return { stopReason: "end_turn" }
      }
      const root = params.sessionId
      const child = `child-${nextChild++}`
      const update = (sessionId, u) => client.notify(acp.methods.client.session.update, { sessionId, update: u })
      const message = (on, messageId, sender, recipient, content) =>
        update(on, { sessionUpdate: "session_message", messageId, senderSessionId: sender, recipientSessionId: recipient, content: [{ type: "text", text: content }] })
      await update(root, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Asking a helper." } })
      await update(root, {
        sessionUpdate: "subagent_update",
        sessionId: child,
        title: "Find the config",
        description: "Explore",
        capabilities: { cancel: {} },
        state: { state: "running" },
      })
      for (const on of [root, child]) await message(on, `task-${child}`, root, child, "Find where the config is read.")
      if (text === "subagent-background") {
        await message(root, `launch-${child}:reply`, child, root, "Async agent launched successfully. (This tool result is internal metadata.) agentId: a123 The agent is working in the background.")
      }
      // The child's own settings: not the parent's.
      await update(child, { sessionUpdate: "config_option_update", configOptions: [{ type: "select", id: "model", name: "Model", category: "model", currentValue: "tiny", options: [{ value: "tiny", name: "Tiny" }] }] })
      // A session nobody announced: dropped.
      await update("stranger", { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "not yours" } })
      await update(child, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Looking around." } })
      await update(child, { sessionUpdate: "tool_call", toolCallId: `${child}-read`, title: "Read config.ts", kind: "read", status: "pending" })
      await update(child, { sessionUpdate: "tool_call_update", toolCallId: `${child}-read`, status: "completed", content: [{ type: "content", content: { type: "text", text: "export const config = {}" } }] })
      if (text === "subagent-permission") {
        await update(root, { sessionUpdate: "subagent_update", sessionId: child, state: { state: "requires_action" } })
        const toolCall = { toolCallId: `${child}-run`, title: "Running: ls", rawInput: { command: "ls" } }
        await update(child, { sessionUpdate: "tool_call", kind: "execute", status: "pending", ...toolCall })
        const response = await client.request(acp.methods.client.session.requestPermission, {
          sessionId: child,
          toolCall,
          options: [
            { optionId: "allow_once", name: "Yes", kind: "allow_once" },
            { optionId: "reject_once", name: "No", kind: "reject_once" },
          ],
        })
        const outcome = response.outcome.outcome === "selected" ? response.outcome.optionId : "cancelled"
        await update(child, { sessionUpdate: "tool_call_update", toolCallId: toolCall.toolCallId, status: "completed" })
        await update(child, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `child outcome: ${outcome}` } })
        await update(root, { sessionUpdate: "subagent_update", sessionId: child, state: { state: "running" } })
      }
      if (text === "subagent-slow") {
        for (let i = 1; i <= 400 && !cancelledChildren.has(child) && !cancelled; i++) {
          await update(child, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: `step ${i} ` } })
          await sleep(50)
        }
        await update(root, { sessionUpdate: "subagent_update", sessionId: child, state: { state: "idle", stopReason: "cancelled" } })
        await say("after cancel")
        return { stopReason: cancelled ? "cancelled" : "end_turn" }
      }
      for (const on of [child, root]) await message(on, `result-${child}`, child, root, "It is read in config.ts.")
      await update(root, { sessionUpdate: "subagent_update", sessionId: child, state: { state: "idle", stopReason: "end_turn" } })
      await say("The helper found it.")
      return { stopReason: "end_turn" }
    }

    if (text === "limit") {
      // Like Claude Code when a limit of the plan is reached.
      throw new acp.RequestError(-32003, "Quota exceeded", { resetsAt: "2030-01-01T10:00:00.000Z" })
    }

    if (text === "skills") {
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "available_commands_update",
          availableCommands: [{ name: "a-skill", description: "A skill" }],
        },
      })
      await say("Skills.")
      return { stopReason: "end_turn" }
    }

    if (text === "commands") {
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "available_commands_update",
          availableCommands: [
            { name: "review", description: "Review the changes", input: { hint: "what" } },
            { name: "compact", description: "Shorten the conversation" },
          ],
        },
      })
      await say("Listed.")
      return { stopReason: "end_turn" }
    }

    if (text === "look") {
      const images = params.prompt.filter((block) => block.type === "image")
      await say(`saw ${images.map((i) => `${i.mimeType} ${i.data}`).join(", ")}`)
      return { stopReason: "end_turn" }
    }

    if (text === "plan") {
      const update = (u) =>
        client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u })
      await update({
        sessionUpdate: "plan",
        entries: [
          { content: "Read the code", priority: "medium", status: "completed" },
          { content: "Change it", priority: "medium", status: "in_progress" },
          { content: "Test it", priority: "medium", status: "pending" },
        ],
      })
      await update({ sessionUpdate: "usage_update", used: 170000, size: 200000, cost: { amount: 0.5, currency: "USD" } })
      await say("Planned.")
      return { stopReason: "end_turn" }
    }

    if (text === "kiro-usage") {
      const info = (kiro) =>
        client.notify(acp.methods.client.session.update, {
          sessionId: params.sessionId,
          update: { sessionUpdate: "session_info_update", _meta: { kiro } },
        })
      await info({ kind: "context_usage", usagePercentage: 12.5 })
      await info({ kind: "session_usage", credits: [{ usage: 0.25, unit: "credit" }] })
      await say("Counted.")
      return { stopReason: "end_turn" }
    }

    if (text === "env") {
      await say(`FAKE_AGENT_ENV=${process.env.FAKE_AGENT_ENV ?? "(unset)"}`)
      return { stopReason: "end_turn" }
    }
    if (text === "tools") {
      const update = (u) =>
        client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u })
      await update({
        sessionUpdate: "tool_call",
        toolCallId: "t9",
        title: "Running: cat nope.txt",
        kind: "execute",
        rawInput: { command: "cat nope.txt" },
      })
      await update({
        sessionUpdate: "tool_call_update",
        toolCallId: "t9",
        content: [{ type: "content", content: { type: "text", text: "cat: nope.txt: missing\n" } }],
      })
      await update({
        sessionUpdate: "tool_call_update",
        toolCallId: "t9",
        status: "completed",
        rawOutput: {
          items: [{ Json: { exit_status: "exit status: 1", stdout: "", stderr: "cat: nope.txt: missing\n" } }],
        },
      })
      await say("The file is missing.")
      return { stopReason: "end_turn" }
    }

    // Like Kiro: a file edit whose permission request has no diff, only the tool's parameters
    // (in the tool call before it).
    if (text === "propose") {
      const file = path.join(process.cwd(), "propose.txt")
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "e1",
          title: "Replace in File",
          kind: "edit",
          status: "pending",
          rawInput: { path: file, oldStr: "two", newStr: "TWO" },
        },
      })
      const response = await client.request(acp.methods.client.session.requestPermission, {
        sessionId: params.sessionId,
        toolCall: { toolCallId: "e1", title: "Replace in File" },
        options: [
          { optionId: "allow_once", name: "Yes", kind: "allow_once" },
          { optionId: "reject_once", name: "No", kind: "reject_once" },
        ],
      })
      await say(`outcome: ${response.outcome.outcome === "selected" ? response.outcome.optionId : "cancelled"}`)
      return { stopReason: "end_turn" }
    }

    // Like an agent that writes a file and keeps working for a moment afterwards.
    // "shell-in /abs/dir": a shell command that writes a file in that folder; the tool call names
    // only the command (as Claude Code's Bash and Kiro's execute_bash do).
    if (text.startsWith("shell-in ") || text.startsWith("shell-look ") || text.startsWith("shell-write ")) {
      const look = text.startsWith("shell-look ")
      // shell-write: a heredoc to an absolute path, as agents write documents with a shell.
      const writeTo = text.startsWith("shell-write ") ? text.slice("shell-write ".length) : null
      const dir = writeTo ? path.dirname(writeTo) : text.slice(text.indexOf(" ") + 1)
      const update = (u) =>
        client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u })
      const rawInput = {
        command: writeTo ? `cat > ${writeTo} <<'EOF'\nx\nEOF` : look ? `ls ${dir}` : `cd ${dir} && echo x > shell.txt`,
      }
      await update({ sessionUpdate: "tool_call", toolCallId: "sh1", title: "Bash", kind: "execute", status: "in_progress", rawInput })
      if (!look) writeFileSync(writeTo ?? path.join(dir, "shell.txt"), "x\n")
      await update({ sessionUpdate: "tool_call_update", toolCallId: "sh1", status: "completed", rawInput })
      await say("done")
      return { stopReason: "end_turn" }
    }

    // "shell-run {command, write, fail, reply}": a shell command that writes `write` (relative to the
    // working directory), which `command` may not name; `fail`: it exits with an error; `reply`: what is said.
    if (text.startsWith("shell-run ")) {
      const { command, write, fail, reply } = JSON.parse(text.slice("shell-run ".length))
      const update = (u) =>
        client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u })
      const rawInput = { command }
      await update({ sessionUpdate: "tool_call", toolCallId: "sr1", title: "Bash", kind: "execute", status: "in_progress", rawInput })
      if (write) writeFileSync(path.resolve(process.cwd(), write), "x\n")
      await update({ sessionUpdate: "tool_call_update", toolCallId: "sr1", status: fail ? "failed" : "completed", rawInput })
      await say(reply ?? "done")
      return { stopReason: "end_turn" }
    }

    // "read-file /abs/file": a read tool call on that file (Claude Code's Read, Kiro's fs_read).
    if (text.startsWith("read-file ")) {
      const file = text.slice("read-file ".length)
      const update = (u) =>
        client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u })
      await update({ sessionUpdate: "tool_call", toolCallId: "r1", title: "Read", kind: "read", status: "in_progress", locations: [{ path: file }] })
      await update({ sessionUpdate: "tool_call_update", toolCallId: "r1", status: "completed" })
      await say("read")
      return { stopReason: "end_turn" }
    }

    // "write-to /abs/file": an edit outside the folder, reported with a diff on its absolute path.
    if (text.startsWith("write-to ")) {
      const file = text.slice("write-to ".length)
      const update = (u) =>
        client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u })
      await update({ sessionUpdate: "tool_call", toolCallId: "w2", title: "Write File", kind: "edit", status: "in_progress" })
      writeFileSync(file, "far\n")
      await update({
        sessionUpdate: "tool_call_update",
        toolCallId: "w2",
        status: "completed",
        content: [{ type: "diff", path: file, oldText: null, newText: "far\n" }],
      })
      await say("written")
      return { stopReason: "end_turn" }
    }

    if (text === "write") {
      const update = (u) =>
        client.notify(acp.methods.client.session.update, { sessionId: params.sessionId, update: u })
      await update({ sessionUpdate: "tool_call", toolCallId: "w1", title: "Write File", kind: "edit", status: "in_progress" })
      writeFileSync(path.join(process.cwd(), "agent-written.txt"), "one\ntwo\n")
      await update({ sessionUpdate: "tool_call_update", toolCallId: "w1", status: "completed" })
      await sleep(1000)
      await say("written")
      return { stopReason: "end_turn" }
    }

    if (text === "slow") {
      for (let i = 1; i <= 40; i++) {
        if (cancelled) return { stopReason: "cancelled" }
        await say(`chunk ${i} `)
        await sleep(50)
      }
      return { stopReason: "end_turn" }
    }
    if (text === "crash") process.exit(3)
    // Like Kiro, metadata during every prompt (before the reply).
    if (!plain) await client.notify("_kiro.dev/metadata", metadata(params.sessionId))

    if (text === "permission" || text === "permission-withdraw" || text === "permission-mcp") {
      const mcp = text === "permission-mcp"
      const toolCall = { toolCallId: "t1", title: "Running: echo hi", rawInput: { command: "echo hi" } }
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "tool_call",
          kind: mcp ? "other" : "execute",
          _meta: mcp ? { claudeCode: { toolName: "mcp__jira__create_issue" } } : { kiro: { toolName: "shell" } },
          ...toolCall,
        },
      })
      const withdraw = new AbortController()
      if (text === "permission-withdraw") setTimeout(() => withdraw.abort(), 100)
      let outcome
      try {
        const response = await client.request(
          acp.methods.client.session.requestPermission,
          {
            sessionId: params.sessionId,
            toolCall,
            options: [
              { optionId: "allow_once", name: "Yes", kind: "allow_once" },
              { optionId: "allow_always", name: "Always", kind: "allow_always" },
              { optionId: "reject_once", name: "No", kind: "reject_once" },
            ],
          },
          { cancellationSignal: withdraw.signal }
        )
        outcome = response.outcome.outcome === "selected"
          ? `selected ${response.outcome.optionId}`
          : "cancelled"
      } catch {
        outcome = "withdrawn"
      }
      if (cancelled) return { stopReason: "cancelled" }
      if (outcome !== "selected allow_once" && outcome !== "selected allow_always") {
        // Like Kiro: the denied call fails, renamed to its bare tool name.
        await client.notify(acp.methods.client.session.update, {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: "tool_call_update",
            toolCallId: "t1",
            status: "failed",
            title: "shell",
            content: [{ type: "content", content: { type: "text", text: "User denied tool execution" } }],
          },
        })
      }
      await say(`outcome: ${outcome}`)
      return { stopReason: "end_turn" }
    }

    const dirs = extraDirs.get(params.sessionId)
    const details = `session ${params.sessionId}, cwd ${process.cwd()}, agent ${agent}, model ${model}, effort ${EFFORTS[model].length ? effort : "none"}${dirs ? `, dirs ${dirs.join("|")}` : ""}`
    const reply = ["echo: ", `${text} (${details})`]
    const saved = v3 && loadStore()[params.sessionId]
    const userId = `u${process.pid}-${nextMessage++}`
    const replyId = `a${process.pid}-${nextMessage++}`
    if (forkStyle === "kiro") {
      // Like Kiro: the message's id, live only.
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: { sessionUpdate: "session_info_update", _meta: { kiro: { kind: "user_message_id_assigned", userMessageId: userId } } },
      })
    }
    if (saved && saved.title === "New Session") {
      saved.title = text
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: { sessionUpdate: "session_info_update", title: text },
      })
    }
    for (const chunk of reply) {
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: chunk },
          ...(forkStyle === "cursors" ? { messageId: replyId } : {}),
        },
      })
    }
    if (saved) {
      saved.history.push({ role: "user", text, id: userId }, { role: "agent", text: reply.join(""), id: replyId })
      saved.updatedAt = new Date().toISOString()
      saveSession(saved)
    }
    // Like Claude Code's adapter: the end of the turn is a cursor, before the answer.
    if (forkStyle === "cursors" && cursorsDeclared) {
      await cursor(client, params.sessionId, `end:${replyId}`, { type: "agent_message", messageId: replyId, position: "after" })
    }
    return { stopReason: "end_turn" }
  })

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))

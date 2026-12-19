/**
 * The hand-over of a conversation to another agent (a switch of connector): the stored
 * transcript, rendered as plain text for the first prompt the new agent gets. The new agent has
 * no history of it, and the agents' own history formats are private, so what it is told is
 * Tango's own connector-independent record (transcript-store.ts).
 *
 * Left out: the agents' reasoning, the output of a tool call longer than MAX_OUTPUT_CHARS (the
 * line says so), the conversations of subagents (their result is kept), images (marked) and the
 * blocks of a reply the UI turns into buttons or the title. Nothing else is cut: the whole
 * conversation is told, however long it is.
 */

type Message = Record<string, unknown> & { type: string }

/** A shell command, a path or a title in a tool line. */
const MAX_LINE_CHARS = 200
/** The output of a tool call is told only when it is no longer than this. */
export const MAX_OUTPUT_CHARS = 5000
/** A subagent's result. */
const MAX_RESULT_CHARS = 400

/** The notes Tango puts before a prompt (see choicesNote and folderNote in agent-socket.ts). */
// my-code-context: the tag before the rename to Tango, still in older sessions.
const NOTES = /^(?:<(tango|my-code)-context>[\s\S]*?<\/\1-context>\s*)+/
/** Blocks of a reply that the UI shows as a title or quick replies, not as text. */
const UI_BLOCKS = /^```(?:title|replies)[^\n]*\n[\s\S]*?^```[ \t]*$\n?/gm

/** Text from the conversation cannot close or open the note it is put in. */
const plain = (text: string) => text.replace(/<(\/?)(tango|my-code)-context>/g, "‹$1$2-context›")

/** `text` in one line of at most `max` characters. */
function oneLine(text: string, max = MAX_LINE_CHARS) {
  const line = text.replace(/\s+/g, " ").trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

/** The lines of a text; a final line break does not start another. */
const lines = (text: unknown) => (typeof text === "string" && text ? text.replace(/\n$/, "").split("\n").length : 0)
const str = (value: unknown) => (typeof value === "string" ? value : "")

/** What a tool call output: the text, indented below its line; a long one is only mentioned. */
function outputBlock(call: Message) {
  const output = str(call.output).trimEnd()
  if (!output.trim()) return ""
  if (output.length > MAX_OUTPUT_CHARS) return `\n    [output of ${output.length} characters left out]`
  return `\n${output.replace(/^/gm, "    ")}`
}

/** A tool call: a line for what it did, then its output. */
export function toolLine(call: Message) {
  const kind = str(call.kind)
  const command = str(call.command)
  const failed = call.status === "failed"
  const diffs = Array.isArray(call.diffs) ? (call.diffs as Array<Record<string, unknown>>) : []
  let line: string
  if (command) {
    const code = typeof call.exitCode === "number" ? `, exit ${call.exitCode}` : ""
    const description = str(call.description)
    line = `ran \`${oneLine(command)}\`${description ? ` (${oneLine(description, 100)})` : ""}${failed && !code ? ", failed" : code}`
  } else if (diffs.length > 0) {
    const shown = diffs.slice(0, 3).map((d) => {
      const path = oneLine(str(d.path))
      return d.oldText === null || d.oldText === undefined
        ? `created ${path} (${lines(d.newText)} lines)`
        : `edited ${path} (+${lines(d.newText)} -${lines(d.oldText)} lines)`
    })
    const more = diffs.length > 3 ? `, and ${diffs.length - 3} more files` : ""
    line = shown.join(", ") + more + (failed ? ", failed" : "")
  } else if (kind === "read" && str(call.path)) {
    line = `read ${oneLine(str(call.path))}${failed ? ", failed" : ""}`
  } else {
    const label = str(call.tool) || kind
    const title = oneLine(str(call.title))
    line = `${label && label !== title ? `${label}: ` : ""}${title}${failed ? ", failed" : ""}`
  }
  return `[tool] ${line}${outputBlock(call)}`
}

/** What a subagent was asked and what it answered. */
function subagentLine(info: Message) {
  const name = oneLine(str(info.title) || str(info.description) || "subagent", 100)
  const result = str(info.result)
  return `[subagent] ${name}${result ? `: ${oneLine(result, MAX_RESULT_CHARS)}` : ""}`
}

interface Block {
  turn: number
  text: string
  /** A user message (a following image joins it). */
  user?: boolean
}

/** The record: the blocks of the conversation, by turn (a turn starts with the user's message). */
function blocks(messages: ReadonlyArray<Message>): Block[] {
  const out: Block[] = []
  let turn = -1
  for (const message of messages) {
    // The conversation of a subagent is not part of this one.
    if (message.subagent) continue
    const last = out.at(-1)
    switch (message.type) {
      case "user_text":
      case "queued_sent": {
        const text = str(message.text).replace(NOTES, "").trim()
        const images = Array.isArray(message.images) ? message.images.length : 0
        const marks = " [image]".repeat(images)
        if (!text && !marks) break
        if (!last?.user) turn++
        out.push({ turn, user: true, text: `User: ${plain(text)}${marks}` })
        break
      }
      case "user_image":
        if (last?.user) last.text += " [image]"
        else out.push({ turn: ++turn, user: true, text: "User: [image]" })
        break
      case "agent_text": {
        const text = str(message.text).replace(UI_BLOCKS, "").trim()
        if (text) out.push({ turn: Math.max(turn, 0), text: `Assistant: ${plain(text)}` })
        break
      }
      case "tool_call":
        out.push({ turn: Math.max(turn, 0), text: plain(toolLine(message)) })
        break
      case "subagent":
        // A nested one is part of its parent's result.
        if (!message.parent) out.push({ turn: Math.max(turn, 0), text: plain(subagentLine(message)) })
        break
      case "turn_end":
        if (message.stopReason === "cancelled") {
          out.push({ turn: Math.max(turn, 0), text: "[the user stopped the reply here]" })
        }
        break
      case "agent_switched":
        out.push({ turn: Math.max(turn, 0), text: `[the conversation moved to ${oneLine(plain(str(message.name)), 60)} here]` })
        break
    }
  }
  return out
}

/**
 * The note put before the first prompt of the agent that takes the conversation over. `messages`
 * is the conversation so far (compactTranscript), without the new prompt. Empty if there is
 * nothing to tell. Hidden in replayed history like the other notes (web/src/lib/agent.ts).
 */
export function handoverNote(messages: ReadonlyArray<Message>, { from, to }: { from: string; to: string }) {
  const all = blocks(messages)
  if (all.length === 0) return ""
  const record = all.map((b) => b.text).join("\n")
  return (
    `<tango-context>This conversation was held with ${plain(from)} until now. You are ${plain(to)} and ` +
    "continue it. This is a plain-text record of it so far. Reasoning is left out, and so is the " +
    `output of a tool call longer than ${MAX_OUTPUT_CHARS} characters. Take the files on disk as the current state, not what the ` +
    "record says about them, and do not redo work it shows as done. The user's new message " +
    `follows after this record.\n\n${record}</tango-context>\n\n`
  )
}

import { randomUUID } from "node:crypto"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { gunzip, gzip } from "node:zlib"

import { DATA_DIR } from "./data-dir.js"

/** Where the transcripts are kept: one gzip-compressed JSON file per session. */
export const DEFAULT_TRANSCRIPTS_DIR = path.join(DATA_DIR, "transcripts")

const VERSION = 1
/** At most this much of a tool call's output is kept (its end is cut). */
export const MAX_OUTPUT_CHARS = 20_000
/** At most this much of each side of a tool call's diff is kept. */
export const MAX_DIFF_CHARS = 50_000

type Message = Record<string, unknown> & { type: string }

/** The messages of a conversation that show it again; the rest (permission cards, errors) are not kept. */
const KEPT = new Set([
  "user_text",
  "user_image",
  "agent_text",
  "agent_thought",
  "queued_sent",
  "tool_call",
  "subagent",
  "turn_end",
  "fork_point",
  "agent_switched",
])
/** Streamed in chunks: a run of chunks is kept as one message. */
const TEXT = new Set(["agent_text", "agent_thought", "user_text"])

const cut = (text: unknown, max: number) => (typeof text === "string" && text.length > max ? text.slice(0, max) : text)

/**
 * The messages to keep of a conversation's log (the ones sent to show it), small: only the kept
 * types; a run of text chunks as one message; a tool call or subagent once, in the place it
 * first appeared, in its last state; tool output and diffs cut to their limits.
 */
export function compactTranscript(log: ReadonlyArray<Record<string, unknown>>): Message[] {
  const out: Message[] = []
  // The place in `out` of each tool call and subagent, by id.
  const placed = new Map<string, number>()
  for (const raw of log) {
    const message = raw as Message
    if (!KEPT.has(message.type)) continue
    const last = out.at(-1)
    if (
      TEXT.has(message.type) &&
      last?.type === message.type &&
      last.subagent === message.subagent &&
      !last.images &&
      !message.images
    ) {
      out[out.length - 1] = { ...last, text: String(last.text ?? "") + String(message.text ?? "") }
      continue
    }
    if (message.type === "tool_call" || message.type === "subagent") {
      const key = `${message.type}:${String(message.subagent ?? "")}:${String(message.id)}`
      let kept: Message = message
      if (message.type === "tool_call") {
        const output = String(message.output ?? "")
        const diffs = Array.isArray(message.diffs) ? (message.diffs as Array<Record<string, unknown>>) : []
        const long =
          output.length > MAX_OUTPUT_CHARS ||
          diffs.some((d) => String(d.oldText ?? "").length > MAX_DIFF_CHARS || String(d.newText ?? "").length > MAX_DIFF_CHARS)
        if (long) {
          kept = {
            ...message,
            output: cut(output, MAX_OUTPUT_CHARS),
            diffs: diffs.map((d) => ({ ...d, oldText: cut(d.oldText, MAX_DIFF_CHARS), newText: cut(d.newText, MAX_DIFF_CHARS) })),
            truncated: true,
          }
        }
      }
      const at = placed.get(key)
      if (at === undefined) {
        placed.set(key, out.length)
        out.push(kept)
      } else out[at] = kept
      continue
    }
    out.push(message)
  }
  return out
}

/**
 * The number of user messages of the session's own conversation (not its subagents'): a user
 * message may come in several chunks, and an image goes with the text around it.
 */
export function userTurns(messages: ReadonlyArray<Record<string, unknown>>): number {
  let turns = 0
  let inUser = false
  for (const message of messages) {
    if (message.subagent !== undefined) continue
    const user = message.type === "user_text" || message.type === "user_image" || message.type === "queued_sent"
    if (user && (!inUser || message.type === "queued_sent")) turns++
    inUser = user && message.type !== "queued_sent"
  }
  return turns
}

/**
 * A copy of each session's conversation, to show it at once when the session is opened, before
 * its agent has started and replayed it. Written after each turn and after each opening.
 */
export class TranscriptStore {
  /** The last write of each file, still going: writes go in order, and a read waits for them. */
  private readonly writing = new Map<string, Promise<void>>()

  constructor(private readonly dir: string = DEFAULT_TRANSCRIPTS_DIR) {}

  private file(connectorId: string, sessionId: string) {
    return path.join(this.dir, encodeURIComponent(connectorId), `${encodeURIComponent(sessionId)}.json.gz`)
  }

  /** The stored messages; null when there is none or it cannot be read. */
  async read(connectorId: string, sessionId: string): Promise<Message[] | null> {
    const file = this.file(connectorId, sessionId)
    await this.writing.get(file)
    try {
      const data = JSON.parse((await promisify(gunzip)(await readFile(file))).toString("utf8"))
      return data?.version === VERSION && Array.isArray(data.messages) ? data.messages : null
    } catch {
      return null
    }
  }

  /** Stores a conversation's log (compacted); atomic, readable only by the user. */
  write(connectorId: string, sessionId: string, log: ReadonlyArray<Record<string, unknown>>): Promise<void> {
    const file = this.file(connectorId, sessionId)
    // Taken now: the log goes on growing meanwhile.
    const json = JSON.stringify({ version: VERSION, messages: compactTranscript(log) })
    const write = async () => {
      const body = await promisify(gzip)(json)
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
      const temp = `${file}.${randomUUID()}.tmp`
      await writeFile(temp, body, { mode: 0o600 })
      await rename(temp, file)
    }
    const done = (this.writing.get(file) ?? Promise.resolve()).then(write, write)
    const settled = done.catch(() => {})
    this.writing.set(file, settled)
    void settled.then(() => {
      if (this.writing.get(file) === settled) this.writing.delete(file)
    })
    return done
  }

  async remove(connectorId: string, sessionId: string) {
    const file = this.file(connectorId, sessionId)
    await this.writing.get(file)
    await rm(file, { force: true })
  }
}

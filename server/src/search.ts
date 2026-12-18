import { createReadStream } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { createInterface } from "node:readline"

import { uiId, type StoredSession } from "./session-store.js"

/** Where the agents keep the history of their sessions. */
export interface HistoryRoots {
  /** Kiro: `<folder id>/<session id>/messages.jsonl` (V3) or `cli/<session id>.jsonl` (V2). */
  kiro: string
  /** Claude Code: `<folder name>/<id>.jsonl` per session. */
  claude: string
}

export const DEFAULT_HISTORY_ROOTS: HistoryRoots = {
  kiro: path.join(os.homedir(), ".kiro", "sessions"),
  claude: path.join(os.homedir(), ".claude", "projects"),
}

/** A session whose messages contain the search text. */
export interface ContentHit {
  connectorId: string
  sessionId: string
  /** Who wrote the first match. */
  role: "user" | "agent"
  /** The first match with some text around it, on one line. */
  snippet: string
  /** How many messages contain the text. */
  matches: number
}

/** Fewest characters a search takes (shorter ones match nearly everything). */
export const MIN_QUERY_LENGTH = 2
/** Most sessions returned. */
const MAX_HITS = 30
/** History files above this size are skipped (a search reads them whole). */
const MAX_FILE_SIZE = 100 * 1024 * 1024
/** Characters kept before and after the match in a snippet. */
const CONTEXT = 50
/** Sessions read at the same time. */
const CONCURRENCY = 8

/** The notes Tango puts before a prompt (see choicesNote and folderNote in agent-socket.ts). */
// my-code-context: the tag before the rename to Tango, still in older sessions.
const NOTES = /^(?:<(tango|my-code)-context>[\s\S]*?<\/\1-context>\s*)+/

interface Message {
  role: "user" | "agent"
  text: string
}

/** The text of one line of a history file, if the line is a message with text. */
export function messageOf(connectorId: string, line: string): Message | null {
  let value: any
  try {
    value = JSON.parse(line)
  } catch {
    return null
  }
  let role: Message["role"]
  let parts: unknown
  if (connectorId === "kiro" && value?.payload) {
    // Kiro V3: the user's text, and what the agent says (not its reasoning).
    const payload = value.payload
    if (payload.type === "user") role = "user"
    else if (payload.type === "assistant" && payload.operationType === "Say") role = "agent"
    else return null
    parts = [payload.content]
  } else if (connectorId === "kiro") {
    if (value?.kind === "Prompt") role = "user"
    else if (value?.kind === "AssistantMessage") role = "agent"
    else return null
    parts = value.data?.content?.filter((part: any) => part?.kind === "text").map((part: any) => part.data)
  } else {
    if (value?.isSidechain) return null
    if (value?.type === "user") role = "user"
    else if (value?.type === "assistant") role = "agent"
    else return null
    const content = value.message?.content
    parts =
      typeof content === "string"
        ? [content]
        : Array.isArray(content)
          ? content.filter((part: any) => part?.type === "text").map((part: any) => part.text)
          : []
  }
  if (!Array.isArray(parts)) return null
  let text = parts.filter((part): part is string => typeof part === "string").join("\n")
  if (role === "user") text = text.replace(NOTES, "")
  return text.trim() ? { role, text } : null
}

/** Claude Code names a session's folder like the path with every other character a "-". */
const claudeFolderName = (folder: string) => folder.replace(/[^a-zA-Z0-9]/g, "-")

async function exists(file: string) {
  return (await stat(file).catch(() => null))?.isFile() ?? false
}

/** The history file of a stored session, or null if the agent has none (any more). */
async function historyFile(
  session: StoredSession,
  roots: HistoryRoots,
  claudeFolders: () => Promise<string[]>,
  kiroFolders: () => Promise<Map<string, string>>
) {
  const name = `${session.sessionId}.jsonl`
  if (session.connectorId === "kiro") {
    // V3 keeps a session in a folder named by something else than the session (its workspace).
    const v3 = (await kiroFolders()).get(session.sessionId)
    if (v3) return v3
    const file = path.join(roots.kiro, "cli", name)
    return (await exists(file)) ? file : null
  }
  if (session.connectorId !== "claude") return null
  for (const folder of new Set([session.cwd, session.createdIn])) {
    const file = path.join(roots.claude, claudeFolderName(folder), name)
    if (await exists(file)) return file
  }
  // The session was moved or the folder name is spelt differently: look in every folder.
  for (const folder of await claudeFolders()) {
    const file = path.join(roots.claude, folder, name)
    if (await exists(file)) return file
  }
  return null
}

/** Kiro V3's history files by session id: one folder per workspace holds a folder per session. */
async function kiroV3Files(root: string) {
  const files = new Map<string, string>()
  const folders = await readdir(root, { withFileTypes: true }).catch(() => [])
  await Promise.all(
    folders
      .filter((folder) => folder.isDirectory() && folder.name !== "cli")
      .map(async (folder) => {
        const sessions = await readdir(path.join(root, folder.name)).catch(() => [])
        for (const id of sessions) files.set(id, path.join(root, folder.name, id, "messages.jsonl"))
      })
  )
  return files
}

/** A line of text around the first match. */
function snippetAround(text: string, index: number, length: number) {
  const start = Math.max(0, index - CONTEXT)
  const end = Math.min(text.length, index + length + CONTEXT)
  const piece = text.slice(start, end).replace(/\s+/g, " ").trim()
  return (start > 0 ? "…" : "") + piece + (end < text.length ? "…" : "")
}

/** Reads one history file for the text. Null if no message has it. */
async function searchFile(
  file: string,
  session: StoredSession,
  needle: string,
  plain: boolean
): Promise<ContentHit | null> {
  const size = (await stat(file).catch(() => null))?.size ?? Infinity
  if (size > MAX_FILE_SIZE) return null
  let hit: ContentHit | null = null
  const lines = createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      // A cheap check before parsing: JSON writes plain ASCII text as it is. (Quotes, backslashes
      // and other characters are escaped, so a search for those parses every line.)
      if (plain && !line.toLowerCase().includes(needle)) continue
      const message = messageOf(session.connectorId, line)
      if (!message) continue
      const index = message.text.toLowerCase().indexOf(needle)
      if (index === -1) continue
      if (hit) hit.matches++
      else
        hit = {
          connectorId: session.connectorId,
          sessionId: uiId(session),
          role: message.role,
          snippet: snippetAround(message.text, index, needle.length),
          matches: 1,
        }
    }
  } catch {
    // Unreadable (removed meanwhile): whatever was found so far stands.
  } finally {
    lines.close()
  }
  return hit
}

/**
 * Searches the messages of the stored sessions in the agents' own history files, newest session
 * first. Case-insensitive; each session appears once, with its first match.
 */
export async function searchContent(
  sessions: StoredSession[],
  query: string,
  roots: HistoryRoots = DEFAULT_HISTORY_ROOTS
): Promise<ContentHit[]> {
  const needle = query.trim().toLowerCase()
  if (needle.length < MIN_QUERY_LENGTH) return []
  const plain = /^[\x20-\x21\x23-\x5b\x5d-\x7e]+$/.test(needle)
  let folders: Promise<string[]> | undefined
  const claudeFolders = () => (folders ??= readdir(roots.claude).catch(() => []))
  let kiro: Promise<Map<string, string>> | undefined
  const kiroFolders = () => (kiro ??= kiroV3Files(roots.kiro))
  const ordered = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const found: Array<ContentHit | null> = new Array(ordered.length).fill(null)
  let next = 0
  const worker = async () => {
    while (next < ordered.length) {
      const index = next++
      const session = ordered[index]
      const file = await historyFile(session, roots, claudeFolders, kiroFolders)
      if (file) found[index] = await searchFile(file, session, needle, plain)
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ordered.length) }, worker))
  return found.filter((hit): hit is ContentHit => hit !== null).slice(0, MAX_HITS)
}

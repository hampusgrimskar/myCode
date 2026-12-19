import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import { DATA_DIR } from "./data-dir.js"

import type { MessageId, Usage } from "./acp-session.js"

/** Where the sessions started in Tango are kept. */
export const DEFAULT_SESSIONS_FILE = path.join(DATA_DIR, "sessions.json")

/**
 * A session started in Tango. The agent keeps the conversation itself (history, context); this
 * is what the sidebar needs without starting the agent.
 */
export interface StoredSession {
  connectorId: string
  sessionId: string
  /** Where it opens: the folder it was created in, or the one it was last moved to. */
  cwd: string
  /** Where it was created. The agent's context names this folder (see folderNote). */
  createdIn: string
  /** The project's extra folders when it was created: its agent's context names these. */
  createdWith?: string[]
  /** From a ```title block of a reply, or the user's own; null until one of them names it. */
  title: string | null
  /** ISO 8601 time of the last turn. */
  updatedAt: string
  /** The user named it: the agent's titles no longer replace it. */
  renamed?: boolean
  /** How full its context window was last (agents report it only during a reply). */
  usage?: Usage
  /** The opening of its last reply (reply-preview.ts), if it had prose. */
  preview?: string
  /** The git branch of its folder when its last turn ended; null outside a repository. */
  branch?: string | null
  /** Kiro's ids of its user messages, to fork it at one (see MessageId in acp-session.ts). */
  messageIds?: MessageId[]
  /** Roots of the repositories its agent changed files in (more may be under its folder). */
  repos?: string[]
  /** The files of its Files panel: what its agent wrote or read, and what the user pinned. */
  files?: WorkFile[]
  /** A turn ended while the user was in another session, and it has not been opened since. */
  unread?: boolean
  /**
   * The id the UI knows the session by: the agent session id it was created with. It stays when
   * the session moves to another agent (and so gets another agent session id). Older entries
   * have none: their own agent session id is it (see uiId).
   */
  tangoId?: string
  /**
   * It moved from another agent: the first part of its conversation is in the transcript only, the
   * agent's own history starts at the switch.
   */
  switched?: boolean
  /**
   * The name of the agent that held the conversation before it moved: its new agent has not been
   * told the conversation yet (see handover.ts). Removed once it has.
   */
  handoverFrom?: string
}

/** A file of a session's working set (absolute path). Older entries are plain paths: written. */
export interface WorkFile {
  path: string
  written?: boolean
  /** It did not exist before the agent wrote it. */
  created?: boolean
  read?: boolean
  pinned?: boolean
}

/** The id the UI knows a stored session by. */
export const uiId = (session: Pick<StoredSession, "sessionId" | "tangoId">) => session.tangoId ?? session.sessionId

const key = (connectorId: string, sessionId: string) => `${connectorId}\u0000${sessionId}`

function isStoredSession(value: unknown): value is StoredSession {
  const s = value as StoredSession | null
  return (
    typeof s?.connectorId === "string" &&
    typeof s.sessionId === "string" &&
    typeof s.cwd === "string" &&
    typeof s.createdIn === "string" &&
    (s.title === null || typeof s.title === "string") &&
    typeof s.updatedAt === "string"
  )
}

/**
 * The sessions started in Tango, in one JSON file shared by all connections of the server.
 * Writes are atomic and in order; the file is readable only by the user.
 */
export class SessionStore {
  private sessions: Promise<Map<string, StoredSession>> | undefined
  private writing = Promise.resolve()

  constructor(private readonly file: string = DEFAULT_SESSIONS_FILE) {}

  private load() {
    this.sessions ??= readFile(this.file, "utf8")
      .then((text) => {
        const parsed = JSON.parse(text) as { sessions?: unknown }
        const list = Array.isArray(parsed?.sessions) ? parsed.sessions.filter(isStoredSession) : []
        return new Map(list.map((s) => [key(s.connectorId, s.sessionId), s]))
      })
      .catch(() => new Map<string, StoredSession>()) // missing or unreadable: none yet
    return this.sessions
  }

  /** All stored sessions, newest first. */
  async list(): Promise<StoredSession[]> {
    const sessions = [...(await this.load()).values()]
    return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(connectorId: string, sessionId: string): Promise<StoredSession | undefined> {
    return (await this.load()).get(key(connectorId, sessionId))
  }

  /** The stored session the UI knows by this id (see uiId). */
  async findByUiId(id: string): Promise<StoredSession | undefined> {
    return [...(await this.load()).values()].find((s) => uiId(s) === id)
  }

  /** Adds the session if it is not stored yet; returns true if it was added. */
  async add(session: StoredSession) {
    const sessions = await this.load()
    const k = key(session.connectorId, session.sessionId)
    if (sessions.has(k)) return false
    sessions.set(k, { ...session })
    await this.save(sessions)
    return true
  }

  /** Changes a stored session; returns false if it is not stored. */
  async update(
    connectorId: string,
    sessionId: string,
    changes: Partial<
      Pick<
        StoredSession,
        "cwd" | "title" | "updatedAt" | "renamed" | "usage" | "preview" | "branch" | "messageIds" | "repos" | "files" | "unread" | "handoverFrom"
      >
    >
  ) {
    const sessions = await this.load()
    const stored = sessions.get(key(connectorId, sessionId))
    if (!stored) return false
    Object.assign(stored, changes)
    await this.save(sessions)
    return true
  }

  /**
   * Moves a stored session to another agent session (a switch of connector): it keeps its title,
   * preview, repositories and files, but not what belongs to the old agent (usage, message ids).
   * Returns false if it is not stored or the new one is.
   */
  async replace(
    connectorId: string,
    sessionId: string,
    next: Pick<StoredSession, "connectorId" | "sessionId" | "cwd" | "createdIn" | "createdWith" | "handoverFrom">
  ) {
    const sessions = await this.load()
    const stored = sessions.get(key(connectorId, sessionId))
    const target = key(next.connectorId, next.sessionId)
    if (!stored || sessions.has(target)) return false
    sessions.delete(key(connectorId, sessionId))
    const { usage: _usage, messageIds: _messageIds, createdWith: _createdWith, ...kept } = stored
    sessions.set(target, { ...kept, ...next, tangoId: uiId(stored), switched: true })
    await this.save(sessions)
    return true
  }

  /** Forgets a session; returns false if it is not stored. */
  async remove(connectorId: string, sessionId: string) {
    const sessions = await this.load()
    if (!sessions.delete(key(connectorId, sessionId))) return false
    await this.save(sessions)
    return true
  }

  private async save(sessions: Map<string, StoredSession>) {
    const write = async () => {
      await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 })
      const temp = `${this.file}.${process.pid}.tmp`
      const text = JSON.stringify({ sessions: [...sessions.values()] }, null, 2) + "\n"
      await writeFile(temp, text, { mode: 0o600 })
      await rename(temp, this.file)
    }
    this.writing = this.writing.then(write, write)
    await this.writing
  }
}

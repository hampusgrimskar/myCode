import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import type { Choice } from "./acp-session.js"

/** Where the agents' model lists are kept. */
export const DEFAULT_MODELS_FILE = path.join(os.homedir(), ".my-code", "models.json")

/** The models an agent offered the last time MyCode asked it. */
export interface ModelList {
  models: Choice[]
  /** ISO 8601 time the agent reported them. */
  updatedAt: string
}

function isChoice(value: unknown): value is Choice {
  const c = value as Choice | null
  return typeof c?.id === "string" && typeof c.name === "string"
}

/**
 * The model list of each agent (by connector id), so the settings can show every agent's models
 * without starting them. Saved whenever a session reports a list that differs from the saved one.
 * Writes are atomic and in order; the file is readable only by the user.
 */
export class ModelCache {
  private lists: Promise<Map<string, ModelList>> | undefined
  private writing = Promise.resolve()

  constructor(private readonly file: string = DEFAULT_MODELS_FILE) {}

  private load() {
    this.lists ??= readFile(this.file, "utf8")
      .then((text) => {
        const parsed = JSON.parse(text) as { agents?: Record<string, unknown> } | null
        const lists = new Map<string, ModelList>()
        for (const [id, value] of Object.entries(parsed?.agents ?? {})) {
          const list = value as Partial<ModelList> | null
          if (!Array.isArray(list?.models) || typeof list.updatedAt !== "string") continue
          lists.set(id, { models: list.models.filter(isChoice), updatedAt: list.updatedAt })
        }
        return lists
      })
      .catch(() => new Map<string, ModelList>()) // missing or unreadable: none yet
    return this.lists
  }

  /** All saved lists, by connector id. */
  async all(): Promise<Record<string, ModelList>> {
    return Object.fromEntries(await this.load())
  }

  /**
   * Saves an agent's models; returns true if they differ from the saved ones. `touch`: the time is
   * updated also when they do not (the user asked the agent again).
   */
  async set(connectorId: string, models: Choice[], touch = false) {
    const lists = await this.load()
    const plain = models.map(({ id, name, description }) => (description ? { id, name, description } : { id, name }))
    const same = JSON.stringify(lists.get(connectorId)?.models) === JSON.stringify(plain)
    if (same && !touch) return false
    lists.set(connectorId, { models: plain, updatedAt: new Date().toISOString() })
    await this.save(lists)
    return !same
  }

  private async save(lists: Map<string, ModelList>) {
    const write = async () => {
      await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 })
      const temp = `${this.file}.${process.pid}.tmp`
      const text = JSON.stringify({ agents: Object.fromEntries(lists) }, null, 2) + "\n"
      await writeFile(temp, text, { mode: 0o600 })
      await rename(temp, this.file)
    }
    this.writing = this.writing.then(write, write)
    await this.writing
  }
}

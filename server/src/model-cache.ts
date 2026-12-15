import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import type { Choice } from "./acp-session.js"

/** Where the agents' model lists are kept. */
export const DEFAULT_MODELS_FILE = path.join(os.homedir(), ".my-code", "models.json")
/** Where the agents' lists of their own global agent configs are kept. */
export const DEFAULT_AGENTS_FILE = path.join(os.homedir(), ".my-code", "agents.json")

/** The values of one setting an agent offered the last time MyCode asked it. */
export interface ChoiceList {
  choices: Choice[]
  /** ISO 8601 time the agent reported them. */
  updatedAt: string
}

function isChoice(value: unknown): value is Choice {
  const c = value as Choice | null
  return typeof c?.id === "string" && typeof c.name === "string"
}

/**
 * The values of one setting of each agent (by connector id): its models, or its agent configs, so
 * the settings can show them without starting the agents. Writes are atomic and in order; the file
 * is readable only by the user.
 */
export class ChoiceCache {
  private lists: Promise<Map<string, ChoiceList>> | undefined
  private writing = Promise.resolve()

  constructor(private readonly file: string) {}

  private load() {
    this.lists ??= readFile(this.file, "utf8")
      .then((text) => {
        const parsed = JSON.parse(text) as { agents?: Record<string, unknown> } | null
        const lists = new Map<string, ChoiceList>()
        for (const [id, value] of Object.entries(parsed?.agents ?? {})) {
          // `models`: the name in models.json before agents.json existed.
          const list = value as { choices?: unknown; models?: unknown; updatedAt?: unknown } | null
          const choices = list?.choices ?? list?.models
          if (!Array.isArray(choices) || typeof list?.updatedAt !== "string") continue
          lists.set(id, { choices: choices.filter(isChoice), updatedAt: list.updatedAt })
        }
        return lists
      })
      .catch(() => new Map<string, ChoiceList>()) // missing or unreadable: none yet
    return this.lists
  }

  /** All saved lists, by connector id. */
  async all(): Promise<Record<string, ChoiceList>> {
    return Object.fromEntries(await this.load())
  }

  /**
   * Saves an agent's list; returns true if it differs from the saved one. `touch`: the time is
   * updated also when it does not (the user asked the agent again).
   */
  async set(connectorId: string, choices: Choice[], touch = false) {
    const lists = await this.load()
    const plain = choices.map(({ id, name, description }) => (description ? { id, name, description } : { id, name }))
    const same = JSON.stringify(lists.get(connectorId)?.choices) === JSON.stringify(plain)
    if (same && !touch) return false
    lists.set(connectorId, { choices: plain, updatedAt: new Date().toISOString() })
    await this.save(lists)
    return !same
  }

  private async save(lists: Map<string, ChoiceList>) {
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

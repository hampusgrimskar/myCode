import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

/** Where the folders of moved sessions are kept. */
export const DEFAULT_SESSION_FOLDERS_FILE = path.join(os.homedir(), ".my-code", "session-folders.json")

/**
 * The folder each session was last moved to, by session id. Agents keep the folder a session
 * was created in (Kiro does not change it when a session is opened somewhere else), so after the
 * user moves a session to another folder, this decides where it opens next time.
 */
export class SessionFolders {
  private folders: Promise<Record<string, string>> | undefined
  private writing = Promise.resolve()

  constructor(private readonly file: string = DEFAULT_SESSION_FOLDERS_FILE) {}

  private load() {
    this.folders ??= readFile(this.file, "utf8")
      .then((text) => {
        const parsed: unknown = JSON.parse(text)
        return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {}
      })
      .catch(() => ({})) // missing or unreadable: nothing moved yet
    return this.folders
  }

  async get(sessionId: string): Promise<string | undefined> {
    const folder = (await this.load())[sessionId]
    return typeof folder === "string" ? folder : undefined
  }

  /** Records the session's folder; written atomically, readable only by the user. */
  async set(sessionId: string, folder: string) {
    const folders = await this.load()
    folders[sessionId] = folder
    const write = async () => {
      await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 })
      const temp = `${this.file}.${process.pid}.tmp`
      await writeFile(temp, JSON.stringify(folders, null, 2) + "\n", { mode: 0o600 })
      await rename(temp, this.file)
    }
    this.writing = this.writing.then(write, write)
    await this.writing
  }
}

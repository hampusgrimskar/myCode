import { randomBytes } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

/** Where the access token is kept. Delete the file to rotate the token. */
export const DEFAULT_TOKEN_FILE = path.join(os.homedir(), ".my-code", "token")

export function generateToken(): string {
  return randomBytes(32).toString("base64url")
}

function hasCode(error: unknown, code: string) {
  return (error as NodeJS.ErrnoException | undefined)?.code === code
}

async function readExisting(file: string): Promise<string | undefined> {
  try {
    return (await readFile(file, "utf8")).trim() || undefined
  } catch (error) {
    if (hasCode(error, "ENOENT")) return undefined
    throw error
  }
}

/**
 * Returns the access token, creating it on first use. It is stored in a file readable only by
 * the current user, so it stays the same across server restarts (dev hot reload, desktop relaunch).
 */
export async function loadOrCreateToken(
  file: string = DEFAULT_TOKEN_FILE
): Promise<string> {
  const existing = await readExisting(file)
  if (existing) return existing

  const token = generateToken()
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  try {
    // "wx": fail if another process created the file in the meantime, then use theirs.
    await writeFile(file, token + "\n", { mode: 0o600, flag: "wx" })
    return token
  } catch (error) {
    if (!hasCode(error, "EEXIST")) throw error
    const created = await readExisting(file)
    if (!created) throw new Error(`Token file ${file} is empty`)
    return created
  }
}

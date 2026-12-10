import { readdir, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

/** Error with a message that is safe to show in the UI. */
export class DirectoryError extends Error {}

/**
 * Turns user input into an absolute directory path. Accepts "~" and "~/..." for the home
 * directory; anything else must be absolute. Throws DirectoryError if it is not a directory.
 */
export async function resolveDirectory(input: string): Promise<string> {
  const trimmed = input.trim()
  const expanded =
    trimmed === "~" || trimmed.startsWith("~/")
      ? path.join(os.homedir(), trimmed.slice(1))
      : trimmed
  if (!path.isAbsolute(expanded)) {
    throw new DirectoryError(`Use an absolute path (or ~): "${input}"`)
  }
  const resolved = path.resolve(expanded)
  const info = await stat(resolved).catch(() => undefined)
  if (!info) throw new DirectoryError(`Folder not found: ${resolved}`)
  if (!info.isDirectory()) throw new DirectoryError(`Not a folder: ${resolved}`)
  return resolved
}

export interface DirectoryListing {
  path: string
  /** null at the filesystem root. */
  parent: string | null
  /** Names of the subfolders, sorted; hidden (dot) folders are left out. */
  dirs: string[]
}

export async function listDirectories(input: string): Promise<DirectoryListing> {
  const dir = await resolveDirectory(input)
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => {
    throw new DirectoryError(`Cannot read folder: ${dir}`)
  })
  const dirs = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
  const parent = path.dirname(dir)
  return { path: dir, parent: parent === dir ? null : parent, dirs }
}

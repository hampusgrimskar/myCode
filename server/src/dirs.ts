import { execFile } from "node:child_process"
import { readdir, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { findRepos } from "./git.js"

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
  /** Asked for: the git repositories in the folders under it (findRepos), as absolute paths. */
  repos?: string[]
}

/** The most files listed for "@" completion. */
const MAX_FILES = 20_000

/**
 * The files of a folder, as paths relative to it, to mention in a prompt: in a repository the
 * ones git does not ignore, else all but hidden ones and node_modules.
 */
export async function listFiles(input: string): Promise<string[]> {
  const root = await resolveDirectory(input)
  const tracked = await new Promise<string[] | null>((resolve) => {
    execFile(
      "git",
      ["-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { timeout: 10_000, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout) => resolve(error ? null : stdout.split("\0").filter(Boolean))
    )
  })
  if (tracked) return tracked.slice(0, MAX_FILES)

  const files: string[] = []
  const folders = [""]
  // Breadth first, so the limit cuts off the deepest ones.
  for (let i = 0; i < folders.length && files.length < MAX_FILES && i < 2000; i++) {
    const entries = await readdir(path.join(root, folders[i]), { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue
      const relative = folders[i] ? `${folders[i]}/${entry.name}` : entry.name
      if (entry.isDirectory()) folders.push(relative)
      else if (entry.isFile()) files.push(relative)
    }
  }
  return files.slice(0, MAX_FILES)
}

export async function listDirectories(input: string, { repos = false } = {}): Promise<DirectoryListing> {
  const dir = await resolveDirectory(input)
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => {
    throw new DirectoryError(`Cannot read folder: ${dir}`)
  })
  const dirs = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
  const parent = path.dirname(dir)
  return { path: dir, parent: parent === dir ? null : parent, dirs, ...(repos ? { repos: await findRepos(dir) } : {}) }
}

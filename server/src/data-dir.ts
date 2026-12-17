import { existsSync, renameSync } from "node:fs"
import os from "node:os"
import path from "node:path"

/** Where the app keeps its own files: token, sessions, settings, model lists. */
export const DATA_DIR = path.join(os.homedir(), ".tango")

/** The folder of the app's files before it was renamed from MyCode to Tango. */
const OLD_DATA_DIR = path.join(os.homedir(), ".my-code")

/**
 * Moves the files of the app's old name (~/.my-code) to ~/.tango, once: only when the old folder
 * exists and the new one does not. Call it before anything reads or creates a file there.
 * Returns true if it moved the folder.
 */
export function moveOldDataDir(from = OLD_DATA_DIR, to = DATA_DIR): boolean {
  if (existsSync(to) || !existsSync(from)) return false
  renameSync(from, to)
  return true
}

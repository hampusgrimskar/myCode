import { cpSync, existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"

/** Where the app keeps its own files: token, sessions, settings, model lists. */
export const DATA_DIR = path.join(os.homedir(), ".tango")

/** The folder of the app's files before it was renamed from MyCode to Tango. */
const OLD_DATA_DIR = path.join(os.homedir(), ".my-code")

/**
 * Copies the files of the app's old name (~/.my-code) to ~/.tango, once: only when the old folder
 * exists and the new one does not. A copy, not a move: an installed MyCode may still run and use
 * the old folder. Call it before anything reads or creates a file in ~/.tango.
 * Returns true if it copied the folder.
 */
export function copyOldDataDir(from = OLD_DATA_DIR, to = DATA_DIR): boolean {
  if (existsSync(to) || !existsSync(from)) return false
  cpSync(from, to, { recursive: true, preserveTimestamps: true })
  return true
}

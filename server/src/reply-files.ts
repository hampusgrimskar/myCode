/**
 * A ```files block in an agent's reply: the paths of files the user should see that MyCode does
 * not find by itself (see FILES_NOTE). What it lists is only where to look: the caller checks the
 * files. The chat hides the block (web/src/lib/reply-blocks.ts).
 */
import { readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

/**
 * Put before every prompt; the text is in server/prompts/files-note.md, read once (like
 * the other notes, see readNote in agent-socket.ts).
 */
export const FILES_NOTE =
  readFileSync(path.resolve(import.meta.dirname, "../prompts/files-note.md"), "utf8")
    .replace(/^<!--[\s\S]*?-->\s*/, "")
    .trimEnd() + "\n\n"

const MAX_PATHS = 50
const BLOCK = /^[ \t]*(`{3,}|~{3,})[ \t]*files[ \t]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$/gm

/** The paths listed in a reply's ```files blocks, absolute; relative ones are under `cwd`. */
export function filesFromReply(reply: string, cwd: string, home = os.homedir()): string[] {
  const found = new Set<string>()
  for (const [, , body] of reply.matchAll(BLOCK)) {
    for (const line of body.split("\n")) {
      let file = line.trim().replace(/^[-*]\s+/, "").replace(/^(["'`])(.*)\1$/, "$2")
      if (!file || found.size >= MAX_PATHS) continue
      if (file.startsWith("file://")) file = file.slice(7)
      if (file === "~" || file.startsWith("~/")) file = path.join(home, file.slice(1))
      found.add(path.resolve(cwd, file))
    }
  }
  return [...found]
}

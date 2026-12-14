/**
 * A ```title block in an agent's reply: the agent names the conversation (the note it is told
 * about is `choicesNote` in agent-socket.ts; the chat hides the block, web/src/lib/reply-blocks.ts).
 */

const MAX_TITLE = 80

/** A complete ```title block (on its own lines). */
const BLOCK = /^[ \t]*(`{3,}|~{3,})[ \t]*title[ \t]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$/gm

/**
 * The title of the last ```title block of a reply, or null. Only its first line counts, without
 * quotes, and at most MAX_TITLE characters.
 */
export function titleFromReply(reply: string): string | null {
  if (!reply.includes("title")) return null
  let title: string | null = null
  for (const [, , body] of reply.matchAll(BLOCK)) {
    const line = body
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean)
    const clean = line?.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").replace(/\s+/g, " ").trim()
    if (clean) title = clean.slice(0, MAX_TITLE)
  }
  return title
}

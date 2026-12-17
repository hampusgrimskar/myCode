import type { ChangedFile } from "@/lib/agent"

const STATUS_WORD: Record<ChangedFile["status"], string> = {
  M: "modified",
  A: "added",
  D: "deleted",
  "?": "new",
  U: "conflict in",
}

/** Marks a request that the UI shows as a one-line note, not as a message of the user. */
const REQUEST =
  /^<(?:tango|my-code)-request kind="commit-message" files="(\d+)">[\s\S]*<\/(?:tango|my-code)-request>\s*$/

/**
 * The note shown in the chat instead of a commit message request (also when a session is
 * replayed), or null if the text is no such request.
 */
export function commitMessageNotice(text: string): string | null {
  const match = REQUEST.exec(text)
  if (!match) return null
  const count = Number(match[1])
  return `Asked for a commit message (${count} file${count === 1 ? "" : "s"})`
}

/**
 * The request sent to the agent in the chat when the user asks for a commit message. The agent
 * knows what it changed in this conversation, so it gets the file list, not the diff; it is asked
 * to put the message in a fenced block so that it can be found in its reply. The chat shows only
 * a short note for it (commitMessageNotice).
 */
export function commitMessagePrompt(files: ChangedFile[]): string {
  const list = files
    .map((file) => {
      const counts =
        file.added === null
          ? ""
          : ` (${[file.added ? `+${file.added}` : "", file.removed ? `-${file.removed}` : ""].filter(Boolean).join(" ")})`
      return `- ${STATUS_WORD[file.status]} ${file.path}${counts}`
    })
    .join("\n")
  const request = [
    "Write a git commit message for these changed files:",
    list,
    "If you are not sure what changed in a file, run `git diff -- <file>`. Put the message in a fenced " +
      "code block labelled commit: a subject line of at most 72 characters in the imperative mood " +
      "without a final period and, unless the change is small, a blank line and a few short lines on " +
      "what changed and why. Do not commit anything.",
  ].join("\n\n")
  return `<tango-request kind="commit-message" files="${files.length}">\n${request}\n</tango-request>`
}

/**
 * The commit message in an agent's reply: the last complete fenced block labelled `commit`
 * (`gitcommit` and `text` are accepted, and a block without a label), or null if there is none yet.
 * A block that is still being written has no closing fence and is not taken.
 */
export function extractCommitMessage(reply: string): string | null {
  const blocks = [
    ...reply.matchAll(
      /```(?:commit|gitcommit|text)?[ \t]*\n([\s\S]*?)\n[ \t]*```/g
    ),
  ]
  const message = blocks.at(-1)?.[1].trim()
  return message ? message : null
}

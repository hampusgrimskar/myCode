import { readFile, realpath, stat } from "node:fs/promises"
import path from "node:path"
import { gitDiffTexts } from "./git.js"

/** Files bigger than this get no preview. */
const MAX_BYTES = 1024 * 1024

/** An edit an agent asks permission for, shown as a diff before the user answers. */
export interface Proposal {
  /** The file, made absolute. */
  path: string
  /** The file as the user knows it: relative to the working directory when it is inside. */
  displayPath: string
  /** The file does not exist yet. */
  isNew: boolean
  /** Unified diff from the first hunk on, with the whole file as context. */
  text: string
  /** Too large to show the whole file: only a few lines around each change. */
  partial: boolean
  added: number
  removed: number
  /** Something to know, e.g. that the text to replace occurs more than once. */
  note: string | null
  /** Why no diff could be made (the text to replace is not in the file, a binary file, ...). */
  error: string | null
}

type EditInput =
  | { file: string; kind: "replace"; oldText: string; newText: string; replaceAll: boolean }
  | { file: string; kind: "write"; content: string }

const str = (value: unknown) => (typeof value === "string" ? value : undefined)

/**
 * The parameters of a file edit, as the agents we know report them before the user answers
 * (the agent's own diff is empty or only a few lines at that point):
 * - Kiro CLI V3: replace `path`, `oldStr`, `newStr`, `replace_all`; write `path`, `text`.
 * - Claude Code: replace `file_path`, `old_string`, `new_string`, `replace_all`; write
 *   `file_path`, `content`.
 * Anything else (other tools, other agents) gives null.
 */
function editInput(rawInput: unknown): EditInput | null {
  if (!rawInput || typeof rawInput !== "object") return null
  const input = rawInput as Record<string, unknown>
  const file = str(input.path) ?? str(input.file_path)
  if (!file) return null
  const oldText = str(input.oldStr) ?? str(input.old_string)
  const newText = str(input.newStr) ?? str(input.new_string)
  if (oldText !== undefined && newText !== undefined) {
    return { file, kind: "replace", oldText, newText, replaceAll: input.replace_all === true }
  }
  const content = str(input.text) ?? str(input.content)
  return content === undefined ? null : { file, kind: "write", content }
}

function occurrences(text: string, part: string) {
  let count = 0
  for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + part.length)) count++
  return count
}

/** `file` relative to the working directory (also when that is reached through a symlink). */
async function displayPathOf(file: string, cwd: string) {
  const roots = [cwd, await realpath(cwd).catch(() => cwd)]
  for (const root of roots) {
    const relative = path.relative(root, file)
    if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative
  }
  return file
}

/**
 * The change an agent's edit tool call is about to make, as a diff against the file as it is on
 * disk now. null if the tool call is no edit we understand. Never throws.
 */
export async function proposeChange(
  call: { kind?: string | null; rawInput?: unknown },
  cwd: string
): Promise<Proposal | null> {
  if (call.kind !== "edit") return null
  const input = editInput(call.rawInput)
  if (!input) return null
  const file = path.resolve(cwd, input.file)
  const proposal: Proposal = {
    path: file,
    displayPath: await displayPathOf(file, cwd),
    isNew: false,
    text: "",
    partial: false,
    added: 0,
    removed: 0,
    note: null,
    error: null,
  }
  const failed = (error: string): Proposal => ({ ...proposal, error })

  let before: string | null = null
  try {
    const info = await stat(file)
    if (!info.isFile()) return failed("Not a file.")
    if (info.size > MAX_BYTES) return failed("The file is too large to preview.")
    const buffer = await readFile(file)
    if (buffer.subarray(0, 8000).includes(0)) return failed("A binary file.")
    before = buffer.toString("utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return failed("The file cannot be read.")
  }
  proposal.isNew = before === null

  let after: string
  if (input.kind === "write") {
    if (input.content.length > MAX_BYTES) return failed("The new content is too large to preview.")
    after = input.content
  } else {
    if (before === null) return failed("The file does not exist, so the text to replace is not in it.")
    if (input.oldText === "") return null
    const count = occurrences(before, input.oldText)
    if (count === 0) return failed("The text to replace is not in the file as it is now.")
    if (input.replaceAll) after = before.split(input.oldText).join(input.newText)
    else {
      after = before.replace(input.oldText, () => input.newText) // not as a pattern: no $& etc.
      if (count > 1) {
        proposal.note = `The text occurs ${count} times in the file; the first is shown, and the agent may refuse.`
      }
    }
  }

  const diff = await gitDiffTexts(before ?? "", after)
  if (!diff) return failed("The preview could not be made.")
  const lines = diff.text.split("\n")
  return {
    ...proposal,
    text: diff.text,
    partial: diff.partial,
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  }
}

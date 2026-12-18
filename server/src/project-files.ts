import { lstat, mkdir, readFile, readdir, readlink, rename, rm, rmdir, symlink, unlink, writeFile } from "node:fs/promises"
import path from "node:path"

import type { Project } from "./project-store.js"

/**
 * The files Tango keeps in a project's own folder (Project.own), so that each agent gets the
 * instructions and config of the linked folders the way it reads them (BACKLOG.md, Decisions: "A
 * project's own folder"). Each agent reads only its own file names, so one layout serves all:
 *
 *   .tango/project.json             the project (a copy; ~/.tango/projects.json is the list)
 *   .tango/linked-instructions.md   the linked folders' AGENTS.md and CLAUDE.md, under headings
 *   CLAUDE.md                       Claude Code: @AGENTS.md and @.tango/linked-instructions.md
 *   .claude/agents/*, commands/*    Claude Code: links to the linked folders' entries
 *
 * Kiro needs none of it: it loads AGENTS.md, .kiro/steering, skills and agents of each extra
 * folder itself. AGENTS.md is the user's (many agents read that name) and is never written; nor
 * is a CLAUDE.md the user wrote, or a file in .claude that is not a link Tango made.
 */

/** The first line of the files Tango writes; a CLAUDE.md without it is the user's. */
export const GENERATED_MARK = "<!-- Made by Tango for this project; it is made again whenever a session starts. -->"

/** The instruction files of a linked folder that are merged, in this order. */
const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"]
/** More of one file is cut off (a file that size would fill much of the context). */
const MAX_INSTRUCTIONS_BYTES = 32 * 1024
/** The folders of .claude whose entries are linked. Skills are not: Claude Code loads those of extra folders itself. */
const CLAUDE_LINKED = ["agents", "commands"]

async function readText(file: string) {
  try {
    const text = await readFile(file, "utf8")
    return text.length > MAX_INSTRUCTIONS_BYTES ? `${text.slice(0, MAX_INSTRUCTIONS_BYTES)}\n\n(cut off by Tango)\n` : text
  } catch {
    return null
  }
}

/** Writes `text` to `file` only when it differs (atomically). */
async function writeIfChanged(file: string, text: string) {
  if ((await readFile(file, "utf8").catch(() => null)) === text) return
  const temp = `${file}.${process.pid}.tmp`
  await writeFile(temp, text)
  await rename(temp, file)
}

/** The linked folders' instructions, one section per file. */
export async function linkedInstructions(folders: string[]) {
  const sections: string[] = []
  for (const folder of folders) {
    for (const name of INSTRUCTION_FILES) {
      const text = await readText(path.join(folder, name))
      if (text !== null && text.trim()) sections.push(`## ${name} of ${folder}\n\n${text.trim()}\n`)
    }
  }
  return (
    `${GENERATED_MARK}\n` +
    "# Instructions of the folders linked to this project\n\n" +
    "Each section is the instruction file of one linked folder. Its rules apply to the work in that " +
    "folder; paths and commands in it are relative to that folder.\n\n" +
    (sections.length ? sections.join("\n") : "(None of the linked folders has an AGENTS.md or CLAUDE.md.)\n")
  )
}

/**
 * Makes the links in `dir` (e.g. <project>/.claude/agents) to the entries of the same folder in
 * each linked folder: the first one of a name wins, and a real file of the user's is kept. Links
 * Tango made earlier that are no longer wanted go.
 */
async function linkEntries(dir: string, sources: string[]) {
  const wanted = new Map<string, string>()
  for (const source of sources) {
    let entries: string[]
    try {
      entries = await readdir(source)
    } catch {
      continue
    }
    for (const entry of entries) if (!wanted.has(entry)) wanted.set(entry, path.join(source, entry))
  }
  let present: string[] = []
  try {
    present = await readdir(dir)
  } catch {
    if (wanted.size === 0) return
  }
  // A link to somewhere outside the project folder was made by Tango (sources are linked folders).
  const project = path.dirname(path.dirname(dir))
  for (const entry of present) {
    const file = path.join(dir, entry)
    if (!(await lstat(file)).isSymbolicLink()) continue
    const target = await readlink(file)
    const ours = path.isAbsolute(target) && !target.startsWith(project + path.sep)
    if (ours && wanted.get(entry) !== target) await unlink(file)
  }
  if (wanted.size === 0) return
  await mkdir(dir, { recursive: true })
  for (const [entry, target] of wanted) {
    const file = path.join(dir, entry)
    const existing = await lstat(file).catch(() => null)
    if (existing) continue // the user's own, or the link already there
    await symlink(target, file)
  }
}

/**
 * Brings a project's own folder up to date with its linked folders; nothing for a project whose
 * root is the user's folder. `folders`: the linked folders that exist.
 */
export async function writeProjectFiles(project: Project, folders: string[]) {
  if (!project.own) return
  const root = project.root
  await mkdir(path.join(root, ".tango"), { recursive: true })
  await writeIfChanged(
    path.join(root, ".tango", "project.json"),
    JSON.stringify({ name: project.name, folders: project.folders }, null, 2) + "\n"
  )
  await writeIfChanged(path.join(root, ".tango", "linked-instructions.md"), await linkedInstructions(folders))
  const claudeMd = path.join(root, "CLAUDE.md")
  const current = await readFile(claudeMd, "utf8").catch(() => null)
  if (current === null || current.startsWith(GENERATED_MARK)) {
    await writeIfChanged(
      claudeMd,
      `${GENERATED_MARK}\n` +
        "<!-- Write the project's own notes in AGENTS.md: every agent reads them, Claude Code through the line below. -->\n" +
        "@AGENTS.md\n@.tango/linked-instructions.md\n"
    )
  }
  for (const name of CLAUDE_LINKED) {
    await linkEntries(
      path.join(root, ".claude", name),
      folders.map((f) => path.join(f, ".claude", name))
    )
  }
}

/**
 * Removes Tango's files from a project's own folder when the project is deleted: `.tango/`, a
 * generated CLAUDE.md, and the links in `.claude` (the links only, never what they point to).
 * The folder itself goes when nothing else is in it; a file someone else put there keeps it.
 * Returns whether the folder is gone.
 */
export async function removeProjectFiles(root: string) {
  await rm(path.join(root, ".tango"), { recursive: true, force: true })
  const claudeMd = path.join(root, "CLAUDE.md")
  if ((await readFile(claudeMd, "utf8").catch(() => "")).startsWith(GENERATED_MARK)) await unlink(claudeMd)
  for (const name of CLAUDE_LINKED) {
    const dir = path.join(root, ".claude", name)
    for (const entry of await readdir(dir).catch(() => [] as string[])) {
      const file = path.join(dir, entry)
      if ((await lstat(file)).isSymbolicLink()) await unlink(file)
    }
    await rmdir(dir).catch(() => {})
  }
  await rmdir(path.join(root, ".claude")).catch(() => {})
  return rmdir(root).then(
    () => true,
    () => false
  )
}

import { execFile } from "node:child_process"
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

/** Give up on git after this long (e.g. a slow network file system). */
const GIT_TIMEOUT_MS = 2000

/** Runs git in `cwd`; resolves with its output, or with the error and git's message. */
function run(cwd: string, args: string[]) {
  return new Promise<{ ok: boolean; output: string }>((resolve) => {
    execFile("git", ["-C", cwd, ...args], { timeout: GIT_TIMEOUT_MS }, (error, stdout, stderr) => {
      resolve(error ? { ok: false, output: (stderr || error.message).trim() } : { ok: true, output: stdout.trim() })
    })
  })
}

async function git(cwd: string, args: string[]) {
  const { ok, output } = await run(cwd, args)
  return ok ? output || null : null
}

/**
 * The current branch of the git repository `cwd` is in, the short commit hash when HEAD is
 * detached, or null outside a repository (or without git).
 */
export async function gitBranch(cwd: string): Promise<string | null> {
  // symbolic-ref also works in a new repository without commits.
  return (
    (await git(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"])) ??
    (await git(cwd, ["rev-parse", "--short", "HEAD"]))
  )
}

/** Local branches of the repository `cwd` is in, most recently committed first. */
export async function gitBranches(cwd: string): Promise<string[]> {
  const output = await git(cwd, ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/heads/"])
  return output ? output.split("\n").filter(Boolean) : []
}

/** The branch's upstream and how far the two have drifted apart (as of the last fetch). */
export interface SyncState {
  /** E.g. "origin/main"; null when the branch has no upstream. */
  upstream: string | null
  ahead: number
  behind: number
  /** The repository has at least one remote. */
  hasRemote: boolean
}

/** null outside a repository (or on a detached HEAD, which has nothing to pull or push). */
export async function gitSync(cwd: string): Promise<SyncState | null> {
  const branch = await git(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"])
  if (!branch) return null
  const remotes = await git(cwd, ["remote"])
  const hasRemote = Boolean(remotes)
  const upstream = await git(cwd, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"])
  if (!upstream) return { upstream: null, ahead: 0, behind: 0, hasRemote }
  const counts = await git(cwd, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"])
  const [ahead = 0, behind = 0] = (counts ?? "").split(/\s+/).map(Number)
  return { upstream, ahead, behind, hasRemote }
}

/** Network commands may take long, and must never wait for a password nobody can type. */
const NETWORK_TIMEOUT_MS = 120_000

function network(cwd: string, args: string[]) {
  return runRaw(cwd, args, {
    timeout: NETWORK_TIMEOUT_MS,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes",
    },
  })
}

/** What the user should read when git says no: the end of its output. */
const message = (result: RawResult, fallback: string) =>
  (result.stderr + "\n" + result.stdout)
    .split("\n")
    .filter((line) => line.trim() && !line.startsWith("hint:"))
    .join("\n")
    .slice(-800) || fallback

/** `git fetch --all --prune`: looks for new commits and branches on the remotes; changes nothing local. */
export async function gitFetch(cwd: string): Promise<string> {
  if (!(await git(cwd, ["remote"]))) throw new GitError("This repository has no remote.")
  const result = await network(cwd, ["fetch", "--all", "--prune"])
  if (!result.ok) throw new GitError(message(result, "git fetch failed"))
  return "Fetched."
}

/** `git pull --ff-only`: only fast-forwards; never merges or rewrites. Returns a short report. */
export async function gitPull(cwd: string): Promise<string> {
  const sync = await gitSync(cwd)
  if (!sync) throw new GitError("Not on a branch")
  if (!sync.upstream) throw new GitError("This branch has no upstream to pull from. Push it first.")
  const result = await network(cwd, ["pull", "--ff-only"])
  if (!result.ok) throw new GitError(message(result, "git pull failed"))
  return /Already up to date/i.test(result.stdout) ? "Already up to date." : "Pulled."
}

/**
 * `git push`; a branch without upstream is pushed to the only remote (or `origin`) and set to
 * track it. Never forces.
 */
export async function gitPush(cwd: string): Promise<string> {
  const sync = await gitSync(cwd)
  if (!sync) throw new GitError("Not on a branch")
  let args = ["push"]
  if (!sync.upstream) {
    const remotes = ((await git(cwd, ["remote"])) ?? "").split("\n").filter(Boolean)
    const remote = remotes.length === 1 ? remotes[0] : remotes.find((r) => r === "origin")
    if (!remote) throw new GitError(remotes.length === 0 ? "This repository has no remote." : "Several remotes and none is called origin.")
    args = ["push", "--set-upstream", remote, "HEAD"]
  }
  const result = await network(cwd, args)
  if (!result.ok) throw new GitError(message(result, "git push failed"))
  return sync.ahead === 0 && sync.upstream ? "Nothing to push." : "Pushed."
}

/** Git refused to switch (e.g. local changes would be overwritten); `message` is git's. */
export class GitError extends Error {}

/** Branch names of refs/remotes ("origin/feat"), most recently committed first, without the HEAD pointers. */
async function allRemoteBranches(cwd: string): Promise<string[]> {
  const output = await git(cwd, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/remotes/"])
  return (output ? output.split("\n") : [])
    .filter((ref) => ref && !ref.endsWith("/HEAD"))
    .map((ref) => ref.slice("refs/remotes/".length))
}

/** "origin/feat/x" -> "feat/x". */
const localName = (remoteBranch: string) => remoteBranch.slice(remoteBranch.indexOf("/") + 1)

/**
 * Remote branches (as "origin/feat") that have no local branch of the same name yet: switching
 * to one creates the local branch.
 */
export async function gitRemoteBranches(cwd: string): Promise<string[]> {
  const local = new Set(await gitBranches(cwd))
  return (await allRemoteBranches(cwd)).filter((branch) => !local.has(localName(branch)))
}

/**
 * Switches to the local branch `branch` (`git switch`, which refuses when local changes would
 * be lost). A remote branch ("origin/feat") becomes a local branch that tracks it, or, if that
 * local branch exists, the switch goes there. Anything else is refused.
 */
export async function gitSwitch(cwd: string, branch: string) {
  const local = await gitBranches(cwd)
  let args: string[]
  if (local.includes(branch)) args = ["switch", "--quiet", branch]
  else if ((await allRemoteBranches(cwd)).includes(branch)) {
    args = local.includes(localName(branch))
      ? ["switch", "--quiet", localName(branch)]
      : ["switch", "--quiet", "--track", branch]
  } else throw new GitError(`No branch "${branch}"`)
  const { ok, output } = await run(cwd, args)
  if (!ok) throw new GitError(output || `Could not switch to "${branch}"`)
}

/**
 * Creates the branch `name` at the current commit and switches to it (`git switch -c`): local
 * changes come along. Refuses invalid names and names that are taken.
 */
export async function gitCreateBranch(cwd: string, name: string) {
  const branch = name.trim()
  if (!branch) throw new GitError("Write a branch name.")
  if (!(await run(cwd, ["check-ref-format", "--branch", branch])).ok || branch.startsWith("-")) {
    throw new GitError(`"${branch}" is not a valid branch name`)
  }
  if ((await gitBranches(cwd)).includes(branch)) throw new GitError(`A branch named "${branch}" already exists`)
  const { ok, output } = await run(cwd, ["switch", "--quiet", "-c", branch])
  if (!ok) throw new GitError(output || `Could not create "${branch}"`)
  return branch
}

// --- Changed files (git status) and their diffs, for the Changes panel ----------------------

/** git status and diff may take longer than a branch lookup in big repositories. */
const STATUS_TIMEOUT_MS = 5000
/** The panel lists at most this many files (the rest is reported as truncated). */
const MAX_FILES = 300
/** Largest diff read in full; bigger ones are shown with a few lines of context only. */
const MAX_DIFF_BYTES = 6 * 1024 * 1024
/** New (untracked) files up to this size get a line count. */
const MAX_COUNT_BYTES = 1024 * 1024
/** "Unlimited" context lines: the diff then shows the whole file with the changes marked. */
const FULL_CONTEXT = 1_000_000

interface RawResult {
  ok: boolean
  stdout: string
  stderr: string
  /** The output was larger than the buffer. */
  overflow: boolean
}

/** Like run(), but with untrimmed output and the exit codes besides 0 that are not errors. */
function runRaw(
  cwd: string,
  args: string[],
  {
    okCodes = [0],
    maxBuffer = 16 * 1024 * 1024,
    timeout = STATUS_TIMEOUT_MS,
    env,
  }: { okCodes?: number[]; maxBuffer?: number; timeout?: number; env?: NodeJS.ProcessEnv } = {}
) {
  return new Promise<RawResult>((resolve) => {
    execFile(
      "git",
      ["-C", cwd, ...args],
      { timeout, maxBuffer, encoding: "utf8", env },
      (error, stdout, stderr) => {
        const code = (error as { code?: unknown } | null)?.code
        resolve({
          ok: !error || (typeof code === "number" && okCodes.includes(code)),
          stdout: stdout ?? "",
          stderr: stderr ?? "",
          overflow: code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
        })
      }
    )
  })
}

/** M modified, A added, D deleted, ? new (untracked), U unmerged (conflict). */
export type ChangeStatus = "M" | "A" | "D" | "?" | "U"

export interface ChangedFile {
  /** Relative to the repository root. */
  path: string
  status: ChangeStatus
  /** Lines added and removed against HEAD; null for binary or very large new files. */
  added: number | null
  removed: number | null
  /** Last modification time (ms), to tell when the agent changed a file again; null if deleted. */
  mtime: number | null
}

export interface Changes {
  files: ChangedFile[]
  /** There were more changed files than are listed. */
  truncated: boolean
}

interface RepoStatus extends Changes {
  root: string
  hasHead: boolean
}

function statusFromXY(xy: string): ChangeStatus {
  if (xy.includes("D")) return "D"
  if (xy.includes("A")) return "A"
  return "M"
}

/** Parses `git status --porcelain=v2 -z --no-renames` (no rename entries, so no extra paths). */
function parseStatus(output: string) {
  const entries: Array<{ path: string; status: ChangeStatus }> = []
  for (const token of output.split("\0")) {
    if (!token) continue
    if (token[0] === "?") entries.push({ path: token.slice(2), status: "?" })
    else if (token[0] === "1" || token[0] === "u") {
      // "1 XY sub mH mI mW hH hI path" / "u XY sub m1 m2 m3 mW h1 h2 h3 path"; the path may
      // contain spaces, so it is everything after the fixed fields.
      const fields = token.split(" ")
      const file = fields.slice(token[0] === "1" ? 8 : 10).join(" ")
      entries.push({ path: file, status: token[0] === "u" ? "U" : statusFromXY(fields[1] ?? "") })
    }
  }
  return entries
}

async function countLines(file: string): Promise<number | null> {
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > MAX_COUNT_BYTES) return null
    const buffer = await readFile(file)
    if (buffer.subarray(0, 8000).includes(0)) return null // binary
    let lines = 0
    for (const byte of buffer) if (byte === 10) lines++
    if (buffer.length > 0 && buffer[buffer.length - 1] !== 10) lines++
    return lines
  } catch {
    return null
  }
}

async function repoStatus(cwd: string): Promise<RepoStatus | null> {
  const top = await runRaw(cwd, ["rev-parse", "--show-toplevel"])
  const root = top.ok ? top.stdout.trim() : ""
  if (!root) return null
  const hasHead = (await runRaw(root, ["rev-parse", "--verify", "--quiet", "HEAD"])).ok
  // Paths of the porcelain formats are always relative to the repository root.
  const status = await runRaw(root, [
    "status",
    "--porcelain=v2",
    "-z",
    "--untracked-files=all",
    "--no-renames",
  ])
  if (!status.ok) return null
  const all = parseStatus(status.stdout).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const entries = all.slice(0, MAX_FILES)

  // Line counts of tracked files; "-" (binary) becomes null. Without a first commit there is
  // no HEAD to compare with: staged and unstaged changes are summed.
  const counts = new Map<string, { added: number | null; removed: number | null }>()
  const numstat = async (args: string[]) => {
    const result = await runRaw(root, [...args, "--numstat", "-z", "--no-renames"])
    for (const record of result.stdout.split("\0")) {
      const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(record)
      if (!match) continue
      const number = (value: string) => (value === "-" ? null : Number(value))
      const previous = counts.get(match[3])
      const sum = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b)
      const added = number(match[1])
      const removed = number(match[2])
      counts.set(
        match[3],
        previous
          ? { added: sum(previous.added, added), removed: sum(previous.removed, removed) }
          : { added, removed }
      )
    }
  }
  if (hasHead) await numstat(["diff", "HEAD"])
  else {
    await numstat(["diff", "--cached"])
    await numstat(["diff"])
  }

  const files = await Promise.all(
    entries.map(async (entry): Promise<ChangedFile> => {
      const absolute = path.join(root, entry.path)
      const count =
        entry.status === "?"
          ? { added: await countLines(absolute), removed: 0 }
          : (counts.get(entry.path) ?? { added: 0, removed: 0 }) // e.g. only the mode changed
      const mtime =
        entry.status === "D"
          ? null
          : await stat(absolute).then(
              (info) => Math.round(info.mtimeMs),
              () => null
            )
      return { path: entry.path, status: entry.status, ...count, mtime }
    })
  )
  return { root, hasHead, files, truncated: all.length > entries.length }
}

/**
 * Everything that differs from the last commit in the repository `cwd` is in: staged, unstaged
 * and new files. null outside a repository.
 */
export async function gitStatus(cwd: string): Promise<Changes | null> {
  const status = await repoStatus(cwd)
  return status && { files: status.files, truncated: status.truncated }
}

// --- Several repositories in one session -------------------------------------------------------

/** The root of the repository `dir` is in, or null outside one. */
export async function gitRepoRoot(dir: string): Promise<string | null> {
  const top = await runRaw(dir, ["rev-parse", "--show-toplevel"])
  return top.ok ? top.stdout.trim() || null : null
}

/** The root of the repository a file is in; the file (and its folder) need not exist yet. */
export async function gitRepoOf(file: string): Promise<string | null> {
  let dir = path.dirname(file)
  for (;;) {
    const exists = await stat(dir).then(
      (info) => info.isDirectory(),
      () => false
    )
    if (exists) return gitRepoRoot(dir)
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/** The root of the repository a path is in: a folder itself, or a file (which need not exist yet). */
export async function gitRepoAt(target: string): Promise<string | null> {
  const isDir = await stat(target).then(
    (info) => info.isDirectory(),
    () => false
  )
  return isDir ? gitRepoRoot(target) : gitRepoOf(target)
}

/** At most this many repositories are found under a folder. */
const MAX_FOUND_REPOS = 50
/** Folders that are never searched for repositories. */
const SKIPPED_DIRS = new Set(["node_modules", "dist", "build", "target", "vendor"])

/**
 * The repositories in the folders under `dir`, `depth` levels down (a folder with a `.git` is
 * one; hidden folders and SKIPPED_DIRS are left out), sorted by path. `dir` itself is not
 * included: gitRepoRoot tells whether it is in one.
 */
export async function findRepos(dir: string, depth = 2): Promise<string[]> {
  const found: string[] = []
  const walk = async (folder: string, level: number) => {
    if (found.length >= MAX_FOUND_REPOS) return
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (found.length >= MAX_FOUND_REPOS) return
      if (!entry.isDirectory() || entry.name.startsWith(".") || SKIPPED_DIRS.has(entry.name)) continue
      const child = path.join(folder, entry.name)
      const isRepo = await stat(path.join(child, ".git")).then(
        () => true,
        () => false
      )
      if (isRepo) found.push(child)
      else if (level < depth) await walk(child, level + 1)
    }
  }
  await walk(dir, 1)
  return found.sort()
}

/** One repository of a session, for the change chip above the prompt. */
export interface RepoSummary {
  root: string
  /** The folder's name. */
  name: string
  /** As gitBranch. */
  branch: string | null
  /** Changed files (at most MAX_FILES are counted) and their lines. */
  files: number
  added: number
  removed: number
  truncated: boolean
  /** The changed files, as gitStatus lists them (the Review tab). */
  changes: ChangedFile[]
}

/** null when `root` is no longer a repository. */
export async function gitRepoSummary(root: string): Promise<RepoSummary | null> {
  const status = await repoStatus(root)
  if (!status) return null
  let added = 0
  let removed = 0
  for (const file of status.files) {
    added += file.added ?? 0
    removed += file.removed ?? 0
  }
  return {
    root: status.root,
    name: path.basename(status.root),
    branch: await gitBranch(status.root),
    files: status.files.length,
    added,
    removed,
    truncated: status.truncated,
    changes: status.files,
  }
}

export interface FileDiff {
  /** Unified diff from the first hunk on; empty for binary files and changes without lines. */
  text: string
  binary: boolean
  /** Too large to show the whole file: only a few lines around each change. */
  partial: boolean
}

/**
 * The diff of one changed file against the last commit, with the whole file as context. Only
 * files that are listed as changed are accepted (the path comes from the UI).
 */
export async function gitDiff(cwd: string, file: string): Promise<FileDiff> {
  const repo = await repoStatus(cwd)
  if (!repo) throw new GitError("Not a git repository")
  const entry = repo.files.find((candidate) => candidate.path === file)
  if (!entry) throw new GitError(`No changes in ${file}`)

  let result = await rawDiff(repo, entry, FULL_CONTEXT)
  let partial = false
  if (result.overflow) {
    result = await rawDiff(repo, entry, 5)
    partial = true
  }
  if (!result.ok) throw new GitError(result.stderr.trim() || `Could not diff ${file}`)
  const start = result.stdout.indexOf("\n@@")
  if (start < 0) {
    return { text: "", binary: /^Binary files |^GIT binary patch/m.test(result.stdout), partial }
  }
  return { text: result.stdout.slice(start + 1), binary: false, partial }
}

/**
 * The diff of two texts (not necessarily in a repository), with the whole text as context, or a
 * few lines around each change when it is very large; from the first hunk on, "" if they do not
 * differ. null if git could not make it.
 */
export async function gitDiffTexts(before: string, after: string): Promise<{ text: string; partial: boolean } | null> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "my-code-diff-"))
  try {
    await writeFile(path.join(dir, "a"), before)
    await writeFile(path.join(dir, "b"), after)
    const diff = (context: number) =>
      runRaw(dir, ["diff", "--no-index", "--no-renames", `--unified=${context}`, "--", "a", "b"], {
        okCodes: [0, 1],
        maxBuffer: MAX_DIFF_BYTES,
      })
    let result = await diff(FULL_CONTEXT)
    let partial = false
    if (result.overflow) {
      result = await diff(5)
      partial = true
    }
    if (!result.ok) return null
    const start = result.stdout.indexOf("\n@@")
    return { text: start < 0 ? "" : result.stdout.slice(start + 1), partial }
  } catch {
    return null
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** A commit may run hooks (a linter, tests): more time than a status lookup. */
const COMMIT_TIMEOUT_MS = 120_000

/** The end of what git (or a hook) printed, for an error message. */
function tail(result: RawResult) {
  return (result.stderr + "\n" + result.stdout).trim().slice(-800)
}

/**
 * Commits exactly the given files (relative to the repository root, as listed by gitStatus):
 * new and deleted ones too. Other changes stay as they are, also files that were staged before.
 * Hooks run as usual; if one fails nothing is committed (the files stay staged) and `message`
 * is its output. Only files that are listed as changed are accepted.
 */
export async function gitCommit(
  cwd: string,
  files: string[],
  message: string,
  parts: CommitPart[] = []
): Promise<{ hash: string; subject: string }> {
  const text = message.trim()
  if (!text) throw new GitError("Write a commit message.")
  if (files.length === 0) throw new GitError("Choose the files to commit.")
  const repo = await repoStatus(cwd)
  if (!repo) throw new GitError("Not a git repository")
  listedEntries(repo, files)
  const options = { timeout: COMMIT_TIMEOUT_MS }
  if (parts.length > 0) {
    await commitParts(repo, files, text, parts)
  } else {
    // add -A also records new and deleted files; "--only -- files" then commits just those, which
    // also works before the first commit.
    const add = await runRaw(repo.root, ["add", "-A", "--", ...files], options)
    if (!add.ok) throw new GitError(tail(add) || "git add failed")
    const commit = await runRaw(repo.root, ["commit", "--only", "-m", text, "--", ...files], options)
    if (!commit.ok) throw new GitError(tail(commit) || "git commit failed")
  }
  const hash = (await runRaw(repo.root, ["rev-parse", "--short", "HEAD"])).stdout.trim()
  return { hash, subject: text.split("\n")[0] }
}

/**
 * Some of a changed file's blocks of changes, to commit without the others: `blocks` are their
 * positions (0 = first) among the `total` blocks the UI showed (a block = lines changed next to
 * each other, as in a diff without context).
 */
export interface CommitPart {
  path: string
  blocks: number[]
  total: number
}

/**
 * Commits `files`, of which `parts` only in part, through an index of its own (the real one is
 * left alone until the commit is made): it starts as the last commit, takes the whole files with
 * git add and the chosen blocks with git apply --cached. Afterwards the real index takes the
 * committed files from the new commit, so the blocks left out show as changes still.
 */
async function commitParts(repo: RepoStatus, files: string[], message: string, parts: CommitPart[]) {
  const entries = new Map(listedEntries(repo, files).map((entry) => [entry.path, entry]))
  for (const part of parts) {
    if (!entries.has(part.path)) throw new GitError(`Tick ${part.path} to commit some of it.`)
    if (entries.get(part.path)!.status !== "M" || !repo.hasHead) {
      throw new GitError(`${part.path} can only be committed whole.`)
    }
  }
  const partial = new Set(parts.map((part) => part.path))
  const whole = files.filter((file) => !partial.has(file))
  const dir = await mkdtemp(path.join(os.tmpdir(), "my-code-commit-"))
  try {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, "index") }
    const options = { timeout: COMMIT_TIMEOUT_MS, env }
    const step = async (args: string[], what: string) => {
      const result = await runRaw(repo.root, args, options)
      if (!result.ok) throw new GitError(tail(result) || `${what} failed`)
    }
    await step(["read-tree", "HEAD"], "git read-tree")
    if (whole.length > 0) await step(["--literal-pathspecs", "add", "-A", "--", ...whole], "git add")
    for (const part of parts) {
      const patch = path.join(dir, "part.patch")
      await writeFile(patch, await partPatch(repo.root, part))
      await step(["apply", "--cached", "--unidiff-zero", "--whitespace=nowarn", patch], `Taking the chosen changes of ${part.path}`)
    }
    await step(["commit", "-m", message], "git commit")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  // The real index: the committed files as they are in the new commit (the rest stays as it was).
  const reset = await runRaw(repo.root, ["--literal-pathspecs", "reset", "--quiet", "--", ...files], { timeout: COMMIT_TIMEOUT_MS })
  if (!reset.ok) throw new GitError(tail(reset) || "git reset failed")
}

/** A patch with only the chosen blocks of a file's changes against the last commit. */
async function partPatch(root: string, part: CommitPart): Promise<string> {
  // No context and no merged hunks: one hunk per block, as the UI counts them. Fixed prefixes,
  // no colours or external diff tools, whatever the user's git config says.
  const diff = await runRaw(
    root,
    [
      "--literal-pathspecs",
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-renames",
      "--unified=0",
      "--inter-hunk-context=0",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "HEAD",
      "--",
      part.path,
    ],
    { maxBuffer: MAX_DIFF_BYTES }
  )
  if (!diff.ok) throw new GitError(diff.stderr.trim() || `Could not diff ${part.path}`)
  const lines = diff.stdout.split("\n")
  const first = lines.findIndex((line) => line.startsWith("@@"))
  if (first < 0) throw new GitError(`${part.path} has no changes to commit in part.`)
  const header = lines.slice(0, first)
  const hunks: string[][] = []
  for (const line of lines.slice(first)) {
    if (line.startsWith("@@")) hunks.push([line])
    else if (line !== "") hunks.at(-1)!.push(line)
  }
  if (hunks.length !== part.total) {
    throw new GitError(`${part.path} has changed since it was shown. Look at it again.`)
  }
  const chosen = new Set(part.blocks.filter((block) => Number.isInteger(block) && block >= 0 && block < hunks.length))
  if (chosen.size === 0) throw new GitError(`Choose the changes of ${part.path} to commit.`)
  // A left-out block before a chosen one shifts where the chosen one lands in the new file.
  let shift = 0
  const out = [...header]
  hunks.forEach((hunk, index) => {
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(hunk[0])
    if (!match) throw new GitError(`Could not read the changes of ${part.path}`)
    const oldCount = match[2] === undefined ? 1 : Number(match[2])
    const newCount = match[4] === undefined ? 1 : Number(match[4])
    if (chosen.has(index)) {
      out.push(`@@ -${match[1]},${oldCount} +${Number(match[3]) - shift},${newCount} @@${match[5]}`, ...hunk.slice(1))
    } else shift += newCount - oldCount
  })
  return out.join("\n") + "\n"
}

/**
 * Throws away the changes of the given files (relative to the repository root, as listed by
 * gitStatus): a file the last commit has goes back to it, in the working tree and the index; a
 * new one (untracked, or added but never committed) is deleted. Only files that are listed as
 * changed are accepted. This cannot be undone.
 */
export async function gitDiscard(cwd: string, files: string[]) {
  if (files.length === 0) throw new GitError("Choose the files to discard.")
  const repo = await repoStatus(cwd)
  if (!repo) throw new GitError("Not a git repository")
  const entries = listedEntries(repo, files)
  // Paths are file names, not patterns (a file may be called "*" or ":x").
  const literal = "--literal-pathspecs"
  const inHead = new Set<string>()
  if (repo.hasHead) {
    const tree = await runRaw(repo.root, [literal, "ls-tree", "-r", "-z", "--name-only", "HEAD", "--", ...files])
    if (!tree.ok) throw new GitError(tail(tree) || "git ls-tree failed")
    for (const name of tree.stdout.split("\0")) if (name) inHead.add(name)
  }
  const options = { timeout: COMMIT_TIMEOUT_MS }
  const restore = entries.filter((e) => e.status !== "?" && inHead.has(e.path)).map((e) => e.path)
  if (restore.length > 0) {
    const result = await runRaw(repo.root, [literal, "restore", "--source=HEAD", "--staged", "--worktree", "--", ...restore], options)
    if (!result.ok) throw new GitError(tail(result) || "git restore failed")
  }
  const created = entries.filter((e) => !restore.includes(e.path))
  const staged = created.filter((e) => e.status !== "?").map((e) => e.path)
  if (staged.length > 0) {
    const result = await runRaw(repo.root, [literal, "rm", "--cached", "--force", "--quiet", "--", ...staged], options)
    if (!result.ok) throw new GitError(tail(result) || "git rm failed")
  }
  for (const entry of created) {
    const absolute = path.resolve(repo.root, entry.path)
    const relative = path.relative(repo.root, absolute)
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) continue
    await rm(absolute, { force: true })
  }
}

/** The entries of these files; one that is not listed as changed (any more) is an error. */
function listedEntries(repo: RepoStatus, files: string[]): ChangedFile[] {
  const byPath = new Map(repo.files.map((file) => [file.path, file]))
  const missing = files.filter((file) => !byPath.has(file))
  if (missing.length > 0) {
    const names = missing.slice(0, 3).join(", ") + (missing.length > 3 ? ", …" : "")
    throw new GitError(`No longer changed: ${names}. Look at the list again.`)
  }
  return files.map((file) => byPath.get(file)!)
}

/** The raw diff of one changed file against the last commit, with `context` lines of context. */
function rawDiff(repo: RepoStatus, entry: ChangedFile, context: number): Promise<RawResult> {
  const diff = (args: string[]) =>
    runRaw(repo.root, ["diff", "--no-renames", ...args], { okCodes: [0, 1], maxBuffer: MAX_DIFF_BYTES })
  const unified = `--unified=${context}`
  // New files are not known to git yet: compare with nothing (exit code 1 = differences).
  if (entry.status === "?") return diff(["--no-index", unified, "--", "/dev/null", entry.path])
  if (repo.hasHead) return diff(["HEAD", unified, "--", entry.path])
  // No commit yet: what is staged, else what is in the working tree.
  return diff(["--cached", unified, "--", entry.path]).then((staged) =>
    staged.ok && staged.stdout ? staged : diff([unified, "--", entry.path])
  )
}

// --- History: the commits of the current branch and what each one changed ---------------------

/** The history lists at most this many commits. */
const MAX_COMMITS = 100
/** Git's empty tree: what the first commit is compared with. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"

/** A branch, tag or HEAD pointing at a commit. */
export interface CommitRef {
  name: string
  kind: "head" | "branch" | "remote" | "tag"
}

export interface CommitSummary {
  hash: string
  short: string
  author: string
  /** Author date, seconds since 1970. */
  time: number
  subject: string
  /** Full hashes of the parents (two or more: a merge). */
  parents: string[]
  refs: CommitRef[]
}

export interface CommitLog {
  commits: CommitSummary[]
  /** The history has more commits than are listed. */
  truncated: boolean
}

/** "HEAD -> main, origin/main, tag: v1" (git's %D) as refs. */
function parseRefs(decoration: string): CommitRef[] {
  const refs: CommitRef[] = []
  for (const part of decoration.split(", ")) {
    const name = part.trim()
    if (!name) continue
    if (name === "HEAD") refs.push({ name: "HEAD", kind: "head" })
    else if (name.startsWith("HEAD -> ")) {
      refs.push({ name: name.slice("HEAD -> ".length), kind: "head" })
    } else if (name.startsWith("tag: ")) refs.push({ name: name.slice(5), kind: "tag" })
    else if (name === "refs/stash") continue
    else refs.push({ name, kind: name.includes("/") && !name.startsWith("refs/") ? "remote" : "branch" })
  }
  return refs
}

/**
 * The latest commits, newest first, parents before children never reordered (topological order).
 * `all`: every branch, remote branch and tag, not only what the current branch reaches (stashes
 * are left out). null outside a repository; empty before the first commit.
 */
export async function gitLog(cwd: string, all = false): Promise<CommitLog | null> {
  const top = await runRaw(cwd, ["rev-parse", "--show-toplevel"])
  if (!top.ok) return null
  const root = top.stdout.trim()
  if (!(await runRaw(root, ["rev-parse", "--verify", "--quiet", "HEAD"])).ok) return { commits: [], truncated: false }
  const result = await runRaw(root, [
    "log",
    `-n${MAX_COMMITS + 1}`,
    "--topo-order",
    "--decorate=short",
    "--format=%H%x1f%P%x1f%h%x1f%an%x1f%at%x1f%D%x1f%s%x1e",
    ...(all ? ["--branches", "--remotes", "--tags", "HEAD"] : []),
  ])
  if (!result.ok) return null
  const listed = result.stdout
    .split("\x1e")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record): CommitSummary => {
      const [hash = "", parents = "", short = "", author = "", time = "0", decoration = "", subject = ""] =
        record.split("\x1f")
      return {
        hash,
        short,
        author,
        time: Number(time),
        subject,
        parents: parents.split(" ").filter(Boolean),
        refs: parseRefs(decoration),
      }
    })
  return { commits: listed.slice(0, MAX_COMMITS), truncated: listed.length > MAX_COMMITS }
}

interface CommitRange {
  root: string
  /** What the commit is compared with: its first parent, or the empty tree. */
  from: string
  to: string
  /** A stash commit keeps its new (untracked) files in a commit of their own. */
  untracked: string | null
}

/** Resolves a commit from the UI; only full or short hex hashes of existing commits are accepted. */
async function commitRange(cwd: string, hash: string): Promise<CommitRange> {
  if (!/^[0-9a-f]{7,40}$/.test(hash)) throw new GitError("Not a commit")
  const top = await runRaw(cwd, ["rev-parse", "--show-toplevel"])
  const root = top.ok ? top.stdout.trim() : ""
  if (!root) throw new GitError("Not a git repository")
  const commit = await runRaw(root, ["rev-parse", "--verify", "--quiet", `${hash}^{commit}`])
  if (!commit.ok) throw new GitError("No such commit")
  const to = commit.stdout.trim()
  const parent = await runRaw(root, ["rev-parse", "--verify", "--quiet", `${to}^1`])
  let untracked: string | null = null
  if ((await stashHashes(root)).includes(to)) {
    const third = await runRaw(root, ["rev-parse", "--verify", "--quiet", `${to}^3`])
    if (third.ok) untracked = third.stdout.trim()
  }
  return { root, from: parent.ok ? parent.stdout.trim() : EMPTY_TREE, to, untracked }
}

/** The files that differ between two trees/commits, with line counts. */
async function rangeFiles(root: string, from: string, to: string): Promise<ChangedFile[]> {
  const names = await runRaw(root, ["diff", "--no-renames", "--name-status", "-z", from, to])
  if (!names.ok) throw new GitError(names.stderr.trim() || "Could not read the commit")
  const counts = new Map<string, { added: number | null; removed: number | null }>()
  const numstat = await runRaw(root, ["diff", "--no-renames", "--numstat", "-z", from, to])
  for (const record of numstat.stdout.split("\0")) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(record)
    if (match) {
      const number = (value: string) => (value === "-" ? null : Number(value))
      counts.set(match[3], { added: number(match[1]), removed: number(match[2]) })
    }
  }
  const tokens = names.stdout.split("\0").filter(Boolean)
  const all: ChangedFile[] = []
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const letter = tokens[i][0]
    const file = tokens[i + 1]
    const status: ChangeStatus = letter === "A" ? "A" : letter === "D" ? "D" : "M"
    all.push({ path: file, status, ...(counts.get(file) ?? { added: 0, removed: 0 }), mtime: null })
  }
  return all
}

/**
 * The files a commit changed (against its first parent), with line counts; a stash includes its
 * new files. `message` is the commit's full message (subject and body).
 */
export async function gitCommitFiles(cwd: string, hash: string): Promise<Changes & { message: string }> {
  const { root, from, to, untracked } = await commitRange(cwd, hash)
  const log = await runRaw(root, ["log", "-1", "--format=%B", to])
  const all = [
    ...(await rangeFiles(root, from, to)),
    ...(untracked ? await rangeFiles(root, EMPTY_TREE, untracked) : []),
  ]
  all.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return {
    files: all.slice(0, MAX_FILES),
    truncated: all.length > MAX_FILES,
    message: log.ok ? log.stdout.trim() : "",
  }
}

/** The diff of one file in a commit, with the whole file as context (a few lines when very large). */
export async function gitCommitDiff(cwd: string, hash: string, file: string): Promise<FileDiff> {
  const { root, from, to, untracked } = await commitRange(cwd, hash)
  const diffOf = async (a: string, b: string) => {
    const diff = (context: number) =>
      runRaw(root, ["diff", "--no-renames", `--unified=${context}`, a, b, "--", file], {
        maxBuffer: MAX_DIFF_BYTES,
      })
    let result = await diff(FULL_CONTEXT)
    let partial = false
    if (result.overflow) {
      result = await diff(5)
      partial = true
    }
    if (!result.ok) throw new GitError(result.stderr.trim() || `Could not diff ${file}`)
    return { result, partial }
  }
  let { result, partial } = await diffOf(from, to)
  if (!result.stdout && untracked) ({ result, partial } = await diffOf(EMPTY_TREE, untracked))
  const start = result.stdout.indexOf("\n@@")
  if (start < 0) return { text: "", binary: /^Binary files |^GIT binary patch/m.test(result.stdout), partial }
  return { text: result.stdout.slice(start + 1), binary: false, partial }
}

// --- Stash ------------------------------------------------------------------------------------

export interface StashEntry {
  /** Position in `git stash list` (0 = newest). */
  index: number
  /** The stash commit; the UI sends it back with the index so a changed list is noticed. */
  hash: string
  /** The message the stash was made with, or what git made of it ("WIP: subject"). */
  message: string
  /** The branch it was made on. */
  branch: string
  /** Seconds since 1970. */
  time: number
}

async function stashHashes(root: string): Promise<string[]> {
  const result = await runRaw(root, ["stash", "list", "--format=%H"])
  return result.ok ? result.stdout.split("\n").filter(Boolean) : []
}

/** The stashes of the repository `cwd` is in, newest first; null outside a repository. */
export async function gitStashList(cwd: string): Promise<StashEntry[] | null> {
  const top = await runRaw(cwd, ["rev-parse", "--show-toplevel"])
  if (!top.ok) return null
  const result = await runRaw(top.stdout.trim(), ["stash", "list", "--format=%H%x1f%ct%x1f%gs%x1e"])
  if (!result.ok) return []
  return result.stdout
    .split("\x1e")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record, index): StashEntry => {
      const [hash = "", time = "0", subject = ""] = record.split("\x1f")
      // "On main: my message" or "WIP on main: 1a2b3c4 last commit subject"
      const match = /^(WIP on|On) ([^:]*): ([\s\S]*)$/.exec(subject)
      const branch = match?.[2] ?? ""
      const message = !match ? subject : match[1] === "On" ? match[3] : `WIP: ${match[3].replace(/^[0-9a-f]+ /, "")}`
      return { index, hash, message, branch, time: Number(time) }
    })
}

/**
 * Stashes exactly the given files (relative to the repository root, as listed by gitStatus),
 * new files too, and restores them in the working tree as they were at the last commit.
 */
export async function gitStashPush(cwd: string, files: string[], message: string) {
  if (files.length === 0) throw new GitError("Choose the files to stash.")
  const repo = await repoStatus(cwd)
  if (!repo) throw new GitError("Not a git repository")
  listedEntries(repo, files)
  const before = (await stashHashes(repo.root)).length
  const text = message.trim()
  const args = ["stash", "push", "--include-untracked", ...(text ? ["-m", text] : []), "--", ...files]
  const result = await runRaw(repo.root, args, { timeout: COMMIT_TIMEOUT_MS })
  if (!result.ok) throw new GitError(tail(result) || "git stash failed")
  // Git exits 0 and says "No local changes to save" when there was nothing to stash.
  if ((await stashHashes(repo.root)).length === before) throw new GitError("Nothing to stash.")
}

/** The stash at `index`, if it is still the one the UI saw (`hash`). */
async function stashAt(cwd: string, index: number, hash: string) {
  const top = await runRaw(cwd, ["rev-parse", "--show-toplevel"])
  if (!top.ok) throw new GitError("Not a git repository")
  const root = top.stdout.trim()
  if (!Number.isInteger(index) || index < 0 || (await stashHashes(root))[index] !== hash) {
    throw new GitError("The stash list has changed. Look at it again.")
  }
  return { root, ref: `stash@{${index}}` }
}

/** apply: put the changes back and keep the stash; pop: put them back and remove the stash; drop: remove it. */
export async function gitStashAction(
  cwd: string,
  action: "apply" | "pop" | "drop",
  index: number,
  hash: string
): Promise<string> {
  const { root, ref } = await stashAt(cwd, index, hash)
  const result = await runRaw(root, ["stash", action, ref], { timeout: COMMIT_TIMEOUT_MS })
  if (!result.ok) {
    const kept = action === "drop" ? "" : "\nThe stash is kept."
    // Git follows its complaint with the whole `git status`: not needed here.
    const complaint = tail(result)
      .split(/\n(?=On branch |HEAD detached |Changes not staged|Untracked files)/)[0]
      .split("\n")
      .filter((line) => !line.startsWith("The stash entry is kept"))
      .join("\n")
      .trim()
    throw new GitError((complaint || `git stash ${action} failed`) + kept)
  }
  return action === "apply" ? "Applied." : action === "pop" ? "Applied and removed." : "Dropped."
}

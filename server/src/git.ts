import { execFile } from "node:child_process"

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

/** Git refused to switch (e.g. local changes would be overwritten); `message` is git's. */
export class GitError extends Error {}

/**
 * Switches to the local branch `branch` (`git switch`, which refuses when local changes would
 * be lost). Only existing local branches are accepted.
 */
export async function gitSwitch(cwd: string, branch: string) {
  if (!(await gitBranches(cwd)).includes(branch)) throw new GitError(`No local branch "${branch}"`)
  const { ok, output } = await run(cwd, ["switch", "--quiet", branch])
  if (!ok) throw new GitError(output || `Could not switch to "${branch}"`)
}

import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { gitBranch, gitBranches, gitSwitch } from "../dist/git.js"

const git = (cwd, ...args) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim()

describe("gitBranch", () => {
  let dir
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-git-")))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("null outside a repository", async () => {
    assert.equal(await gitBranch(dir), null)
  })

  test("the branch, also before the first commit and in subfolders", async () => {
    const repo = path.join(dir, "repo")
    await mkdir(path.join(repo, "sub"), { recursive: true })
    git(repo, "init", "--quiet", "--initial-branch=main")
    assert.equal(await gitBranch(repo), "main")
    git(repo, "commit", "--quiet", "--allow-empty", "-m", "first")
    git(repo, "switch", "--quiet", "-c", "feat/x")
    assert.equal(await gitBranch(path.join(repo, "sub")), "feat/x")
  })

  test("the short commit hash when HEAD is detached", async () => {
    const repo = path.join(dir, "repo")
    git(repo, "switch", "--quiet", "--detach")
    assert.equal(await gitBranch(repo), git(repo, "rev-parse", "--short", "HEAD"))
  })

  test("null for a folder that does not exist", async () => {
    assert.equal(await gitBranch(path.join(dir, "missing")), null)
    assert.deepEqual(await gitBranches(path.join(dir, "missing")), [])
  })

  test("gitBranches lists local branches; gitSwitch switches, refusing unknown ones and lost changes", async () => {
    const repo = path.join(dir, "switch")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "f.txt"), "main\n")
    git(repo, "add", "f.txt")
    git(repo, "commit", "--quiet", "-m", "first")
    git(repo, "switch", "--quiet", "-c", "other")
    await writeFile(path.join(repo, "f.txt"), "other\n")
    git(repo, "commit", "--quiet", "-am", "second")
    assert.deepEqual((await gitBranches(repo)).sort(), ["main", "other"])
    await gitSwitch(repo, "main")
    assert.equal(await gitBranch(repo), "main")
    await assert.rejects(gitSwitch(repo, "nope"), /No local branch "nope"/)
    await assert.rejects(gitSwitch(repo, "--force"), /No local branch/)
    await writeFile(path.join(repo, "f.txt"), "local change\n") // would be overwritten
    await assert.rejects(gitSwitch(repo, "other"), /local changes|overwritten/)
    assert.equal(await gitBranch(repo), "main")
  })
})

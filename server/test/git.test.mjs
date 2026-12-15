import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { chmod, mkdir, mkdtemp, realpath, rm, unlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import {
  gitBranch,
  gitBranches,
  gitCommit,
  gitCommitDiff,
  gitCommitFiles,
  gitCreateBranch,
  gitDiff,
  gitDiscard,
  gitFetch,
  gitLog,
  gitPull,
  gitPush,
  gitRemoteBranches,
  gitStashAction,
  gitStashList,
  gitStashPush,
  gitSync,
  gitStatus,
  gitSwitch,
  findRepos,
  gitRepoOf,
  gitRepoSummary,
} from "../dist/git.js"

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
    await assert.rejects(gitSwitch(repo, "nope"), /No branch "nope"/)
    await assert.rejects(gitSwitch(repo, "--force"), /No branch/)
    await writeFile(path.join(repo, "f.txt"), "local change\n") // would be overwritten
    await assert.rejects(gitSwitch(repo, "other"), /local changes|overwritten/)
    assert.equal(await gitBranch(repo), "main")
  })
})

describe("gitStatus and gitDiff", () => {
  let dir
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-changes-")))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  const byPath = (changes) => Object.fromEntries(changes.files.map((f) => [f.path, f]))
  const lines = (n, mark) => Array.from({ length: n }, (_, i) => (i === 4 && mark ? mark : `line ${i + 1}`)).join("\n") + "\n"

  test("null outside a repository", async () => {
    assert.equal(await gitStatus(dir), null)
    await assert.rejects(gitDiff(dir, "a.txt"), /Not a git repository/)
  })

  test("modified, added, deleted and new files with their line counts, from a subfolder too", async () => {
    const repo = path.join(dir, "repo")
    await mkdir(path.join(repo, "sub"), { recursive: true })
    git(repo, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "a.txt"), lines(10))
    await writeFile(path.join(repo, "gone.txt"), "bye\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "first")
    assert.deepEqual((await gitStatus(repo)).files, []) // clean

    await writeFile(path.join(repo, "a.txt"), lines(10, "changed line")) // 1 line replaced
    await writeFile(path.join(repo, "b.txt"), "x\ny\n")
    git(repo, "add", "b.txt") // staged new file
    await unlink(path.join(repo, "gone.txt"))
    await mkdir(path.join(repo, "new dir"))
    await writeFile(path.join(repo, "new dir", "with space.txt"), "1\n2\n3") // no final newline
    await writeFile(path.join(repo, "bin.dat"), Buffer.from([1, 2, 0, 3]))

    for (const cwd of [repo, path.join(repo, "sub")]) {
      const changes = await gitStatus(cwd)
      assert.equal(changes.truncated, false)
      assert.deepEqual(changes.files.map((f) => f.path), ["a.txt", "b.txt", "bin.dat", "gone.txt", "new dir/with space.txt"])
      const files = byPath(changes)
      assert.deepEqual([files["a.txt"].status, files["a.txt"].added, files["a.txt"].removed], ["M", 1, 1])
      assert.deepEqual([files["b.txt"].status, files["b.txt"].added, files["b.txt"].removed], ["A", 2, 0])
      assert.deepEqual([files["gone.txt"].status, files["gone.txt"].added, files["gone.txt"].removed, files["gone.txt"].mtime], ["D", 0, 1, null])
      assert.deepEqual([files["new dir/with space.txt"].status, files["new dir/with space.txt"].added], ["?", 3])
      assert.deepEqual([files["bin.dat"].status, files["bin.dat"].added], ["?", null]) // binary
      assert.ok(files["a.txt"].mtime > 0)
    }
  })

  test("gitDiff shows the whole file as context, new and deleted files, and refuses other paths", async () => {
    const repo = path.join(dir, "repo")
    const modified = await gitDiff(repo, "a.txt")
    assert.equal(modified.binary, false)
    assert.equal(modified.partial, false)
    assert.ok(modified.text.startsWith("@@ "), modified.text.slice(0, 40))
    const body = modified.text.split("\n").filter((l) => l !== "")
    assert.equal(body.length, 1 + 10 + 1) // hunk header, all 10 lines, the replaced one twice
    assert.ok(body.includes("-line 5") && body.includes("+changed line") && body.includes(" line 10"))

    const added = (await gitDiff(repo, "new dir/with space.txt")).text
    assert.match(added, /\n\+3\n\\ No newline at end of file/)
    assert.equal((added.match(/^\+\d$/gm) ?? []).length, 3)
    assert.match((await gitDiff(repo, "gone.txt")).text, /^-bye$/m)
    assert.match((await gitDiff(repo, "b.txt")).text, /^\+x$/m) // staged, new
    assert.deepEqual(await gitDiff(repo, "bin.dat"), { text: "", binary: true, partial: false })

    await assert.rejects(gitDiff(repo, "nope.txt"), /No changes in nope.txt/)
    await assert.rejects(gitDiff(repo, "../outside.txt"), /No changes in/)
    await assert.rejects(gitDiff(repo, "--output=x"), /No changes in/)
  })

  test("a repository without a first commit", async () => {
    const repo = path.join(dir, "unborn")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "s.txt"), "staged\n")
    git(repo, "add", "s.txt")
    await writeFile(path.join(repo, "u.txt"), "untracked\n")
    const files = byPath(await gitStatus(repo))
    assert.deepEqual([files["s.txt"].status, files["s.txt"].added], ["A", 1])
    assert.deepEqual([files["u.txt"].status, files["u.txt"].added], ["?", 1])
    assert.match((await gitDiff(repo, "s.txt")).text, /^\+staged$/m)
    assert.match((await gitDiff(repo, "u.txt")).text, /^\+untracked$/m)
  })

  test("a long list is cut off", async () => {
    const repo = path.join(dir, "many")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    await Promise.all(Array.from({ length: 310 }, (_, i) => writeFile(path.join(repo, `f${i}.txt`), "x\n")))
    const changes = await gitStatus(repo)
    assert.equal(changes.files.length, 300)
    assert.equal(changes.truncated, true)
  })
})

describe("gitCommit", () => {
  let dir
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-commit-")))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  async function repoWith(name, files) {
    const repo = path.join(dir, name)
    await mkdir(repo, { recursive: true })
    git(repo, "init", "--quiet", "--initial-branch=main")
    git(repo, "config", "user.name", "Test")
    git(repo, "config", "user.email", "test@example.com")
    for (const [file, text] of Object.entries(files)) await writeFile(path.join(repo, file), text)
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "base")
    return repo
  }
  const committed = (repo) => git(repo, "show", "--name-only", "--format=", "HEAD").split("\n").filter(Boolean).sort()

  test("commits exactly the chosen files, new and deleted ones too; other changes stay", async () => {
    const repo = await repoWith("partial", { "a.txt": "1\n", "gone.txt": "2\n", "keep.txt": "3\n" })
    await writeFile(path.join(repo, "a.txt"), "1b\n")
    await writeFile(path.join(repo, "new file.txt"), "new\n")
    await unlink(path.join(repo, "gone.txt"))
    await writeFile(path.join(repo, "staged.txt"), "staged\n")
    git(repo, "add", "staged.txt") // staged earlier, not chosen
    await writeFile(path.join(repo, "keep.txt"), "3b\n") // changed, not chosen

    const result = await gitCommit(repo, ["a.txt", "new file.txt", "gone.txt"], "  Chosen files\n\nWith a body.  ")
    assert.equal(result.subject, "Chosen files")
    assert.equal(result.hash, git(repo, "rev-parse", "--short", "HEAD"))
    assert.equal(git(repo, "log", "-1", "--format=%B").trim(), "Chosen files\n\nWith a body.")
    assert.deepEqual(committed(repo), ["a.txt", "gone.txt", "new file.txt"])
    const rest = (await gitStatus(repo)).files.map((f) => `${f.status}:${f.path}`)
    assert.deepEqual(rest, ["M:keep.txt", "A:staged.txt"])
  })

  test("a message that starts with a dash, and a subfolder as working directory", async () => {
    const repo = await repoWith("dash", { "a.txt": "1\n" })
    await mkdir(path.join(repo, "sub"))
    await writeFile(path.join(repo, "a.txt"), "2\n")
    await gitCommit(path.join(repo, "sub"), ["a.txt"], "-fix: a dash")
    assert.equal(git(repo, "log", "-1", "--format=%s"), "-fix: a dash")
  })

  test("a repository without a first commit", async () => {
    const repo = path.join(dir, "unborn")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    git(repo, "config", "user.name", "Test")
    git(repo, "config", "user.email", "test@example.com")
    await writeFile(path.join(repo, "a.txt"), "a\n")
    await writeFile(path.join(repo, "b.txt"), "b\n")
    await gitCommit(repo, ["a.txt"], "first")
    assert.deepEqual(committed(repo), ["a.txt"])
    assert.deepEqual((await gitStatus(repo)).files.map((f) => f.path), ["b.txt"])
  })

  test("refuses an empty message, no files and files that are not changed", async () => {
    const repo = await repoWith("refuse", { "a.txt": "1\n", "clean.txt": "c\n" })
    await writeFile(path.join(repo, "a.txt"), "2\n")
    await assert.rejects(gitCommit(repo, ["a.txt"], "  \n "), /Write a commit message/)
    await assert.rejects(gitCommit(repo, [], "msg"), /Choose the files/)
    await assert.rejects(gitCommit(repo, ["a.txt", "clean.txt"], "msg"), /No longer changed: clean.txt/)
    await assert.rejects(gitCommit(repo, ["../outside.txt"], "msg"), /No longer changed/)
    await assert.rejects(gitCommit(dir, ["a.txt"], "msg"), /Not a git repository/)
    assert.equal(git(repo, "log", "--format=%s"), "base") // nothing was committed
  })

  test("a failing hook: its output is the error and nothing is committed", async () => {
    const repo = await repoWith("hook", { "a.txt": "1\n" })
    const hook = path.join(repo, ".git", "hooks", "pre-commit")
    await writeFile(hook, "#!/bin/sh\necho 'lint failed: a.txt' >&2\nexit 1\n")
    await chmod(hook, 0o755)
    await writeFile(path.join(repo, "a.txt"), "2\n")
    await assert.rejects(gitCommit(repo, ["a.txt"], "msg"), /lint failed: a.txt/)
    assert.equal(git(repo, "log", "--format=%s"), "base")
  })
})

describe("history", () => {
  let dir
  let repo
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-history-")))
    repo = path.join(dir, "repo")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("null outside a repository, empty before the first commit", async () => {
    assert.equal(await gitLog(path.join(dir, "missing")), null)
    assert.deepEqual(await gitLog(repo), { commits: [], truncated: false })
  })

  test("lists commits newest first; the files and diff of a commit, also the first one", async () => {
    await writeFile(path.join(repo, "a.txt"), "one\ntwo\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "First")
    await writeFile(path.join(repo, "a.txt"), "one\nTWO\nthree\n")
    await writeFile(path.join(repo, "b.txt"), "b\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "Second\n\nbody")
    const log = await gitLog(repo)
    assert.deepEqual(log.commits.map((c) => c.subject), ["Second", "First"])
    assert.equal(log.commits[0].short, git(repo, "rev-parse", "--short", "HEAD"))
    assert.equal(log.commits[0].author, "t")
    assert.equal(log.truncated, false)

    const second = await gitCommitFiles(repo, log.commits[0].hash)
    assert.deepEqual(second.files.map((f) => [f.path, f.status, f.added, f.removed]), [
      ["a.txt", "M", 2, 1],
      ["b.txt", "A", 1, 0],
    ])
    assert.equal(second.message, "Second\n\nbody")
    const diff = await gitCommitDiff(repo, log.commits[0].hash, "a.txt")
    assert.match(diff.text, /^@@/)
    assert.match(diff.text, /-two\n\+TWO\n\+three/)

    const first = await gitCommitFiles(repo, log.commits[1].hash)
    assert.deepEqual(first.files.map((f) => [f.path, f.status, f.added]), [["a.txt", "A", 2]])
    assert.match((await gitCommitDiff(repo, log.commits[1].hash, "a.txt")).text, /\+one/)
  })

  test("parents and refs; all branches (without stashes) or only the current one", async () => {
    git(repo, "branch", "side", "HEAD~1")
    git(repo, "switch", "--quiet", "side")
    await writeFile(path.join(repo, "s.txt"), "s\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "On side")
    git(repo, "switch", "--quiet", "main")
    git(repo, "merge", "--quiet", "--no-ff", "-m", "Merge side", "side")
    git(repo, "tag", "v1")
    await writeFile(path.join(repo, "a.txt"), "stashed\n")
    git(repo, "stash", "push", "--quiet")
    const current = await gitLog(repo)
    const merge = current.commits[0]
    assert.equal(merge.subject, "Merge side")
    assert.equal(merge.parents.length, 2)
    assert.deepEqual(merge.refs, [{ name: "main", kind: "head" }, { name: "v1", kind: "tag" }])
    git(repo, "switch", "--quiet", "side")
    git(repo, "switch", "--quiet", "-c", "only-here")
    await writeFile(path.join(repo, "o.txt"), "o\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "Only on another branch")
    git(repo, "switch", "--quiet", "main")
    assert.ok(!(await gitLog(repo)).commits.some((c) => c.subject === "Only on another branch"))
    const everything = await gitLog(repo, true)
    assert.ok(everything.commits.some((c) => c.subject === "Only on another branch"))
    assert.ok(!everything.commits.some((c) => /WIP|index on/.test(c.subject)), "stash commits are left out")
    assert.equal(everything.commits[0].parents.length > 0, true)
    git(repo, "stash", "drop", "--quiet")
  })

  test("refuses anything that is not a commit", async () => {
    await assert.rejects(gitCommitFiles(repo, "--output=x"), /Not a commit/)
    await assert.rejects(gitCommitFiles(repo, "deadbeef"), /No such commit/)
    await assert.rejects(gitCommitDiff(path.join(dir, "missing"), "abcdef1", "a.txt"), /Not a git repository/)
  })

  test("a long history is cut off at 100 commits", async () => {
    const long = path.join(dir, "long")
    await mkdir(long)
    git(long, "init", "--quiet", "--initial-branch=main")
    const input = Array.from({ length: 101 }, (_, i) => `commit refs/heads/main\ncommitter t <t@t> ${1000 + i} +0000\ndata ${`c${i}`.length}\nc${i}\n`).join("\n")
    execFileSync("git", ["-C", long, "fast-import", "--quiet"], { input })
    const log = await gitLog(long)
    assert.equal(log.commits.length, 100)
    assert.equal(log.truncated, true)
    assert.equal(log.commits[0].subject, "c100")
  })
})

describe("gitCreateBranch", () => {
  let dir
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-newbranch-")))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("creates and switches, local changes come along; refuses bad and taken names", async () => {
    const repo = path.join(dir, "repo")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "f.txt"), "1\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "first")
    await writeFile(path.join(repo, "f.txt"), "2\n")
    assert.equal(await gitCreateBranch(repo, "  feat/x "), "feat/x")
    assert.equal(await gitBranch(repo), "feat/x")
    assert.equal(git(repo, "status", "--porcelain"), "M f.txt")
    await assert.rejects(gitCreateBranch(repo, "feat/x"), /already exists/)
    await assert.rejects(gitCreateBranch(repo, "bad name"), /not a valid branch name/)
    await assert.rejects(gitCreateBranch(repo, "-x"), /not a valid branch name/)
    await assert.rejects(gitCreateBranch(repo, "  "), /Write a branch name/)
    assert.deepEqual((await gitBranches(repo)).sort(), ["feat/x", "main"])
  })

  test("before the first commit", async () => {
    const repo = path.join(dir, "empty")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    assert.equal(await gitCreateBranch(repo, "dev"), "dev")
    assert.equal(await gitBranch(repo), "dev")
  })
})

describe("pull and push", () => {
  let dir, remote, a, b
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-sync-")))
    remote = path.join(dir, "remote.git")
    a = path.join(dir, "a")
    b = path.join(dir, "b")
    execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", remote])
    await mkdir(a)
    git(a, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(a, "f.txt"), "1\n")
    git(a, "add", ".")
    git(a, "commit", "--quiet", "-m", "first")
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("no remote: nothing to sync, push says so", async () => {
    assert.deepEqual(await gitSync(a), { upstream: null, ahead: 0, behind: 0, hasRemote: false })
    await assert.rejects(gitPush(a), /no remote/)
    await assert.rejects(gitPull(a), /no upstream/)
    assert.equal(await gitSync(path.join(dir, "missing")), null)
  })

  test("the first push sets the upstream; ahead and behind are counted", async () => {
    git(a, "remote", "add", "origin", remote)
    assert.deepEqual(await gitSync(a), { upstream: null, ahead: 0, behind: 0, hasRemote: true })
    assert.equal(await gitPush(a), "Pushed.")
    assert.deepEqual(await gitSync(a), { upstream: "origin/main", ahead: 0, behind: 0, hasRemote: true })
    assert.equal(await gitPush(a), "Nothing to push.")
    await writeFile(path.join(a, "f.txt"), "2\n")
    git(a, "commit", "--quiet", "-am", "second")
    assert.equal((await gitSync(a)).ahead, 1)
    await gitPush(a)
    assert.equal((await gitSync(a)).ahead, 0)
  })

  test("pull fast-forwards; a diverged branch is refused, nothing is rewritten", async () => {
    execFileSync("git", ["clone", "--quiet", remote, b])
    await writeFile(path.join(b, "g.txt"), "g\n")
    git(b, "add", ".")
    git(b, "commit", "--quiet", "-m", "from b")
    await gitPush(b)
    git(a, "fetch", "--quiet")
    assert.equal((await gitSync(a)).behind, 1)
    assert.equal(await gitPull(a), "Pulled.")
    assert.equal(await gitPull(a), "Already up to date.")
    assert.deepEqual(await gitSync(a), { upstream: "origin/main", ahead: 0, behind: 0, hasRemote: true })
    assert.equal(git(a, "log", "-1", "--format=%s"), "from b")

    await writeFile(path.join(a, "f.txt"), "local\n")
    git(a, "commit", "--quiet", "-am", "local")
    await writeFile(path.join(b, "g.txt"), "remote\n")
    git(b, "commit", "--quiet", "-am", "remote")
    await gitPush(b)
    const head = git(a, "rev-parse", "HEAD")
    await assert.rejects(gitPull(a), /./)
    assert.equal(git(a, "rev-parse", "HEAD"), head)
    // The push is refused too (not a fast-forward) and never forced.
    git(a, "fetch", "--quiet")
    await assert.rejects(gitPush(a), /./)
  })
})

describe("fetch and remote branches", () => {
  let dir, remote, a, b
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-remote-")))
    remote = path.join(dir, "remote.git")
    a = path.join(dir, "a")
    b = path.join(dir, "b")
    execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", remote])
    await mkdir(a)
    git(a, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(a, "f.txt"), "1\n")
    git(a, "add", ".")
    git(a, "commit", "--quiet", "-m", "first")
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("no remote: nothing to fetch, no remote branches", async () => {
    await assert.rejects(gitFetch(a), /no remote/)
    assert.deepEqual(await gitRemoteBranches(a), [])
  })

  test("fetch makes new remote branches and commits visible; switching creates a tracking branch", async () => {
    git(a, "remote", "add", "origin", remote)
    await gitPush(a)
    execFileSync("git", ["clone", "--quiet", remote, b])
    git(b, "switch", "--quiet", "-c", "feat/x")
    await writeFile(path.join(b, "g.txt"), "g\n")
    git(b, "add", ".")
    git(b, "commit", "--quiet", "-m", "on feat/x")
    git(b, "push", "--quiet", "-u", "origin", "feat/x")
    git(b, "switch", "--quiet", "main")
    await writeFile(path.join(b, "f.txt"), "2\n")
    git(b, "commit", "--quiet", "-am", "second")
    await gitPush(b)

    assert.deepEqual(await gitRemoteBranches(a), [])
    assert.equal((await gitSync(a)).behind, 0)
    assert.equal(await gitFetch(a), "Fetched.")
    assert.deepEqual(await gitRemoteBranches(a), ["origin/feat/x"]) // origin/main has a local branch
    assert.equal((await gitSync(a)).behind, 1)

    await gitSwitch(a, "origin/feat/x")
    assert.equal(await gitBranch(a), "feat/x")
    assert.equal(git(a, "rev-parse", "--abbrev-ref", "@{upstream}"), "origin/feat/x")
    assert.deepEqual(await gitRemoteBranches(a), [])

    // The local branch exists now: the remote one just leads there. Unknown names are refused.
    git(a, "switch", "--quiet", "main")
    await gitSwitch(a, "origin/feat/x")
    assert.equal(await gitBranch(a), "feat/x")
    await assert.rejects(gitSwitch(a, "origin/nope"), /No branch "origin\/nope"/)
  })

  test("a branch deleted on the remote is pruned by fetch", async () => {
    git(b, "push", "--quiet", "origin", "--delete", "feat/x")
    git(a, "switch", "--quiet", "main")
    git(a, "branch", "--quiet", "-D", "feat/x")
    await gitFetch(a)
    assert.deepEqual(await gitRemoteBranches(a), [])
  })
})

describe("stash", () => {
  let dir, repo
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-stash-")))
    repo = path.join(dir, "repo")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "a.txt"), "1\n")
    await writeFile(path.join(repo, "b.txt"), "b\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "first")
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("null outside a repository, empty without stashes", async () => {
    assert.equal(await gitStashList(path.join(dir, "missing")), null)
    assert.deepEqual(await gitStashList(repo), [])
  })

  test("stashes exactly the chosen files, new ones too; the others stay; the stash shows its files and diffs", async () => {
    await writeFile(path.join(repo, "a.txt"), "1\n2\n")
    await writeFile(path.join(repo, "b.txt"), "changed\n")
    await writeFile(path.join(repo, "new.txt"), "new\n")
    await gitStashPush(repo, ["a.txt", "new.txt"], "my work")
    assert.equal(git(repo, "status", "--porcelain"), "M b.txt")
    const [entry] = await gitStashList(repo)
    assert.deepEqual({ index: entry.index, message: entry.message, branch: entry.branch }, { index: 0, message: "my work", branch: "main" })
    const files = await gitCommitFiles(repo, entry.hash)
    assert.deepEqual(files.files.map((f) => [f.path, f.status, f.added, f.removed]), [
      ["a.txt", "M", 1, 0],
      ["new.txt", "A", 1, 0],
    ])
    assert.match((await gitCommitDiff(repo, entry.hash, "new.txt")).text, /\+new/)
    assert.match((await gitCommitDiff(repo, entry.hash, "a.txt")).text, /\+2/)
  })

  test("apply keeps the stash, pop removes it, a changed list is refused", async () => {
    const [entry] = await gitStashList(repo)
    await assert.rejects(gitStashAction(repo, "apply", 0, "0".repeat(40)), /list has changed/)
    await assert.rejects(gitStashAction(repo, "drop", 5, entry.hash), /list has changed/)
    assert.equal(await gitStashAction(repo, "apply", 0, entry.hash), "Applied.")
    assert.equal((await gitStashList(repo)).length, 1)
    assert.equal(git(repo, "status", "--porcelain").split("\n").length, 3)
    // Applying again conflicts with what is there now: refused, the stash is kept.
    await assert.rejects(gitStashAction(repo, "pop", 0, entry.hash), /./)
    assert.equal((await gitStashList(repo)).length, 1)
    git(repo, "checkout", "--quiet", "--", "a.txt")
    await rm(path.join(repo, "new.txt"))
    assert.equal(await gitStashAction(repo, "pop", 0, entry.hash), "Applied and removed.")
    assert.deepEqual(await gitStashList(repo), [])
  })

  test("drop, a stash without a message, and nothing to stash", async () => {
    await gitStashPush(repo, ["a.txt"], "")
    const [entry] = await gitStashList(repo)
    assert.match(entry.message, /^WIP: first/)
    assert.equal(await gitStashAction(repo, "drop", 0, entry.hash), "Dropped.")
    assert.deepEqual(await gitStashList(repo), [])
    await assert.rejects(gitStashPush(repo, [], "x"), /Choose the files/)
    await assert.rejects(gitStashPush(repo, ["a.txt"], "x"), /No longer changed/)
  })
})

describe("gitDiscard", () => {
  let dir
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-discard-")))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("modified, deleted, staged, added, new and pattern-like files go back to the last commit; others stay", async () => {
    const repo = path.join(dir, "repo")
    await mkdir(path.join(repo, "sub"), { recursive: true })
    git(repo, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "a.txt"), "a\n")
    await writeFile(path.join(repo, "gone.txt"), "gone\n")
    await writeFile(path.join(repo, "staged.txt"), "staged\n")
    await writeFile(path.join(repo, "keep.txt"), "keep\n")
    await writeFile(path.join(repo, "*"), "star\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "first")

    await writeFile(path.join(repo, "a.txt"), "a changed\n")
    await unlink(path.join(repo, "gone.txt"))
    await writeFile(path.join(repo, "staged.txt"), "staged changed\n")
    git(repo, "add", "staged.txt")
    await writeFile(path.join(repo, "added.txt"), "added\n")
    git(repo, "add", "added.txt")
    await writeFile(path.join(repo, "sub", "new.txt"), "new\n")
    await writeFile(path.join(repo, "keep.txt"), "keep changed\n")
    await writeFile(path.join(repo, "*"), "star changed\n")

    // A pattern-like name only means that file.
    await gitDiscard(path.join(repo, "sub"), ["a.txt", "gone.txt", "staged.txt", "added.txt", "sub/new.txt", "*"])
    const changes = await gitStatus(repo)
    assert.deepEqual(changes.files.map((f) => `${f.status} ${f.path}`), ["M keep.txt"])
    assert.equal(git(repo, "show", ":a.txt"), "a")
    assert.equal(git(repo, "cat-file", "-p", "HEAD:staged.txt"), "staged")
    assert.equal(git(repo, "diff", "--cached", "--name-only"), "")
  })

  test("refuses files that are not listed as changed and works before the first commit", async () => {
    const repo = path.join(dir, "fresh")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "x.txt"), "x\n")
    git(repo, "add", "x.txt")
    await writeFile(path.join(repo, "y.txt"), "y\n")
    await assert.rejects(gitDiscard(repo, ["../outside.txt"]), /No longer changed/)
    await assert.rejects(gitDiscard(repo, []), /Choose the files/)
    await gitDiscard(repo, ["x.txt", "y.txt"])
    assert.deepEqual((await gitStatus(repo)).files, [])
  })

  test("a file with a merge conflict goes back to the last commit", async () => {
    const repo = path.join(dir, "conflict")
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    await writeFile(path.join(repo, "c.txt"), "base\n")
    git(repo, "add", "c.txt")
    git(repo, "commit", "--quiet", "-m", "base")
    git(repo, "switch", "--quiet", "-c", "other")
    await writeFile(path.join(repo, "c.txt"), "other\n")
    git(repo, "commit", "--quiet", "-am", "other")
    git(repo, "switch", "--quiet", "main")
    await writeFile(path.join(repo, "c.txt"), "main\n")
    git(repo, "commit", "--quiet", "-am", "main")
    assert.throws(() => git(repo, "merge", "--quiet", "other"))
    assert.equal((await gitStatus(repo)).files[0].status, "U")
    await gitDiscard(repo, ["c.txt"])
    assert.deepEqual((await gitStatus(repo)).files, [])
  })
})

describe("gitCommit with parts", () => {
  let dir
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-parts-")))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  const numbered = (n, change = {}) =>
    Array.from({ length: n }, (_, i) => change[i + 1] ?? `line ${i + 1}`).flat().join("\n") + "\n"

  const setup = async (name) => {
    const repo = path.join(dir, name)
    await mkdir(repo)
    git(repo, "init", "--quiet", "--initial-branch=main")
    git(repo, "config", "user.name", "t")
    git(repo, "config", "user.email", "t@t")
    await writeFile(path.join(repo, "f.txt"), numbered(30))
    await writeFile(path.join(repo, "other.txt"), "other\n")
    git(repo, "add", ".")
    git(repo, "commit", "--quiet", "-m", "first")
    return repo
  }

  test("commits only the chosen blocks; the others stay as changes, other files as they were", async () => {
    const repo = await setup("blocks")
    // Block 0: line 3 replaced; block 1: two lines inserted after line 10; block 2: line 20 removed;
    // block 3: line 28 replaced.
    const after = numbered(30, { 3: "THREE", 10: ["line 10", "new a", "new b"], 20: [], 28: "TWENTY-EIGHT" })
    await writeFile(path.join(repo, "f.txt"), after)
    await writeFile(path.join(repo, "other.txt"), "other changed\n")
    git(repo, "add", "other.txt") // staged before: stays staged, not committed

    await gitCommit(repo, ["f.txt"], "part", [{ path: "f.txt", blocks: [1, 3], total: 4 }])
    assert.equal(
      git(repo, "show", "HEAD:f.txt") + "\n",
      numbered(30, { 10: ["line 10", "new a", "new b"], 28: "TWENTY-EIGHT" })
    )
    assert.equal(git(repo, "show", "HEAD", "--format=%s", "--name-only"), "part\n\nf.txt")
    // The working tree is untouched; what was left out is still a change.
    assert.equal(git(repo, "diff", "HEAD", "--name-only"), "f.txt\nother.txt")
    assert.equal(git(repo, "diff", "--cached", "--name-only"), "other.txt")
    const rest = git(repo, "diff", "HEAD", "--unified=0", "--", "f.txt")
    assert.match(rest, /-line 3\n\+THREE/)
    assert.match(rest, /^-line 20$/m)
    assert.doesNotMatch(rest, /new a|TWENTY/)
  })

  test("the first block alone, and whole files next to parts", async () => {
    const repo = await setup("first")
    await writeFile(path.join(repo, "f.txt"), numbered(30, { 1: ["zero", "line 1"], 15: "FIFTEEN" }))
    await writeFile(path.join(repo, "new.txt"), "new\n")
    await gitCommit(repo, ["f.txt", "new.txt"], "mixed", [{ path: "f.txt", blocks: [0], total: 2 }])
    assert.equal(git(repo, "show", "HEAD:f.txt") + "\n", numbered(30, { 1: ["zero", "line 1"] }))
    assert.equal(git(repo, "show", "HEAD:new.txt"), "new")
    assert.deepEqual((await gitStatus(repo)).files.map((f) => `${f.status} ${f.path}`), ["M f.txt"])
  })

  test("refuses a stale block count, new files in part and parts of unticked files", async () => {
    const repo = await setup("refuse")
    await writeFile(path.join(repo, "f.txt"), numbered(30, { 5: "FIVE" }))
    await writeFile(path.join(repo, "n.txt"), "a\nb\n")
    await assert.rejects(gitCommit(repo, ["f.txt"], "x", [{ path: "f.txt", blocks: [0], total: 2 }]), /changed since/)
    await assert.rejects(gitCommit(repo, ["n.txt"], "x", [{ path: "n.txt", blocks: [0], total: 1 }]), /only be committed whole/)
    await assert.rejects(gitCommit(repo, ["n.txt"], "x", [{ path: "f.txt", blocks: [0], total: 1 }]), /Tick f\.txt/)
    assert.equal(git(repo, "rev-list", "--count", "HEAD"), "1")
    assert.equal(git(repo, "diff", "--cached", "--name-only"), "")
  })
})

describe("several repositories", () => {
  let dir
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-repos-")))
    for (const repo of ["one", "group/two", "group/deep/three", "node_modules/dep", ".hidden/four"]) {
      await mkdir(path.join(dir, repo), { recursive: true })
      git(path.join(dir, repo), "init", "--quiet", "--initial-branch=main")
    }
    git(path.join(dir, "one"), "commit", "--quiet", "--allow-empty", "-m", "first")
    await writeFile(path.join(dir, "one", "a.txt"), "1\n2\n")
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("findRepos looks two levels down, not in hidden folders or node_modules", async () => {
    assert.deepEqual(await findRepos(dir), [path.join(dir, "group/two"), path.join(dir, "one")])
    assert.deepEqual(await findRepos(dir, 3), [
      path.join(dir, "group/deep/three"),
      path.join(dir, "group/two"),
      path.join(dir, "one"),
    ])
  })

  test("gitRepoOf finds the repository of a file that does not exist yet", async () => {
    assert.equal(await gitRepoOf(path.join(dir, "one", "new", "deeper", "x.ts")), path.join(dir, "one"))
    assert.equal(await gitRepoOf(path.join(dir, "loose.txt")), null)
  })

  test("gitRepoSummary counts the changed files and lines", async () => {
    const summary = await gitRepoSummary(path.join(dir, "one"))
    assert.deepEqual(summary, {
      root: path.join(dir, "one"),
      name: "one",
      branch: "main",
      files: 1,
      added: 2,
      removed: 0,
      truncated: false,
      changes: [{ path: "a.txt", status: "?", added: 2, removed: 0, mtime: summary.changes[0].mtime }],
    })
    assert.equal(await gitRepoSummary(dir), null)
  })
})

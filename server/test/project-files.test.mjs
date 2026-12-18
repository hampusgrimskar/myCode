import assert from "node:assert/strict"
import { lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"

import { GENERATED_MARK, removeProjectFiles, writeProjectFiles } from "../dist/project-files.js"

describe("project files", () => {
  let dir
  let root
  let repo
  let docs
  const put = async (file, text) => {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, text)
  }
  const project = (folders) => ({ id: "p", name: "Charging", root, folders, own: true, createdAt: "" })
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-project-files-")))
    root = path.join(dir, "project")
    repo = path.join(dir, "repo")
    docs = path.join(dir, "docs")
    await mkdir(root)
    await put(path.join(repo, "AGENTS.md"), "Run the tests with mvn.\n")
    await put(path.join(repo, "CLAUDE.md"), "Claude rules.\n")
    await put(path.join(repo, ".claude", "agents", "reviewer.md"), "---\nname: reviewer\n---\n")
    await put(path.join(repo, ".claude", "commands", "deploy.md"), "Deploy.\n")
    await put(path.join(docs, "AGENTS.md"), "Docs rules.\n")
    await put(path.join(docs, ".claude", "agents", "reviewer.md"), "---\nname: reviewer\n---\n")
    await put(path.join(docs, ".claude", "agents", "writer.md"), "---\nname: writer\n---\n")
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("the linked folders' instructions, CLAUDE.md importing them, links in .claude", async () => {
    await writeProjectFiles(project([repo, docs]), [repo, docs])
    const merged = await readFile(path.join(root, ".tango", "linked-instructions.md"), "utf8")
    assert.ok(merged.startsWith(GENERATED_MARK))
    assert.match(merged, new RegExp(`## AGENTS.md of ${repo}\\n\\nRun the tests with mvn.`))
    assert.match(merged, new RegExp(`## CLAUDE.md of ${repo}\\n\\nClaude rules.`))
    assert.match(merged, new RegExp(`## AGENTS.md of ${docs}\\n\\nDocs rules.`))
    assert.match(await readFile(path.join(root, "CLAUDE.md"), "utf8"), /^<!--[^\n]*-->\n[^\n]*\n@AGENTS.md\n@.tango\/linked-instructions.md\n$/)
    assert.deepEqual(JSON.parse(await readFile(path.join(root, ".tango", "project.json"), "utf8")), { name: "Charging", folders: [repo, docs] })
    // The first linked folder with a name wins.
    assert.equal(await readlink(path.join(root, ".claude", "agents", "reviewer.md")), path.join(repo, ".claude", "agents", "reviewer.md"))
    assert.equal(await readlink(path.join(root, ".claude", "agents", "writer.md")), path.join(docs, ".claude", "agents", "writer.md"))
    assert.equal(await readlink(path.join(root, ".claude", "commands", "deploy.md")), path.join(repo, ".claude", "commands", "deploy.md"))
    // Never the shared AGENTS.md.
    await assert.rejects(lstat(path.join(root, "AGENTS.md")))
  })

  test("a folder taken out: its links go; the user's own files stay", async () => {
    await put(path.join(root, ".claude", "agents", "mine.md"), "---\nname: mine\n---\n")
    await writeFile(path.join(root, "CLAUDE.md"), "My own CLAUDE.md.\n")
    await writeProjectFiles(project([docs]), [docs])
    await assert.rejects(lstat(path.join(root, ".claude", "commands", "deploy.md")))
    assert.equal(await readlink(path.join(root, ".claude", "agents", "reviewer.md")), path.join(docs, ".claude", "agents", "reviewer.md"))
    assert.ok((await lstat(path.join(root, ".claude", "agents", "mine.md"))).isFile())
    assert.equal(await readFile(path.join(root, "CLAUDE.md"), "utf8"), "My own CLAUDE.md.\n")
    assert.doesNotMatch(await readFile(path.join(root, ".tango", "linked-instructions.md"), "utf8"), /mvn/)
  })

  test("removed with the project: Tango's files and links, not what the links point to; a file of someone else's keeps the folder", async () => {
    const other = path.join(dir, "other-project")
    await mkdir(other)
    await writeProjectFiles({ ...project([repo]), root: other }, [repo])
    assert.equal(await removeProjectFiles(other), true)
    await assert.rejects(lstat(other))
    assert.ok((await lstat(path.join(repo, ".claude", "agents", "reviewer.md"))).isFile())
    await mkdir(other)
    await writeProjectFiles({ ...project([repo]), root: other }, [repo])
    await writeFile(path.join(other, "notes.md"), "mine\n")
    assert.equal(await removeProjectFiles(other), false)
    assert.deepEqual(await readdir(other), ["notes.md"])
  })

  test("nothing is written for a project whose root is the user's folder", async () => {
    await writeProjectFiles({ ...project([docs]), root: repo, own: undefined }, [docs])
    await assert.rejects(lstat(path.join(repo, ".tango")))
  })
})

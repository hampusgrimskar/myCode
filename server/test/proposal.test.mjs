import assert from "node:assert/strict"
import { mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { proposeChange } from "../dist/proposal.js"

describe("proposeChange", () => {
  let dir
  const file = (name) => path.join(dir, name)
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "my-code-proposal-")))
    await writeFile(file("a.txt"), "one\ntwo\nthree\n")
  })
  after(() => rm(dir, { recursive: true, force: true }))

  const lines = (proposal) => proposal.text.split("\n")

  test("Kiro's replace: the whole file as context with the change marked", async () => {
    const p = await proposeChange(
      { kind: "edit", rawInput: { path: file("a.txt"), oldStr: "two\n", newStr: "TWO\n", replace_all: false } },
      dir
    )
    assert.deepEqual([p.error, p.note, p.isNew, p.partial, p.added, p.removed], [null, null, false, false, 1, 1])
    assert.deepEqual([p.path, p.displayPath], [file("a.txt"), "a.txt"])
    assert.ok(p.text.startsWith("@@ "))
    for (const line of [" one", "-two", "+TWO", " three"]) assert.ok(lines(p).includes(line), line)
  })

  test("Claude Code's replace, with a relative path", async () => {
    const p = await proposeChange(
      { kind: "edit", rawInput: { file_path: "a.txt", old_string: "two", new_string: "2", replace_all: false } },
      dir
    )
    assert.deepEqual([p.error, p.added, p.removed, p.displayPath], [null, 1, 1, "a.txt"])
    assert.ok(lines(p).includes("-two") && lines(p).includes("+2"))
  })

  test("a text that occurs more than once: a note, or all of them with replace_all", async () => {
    await writeFile(file("many.txt"), "x\nx\ny\n")
    const one = await proposeChange({ kind: "edit", rawInput: { file_path: file("many.txt"), old_string: "x", new_string: "z" } }, dir)
    assert.match(one.note, /occurs 2 times/)
    assert.deepEqual([one.added, one.removed], [1, 1])
    const all = await proposeChange(
      { kind: "edit", rawInput: { file_path: file("many.txt"), old_string: "x", new_string: "z", replace_all: true } },
      dir
    )
    assert.deepEqual([all.note, all.added, all.removed], [null, 2, 2])
  })

  test("the replacement is literal text, not a pattern", async () => {
    const p = await proposeChange({ kind: "edit", rawInput: { path: file("a.txt"), oldStr: "two", newStr: "$& $1" } }, dir)
    assert.ok(lines(p).includes("+$& $1"))
  })

  test("a text that is not in the file, a file that does not exist, a binary file", async () => {
    const missingText = await proposeChange({ kind: "edit", rawInput: { path: file("a.txt"), oldStr: "nope", newStr: "x" } }, dir)
    assert.match(missingText.error, /not in the file/)
    assert.equal(missingText.text, "")
    const missingFile = await proposeChange({ kind: "edit", rawInput: { path: file("nofile.txt"), oldStr: "a", newStr: "b" } }, dir)
    assert.match(missingFile.error, /does not exist/)
    await writeFile(file("bin.dat"), Buffer.from([1, 0, 2]))
    const binary = await proposeChange({ kind: "edit", rawInput: { path: file("bin.dat"), text: "x" } }, dir)
    assert.match(binary.error, /binary/i)
  })

  test("a write over an existing file (Kiro's text, Claude Code's content) and a new file", async () => {
    const over = await proposeChange({ kind: "edit", rawInput: { path: file("a.txt"), text: "one\nTWO\nthree\nfour\n" } }, dir)
    assert.deepEqual([over.isNew, over.added, over.removed], [false, 2, 1])
    const claude = await proposeChange({ kind: "edit", rawInput: { file_path: file("a.txt"), content: "only\n" } }, dir)
    assert.deepEqual([claude.added, claude.removed], [1, 3])
    const created = await proposeChange({ kind: "edit", rawInput: { file_path: "sub/new.txt", content: "a\nb\n" } }, dir)
    assert.deepEqual([created.isNew, created.error, created.added, created.removed, created.displayPath], [true, null, 2, 0, "sub/new.txt"])
    assert.deepEqual(lines(created).filter((l) => l.startsWith("+")), ["+a", "+b"])
  })

  test("writing what is there already is no change", async () => {
    const p = await proposeChange({ kind: "edit", rawInput: { path: file("a.txt"), text: "one\ntwo\nthree\n" } }, dir)
    assert.deepEqual([p.error, p.text, p.added, p.removed], [null, "", 0, 0])
  })

  test("a path reached through a symlink is shown relative to the working directory", async () => {
    await symlink(dir, path.join(os.tmpdir(), `my-code-link-${process.pid}`))
    const link = path.join(os.tmpdir(), `my-code-link-${process.pid}`)
    try {
      const p = await proposeChange({ kind: "edit", rawInput: { path: file("a.txt"), oldStr: "one", newStr: "1" } }, link)
      assert.equal(p.displayPath, "a.txt")
    } finally {
      await rm(link, { force: true })
    }
  })

  test("no proposal for other tools or for input it does not know", async () => {
    assert.equal(await proposeChange({ kind: "execute", rawInput: { command: "ls" } }, dir), null)
    assert.equal(await proposeChange({ kind: "read", rawInput: { path: file("a.txt") } }, dir), null)
    assert.equal(await proposeChange({ kind: "edit", rawInput: { path: file("a.txt") } }, dir), null)
    assert.equal(await proposeChange({ kind: "edit", rawInput: { edits: [{ old_string: "a", new_string: "b" }] } }, dir), null)
    assert.equal(await proposeChange({ kind: "edit" }, dir), null)
    assert.equal(await proposeChange({ kind: "edit", rawInput: { path: file("a.txt"), oldStr: "", newStr: "x" } }, dir), null)
  })
})

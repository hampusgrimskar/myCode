// Tests run against the compiled output (dist/), so `npm test` builds first.
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, describe, test } from "node:test"
import { copyOldDataDir } from "../dist/data-dir.js"

describe("copyOldDataDir", () => {
  const dirs = []
  const home = async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "tango-home-"))
    dirs.push(dir)
    return { old: path.join(dir, ".my-code"), current: path.join(dir, ".tango") }
  }
  after(() => Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true }))))

  test("copies the old folder with its files when the new one is missing, and keeps the old one", async () => {
    const { old, current } = await home()
    await mkdir(old)
    await writeFile(path.join(old, "token"), "secret\n")
    assert.equal(copyOldDataDir(old, current), true)
    assert.equal(readFileSync(path.join(old, "token"), "utf8"), "secret\n")
    assert.equal(readFileSync(path.join(current, "token"), "utf8"), "secret\n")
  })

  test("leaves both alone when the new folder exists", async () => {
    const { old, current } = await home()
    await mkdir(old)
    await mkdir(current)
    await writeFile(path.join(current, "token"), "new\n")
    assert.equal(copyOldDataDir(old, current), false)
    assert.equal(existsSync(old), true)
    assert.equal(readFileSync(path.join(current, "token"), "utf8"), "new\n")
  })

  test("does nothing without an old folder", async () => {
    const { old, current } = await home()
    assert.equal(copyOldDataDir(old, current), false)
    assert.equal(existsSync(current), false)
  })
})

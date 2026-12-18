import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, realpath, rm, stat, symlink } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { after, before, describe, test } from "node:test"

import { ProjectStore } from "../dist/project-store.js"

describe("ProjectStore", () => {
  let dir
  let store
  before(async () => {
    dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "tango-projects-")))
    await mkdir(path.join(dir, "repo"))
    await mkdir(path.join(dir, "other"))
    await symlink(path.join(dir, "other"), path.join(dir, "link"))
    store = new ProjectStore(path.join(dir, "projects.json"), path.join(dir, "own"))
  })
  after(() => rm(dir, { recursive: true, force: true }))

  test("ensure makes a project for each folder without one, named after it, once", async () => {
    assert.equal(await store.ensure([path.join(dir, "repo"), path.join(dir, "repo")]), 1)
    assert.equal(await store.ensure([path.join(dir, "repo")]), 0)
    const [project] = await store.list()
    assert.equal(project.name, "repo")
    assert.equal(project.root, path.join(dir, "repo"))
    assert.deepEqual(project.folders, [])
  })

  test("an empty project gets its own folder; a second one with the same name another", async () => {
    const a = await store.create("My Project")
    const b = await store.create("My Project")
    assert.equal(a.root, path.join(dir, "own", "_projects", "My Project"))
    assert.equal(b.root, path.join(dir, "own", "_projects", "My Project-2"))
    assert.equal(a.own, true)
    assert.ok((await stat(a.root)).isDirectory())
  })

  test("a project with a folder: its own folder, the folder linked by its real path; only real folders", async () => {
    const p = await store.create("Other", path.join(dir, "link"))
    assert.equal(p.root, path.join(dir, "own", "_projects", "Other"))
    assert.equal(p.own, true)
    assert.deepEqual(p.folders, [path.join(dir, "other")])
    await assert.rejects(store.create("Nope", path.join(dir, "missing")), /Not a folder/)
    await assert.rejects(store.create("  "), /needs a name/)
  })

  test("folders are added by their real path, once, not the root; removed again", async () => {
    const project = await store.forRoot(path.join(dir, "repo"))
    assert.equal(await store.addFolder(project.id, path.join(dir, "link")), path.join(dir, "other"))
    await store.addFolder(project.id, path.join(dir, "other"))
    await assert.rejects(store.addFolder(project.id, path.join(dir, "repo")), /own folder/)
    assert.deepEqual((await store.forRoot(path.join(dir, "repo"))).folders, [path.join(dir, "other")])
    await store.removeFolder(project.id, path.join(dir, "other"))
    assert.deepEqual((await store.forRoot(path.join(dir, "repo"))).folders, [])
  })

  test("rename and remove; the file is readable only by the user", async () => {
    const project = await store.forRoot(path.join(dir, "repo"))
    await store.rename(project.id, "Renamed")
    assert.equal((await store.forRoot(path.join(dir, "repo"))).name, "Renamed")
    await store.remove(project.id)
    assert.equal(await store.forRoot(path.join(dir, "repo")), undefined)
    assert.equal((await stat(path.join(dir, "projects.json"))).mode & 0o777, 0o600)
    assert.ok(JSON.parse(await readFile(path.join(dir, "projects.json"), "utf8")).projects.length >= 2)
  })
})

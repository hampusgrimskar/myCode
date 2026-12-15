import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { commandPaths } from "../dist/command-paths.js"

describe("commandPaths", () => {
  const paths = (command) => commandPaths(command, "/home/u")

  test("absolute paths of arguments, cd and git -C", () => {
    assert.deepEqual(paths("sed -i 's/a/b/' /r/one/x.ts"), ["/r/one/x.ts"])
    assert.deepEqual(paths("cd /r/two && git commit -am 'msg'"), ["/r/two"])
    assert.deepEqual(paths("git -C /r/three status"), ["/r/three"])
  })

  test("~ is the home folder; quotes, redirections and --option= are taken off", () => {
    assert.deepEqual(paths("cd ~/repo"), ["/home/u/repo"])
    assert.deepEqual(paths('echo hi > "/r/a b/c.txt"'), ["/r/a b/c.txt"])
    assert.deepEqual(paths("echo hi >>/r/log.txt 2>/r/err.txt"), ["/r/log.txt", "/r/err.txt"])
    assert.deepEqual(paths("tool --out=/r/out.json"), ["/r/out.json"])
    assert.deepEqual(paths("(cd /r/sub; make)"), ["/r/sub"])
  })

  test("relative paths, system folders, globs and variables are left out", () => {
    assert.deepEqual(paths("cat src/x.ts ./y.ts"), [])
    assert.deepEqual(paths("ls > /dev/null; /usr/bin/env node /etc/hosts"), [])
    assert.deepEqual(paths("rm /r/*.tmp $HOME/x /r/{a,b}"), [])
  })

  test("each path once, and at most 20", () => {
    assert.deepEqual(paths("cp /r/a /r/a"), ["/r/a"])
    const many = Array.from({ length: 30 }, (_, i) => `/r/f${i}`).join(" ")
    assert.equal(paths(`touch ${many}`).length, 20)
  })
})

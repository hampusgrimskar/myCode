import assert from "node:assert/strict"
import { test } from "node:test"
import { layoutGraph } from "../dist/graph.js"

const c = (hash, ...parents) => ({ hash, parents })

test("a straight history stays in column 0", () => {
  const { rows, width } = layoutGraph([c("c", "b"), c("b", "a"), c("a")])
  assert.equal(width, 1)
  assert.deepEqual(rows[0], { column: 0, top: [], through: [], bottom: [0] })
  assert.deepEqual(rows[1], { column: 0, top: [0], through: [], bottom: [0] })
  assert.deepEqual(rows[2], { column: 0, top: [0], through: [], bottom: [] })
})

test("a merge opens a second lane that joins again where the branches started", () => {
  // m merges f (feature) into main; both come from base
  //   m (parents: main1, f)
  //   f (parent: base)
  //   main1 (parent: base)
  //   base
  const { rows, width } = layoutGraph([c("m", "main1", "f"), c("f", "base"), c("main1", "base"), c("base")])
  assert.equal(width, 2)
  assert.deepEqual(rows[0], { column: 0, top: [], through: [], bottom: [0, 1] })
  assert.deepEqual(rows[1], { column: 1, top: [1], through: [0], bottom: [1] })
  assert.deepEqual(rows[2], { column: 0, top: [0], through: [1], bottom: [0] })
  // base: both lanes (0 and 1) wait for it and run into its dot
  assert.deepEqual(rows[3], { column: 0, top: [0, 1], through: [], bottom: [] })
})

test("two branch tips start in their own columns", () => {
  const { rows, width } = layoutGraph([c("x", "base"), c("y", "base"), c("base")])
  assert.equal(width, 2)
  assert.deepEqual(rows[0], { column: 0, top: [], through: [], bottom: [0] })
  assert.deepEqual(rows[1], { column: 1, top: [], through: [0], bottom: [1] })
  assert.deepEqual(rows[2], { column: 0, top: [0, 1], through: [], bottom: [] })
})

test("a parent outside the list leaves the line running off the bottom", () => {
  const { rows } = layoutGraph([c("b", "gone")])
  assert.deepEqual(rows[0], { column: 0, top: [], through: [], bottom: [0] })
})

test("no commits", () => {
  assert.deepEqual(layoutGraph([]), { rows: [], width: 0 })
})

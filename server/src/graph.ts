/**
 * Lays out a commit graph the way git log --graph does: every row is one commit, and the lines
 * between the rows are kept in columns ("lanes"). A lane waits for the commit its line leads to.
 */

export interface GraphRow {
  /** Where the commit's dot is. */
  column: number
  /** Columns whose line comes down from the row above into the dot. */
  top: number[]
  /** Columns whose line goes straight through the row without touching the dot. */
  through: number[]
  /** Columns whose line leaves the dot downwards (towards the parents). */
  bottom: number[]
}

export interface GraphLayout {
  rows: GraphRow[]
  /** The number of columns the widest row needs. */
  width: number
}

/**
 * `commits` must be in topological order, children before their parents (git log --topo-order);
 * `parents` are full hashes. A parent outside the list simply leaves its line running off the
 * bottom.
 */
export function layoutGraph(commits: Array<{ hash: string; parents: string[] }>): GraphLayout {
  const lanes: Array<string | null> = []
  const rows: GraphRow[] = []
  let width = 0
  const freeLane = () => {
    const free = lanes.indexOf(null)
    if (free >= 0) return free
    lanes.push(null)
    return lanes.length - 1
  }
  for (const commit of commits) {
    const top = lanes.flatMap((target, i) => (target === commit.hash ? [i] : []))
    const column = top.length > 0 ? top[0] : freeLane()
    const through = lanes.flatMap((target, i) => (target !== null && target !== commit.hash ? [i] : []))
    for (const i of top) lanes[i] = null
    const bottom: number[] = []
    commit.parents.forEach((parent, n) => {
      if (n === 0) {
        // The first parent carries on in the commit's own column, even if another line already
        // waits for it further right: both then run into it where it appears.
        lanes[column] = parent
        bottom.push(column)
        return
      }
      const waiting = lanes.indexOf(parent)
      if (waiting >= 0) {
        bottom.push(waiting) // another line already leads there: join it
      } else {
        const lane = freeLane()
        lanes[lane] = parent
        bottom.push(lane)
      }
    })
    while (lanes.length > 0 && lanes[lanes.length - 1] === null) lanes.pop()
    rows.push({ column, top, through, bottom })
    width = Math.max(width, column + 1, ...top.map((i) => i + 1), ...through.map((i) => i + 1), ...bottom.map((i) => i + 1))
  }
  return { rows, width }
}

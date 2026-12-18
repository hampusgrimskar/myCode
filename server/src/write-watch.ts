import { watch, type FSWatcher } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import path from "node:path"

/** At most this many folders are watched (each is an inotify watch on Linux). */
const MAX_DIRS = 500
/** At most this many changed paths are kept between two calls of `take`. */
const MAX_PATHS = 2000

export interface WriteWatch {
  /** The paths written (or removed) since the last call. */
  take(): string[]
  close(): void
}

/**
 * Watches a folder and the folders under it for writes, while a reply runs: the only way to see
 * the files a script writes without naming them. No snapshot is taken: only folder names are read.
 * Hidden entries, node_modules and repositories under the folder (the Git panel's) are left out.
 */
export function watchWrites(root: string): WriteWatch {
  const watchers = new Map<string, FSWatcher>()
  const changed = new Set<string>()
  let closed = false

  /** `isNew`: the folder appeared while watching, so files may be in it already. */
  async function add(top: string, isNew = false) {
    const queue = [top]
    for (const dir of queue) {
      if (closed || watchers.size >= MAX_DIRS) return
      if (watchers.has(dir)) continue
      try {
        const watcher = watch(dir, (_event, name) => {
          if (!name || name.startsWith(".") || name === "node_modules") return
          const target = path.join(dir, name)
          if (changed.size < MAX_PATHS) changed.add(target)
          if (watchers.has(target)) return
          void stat(target).then(
            (info) => (info.isDirectory() ? add(target, true) : undefined),
            () => undefined
          )
        })
        // A folder that is removed or cannot be watched any more.
        watcher.on("error", () => {
          watcher.close()
          watchers.delete(dir)
        })
        watchers.set(dir, watcher)
        const entries = await readdir(dir, { withFileTypes: true })
        if (dir !== root && entries.some((e) => e.name === ".git")) continue
        for (const entry of entries) {
          if (entry.name.startsWith(".") || entry.name === "node_modules") continue
          if (entry.isDirectory()) queue.push(path.join(dir, entry.name))
          else if (isNew && entry.isFile() && changed.size < MAX_PATHS) changed.add(path.join(dir, entry.name))
        }
      } catch {
        // Gone, unreadable, or out of watches: the rest still works.
      }
    }
  }

  // Not awaited, so a prompt is not held up: the folder itself is watched at once, the ones under it shortly after.
  void add(root)
  return {
    take() {
      const paths = [...changed]
      changed.clear()
      return paths
    },
    close() {
      closed = true
      for (const watcher of watchers.values()) watcher.close()
      watchers.clear()
    },
  }
}

/** One watch over several folders (a project's working folder and its linked ones). */
export function watchAll(roots: string[]): WriteWatch {
  const watches = [...new Set(roots)].map(watchWrites)
  return {
    take: () => watches.flatMap((w) => w.take()),
    close: () => {
      for (const w of watches) w.close()
    },
  }
}

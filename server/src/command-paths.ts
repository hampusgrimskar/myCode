import os from "node:os"
import path from "node:path"

/** At most this many paths are taken from one command (each costs a git lookup). */
const MAX_PATHS = 20
/** Paths under these are never files of a repository the user works in. */
const SYSTEM_DIRS = ["/dev", "/proc", "/sys", "/bin", "/sbin", "/usr/bin", "/usr/sbin", "/etc"]

/**
 * The absolute paths a shell command names (`sed -i x /a/b.ts`, `cd ~/repo && …`,
 * `git -C /repo commit`, `echo x > "/a b/c"`), so the repositories it may have changed can be
 * found. Relative paths are left out: they are inside the folder, whose repository is known.
 * Quotes are taken off; redirections and `--option=` prefixes are cut; `~` is the home folder.
 */
export function commandPaths(command: string, home = os.homedir()): string[] {
  const found = new Set<string>()
  // Words: "double quoted", 'single quoted', or runs without spaces.
  for (const match of command.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)) {
    let word = match[1] ?? match[2] ?? match[3] ?? ""
    if (match[3] !== undefined) {
      word = word
        .replace(/^\d*[<>]+&?/, "") // >file, 2>>file, &>file
        .replace(/^--?[\w-]+=/, "") // --file=/a
        .replace(/[;|&)]+$/, "") // /a/b; or /a/b)
        .replace(/^[(]+/, "")
        .replace(/^["']|["']$/g, "")
    }
    if (word === "~" || word.startsWith("~/")) word = path.join(home, word.slice(1))
    if (!word.startsWith("/") || word.length < 2) continue
    // No globs or variables: they name no file as written.
    if (/[*?$`{}[\]]/.test(word)) continue
    const absolute = path.normalize(word)
    if (SYSTEM_DIRS.some((dir) => absolute === dir || absolute.startsWith(`${dir}/`))) continue
    found.add(absolute)
    if (found.size >= MAX_PATHS) break
  }
  return [...found]
}

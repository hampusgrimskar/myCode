// Syntax highlighting of code blocks with Shiki. It runs in a worker (highlight.worker.ts), which
// loads Shiki and each language grammar the first time they are needed (a separate download
// each), so replies without code cost nothing and large files do not block the page.
// Only the languages listed in highlight-languages.ts are highlighted (about fifty common ones):
// the full set of Shiki's grammars is 10 MB.
import { LANGUAGES } from "./highlight-languages"
import type { WorkerReply, WorkerRequest } from "./highlight-protocol"

/** One piece of a line: its text and the CSS variables that colour it (light and dark). */
export interface HighlightedToken {
  content: string
  style: Record<string, string> | undefined
}

/** Longer code is shown as it is: a file this large is no source file, and its tokens use memory. */
const MAX_CHARS = 1_000_000

const KNOWN_LANGUAGES: ReadonlySet<string> = new Set(LANGUAGES)

/** Names people write after the three backticks, and the grammar they mean. */
const ALIASES: Record<string, string> = {
  sh: "shellscript",
  shell: "shellscript",
  zsh: "shellscript",
  console: "shellscript",
  shellscript: "shellscript",
  bash: "bash",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  py: "python",
  python3: "python",
  rs: "rust",
  golang: "go",
  rb: "ruby",
  kt: "kotlin",
  kts: "kotlin",
  cs: "csharp",
  "c#": "csharp",
  "c++": "cpp",
  cc: "cpp",
  h: "c",
  hpp: "cpp",
  yml: "yaml",
  md: "markdown",
  makefile: "make",
  docker: "dockerfile",
  ps1: "powershell",
  pwsh: "powershell",
  tf: "hcl",
  terraform: "hcl",
  proto3: "proto",
  protobuf: "proto",
  htm: "html",
  gql: "graphql",
  patch: "diff",
  jsonl: "json",
  json5: "jsonc",
  mysql: "sql",
  postgres: "sql",
  postgresql: "sql",
  plsql: "sql",
  env: "ini",
  dotenv: "ini",
  conf: "ini",
  cfg: "ini",
  toml: "toml",
}

/** The grammar behind a name written after the backticks, or null if it is not one we have. */
export function grammarName(language: string): string | null {
  const name = language.toLowerCase()
  const grammar = ALIASES[name] ?? name
  return KNOWN_LANGUAGES.has(grammar) ? grammar : null
}

/** File names that say their language without an extension. */
const FILE_NAMES: Record<string, string> = {
  dockerfile: "dockerfile",
  containerfile: "dockerfile",
  makefile: "make",
  gnumakefile: "make",
  "cmakelists.txt": "cmake",
  gemfile: "ruby",
  rakefile: "ruby",
  ".bashrc": "bash",
  ".bash_profile": "bash",
  ".zshrc": "shellscript",
  ".zprofile": "shellscript",
  ".profile": "shellscript",
  ".gitconfig": "ini",
  ".editorconfig": "ini",
  ".npmrc": "ini",
}

/** File extensions that are not already a grammar or alias name. */
const EXTENSIONS: Record<string, string> = {
  bash: "bash",
  mdx: "markdown",
  markdown: "markdown",
  avsc: "json",
  geojson: "json",
  lock: "json",
  hxx: "cpp",
  cxx: "cpp",
  hh: "cpp",
  mk: "make",
  gradle: "groovy",
  sc: "scala",
  exs: "elixir",
  ex: "elixir",
  hs: "haskell",
  pl: "perl",
  pm: "perl",
  svg: "xml",
  xsd: "xml",
  pom: "xml",
  plist: "xml",
  cmd: "bat",
  psm1: "powershell",
  tfvars: "hcl",
}

/** The grammar for a file, from its name or extension; null if there is none. */
export function languageForPath(file: string): string | null {
  const name = file.slice(file.lastIndexOf("/") + 1).toLowerCase()
  if (FILE_NAMES[name]) return FILE_NAMES[name]
  if (name.startsWith("dockerfile.")) return "dockerfile"
  if (name.startsWith(".env")) return "ini"
  const dot = name.lastIndexOf(".")
  if (dot <= 0) return null
  const extension = name.slice(dot + 1)
  return grammarName(EXTENSIONS[extension] ?? extension)
}

let worker: Worker | null = null
let nextId = 0
/** Requests waiting for the worker, by id. */
const pending = new Map<
  number,
  {
    onLines: (lines: HighlightedToken[][], upTo: number) => void
    resolve: (lines: HighlightedToken[][]) => void
    reject: (error: Error) => void
    lines: HighlightedToken[][]
  }
>()

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL("./highlight.worker.ts", import.meta.url), {
    type: "module",
  })
  worker.onmessage = (event: MessageEvent<WorkerReply>) => {
    const reply = event.data
    const request = pending.get(reply.id)
    if (!request) return
    if (reply.type === "error") {
      pending.delete(reply.id)
      request.reject(new Error(reply.message))
      return
    }
    request.lines.push(...reply.lines)
    request.onLines(request.lines, reply.upTo)
    if (reply.done) {
      pending.delete(reply.id)
      request.resolve(request.lines)
    }
  }
  worker.onerror = () => {
    // The worker could not start or died: fail what waits for it and start a new one next time.
    worker?.terminate()
    worker = null
    for (const request of pending.values()) request.reject(new Error("worker failed"))
    pending.clear()
  }
  return worker
}

/**
 * Colours `code` in a worker, 1,000 lines at a time. `onLines` gets the lines coloured so far
 * and how much of the code they cover each time a part is done; the result is all lines, or null
 * if the language is unknown or the code too long to be worth it. `signal` stops the work.
 */
export function highlight(
  code: string,
  language: string,
  onLines: (lines: HighlightedToken[][], upTo: number) => void,
  signal?: AbortSignal
): Promise<HighlightedToken[][] | null> {
  const name = grammarName(language)
  if (!name || code.length > MAX_CHARS || signal?.aborted) {
    return Promise.resolve(null)
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    const thread = getWorker()
    signal?.addEventListener("abort", () => {
      if (!pending.delete(id)) return
      thread.postMessage({ type: "cancel", id } satisfies WorkerRequest)
      resolve(null)
    })
    pending.set(id, { onLines, resolve, reject, lines: [] })
    thread.postMessage({
      type: "highlight",
      id,
      code,
      language: name,
    } satisfies WorkerRequest)
  })
}

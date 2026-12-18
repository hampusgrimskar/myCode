// Runs the syntax highlighting off the page's thread (see highlight.ts). Shiki's tokenizer is
// synchronous, so on the page a large file would block drawing and clicks while it runs.
// The code is tokenized CHUNK_LINES lines at a time, each chunk continuing from the grammar
// state at the end of the one before (a comment or string may span chunks), and each chunk is
// sent back as soon as it is done.
import type {
  GrammarState,
  HighlighterCore,
  LanguageRegistration,
} from "shiki/core"

import type { Language } from "./highlight-languages"
import type { WorkerReply, WorkerRequest } from "./highlight-protocol"

/** Lines tokenized before the result so far is sent back. */
const CHUNK_LINES = 1000

const THEMES = { light: "github-light", dark: "github-dark", darcula: "darcula" } as const

type Grammar = () => Promise<{ default: LanguageRegistration[] }>

const GRAMMARS: Record<Language, Grammar> = {
  bash: () => import("shiki/langs/bash.mjs"),
  bat: () => import("shiki/langs/bat.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cmake: () => import("shiki/langs/cmake.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  dart: () => import("shiki/langs/dart.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  dockerfile: () => import("shiki/langs/dockerfile.mjs"),
  elixir: () => import("shiki/langs/elixir.mjs"),
  fish: () => import("shiki/langs/fish.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  graphql: () => import("shiki/langs/graphql.mjs"),
  groovy: () => import("shiki/langs/groovy.mjs"),
  haskell: () => import("shiki/langs/haskell.mjs"),
  hcl: () => import("shiki/langs/hcl.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  ini: () => import("shiki/langs/ini.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsonc: () => import("shiki/langs/jsonc.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  lua: () => import("shiki/langs/lua.mjs"),
  make: () => import("shiki/langs/make.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  nix: () => import("shiki/langs/nix.mjs"),
  perl: () => import("shiki/langs/perl.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  powershell: () => import("shiki/langs/powershell.mjs"),
  properties: () => import("shiki/langs/properties.mjs"),
  proto: () => import("shiki/langs/proto.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  r: () => import("shiki/langs/r.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  scala: () => import("shiki/langs/scala.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  shellscript: () => import("shiki/langs/shellscript.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  svelte: () => import("shiki/langs/svelte.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  vue: () => import("shiki/langs/vue.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  zig: () => import("shiki/langs/zig.mjs"),
}

let highlighter: Promise<HighlighterCore> | null = null
const loaded = new Map<string, Promise<void>>()
/** Requests the page no longer wants an answer to. */
const cancelled = new Set<number>()

function load() {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] =
      await Promise.all([
        import("shiki/core"),
        import("shiki/engine/javascript"),
      ])
    return createHighlighterCore({
      themes: [
        import("shiki/themes/github-light.mjs"),
        import("shiki/themes/github-dark.mjs"),
        import("./darcula-shiki-theme"),
      ],
      langs: [],
      // The JavaScript engine needs no WebAssembly file and starts faster.
      engine: createJavaScriptRegexEngine(),
    })
  })()
  return highlighter
}

const scope = self as unknown as {
  postMessage(reply: WorkerReply): void
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
}

/** Lets the worker handle a "cancel" message that arrived while it was tokenizing. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve))

async function run(id: number, code: string, language: Language) {
  try {
    const shiki = await load()
    if (!loaded.has(language)) {
      loaded.set(
        language,
        GRAMMARS[language]().then((grammar) => shiki.loadLanguage(grammar.default))
      )
    }
    await loaded.get(language)
    const lines = code.split("\n")
    let state: GrammarState | undefined
    for (let first = 0; first < lines.length; first += CHUNK_LINES) {
      if (cancelled.has(id)) return
      const chunk = lines.slice(first, first + CHUNK_LINES)
      const result = shiki.codeToTokens(chunk.join("\n"), {
        lang: language,
        themes: THEMES,
        defaultColor: false,
        grammarState: state,
        // A minified file is one huge line: leave lines like that plain.
        tokenizeMaxLineLength: 20_000,
      })
      state = result.grammarState
      const last = first + chunk.length >= lines.length
      scope.postMessage({
        id,
        type: "lines",
        lines: result.tokens.map((line) =>
          line.map((token) => ({
            content: token.content,
            style: token.htmlStyle as Record<string, string> | undefined,
          }))
        ),
        // How much of the code the lines so far cover (without the line break after them).
        upTo: last
          ? code.length
          : lines.slice(0, first + chunk.length).join("\n").length,
        done: last,
      })
      await tick()
    }
  } catch (error) {
    scope.postMessage({ id, type: "error", message: String(error) })
  } finally {
    cancelled.delete(id)
  }
}

scope.onmessage = (event) => {
  const request = event.data
  if (request.type === "cancel") cancelled.add(request.id)
  else void run(request.id, request.code, request.language as Language)
}

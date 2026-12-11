// Syntax highlighting of code blocks with Shiki. Shiki and each language grammar are loaded the
// first time they are needed (a separate download each), so replies without code cost nothing.
// Only the languages listed here are highlighted (about fifty common ones): the full set of
// Shiki's grammars is 10 MB.
import type { HighlighterCore, LanguageRegistration } from "shiki/core"

/** One piece of a line: its text and the CSS variables that colour it (light and dark). */
export interface HighlightedToken {
  content: string
  style: Record<string, string> | undefined
}

/** Longer code is shown as it is: highlighting it would freeze the page. */
const MAX_CHARS = 60_000

const THEMES = { light: "github-light", dark: "github-dark" } as const

type Grammar = () => Promise<{ default: LanguageRegistration[] }>

const GRAMMARS: Record<string, Grammar> = {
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

let highlighter: Promise<HighlighterCore> | null = null
const loaded = new Map<string, Promise<void>>()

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
      ],
      langs: [],
      // The JavaScript engine needs no WebAssembly file and starts faster.
      engine: createJavaScriptRegexEngine(),
    })
  })()
  return highlighter
}

/** The grammar behind a name written after the backticks, or null if it is not one we have. */
export function grammarName(language: string): string | null {
  const name = language.toLowerCase()
  const grammar = ALIASES[name] ?? name
  return Object.hasOwn(GRAMMARS, grammar) ? grammar : null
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

/**
 * The tokens of `code` per line, coloured for both themes (the page picks one with CSS), or null
 * if the language is unknown or the code too long to be worth it.
 */
export async function highlight(
  code: string,
  language: string
): Promise<HighlightedToken[][] | null> {
  const name = grammarName(language)
  if (!name || code.length > MAX_CHARS) return null
  const shiki = await load()
  if (!loaded.has(name)) {
    loaded.set(
      name,
      GRAMMARS[name]().then((grammar) => shiki.loadLanguage(grammar.default))
    )
  }
  await loaded.get(name)
  const { tokens } = shiki.codeToTokens(code, {
    lang: name,
    themes: THEMES,
    defaultColor: false,
  })
  return tokens.map((line) =>
    line.map((token) => ({
      content: token.content,
      style: token.htmlStyle as Record<string, string> | undefined,
    }))
  )
}

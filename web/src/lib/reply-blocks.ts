// Fenced blocks an agent puts at the end of a reply, which the chat turns into UI. The server
// tells the agent about them with every prompt (choicesNote in server/src/agent-socket.ts):
//   ```choices  a question with options to pick from (components/choices-card.tsx)
//   ```input    a value the agent needs: one text field (components/input-card.tsx)
//   ```replies  short likely answers, as buttons that send that text (components/quick-replies.tsx)
//   ```title    the conversation's name; hidden here, the server stores it (server/src/reply-title.ts)
//   ```files    paths for the Files panel; hidden here, the server checks them (server/src/reply-files.ts)

export interface ChoiceOption {
  label: string
  description?: string
}

export interface ChoiceQuestion {
  question: string
  options: ChoiceOption[]
  /** Index of the option the agent suggests. */
  recommended?: number
  /** Several options may be picked. */
  multiple?: boolean
}

/** A value the agent asks for ("input" block). */
export interface InputRequest {
  question: string
  default?: string
  placeholder?: string
  /** A text area instead of a one-line field. */
  multiline?: boolean
}

const NAMES = ["choices", "input", "replies", "title", "files"] as const
export type BlockName = (typeof NAMES)[number]

export interface ParsedReply {
  /** The reply without its blocks. */
  text: string
  questions: ChoiceQuestion[]
  /** The first valid input block. */
  input: InputRequest | null
  /** Quick replies: the first valid replies block. */
  replies: string[]
  /** A block is still being written (the reply streams): which one, "fence" if not known yet. */
  pending: BlockName | "fence" | null
}

const MAX_OPTIONS = 8

/** A question from a block's JSON; null if it is not one. */
function toQuestion(value: unknown): ChoiceQuestion | null {
  if (!value || typeof value !== "object") return null
  const { question, options, recommended, multiple } = value as Record<string, unknown>
  if (typeof question !== "string" || !question.trim() || !Array.isArray(options)) return null
  const parsed = options
    .map((option): ChoiceOption | null => {
      if (typeof option === "string") return option.trim() ? { label: option.trim() } : null
      if (!option || typeof option !== "object") return null
      const { label, description } = option as Record<string, unknown>
      if (typeof label !== "string" || !label.trim()) return null
      return {
        label: label.trim(),
        ...(typeof description === "string" && description.trim()
          ? { description: description.trim() }
          : {}),
      }
    })
    .filter((option): option is ChoiceOption => option !== null)
    .slice(0, MAX_OPTIONS)
  if (parsed.length < 2) return null
  return {
    question: question.trim(),
    options: parsed,
    ...(typeof recommended === "number" && Number.isInteger(recommended) && parsed[recommended]
      ? { recommended }
      : {}),
    ...(multiple === true ? { multiple: true } : {}),
  }
}

const MAX_REPLIES = 4
const MAX_REPLY_LENGTH = 100
const MAX_QUESTION_LENGTH = 500
const MAX_VALUE_LENGTH = 2000

/** An input request from a block's JSON; null if it is not one. */
function toInput(value: unknown): InputRequest | null {
  if (!value || typeof value !== "object") return null
  const { question, default: initial, placeholder, multiline } = value as Record<string, unknown>
  if (typeof question !== "string" || !question.trim()) return null
  return {
    question: question.trim().slice(0, MAX_QUESTION_LENGTH),
    ...(typeof initial === "string" && initial ? { default: initial.slice(0, MAX_VALUE_LENGTH) } : {}),
    ...(typeof placeholder === "string" && placeholder.trim()
      ? { placeholder: placeholder.trim().slice(0, 200) }
      : {}),
    ...(multiline === true ? { multiline: true } : {}),
  }
}

/** Quick replies from a block's JSON (an array of short texts); null if it is not one. */
function toReplies(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const replies = value.map((v) => (typeof v === "string" ? v.trim() : null))
  if (replies.some((r) => !r || r.length > MAX_REPLY_LENGTH)) return null
  const unique = [...new Set(replies as string[])].slice(0, MAX_REPLIES)
  return unique.length > 0 ? unique : null
}

/** A complete block of a known kind (on its own lines). */
const BLOCK = new RegExp(
  String.raw`^[ \t]*(\`{3,}|~{3,})[ \t]*(${NAMES.join("|")})[ \t]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$`,
  "gm"
)
/** A block whose closing fence has not arrived yet: the rest of the reply. */
const OPEN_BLOCK = new RegExp(
  String.raw`^[ \t]*(\`{3,}|~{3,})[ \t]*(${NAMES.join("|")})[ \t]*(\n[\s\S]*)?$`,
  "m"
)

/**
 * The last line is the beginning of a block's fence ("`", "``", "```c" ... "```choice", "```t" ...);
 * not a bare "```", which also closes other code blocks.
 */
const PREFIXES = NAMES.flatMap((name) => Array.from({ length: name.length - 1 }, (_, i) => name.slice(0, i + 1)))
const PARTIAL_FENCE = new RegExp(String.raw`\n[ \t]*(?:\`{1,2}|\`{3,}(?:${PREFIXES.join("|")}))$`)

/** Which block a started fence is the beginning of ("```inp": input); "fence" if it is not known. */
function blockOf(partial: string): BlockName | "fence" {
  const word = partial.trim().replace(/^[`~]+/, "")
  return NAMES.find((name) => word !== "" && name.startsWith(word)) ?? "fence"
}

/** The first non-empty line of a title block's body. */
const titleLine = (body: string) =>
  body
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean)

/**
 * Splits a reply into its text and what its blocks stand for. A block that is not valid stays in
 * the text (shown as code); an unfinished one at the end is left out while it streams.
 */
export function parseReply(markdown: string): ParsedReply {
  const empty = { questions: [], input: null, replies: [], pending: null }
  if (!/(`{3}|~{3})/.test(markdown) && !PARTIAL_FENCE.test(markdown)) return { text: markdown, ...empty }
  const questions: ChoiceQuestion[] = []
  let input: InputRequest | null = null
  let replies: string[] = []
  let text = markdown.replace(BLOCK, (block, _fence: string, name: BlockName, body: string) => {
    if (name === "title") return titleLine(body) ? "" : block
    if (name === "files") return body.trim() ? "" : block
    let value: unknown
    try {
      value = JSON.parse(body)
    } catch {
      return block
    }
    if (name === "choices") {
      const question = toQuestion(value)
      if (!question) return block
      questions.push(question)
    } else if (name === "input") {
      const request = toInput(value)
      // One field per reply: a second block stays as it is.
      if (!request || input) return block
      input = request
    } else {
      const quick = toReplies(value)
      if (!quick) return block
      if (replies.length === 0) replies = quick
    }
    return ""
  })
  // An opening fence without its closing one (complete blocks, also invalid ones, do not count)
  // runs to the end of the reply: it is still being written.
  let pending: ParsedReply["pending"] = null
  const open = OPEN_BLOCK.exec(text.replace(BLOCK, ""))
  if (open) {
    pending = open[2] as BlockName
    text = text.slice(0, text.length - open[0].length)
  } else {
    const partial = PARTIAL_FENCE.exec(text)
    if (partial) {
      // "```cho": the start of a block, maybe.
      pending = blockOf(partial[0])
      text = text.replace(PARTIAL_FENCE, "")
    }
  }
  // Nothing taken out: the reply is shown as it is (also blank lines inside its code blocks).
  if (text === markdown) return { text: markdown, questions, input, replies, pending }
  return { text: text.replace(/\n{3,}/g, "\n\n").trimEnd(), questions, input, replies, pending }
}

/** The message that answers the questions: the picked labels (one line per question if several). */
export function answerText(questions: ChoiceQuestion[], picks: number[][]) {
  const answers = questions.map((question, i) =>
    (picks[i] ?? []).map((index) => question.options[index].label).join(", ")
  )
  if (questions.length === 1) return answers[0]
  return questions
    .map((question, i) => (answers[i] ? `${question.question} ${answers[i]}` : null))
    .filter(Boolean)
    .join("\n")
}

/** The options of one question named in an answer ("a, b"): each label as a whole part. */
function picksIn(question: ChoiceQuestion, answer: string) {
  const parts = answer.split(", ").map((part) => part.trim())
  return question.options
    .map((option, i) => (answer.trim() === option.label || parts.includes(option.label) ? i : -1))
    .filter((i) => i !== -1)
}

/** The picks an answerText() message stands for (to show them on the card again). */
export function picksFromAnswer(questions: ChoiceQuestion[], answer: string): number[][] {
  if (questions.length === 1) return [picksIn(questions[0], answer)]
  const lines = answer.split("\n")
  return questions.map((question) => {
    const line = lines.find((l) => l.startsWith(`${question.question} `))
    return line ? picksIn(question, line.slice(question.question.length + 1)) : []
  })
}

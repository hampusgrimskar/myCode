// ```choices blocks: questions an agent asks with options to pick from. The server tells the agent
// about the format with every prompt (choicesNote in server/src/agent-socket.ts); the chat shows
// them as a card with buttons (components/choices-card.tsx).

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

export interface ParsedReply {
  /** The reply without its choices blocks. */
  text: string
  questions: ChoiceQuestion[]
  /** A choices block is still being written (the reply streams). */
  pending: boolean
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

/** A complete ```choices block (on its own lines). */
const BLOCK = /^[ \t]*(`{3,}|~{3,})[ \t]*choices[ \t]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$/gm
/** A choices block whose closing fence has not arrived yet: the rest of the reply. */
const OPEN_BLOCK = /^[ \t]*(`{3,}|~{3,})[ \t]*choices[ \t]*(\n[\s\S]*)?$/m

/**
 * The last line is the beginning of a choices fence ("`", "``", "```c" ... "```choice"); not a
 * bare "```", which also closes other code blocks.
 */
const PARTIAL_FENCE = /\n[ \t]*(?:`{1,2}|`{3,}(?:c|ch|cho|choi|choic|choice))$/

/**
 * Splits a reply into its text and the questions of its choices blocks. A block that is not valid
 * stays in the text (shown as code); an unfinished one at the end is left out while it streams.
 */
export function parseChoices(markdown: string): ParsedReply {
  if (!/choices/.test(markdown) && !PARTIAL_FENCE.test(markdown)) {
    return { text: markdown, questions: [], pending: false }
  }
  const questions: ChoiceQuestion[] = []
  let text = markdown.replace(BLOCK, (block, _fence: string, body: string) => {
    let question: ChoiceQuestion | null
    try {
      question = toQuestion(JSON.parse(body))
    } catch {
      question = null
    }
    if (!question) return block
    questions.push(question)
    return ""
  })
  // An opening fence without its closing one (complete blocks, also invalid ones, do not count)
  // runs to the end of the reply: it is still being written.
  let pending = false
  const open = OPEN_BLOCK.exec(text.replace(BLOCK, ""))
  if (open) {
    pending = true
    text = text.slice(0, text.length - open[0].length)
  } else if (PARTIAL_FENCE.test(text)) {
    // "```cho": the start of a block, maybe.
    pending = true
    text = text.replace(PARTIAL_FENCE, "")
  }
  return { text: text.replace(/\n{3,}/g, "\n\n").trimEnd(), questions, pending }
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

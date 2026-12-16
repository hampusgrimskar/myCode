import type { HighlightedToken } from "./highlight"

/** What the page asks the highlighting worker to do. */
export type WorkerRequest =
  | { type: "highlight"; id: number; code: string; language: string }
  | { type: "cancel"; id: number }

/** What the worker answers: the tokens of the next lines, or an error. */
export type WorkerReply =
  | {
      type: "lines"
      id: number
      lines: HighlightedToken[][]
      /** The code the lines so far cover. */
      upTo: number
      done: boolean
    }
  | { type: "error"; id: number; message: string }

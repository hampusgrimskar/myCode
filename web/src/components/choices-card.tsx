import { useState } from "react"
import { CheckIcon, MessageCircleQuestionIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { answerText, picksFromAnswer, type ChoiceQuestion } from "@/lib/reply-blocks"
import { cn } from "@/lib/utils"

interface ChoicesCardProps {
  questions: ChoiceQuestion[]
  /** Sends the answer as the user's next message; absent when it can no longer be answered. */
  onAnswer?: (text: string) => void
  /** The answer picked here before (also in a replayed session): shown as the picks. */
  answer?: string
}

/**
 * The questions of an agent's ```choices blocks (lib/reply-blocks.ts), one button per option. One
 * question with one pick is answered with a click; several questions, or several picks, with Send.
 * The answer is a normal message, so the user can also type another one instead.
 */
export function ChoicesCard({ questions, onAnswer, answer }: ChoicesCardProps) {
  const [chosen, setPicks] = useState<number[][]>(() => questions.map(() => []))
  // Sent from this card: the picks stay shown while the reply to them comes in.
  const [sent, setSent] = useState(false)
  const oneClick = questions.length === 1 && !questions[0].multiple
  const open = !!onAnswer && !sent && answer === undefined
  const picks = answer !== undefined ? picksFromAnswer(questions, answer) : chosen

  const pick = (q: number, option: number) => {
    if (!open) return
    const question = questions[q]
    const current = picks[q] ?? []
    const next = question.multiple
      ? current.includes(option)
        ? current.filter((i) => i !== option)
        : [...current, option].sort((a, b) => a - b)
      : [option]
    const all = picks.map((p, i) => (i === q ? next : p))
    setPicks(all)
    if (oneClick) send(all)
  }

  const send = (all: number[][]) => {
    if (!onAnswer || all.every((p) => p.length === 0)) return
    setSent(true)
    onAnswer(answerText(questions, all))
  }

  return (
    <div
      role="group"
      aria-label="Question from the agent"
      className="flex flex-col gap-4 rounded-lg border p-3"
    >
      {questions.map((question, q) => (
        <div key={q} className="flex flex-col gap-2">
          <div className="flex items-start gap-2 font-medium">
            <MessageCircleQuestionIcon
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <span id={`choices-${q}`}>{question.question}</span>
          </div>
          <div
            role={question.multiple ? "group" : "radiogroup"}
            aria-labelledby={`choices-${q}`}
            className="flex flex-col gap-1.5"
          >
            {question.options.map((option, i) => {
              const picked = picks[q]?.includes(i) ?? false
              return (
                <button
                  key={i}
                  type="button"
                  role={question.multiple ? "checkbox" : "radio"}
                  aria-checked={picked}
                  disabled={!open}
                  onClick={() => pick(q, i)}
                  className={cn(
                    "group flex w-full items-start gap-2.5 rounded-md border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 motion-reduce:transition-none",
                    open && "cursor-pointer hover:bg-muted",
                    picked && "border-foreground/40 bg-muted",
                    !open && !picked && "opacity-60"
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex size-4 shrink-0 items-center justify-center border text-[10px]",
                      question.multiple ? "rounded" : "rounded-full",
                      picked
                        ? "border-foreground bg-foreground text-background"
                        : "border-muted-foreground/50 text-muted-foreground"
                    )}
                    aria-hidden
                  >
                    {picked ? <CheckIcon className="size-3" /> : null}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-x-2 font-medium">
                      {option.label}
                      {question.recommended === i && (
                        <span className="rounded border px-1.5 text-[11px] font-normal text-muted-foreground">
                          Recommended
                        </span>
                      )}
                    </span>
                    {option.description && (
                      <span className="text-xs text-muted-foreground">
                        {option.description}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {open && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            Or type another answer below.
          </span>
          {!oneClick && (
            <Button
              size="sm"
              disabled={picks.every((p) => p.length === 0)}
              onClick={() => send(picks)}
            >
              Send
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

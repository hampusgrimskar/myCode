import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react"
import { isWaitingForAnswer, type ChatEntry } from "@/lib/agent"
import { TableOfContentsIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** One prompt of the user and everything up to the next one. */
export interface Turn {
  /** First line of the prompt. */
  label: string
  /** Files the turn's tools changed. */
  edited: number
  /** Failed tool calls (shown in the label only: the agent usually works around them). */
  toolFailures: number
  /** The turn is over and the agent sent no reply at all (an error, a stop, a crash). */
  noReply: boolean
  /** A permission request still waits for an answer. */
  waiting: boolean
  /** First sentence of the turn's last reply: usually what came of it (ACP sends no summary). */
  outcome: string | null
}

const EDIT_KINDS = new Set(["edit", "delete", "move"])

const OUTCOME_MAX = 160

/** Shorter than this, the next sentence is added ("No." says little on its own). */
const OUTCOME_MIN = 25
const ABBREVIATION = /\b(e\.g|i\.e|etc|vs|cf)\.$/i

/**
 * The opening of a Markdown reply as plain text: its first sentence (two if the first is very
 * short), skipping code and lead-ins such as "What changed:". Null when it has no prose.
 */
export function firstSentence(markdown: string): string | null {
  const paragraph = markdown
    .replace(/```[\s\S]*?(```|$)/g, "\n\n")
    .replace(/^\s*#{1,6}\s.*$/gm, "") // headings
    .split(/\n\s*\n/)
    // List / quote markers, then inline Markdown.
    .map((block) =>
      block
        .replace(/^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>\s?)/gm, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/(\*\*|__|\*|_|`)(.+?)\1/g, "$2")
        .replace(/\s+/g, " ")
        .trim()
    )
    .find((block) => block.length > 0 && !block.endsWith(":"))
  if (!paragraph) return null
  // Sentence ends: . ! ? followed by a space and a capital, digit, quote or bracket.
  let cut = paragraph.length
  for (const match of paragraph.matchAll(/[.!?](?=\s+["'([A-Z0-9])/g)) {
    const end = match.index + 1
    if (ABBREVIATION.test(paragraph.slice(0, end))) continue
    if (end >= OUTCOME_MIN) {
      cut = end
      break
    }
  }
  const sentence = paragraph.slice(0, cut)
  return sentence.length > OUTCOME_MAX
    ? `${sentence.slice(0, OUTCOME_MAX - 1).trimEnd()}…`
    : sentence
}

/** `running`: the last turn's reply is still coming (so it has not failed to reply). */
export function turnsOf(entries: ChatEntry[], running: boolean): Turn[] {
  const turns: Turn[] = []
  let files = new Set<string>()
  let start = 0
  let replied = false
  const close = (end: number) => {
    const turn = turns.at(-1)
    if (!turn) return
    turn.edited = files.size
    turn.waiting = isWaitingForAnswer(entries.slice(start, end))
    const ongoing = running && end === entries.length
    turn.noReply = !replied && !turn.waiting && !ongoing
  }
  entries.forEach((entry, index) => {
    // An answer picked in a choices card is part of the turn that asked.
    if (entry.role === "user" && !entry.choice) {
      close(index)
      const line = entry.text.trim().split("\n")[0]
      turns.push({
        label: line || (entry.images ? "Image" : "(empty)"),
        edited: 0,
        toolFailures: 0,
        noReply: false,
        waiting: false,
        outcome: null,
      })
      files = new Set()
      start = index
      replied = false
      return
    }
    const turn = turns.at(-1)
    if (!turn) return
    if (entry.role === "agent") {
      if (entry.text.trim()) replied = true
      turn.outcome = firstSentence(entry.text) ?? turn.outcome
    }
    if (entry.role === "tool") {
      if (entry.call.status === "failed") turn.toolFailures++
      for (const diff of entry.call.diffs) files.add(diff.path)
      if (entry.call.path && entry.call.kind && EDIT_KINDS.has(entry.call.kind))
        files.add(entry.call.path)
    }
  })
  close(entries.length)
  return turns
}

function summary(turn: Turn) {
  const parts: string[] = []
  if (turn.waiting) parts.push("waiting for you")
  if (turn.noReply) parts.push("no response")
  if (turn.edited)
    parts.push(`edited ${turn.edited} file${turn.edited === 1 ? "" : "s"}`)
  if (turn.toolFailures)
    parts.push(
      `${turn.toolFailures} tool${turn.toolFailures === 1 ? "" : "s"} failed`
    )
  return parts.join(" · ")
}

interface Layout {
  /** Top and bottom of each prompt, in the scroll container's content coordinates. */
  tops: number[]
  bottoms: number[]
  scrollHeight: number
  clientHeight: number
  scrollbarWidth: number
}

/** Space left above a prompt the view jumps to. */
const JUMP_MARGIN = 12
/** Quiet time after the last resize before measuring again (ms). */
const RESIZE_SETTLE = 120

function sameLayout(a: Layout | null, b: Layout) {
  return (
    a !== null &&
    a.scrollHeight === b.scrollHeight &&
    a.clientHeight === b.clientHeight &&
    a.scrollbarWidth === b.scrollbarWidth &&
    a.tops.length === b.tops.length &&
    a.tops.every((top, i) => top === b.tops[i]) &&
    a.bottoms.every((bottom, i) => bottom === b.bottoms[i])
  )
}

/**
 * Where the prompts of a conversation are and which one the view is in. The prompts are the
 * elements with `data-turn` inside `scrollRef`; `contentRef` is the element that grows with them.
 */
export function useConversationNav(
  scrollRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  entries: ChatEntry[],
  running: boolean
) {
  const turns = useMemo(() => turnsOf(entries, running), [entries, running])
  const [layout, setLayout] = useState<Layout | null>(null)
  // Only which prompt is current (and pinned) is state, not the scroll position: the hook lives in
  // the App, so anything that changes every frame would re-render the whole conversation.
  const [position, setPosition] = useState({ current: -1, pinned: -1 })
  const layoutRef = useRef<Layout | null>(null)

  const updatePosition = useCallback(() => {
    const el = scrollRef.current
    const layout = layoutRef.current
    if (!el || !layout) return
    const scrollTop = el.scrollTop
    // The prompt whose turn is at the top of the view.
    const current = layout.tops.findLastIndex(
      (top) => top <= scrollTop + JUMP_MARGIN + 4
    )
    // Its prompt has scrolled out of view: pin it at the top.
    const pinned =
      current !== -1 && layout.bottoms[current] < scrollTop ? current : -1
    setPosition((old) =>
      old.current === current && old.pinned === pinned
        ? old
        : { current, pinned }
    )
  }, [scrollRef])

  const measure = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const base = el.getBoundingClientRect().top - el.scrollTop
    const tops: number[] = []
    const bottoms: number[] = []
    for (const prompt of el.querySelectorAll("[data-turn]")) {
      const rect = prompt.getBoundingClientRect()
      tops.push(Math.round(rect.top - base))
      bottoms.push(Math.round(rect.bottom - base))
    }
    const next: Layout = {
      tops,
      bottoms,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollbarWidth: el.offsetWidth - el.clientWidth,
    }
    if (!sameLayout(layoutRef.current, next)) {
      layoutRef.current = next
      setLayout(next)
    }
    updatePosition()
  }, [scrollRef, updatePosition])

  useLayoutEffect(measure, [measure, entries])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let frame = 0
    let timer = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(updatePosition)
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    // Replies grow, code blocks highlight and images load after the entries change. Resizes come
    // every frame while a side panel slides open, so measure once they stop.
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = window.setTimeout(measure, RESIZE_SETTLE)
    })
    observer.observe(el)
    if (contentRef.current) observer.observe(contentRef.current)
    return () => {
      el.removeEventListener("scroll", onScroll)
      observer.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [scrollRef, contentRef, measure, updatePosition])

  // Where a jump is heading while it scrolls, so a second Alt+↓ goes one further.
  // `index` stays set until the jump has landed on its prompt.
  const target = useRef<{
    top: number
    at: number
    index: number | null
    tries: number
  } | null>(null)

  /** Where the view has to scroll to for prompt `index`, from where it is now. */
  const scrollTarget = useCallback(
    (index: number) => {
      const el = scrollRef.current
      const prompt = el?.querySelectorAll("[data-turn]")[index]
      if (!el || !prompt) return null
      const top =
        prompt.getBoundingClientRect().top -
        el.getBoundingClientRect().top +
        el.scrollTop
      return Math.max(
        0,
        Math.min(top - JUMP_MARGIN, el.scrollHeight - el.clientHeight)
      )
    },
    [scrollRef]
  )

  const jumpTo = useCallback(
    (index: number) => {
      const el = scrollRef.current
      const to = scrollTarget(index)
      if (!el || to === null) return
      target.current = { top: to, at: performance.now(), index, tries: 0 }
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)")
        .matches
      el.scrollTo({ top: to, behavior: smooth ? "smooth" : "auto" })
    },
    [scrollRef, scrollTarget]
  )

  // Messages out of view are not laid out (content-visibility), so their heights are guesses until
  // they come into view: a jump can land off its prompt. Aim again once the scroll ends, unless the
  // user took over the scrolling.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScrollEnd = () => {
      const jump = target.current
      if (!jump || jump.index === null) return
      const to = scrollTarget(jump.index)
      if (to === null || Math.abs(el.scrollTop - to) <= 2 || jump.tries >= 3) {
        jump.index = null
        return
      }
      jump.tries++
      jump.top = to
      jump.at = performance.now()
      el.scrollTo({ top: to, behavior: "auto" })
    }
    const userScrolls = () => {
      if (target.current) target.current.index = null
    }
    el.addEventListener("scrollend", onScrollEnd)
    el.addEventListener("wheel", userScrolls, { passive: true })
    el.addEventListener("touchstart", userScrolls, { passive: true })
    return () => {
      el.removeEventListener("scrollend", onScrollEnd)
      el.removeEventListener("wheel", userScrolls)
      el.removeEventListener("touchstart", userScrolls)
    }
  }, [scrollRef, scrollTarget])

  // Alt+↑ / Alt+↓: the previous / next prompt.
  useEffect(() => {
    if (!layout || layout.tops.length === 0) return
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
      const el = scrollRef.current
      if (!el) return
      const recent =
        target.current && performance.now() - target.current.at < 600
          ? target.current.top
          : null
      const from = recent ?? el.scrollTop
      const max = el.scrollHeight - el.clientHeight
      const view = Math.min(from, max) + JUMP_MARGIN
      const index =
        event.key === "ArrowUp"
          ? layout.tops.findLastIndex((top) => top < view - 4)
          : layout.tops.findIndex(
              (top) => top > view + 4 && top - JUMP_MARGIN <= max + 4
            )
      event.preventDefault()
      if (index !== -1) jumpTo(index)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [layout, scrollRef, jumpTo])

  const { current, pinned } = position
  return { turns, layout, current, pinned, jumpTo }
}

export type ConversationNav = ReturnType<typeof useConversationNav>

/**
 * The Outline panel (right bar): the conversation as a vertical timeline, one row per prompt with
 * the first sentence of its reply and what the turn did. The prompt being read is highlighted and
 * kept in view; a click jumps to a prompt (Alt+↑/↓ go to the previous / next one).
 */
export function OutlinePanel({
  nav,
  onClose,
}: {
  nav: ConversationNav
  onClose: () => void
}) {
  const { turns, current, jumpTo } = nav
  const listRef = useRef<HTMLOListElement>(null)

  // Keep the prompt being read in view while the conversation scrolls.
  useEffect(() => {
    const row = listRef.current?.children[current] as HTMLElement | undefined
    row?.scrollIntoView({ block: "nearest" })
  }, [current])

  return (
    <section
      aria-label="Outline"
      className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-background"
    >
      <header className="flex items-center justify-between gap-2 border-b py-1.5 pr-1 pl-3">
        <h2 className="flex items-center gap-2 font-medium">
          <TableOfContentsIcon
            className="size-4 text-muted-foreground"
            aria-hidden
          />
          Outline
          <span className="text-xs font-normal text-muted-foreground">
            {turns.length} prompt{turns.length === 1 ? "" : "s"}
          </span>
        </h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close outline"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </header>
      {turns.length === 0 ? (
        <p className="p-3 text-xs text-muted-foreground">No prompts yet.</p>
      ) : (
        <ol ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-2">
          {turns.map((turn, index) => {
            const label = summary(turn)
            const isCurrent = index === current
            const tone = turn.waiting
              ? "border-amber-500 data-current:bg-amber-500"
              : turn.noReply
                ? "border-destructive data-current:bg-destructive"
                : turn.edited
                  ? "border-sky-500 data-current:bg-sky-500"
                  : "border-muted-foreground/60 data-current:border-foreground data-current:bg-foreground"
            return (
              <li key={index} className="relative">
                {/* The line through the circles: from this circle down to the next one. */}
                {index < turns.length - 1 && (
                  <span
                    aria-hidden
                    className="absolute top-[15px] -bottom-[15px] left-[18.5px] w-px bg-border"
                  />
                )}
                <button
                  type="button"
                  aria-current={isCurrent ? "location" : undefined}
                  onClick={(event) => {
                    jumpTo(index)
                    if (event.detail > 0) event.currentTarget.blur()
                  }}
                  className={cn(
                    "group mx-1.5 flex w-[calc(100%-0.75rem)] items-start gap-3 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
                    isCurrent && "bg-muted"
                  )}
                >
                  <span
                    aria-hidden
                    data-current={isCurrent ? "" : undefined}
                    className={cn(
                      "relative z-10 mt-1 size-2.5 shrink-0 rounded-full border-2 bg-background",
                      tone
                    )}
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="line-clamp-2 font-medium">
                      {turn.label}
                    </span>
                    {turn.outcome && (
                      <span className="line-clamp-2 text-xs text-muted-foreground italic">
                        {turn.outcome}
                      </span>
                    )}
                    {label && (
                      <span className="text-xs text-muted-foreground">
                        {label}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

/**
 * The prompt of the turn being read, pinned at the top of the conversation once the prompt itself
 * has scrolled away. Place it first in the scroll container; it takes no space.
 */
export function PinnedPrompt({ nav }: { nav: ConversationNav }) {
  const { turns, pinned, jumpTo } = nav
  const turn = pinned === -1 ? null : turns[pinned]
  return (
    <div className="sticky top-0 z-10 mx-auto h-0 w-full max-w-3xl">
      {turn && (
        <button
          type="button"
          title="Go to this prompt (Alt+↑)"
          onClick={() => jumpTo(pinned)}
          className="absolute inset-x-0 top-0 block w-full truncate border-b bg-background py-1.5 text-left text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground"
        >
          {turn.label}
        </button>
      )}
    </div>
  )
}

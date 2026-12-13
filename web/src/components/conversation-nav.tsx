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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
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
/** Space the timeline needs beside the conversation's text (px). */
const RAIL_ROOM = 32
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
  // Whether the timeline has room beside the text. Checked on every resize, not only once they
  // settle, so it hides and shows while a side panel is dragged; it is state only as a boolean.
  const [fits, setFits] = useState(true)

  const checkRoom = useCallback(() => {
    const el = scrollRef.current
    const content = contentRef.current
    if (!el || !content) return
    const room =
      el.getBoundingClientRect().right -
      (el.offsetWidth - el.clientWidth) -
      content.getBoundingClientRect().right
    setFits(room >= RAIL_ROOM)
  }, [scrollRef, contentRef])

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
    checkRoom()
  }, [scrollRef, updatePosition, checkRoom])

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
      checkRoom()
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
  }, [scrollRef, contentRef, measure, updatePosition, checkRoom])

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
  return { turns, layout, current, pinned, fits, jumpTo }
}

export type ConversationNav = ReturnType<typeof useConversationNav>

/** Smallest distance between two circles of the timeline (px), while they fit. */
const MIN_GAP = 18

/**
 * Where each prompt's circle goes on a timeline `height` px tall: where the prompt is in the
 * conversation, but pushed apart so close prompts do not overlap.
 */
function timelinePositions(layout: Layout, count: number, height: number) {
  const ys = Array.from(
    { length: count },
    (_, i) =>
      (Math.min(layout.tops[i] ?? 0, layout.scrollHeight) /
        layout.scrollHeight) *
      height
  )
  const gap = Math.min(MIN_GAP, count > 1 ? height / (count - 1) : 0)
  for (let i = 1; i < count; i++) ys[i] = Math.max(ys[i], ys[i - 1] + gap)
  // Pushed past the end: pull back from the bottom.
  for (let i = count - 1; i >= 0; i--) {
    ys[i] = Math.min(ys[i], i === count - 1 ? height : ys[i + 1] - gap)
  }
  return ys
}

/**
 * A vertical timeline along the conversation's right edge: a thin line with a small circle for
 * each prompt, where it is in the conversation, the one being read filled. A coloured circle marks
 * a turn that waits for an answer (amber), got no reply at all (red) or edited files (blue). Hover shows
 * the prompt; a click jumps to it.
 */
export function TurnRail({ nav }: { nav: ConversationNav }) {
  const { turns, layout, current, jumpTo } = nav
  if (!layout || turns.length < 2 || layout.scrollHeight <= layout.clientHeight)
    return null
  // No room beside the text, e.g. a side panel opened up to the conversation: leave it out
  // rather than crowd the text (Alt+↑/↓ and the pinned prompt still work).
  if (!nav.fits) return null

  const pad = 12
  const ys = timelinePositions(
    layout,
    turns.length,
    layout.clientHeight - 2 * pad
  ).map((y) => y + pad)

  return (
    <TooltipProvider>
      <nav
        aria-label="Prompts in this conversation"
        className="absolute top-0 bottom-0 z-10 w-5"
        style={{ right: layout.scrollbarWidth + 2 }}
      >
        {/* The line through the circles, from the first prompt to the last. */}
        <div
          aria-hidden
          className="absolute left-1/2 w-px -translate-x-1/2 bg-border"
          style={{ top: ys[0], height: ys[ys.length - 1] - ys[0] }}
        />
        {turns.map((turn, index) => {
          const label = summary(turn)
          const tone = turn.waiting
            ? "border-amber-500 data-current:bg-amber-500"
            : turn.noReply
              ? "border-destructive data-current:bg-destructive"
              : turn.edited
                ? "border-sky-500 data-current:bg-sky-500"
                : "border-muted-foreground/60 data-current:border-foreground data-current:bg-foreground"
          return (
            <Tooltip key={index}>
              <TooltipTrigger
                aria-label={`Prompt ${index + 1}: ${turn.label}${label ? ` (${label})` : ""}`}
                aria-current={index === current ? "location" : undefined}
                onClick={(event) => {
                  jumpTo(index)
                  // A mouse click leaves no focus behind (Alt+↑/↓ would show its ring).
                  if (event.detail > 0) event.currentTarget.blur()
                }}
                className="group absolute left-0 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full outline-none"
                style={{ top: ys[index] }}
              >
                <span
                  data-current={index === current ? "" : undefined}
                  className={cn(
                    "size-2.5 rounded-full border-2 bg-background transition-transform group-hover:scale-125 group-focus-visible:scale-125 group-focus-visible:ring-2 group-focus-visible:ring-ring/50 motion-reduce:transition-none",
                    tone
                  )}
                />
              </TooltipTrigger>
              <TooltipContent side="left" className="block max-w-72">
                <div className="line-clamp-2 font-medium">{turn.label}</div>
                {turn.outcome && (
                  <div className="mt-0.5 line-clamp-3 italic opacity-70">
                    {turn.outcome}
                  </div>
                )}
                {label && <div className="mt-0.5 opacity-70">{label}</div>}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </nav>
    </TooltipProvider>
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

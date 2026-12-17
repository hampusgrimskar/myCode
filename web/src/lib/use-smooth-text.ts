import { useEffect, useState } from "react"

/** The slowest reveal, in characters per ms (120 a second). */
const MIN_RATE = 0.12
/** The text not shown yet is shown within about this many ms, however much arrives at once. */
const CATCH_UP = 250
/** At most one step per this many ms: each step renders the reply's Markdown again. */
const TICK = 32

/**
 * A reply's text as it streams in, revealed at a steady pace instead of in the agent's chunks.
 * Only text that streams on screen is revealed (`streaming` when the entry mounts); a reply already
 * there, or with reduced motion, shows at once. Speeds up when it falls behind, so it stays close
 * to what the agent sent, and finishes after the reply ends.
 */
export function useSmoothText(text: string, streaming: boolean): string {
  const [shown, setShown] = useState(() =>
    streaming && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : Infinity
  )
  const behind = shown < text.length
  useEffect(() => {
    if (!behind) return
    let frame = 0
    let last = performance.now()
    const step = (now: number) => {
      const elapsed = now - last
      if (elapsed >= TICK) {
        last = now
        setShown((pos) => {
          const left = text.length - pos
          if (left <= 0) return pos
          const rate = Math.max(MIN_RATE, left / CATCH_UP)
          // A long frame (a big chunk was just rendered) does not skip ahead.
          let next = Math.min(text.length, pos + Math.max(1, Math.round(rate * Math.min(elapsed, 50))))
          // Not between the two halves of an emoji or other astral character.
          if (next < text.length && /[\uD800-\uDBFF]/.test(text[next - 1])) next++
          return next
        })
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [text, behind])
  return behind ? text.slice(0, shown) : text
}

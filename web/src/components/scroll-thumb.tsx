import { useEffect, useRef, useState, type RefObject } from "react"

import { cn } from "@/lib/utils"

/** The shortest the thumb gets, in px. */
const MIN_THUMB = 24
/** The thumb stays this long after the last scroll, in ms. */
const SHOWN_AFTER_SCROLL = 900

/**
 * A thin scrollbar drawn over the right edge of `target`, for a list whose rows reach that edge:
 * a native scrollbar (classic macOS or Windows ones) takes a strip of its own that nothing is
 * drawn under. The target hides its own (`[scrollbar-width:none]`). It shows while the list
 * scrolls, while the pointer is over the list (a `group/scroll` parent) and while it is dragged.
 * Place it in a `relative` parent of the target, at the same top and height.
 */
export function ScrollThumb({ target, className }: { target: RefObject<HTMLElement | null>; className?: string }) {
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null)
  const [scrolling, setScrolling] = useState(false)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ y: number; scrollTop: number } | null>(null)

  useEffect(() => {
    const el = target.current
    if (!el) return
    let hide = 0
    const measure = () => {
      const { scrollHeight, clientHeight, scrollTop } = el
      if (scrollHeight <= clientHeight + 1) return setThumb(null)
      const height = Math.max(MIN_THUMB, (clientHeight * clientHeight) / scrollHeight)
      const top = (scrollTop / (scrollHeight - clientHeight)) * (clientHeight - height)
      setThumb((prev) => (prev && prev.top === top && prev.height === height ? prev : { top, height }))
    }
    const onScroll = () => {
      measure()
      setScrolling(true)
      clearTimeout(hide)
      hide = window.setTimeout(() => setScrolling(false), SHOWN_AFTER_SCROLL)
    }
    // The list grows and shrinks with its rows (sessions added, folders folded).
    const resize = new ResizeObserver(measure)
    const watch = () => {
      resize.disconnect()
      resize.observe(el)
      for (const child of el.children) resize.observe(child)
    }
    const mutations = new MutationObserver(watch)
    watch()
    mutations.observe(el, { childList: true })
    el.addEventListener("scroll", onScroll, { passive: true })
    measure()
    return () => {
      clearTimeout(hide)
      resize.disconnect()
      mutations.disconnect()
      el.removeEventListener("scroll", onScroll)
    }
  }, [target])

  if (!thumb) return null
  return (
    <div
      aria-hidden
      onPointerDown={(event) => {
        const el = target.current
        if (!el) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { y: event.clientY, scrollTop: el.scrollTop }
        setDragging(true)
      }}
      onPointerMove={(event) => {
        const el = target.current
        if (!drag.current || !el) return
        // The thumb's travel maps to the list's.
        const travel = el.clientHeight - thumb.height
        const range = el.scrollHeight - el.clientHeight
        el.scrollTo({ top: drag.current.scrollTop + ((event.clientY - drag.current.y) * range) / Math.max(travel, 1) })
      }}
      onPointerUp={() => {
        drag.current = null
        setDragging(false)
      }}
      onPointerCancel={() => {
        drag.current = null
        setDragging(false)
      }}
      style={{ top: thumb.top, height: thumb.height }}
      className={cn(
        // Solid: the same grey as before, mixed with the panel colour, so rows do not show through.
        "absolute right-0.5 z-10 w-1.5 rounded-full bg-[color-mix(in_oklch,var(--foreground)_30%,var(--sidebar))] opacity-0 transition-opacity duration-200 hover:bg-[color-mix(in_oklch,var(--foreground)_45%,var(--sidebar))] group-hover/scroll:opacity-100 motion-reduce:transition-none",
        (scrolling || dragging) && "opacity-100",
        dragging && "bg-[color-mix(in_oklch,var(--foreground)_45%,var(--sidebar))]",
        className
      )}
    />
  )
}

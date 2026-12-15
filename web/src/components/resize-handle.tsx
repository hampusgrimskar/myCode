import { useState } from "react"

interface ResizeHandleProps {
  label: string
  /** Current size in px, for assistive technology. */
  value: number
  min: number
  max: number
  onDragStart: () => void
  /** While dragging: the pointer's x position (px from the left edge of the window). */
  onDrag: (clientX: number) => void
  onDragEnd: () => void
  /** Arrow keys: how many px wider (positive) or narrower (negative) to make it. */
  onStep: (delta: number) => void
}

/**
 * A thin bar on the left edge of a panel on the right: drag it, or focus it and use the arrow
 * keys, to make the panel wider or narrower. The parent must be `relative`.
 */
export function ResizeHandle({
  label,
  value,
  min,
  max,
  onDragStart,
  onDrag,
  onDragEnd,
  onStep,
}: ResizeHandleProps) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault() // no text selection while dragging
        event.currentTarget.setPointerCapture(event.pointerId)
        onDragStart()
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          onDrag(event.clientX)
      }}
      onPointerUp={(event) => {
        event.currentTarget.releasePointerCapture(event.pointerId)
        onDragEnd()
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") {
          event.preventDefault()
          onStep(24)
        } else if (event.key === "ArrowRight") {
          event.preventDefault()
          onStep(-24)
        }
      }}
      className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize touch-none outline-none hover:bg-ring/40 focus-visible:bg-ring/60 active:bg-ring/60"
    />
  )
}

/**
 * A thin bar between two parts stacked on top of each other: drag it, or focus it and use the
 * arrow keys, to give the upper part more or less of the height. `fraction` is the upper part's
 * share of the element `container` returns.
 */
export function SplitHandle({
  label,
  fraction,
  min,
  max,
  container,
  onChange,
  onDone,
}: {
  label: string
  fraction: number
  min: number
  max: number
  container: () => HTMLElement | null
  onChange: (fraction: number) => void
  /** Dragging or a key step ended: remember the value. */
  onDone: (fraction: number) => void
}) {
  const clamp = (value: number) => Math.min(max, Math.max(min, value))
  const at = (clientY: number) => {
    const box = container()?.getBoundingClientRect()
    return box && box.height > 0 ? clamp((clientY - box.top) / box.height) : fraction
  }
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={Math.round(fraction * 100)}
      aria-valuemin={Math.round(min * 100)}
      aria-valuemax={Math.round(max * 100)}
      tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) onChange(at(event.clientY))
      }}
      onPointerUp={(event) => {
        event.currentTarget.releasePointerCapture(event.pointerId)
        onDone(at(event.clientY))
      }}
      onKeyDown={(event) => {
        const step = event.key === "ArrowUp" ? -0.05 : event.key === "ArrowDown" ? 0.05 : 0
        if (!step) return
        event.preventDefault()
        const next = clamp(fraction + step)
        onChange(next)
        onDone(next)
      }}
      // The border line is the visible part; the bar around it is what is grabbed.
      className="relative z-10 -my-1 h-2 shrink-0 cursor-row-resize touch-none outline-none before:absolute before:inset-x-0 before:top-1/2 before:h-px before:-translate-y-1/2 before:bg-border hover:before:h-1 hover:before:bg-ring/40 focus-visible:before:h-1 focus-visible:before:bg-ring/60 active:before:h-1 active:before:bg-ring/60"
    />
  )
}

/**
 * A share of a height that the user sets with a `SplitHandle`, kept in localStorage under `key`.
 * Returns the value, a setter for while it is dragged, and one that also stores it.
 */
export function useStoredSplit(key: string, initial: number, min: number, max: number) {
  const [fraction, setFraction] = useState(() => {
    const saved = Number(localStorage.getItem(key))
    return saved >= min && saved <= max ? saved : initial
  })
  const store = (value: number) => {
    setFraction(value)
    localStorage.setItem(key, String(value))
  }
  return [fraction, setFraction, store] as const
}

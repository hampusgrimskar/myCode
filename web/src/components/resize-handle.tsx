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

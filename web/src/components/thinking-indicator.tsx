import { TangoSpinner } from "@/components/tango-spinner"

/** Animated "the agent is working" line: a spinner and shimmering text (shadcn `shimmer`). */
export function ThinkingIndicator({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 text-muted-foreground"
    >
      <TangoSpinner aria-hidden />
      <span className="shimmer motion-reduce:shimmer-none">{label}</span>
    </div>
  )
}

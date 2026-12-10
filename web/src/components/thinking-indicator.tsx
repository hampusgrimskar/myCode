import { Spinner } from "@/components/ui/spinner"

/** Animated "the agent is working" line: a spinner and shimmering text (shadcn `shimmer`). */
export function ThinkingIndicator({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 text-muted-foreground"
    >
      <Spinner className="size-3.5 motion-reduce:animate-none" aria-hidden />
      <span className="shimmer motion-reduce:shimmer-none">{label}</span>
    </div>
  )
}

import { BellIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { NotificationSetting } from "@/lib/notifications"

/** Asks once, above the prompt, whether to notify; the app settings change it later. */
export function NotificationPrompt({ setting }: { setting: NotificationSetting }) {
  return (
    <div
      role="status"
      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-1.5 text-sm"
    >
      <BellIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-48 flex-1">Get notified when a reply is done or needs your answer?</span>
      <span className="flex shrink-0 gap-1">
        <Button size="xs" onClick={() => void setting.enable()}>
          Turn on
        </Button>
        <Button size="xs" variant="ghost" onClick={setting.disable}>
          Not now
        </Button>
      </span>
    </div>
  )
}

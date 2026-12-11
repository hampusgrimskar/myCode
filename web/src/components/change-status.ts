import type { ChangedFile } from "@/lib/agent"

/** How each kind of change is shown in a file list. */
export const STATUS: Record<
  ChangedFile["status"],
  { letter: string; label: string; className: string }
> = {
  M: {
    letter: "M",
    label: "Modified",
    className: "text-amber-600 dark:text-amber-400",
  },
  A: {
    letter: "A",
    label: "Added",
    className: "text-green-600 dark:text-green-400",
  },
  D: {
    letter: "D",
    label: "Deleted",
    className: "text-red-600 dark:text-red-400",
  },
  "?": {
    letter: "N",
    label: "New file (not added to git yet)",
    className: "text-green-600 dark:text-green-400",
  },
  U: {
    letter: "!",
    label: "Conflict",
    className: "text-red-600 dark:text-red-400",
  },
}

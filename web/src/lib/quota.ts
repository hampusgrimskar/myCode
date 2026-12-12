/** One limit of the account's plan, e.g. Claude's "5-hour limit". */
export interface QuotaMeter {
  label: string
  /** 0–100, if known. */
  usedPercent: number | null
  /** ISO 8601 time it resets, if known. */
  resetsAt: string | null
  /** "ok", "warning" or "exceeded", if told. */
  status: string | null
}

/** A group of limits, e.g. "Plan usage". */
export interface QuotaPool {
  label: string
  state: string
  meters: QuotaMeter[]
}

/** From this share of a limit on, the prompt bar warns. */
export const QUOTA_WARNING = 80

/** "in 20 min", "at 16:30", "tomorrow at 09:00", "Tue 23:00", "Jan 5". */
export function resetText(iso: string, now = new Date()) {
  const at = new Date(iso)
  const minutes = Math.round((at.getTime() - now.getTime()) / 60_000)
  if (Number.isNaN(minutes)) return ""
  if (minutes < 1) return "now"
  if (minutes < 60) return `in ${minutes} min`
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  const days = Math.round(
    (new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000
  )
  if (days === 0) return `at ${time}`
  if (days === 1) return `tomorrow at ${time}`
  if (days < 7) return `${at.toLocaleDateString([], { weekday: "short" })} ${time}`
  return at.toLocaleDateString([], { month: "short", day: "numeric" })
}

/** The limit closest to being used up, if one is at QUOTA_WARNING or more. */
export function nearestLimit(pools: QuotaPool[]) {
  const meters = pools.flatMap((pool) => pool.meters)
  const top = meters.reduce<QuotaMeter | null>(
    (best, meter) => ((meter.usedPercent ?? 0) > (best?.usedPercent ?? -1) ? meter : best),
    null
  )
  return top && ((top.usedPercent ?? 0) >= QUOTA_WARNING || top.status === "exceeded") ? top : null
}

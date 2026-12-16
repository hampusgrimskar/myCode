import { useEffect, useState } from "react"

import { highlight, type HighlightedToken } from "@/lib/highlight"

/** What was last highlighted: the code it covers, its language and the tokens of each line. */
export interface Highlighted {
  code: string
  language: string
  lines: HighlightedToken[][]
}

/**
 * Highlights `code` `delay` ms after it last changed (it may still be changing). Returns the
 * last result, which may be of older code: the caller decides what of it still fits.
 */
export function useHighlight(
  code: string,
  language: string | null,
  delay: number
) {
  const [result, setResult] = useState<Highlighted | null>(null)
  useEffect(() => {
    if (!language) return
    const abort = new AbortController()
    const timer = setTimeout(() => {
      // The worker colours the code in parts; each part shows as soon as it is done, with the
      // code it covers as `code`, so the rest of a large file stays plain until its turn.
      highlight(
        code,
        language,
        (lines, upTo) => {
          setResult({ code: code.slice(0, upTo), language, lines: [...lines] })
        },
        abort.signal
      ).catch(() => {
        // A grammar that fails to load leaves the code plain.
      })
    }, delay)
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [code, language, delay])
  return result && result.language === language ? result : null
}

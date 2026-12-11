import { useEffect, useState } from "react"

import { highlight, type HighlightedToken } from "@/lib/highlight"

/** What was last highlighted: the code, its language and the tokens of each line. */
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
    let current = true
    const timer = setTimeout(() => {
      highlight(code, language).then(
        (lines) => {
          if (current && lines) setResult({ code, language, lines })
        },
        () => {
          // A grammar that fails to load leaves the code plain.
        }
      )
    }, delay)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [code, language, delay])
  return result && result.language === language ? result : null
}

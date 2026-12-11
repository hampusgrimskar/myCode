import { Fragment, type ReactNode } from "react"

import { useHighlight } from "@/lib/use-highlight"

/** Wait this long after the last change before highlighting (replies stream in chunks). */
const SETTLE_MS = 150

/**
 * The code of a fenced block: coloured once Shiki and the language are loaded, plain until then
 * (and for languages it does not know). The colours come from CSS variables, see index.css.
 */
export function HighlightedCode({
  code,
  language,
}: {
  code: string
  language: string
}): ReactNode {
  const result = useHighlight(code, language, SETTLE_MS)
  if (!result) return <code>{code}</code>
  // While a reply streams in, the code grows: keep the colours of what was highlighted and add
  // the new end plain, instead of flashing the whole block back to plain between chunks.
  if (!code.startsWith(result.code)) return <code>{code}</code>
  const rest = code.slice(result.code.length)
  return (
    <code className="shiki-code">
      {result.lines.map((line, i) => (
        <Fragment key={i}>
          {line.map((token, j) => (
            <span key={j} style={token.style}>
              {token.content}
            </span>
          ))}
          {i < result.lines.length - 1 ? "\n" : null}
        </Fragment>
      ))}
      {rest}
    </code>
  )
}

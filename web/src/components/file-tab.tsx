import { useEffect } from "react"

import { HighlightedCode } from "@/components/highlighted-code"
import { Markdown } from "@/components/markdown"
import type { FileContentInfo } from "@/lib/agent"
import { languageForPath } from "@/lib/highlight"

/**
 * A file of the Files view in a tab of its own: Markdown rendered, code highlighted. Asked for
 * when the tab opens, and again after the file changed (the server's text is dropped then).
 */
export function FileTab({
  path,
  exists,
  content,
  onRequest,
}: {
  /** Absolute. */
  path: string
  /** False once the file is gone. */
  exists: boolean
  content: FileContentInfo | undefined
  onRequest: (path: string) => void
}) {
  useEffect(() => {
    if (exists && !content) onRequest(path)
  }, [exists, content, path, onRequest])
  const markdown = /\.(md|markdown|mdx)$/i.test(path)
  const language = languageForPath(path)
  return (
    <section aria-label={`File ${path}`} className="flex h-full min-w-0 flex-col bg-background">
      <div className="border-b px-3 py-1 text-xs text-muted-foreground">
        <span className="block truncate font-mono" title={path}>
          {path}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {!exists ? (
          <p className="p-3 text-muted-foreground">The file is gone.</p>
        ) : !content ? (
          <p className="p-3 text-muted-foreground">Loading…</p>
        ) : content.error ? (
          <p role="alert" className="p-3 text-destructive">
            {content.error}
          </p>
        ) : content.binary ? (
          <p className="p-3 text-muted-foreground">Binary file.</p>
        ) : (
          <>
            {markdown ? (
              <div className="mx-auto max-w-3xl px-6 py-4">
                <Markdown text={content.text} />
              </div>
            ) : (
              <pre className="p-3 font-mono text-[length:var(--code-size)] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {language ? <HighlightedCode code={content.text} language={language} /> : <code>{content.text}</code>}
              </pre>
            )}
            {content.truncated && <p className="px-3 pb-3 text-xs text-muted-foreground">Only the first 512 KB are shown.</p>}
          </>
        )}
      </div>
    </section>
  )
}

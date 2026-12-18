import { useEffect, useId, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"

/** Wait this long after the last change before rendering (replies stream in chunks). */
const SETTLE_MS = 400
/** HTML previews grow with their content up to this height, then scroll inside. */
const MAX_HTML_HEIGHT = 800

/** `value`, but only once it has not changed for `ms`; the first value is used at once. */
function useSettled<T>(value: T, ms = SETTLE_MS) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

/** True while the app is in dark mode (the `dark` class on <html>). */
function useIsDark() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"))
  useEffect(() => {
    const root = document.documentElement
    const observer = new MutationObserver(() => setDark(root.classList.contains("dark")))
    observer.observe(root, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])
  return dark
}

/** A code block with its rendered preview, switchable to the source. */
function PreviewFrame({
  label,
  code,
  children,
}: {
  label: string
  code: string
  children: ReactNode
}) {
  const [showCode, setShowCode] = useState(false)
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border">
      <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Button variant="ghost" size="xs" onClick={() => setShowCode((v) => !v)}>
          {showCode ? "Show preview" : "Show code"}
        </Button>
      </div>
      {showCode ? (
        <pre className="overflow-x-auto bg-muted p-3 font-mono text-xs leading-relaxed">
          <code>{code}</code>
        </pre>
      ) : (
        children
      )}
    </div>
  )
}

let nextDiagram = 1

/**
 * Where Mermaid draws a diagram to measure it. Without one it adds the drawing at the end of the
 * page, which makes the page taller than the window for a moment (a scrollbar at the window's
 * edge). Fixed and left of the window: it never makes the page scroll.
 */
let measureBox: HTMLElement | null = null
function mermaidMeasureBox() {
  if (!measureBox?.isConnected) {
    measureBox = document.createElement("div")
    measureBox.setAttribute("aria-hidden", "true")
    measureBox.style.cssText = "position:fixed;left:-10000px;top:0;width:1000px;visibility:hidden;pointer-events:none"
    document.body.append(measureBox)
  }
  return measureBox
}

/**
 * A ```mermaid block as a diagram. Mermaid is loaded on first use. `securityLevel: "strict"`
 * encodes HTML in labels, disables click handlers and sanitizes the SVG. Until the source parses
 * (e.g. while it streams in), the source is shown instead.
 */
export function MermaidBlock({ code }: { code: string }) {
  const source = useSettled(code)
  const dark = useIsDark()
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { default: mermaid } = await import("mermaid")
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: dark ? "dark" : "default",
      })
      try {
        if (!(await mermaid.parse(source, { suppressErrors: true }))) throw new Error("invalid")
        const result = await mermaid.render(`mermaid-${id}-${nextDiagram++}`, source, mermaidMeasureBox())
        if (!cancelled) {
          setSvg(result.svg)
          setError(false)
        }
      } catch {
        if (!cancelled) setError(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [source, dark, id])

  return (
    <PreviewFrame label="Mermaid" code={code}>
      {svg && !error ? (
        <div
          role="img"
          aria-label="Mermaid diagram"
          className="flex justify-center overflow-x-auto p-3"
          // Sanitized by Mermaid (securityLevel "strict").
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : (
        <div className="flex flex-col gap-1 p-3">
          {error && source === code && (
            <p className="text-xs text-muted-foreground">The diagram could not be rendered.</p>
          )}
          <pre className="overflow-x-auto font-mono text-xs leading-relaxed">
            <code>{code}</code>
          </pre>
        </div>
      )}
    </PreviewFrame>
  )
}

/**
 * The document for an HTML preview. The CSP allows only inline scripts and styles and data:
 * images and fonts, so the page cannot load anything or send data anywhere. A small script
 * reports the content height to the app.
 */
function previewDocument(html: string, dark: boolean) {
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:">
<style>:root{color-scheme:${dark ? "dark" : "light"}}html,body{background:transparent}body{margin:0;padding:12px;font:14px/1.5 system-ui,sans-serif}</style>
<script>addEventListener("DOMContentLoaded",function(){var b=document.body;function post(){parent.postMessage({tangoHeight:Math.ceil(b.getBoundingClientRect().height)},"*")}new ResizeObserver(post).observe(b);post()})</script>
</head><body>${html}</body></html>`
}

/**
 * A ```html block, rendered in a sandboxed iframe: `allow-scripts` without `allow-same-origin`
 * gives it an opaque origin, so it cannot reach the app, its token, storage or the backend; no
 * forms, popups or top-level navigation. See previewDocument for the network rules.
 */
export function HtmlBlock({ code }: { code: string }) {
  const source = useSettled(code)
  const dark = useIsDark()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(48)

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return
      const value = Number((event.data as { tangoHeight?: unknown } | null)?.tangoHeight)
      if (Number.isFinite(value)) setHeight(Math.min(Math.max(value, 24), MAX_HTML_HEIGHT))
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [])

  return (
    <PreviewFrame label="HTML" code={code}>
      <iframe
        ref={frameRef}
        title="HTML preview"
        sandbox="allow-scripts"
        srcDoc={previewDocument(source, dark)}
        style={{ height }}
        className="block w-full border-0 bg-transparent"
      />
    </PreviewFrame>
  )
}

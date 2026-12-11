import { useCallback, useEffect, useRef, useState } from "react"
import { FitAddon } from "@xterm/addon-fit"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import { RotateCcwIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { wsUrl } from "@/lib/api"
import { useIsDark } from "@/lib/use-is-dark"

/** The colours of the terminal: always dark, near-black in dark mode. */
const DARK = {
  background: "#0a0a0a",
  foreground: "#e5e5e5",
  cursor: "#e5e5e5",
  cursorAccent: "#0a0a0a",
  selectionBackground: "#3a3d41",
  // Colours that stay readable on a near-black background (xterm's own blue is too dark).
  black: "#3b3b3b",
  red: "#f4716b",
  green: "#6cc37a",
  yellow: "#e5c07b",
  blue: "#6ea8fe",
  magenta: "#d58bf0",
  cyan: "#56c8d8",
  white: "#d4d4d4",
  brightBlack: "#7a7a7a",
  brightRed: "#ff8f89",
  brightGreen: "#8ddb99",
  brightYellow: "#f2d79b",
  brightBlue: "#92bfff",
  brightMagenta: "#e6a8ff",
  brightCyan: "#7fdbe8",
  brightWhite: "#ffffff",
}

/** How long to wait for the shell to start before saying that something is wrong. */
const START_TIMEOUT_MS = 5000

/** In light mode the terminal is a dark grey, which sits better on the light page than near-black. */
const GREY = {
  ...DARK,
  background: "#2b2d31",
  cursorAccent: "#2b2d31",
  selectionBackground: "#44474d",
}

type State = "connecting" | "running" | "ended" | "offline"

interface TerminalPanelProps {
  /** The folder a new shell starts in (the conversation's working directory). */
  cwd: string
  /** The panel is on screen (it stays mounted, with its shell, while another panel is shown). */
  visible: boolean
  onClose: () => void
}

/** A shell in the working folder, drawn with xterm.js and run by the server in a pseudo-terminal. */
export function TerminalPanel({ cwd, visible, onClose }: TerminalPanelProps) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)
  const socket = useRef<WebSocket | null>(null)
  const cwdRef = useRef(cwd)
  useEffect(() => {
    cwdRef.current = cwd
  }, [cwd])
  const dark = useIsDark()
  const theme = dark ? DARK : GREY
  const [state, setState] = useState<State>("connecting")
  const [shell, setShell] = useState("")

  /** Opens a connection and starts a shell in it (also again after the shell ended). */
  const connect = useCallback(() => {
    const terminal = term.current
    if (!terminal) return
    socket.current?.close()
    const ws = new WebSocket(wsUrl("/term"))
    socket.current = ws
    setState("connecting")
    // A connection that is accepted but never starts a shell (for example a dev proxy that does
    // not forward /term) must not leave a dead cursor: say so after a few seconds.
    const timer = setTimeout(() => {
      if (socket.current !== ws || ws.readyState === WebSocket.CLOSED) return
      terminal.write(
        "\r\n\x1b[31mThe terminal did not start. Is the server running and up to date?\x1b[0m\r\n"
      )
      setState((s) => (s === "connecting" ? "offline" : s))
    }, START_TIMEOUT_MS)
    ws.onopen = () => {
      fit.current?.fit()
      ws.send(
        JSON.stringify({
          type: "start",
          cols: terminal.cols,
          rows: terminal.rows,
          cwd: cwdRef.current,
        })
      )
    }
    ws.onmessage = (event) => {
      const message = JSON.parse(String(event.data))
      switch (message.type) {
        case "started":
          clearTimeout(timer)
          setShell(message.shell)
          setState("running")
          terminal.focus()
          break
        case "output":
          terminal.write(message.data)
          break
        case "exit":
          terminal.write(
            `\r\n\x1b[2m[Process exited with code ${message.code}]\x1b[0m\r\n`
          )
          setState("ended")
          break
        case "error":
          clearTimeout(timer)
          terminal.write(`\r\n\x1b[31m${message.message}\x1b[0m\r\n`)
          setState("ended")
          break
      }
    }
    ws.onclose = () => {
      clearTimeout(timer)
      if (socket.current === ws)
        setState((s) => (s === "ended" ? s : "offline"))
    }
  }, [])

  // The terminal and its connection live as long as the panel is mounted.
  useEffect(() => {
    const element = host.current
    if (!element) return
    const terminal = new Terminal({
      cursorBlink: true,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      fontSize: 13,
      scrollback: 5000,
      allowProposedApi: false,
      theme: document.documentElement.classList.contains("dark") ? DARK : GREY,
    })
    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(element)
    term.current = terminal
    fit.current = fitAddon
    const input = terminal.onData((data) => {
      const ws = socket.current
      if (ws?.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ type: "input", data }))
    })
    const resize = terminal.onResize(({ cols, rows }) => {
      const ws = socket.current
      if (ws?.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify({ type: "resize", cols, rows }))
    })
    // Fit when the panel is shown or resized; hidden, it has no size to fit to.
    const observer = new ResizeObserver(() => {
      if (element.offsetWidth > 0 && element.offsetHeight > 0) fitAddon.fit()
    })
    observer.observe(element)
    connect()
    return () => {
      observer.disconnect()
      input.dispose()
      resize.dispose()
      const ws = socket.current
      socket.current = null
      ws?.close()
      terminal.dispose()
      term.current = null
      fit.current = null
    }
  }, [connect])

  useEffect(() => {
    if (term.current) term.current.options.theme = dark ? DARK : GREY
  }, [dark])

  useEffect(() => {
    if (visible) term.current?.focus()
  }, [visible])

  return (
    <section
      aria-label="Terminal"
      className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-background"
    >
      <header className="flex items-center justify-between gap-2 border-b py-1 pr-1 pl-3">
        <h2 className="font-medium">
          Terminal{" "}
          {shell && (
            <span className="font-normal text-muted-foreground">{shell}</span>
          )}
        </h2>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New terminal"
            title="Start a new shell in the working folder"
            onClick={connect}
          >
            <RotateCcwIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close terminal panel"
            title="Hide the panel (the shell keeps running)"
            onClick={onClose}
          >
            <XIcon />
          </Button>
        </div>
      </header>
      <div
        className="relative min-h-0 flex-1"
        style={{ background: theme.background }}
      >
        <div className="absolute inset-0 p-2">
          <div ref={host} className="h-full w-full" />
        </div>
        {(state === "ended" || state === "offline") && (
          <div className="absolute inset-x-2 bottom-2 flex items-center gap-2 rounded-md border border-white/15 bg-neutral-900/95 px-2 py-1 text-xs text-neutral-200">
            <span className="text-neutral-400">
              {state === "ended" ? "The shell ended." : "Disconnected."}
            </span>
            <Button
              size="xs"
              variant="outline"
              onClick={connect}
              className="border-white/20 bg-transparent text-neutral-100 hover:bg-white/10 hover:text-neutral-100"
            >
              Start a new shell
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}

import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"

type Status = "connecting" | "connected" | "offline"

/** Opens a WebSocket to the local backend (same origin, proxied by Vite in dev). */
function useServerStatus(): Status {
  const [status, setStatus] = useState<Status>("connecting")

  useEffect(() => {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:"
    const socket = new WebSocket(`${protocol}//${location.host}/ws`)
    socket.onopen = () => setStatus("connected")
    socket.onclose = () => setStatus("offline")
    return () => socket.close()
  }, [])

  return status
}

export function App() {
  const status = useServerStatus()

  return (
    <div className="flex min-h-svh p-6">
      <div className="flex max-w-md min-w-0 flex-col gap-4 text-sm leading-loose">
        <div>
          <h1 className="font-medium">my-code</h1>
          <p>UI for coding agents.</p>
          <p>
            Backend: <span className="font-mono">{status}</span>
          </p>
          <Button className="mt-2">Button</Button>
        </div>
        <div className="font-mono text-xs text-muted-foreground">
          (Press <kbd>d</kbd> to toggle dark mode)
        </div>
      </div>
    </div>
  )
}

export default App

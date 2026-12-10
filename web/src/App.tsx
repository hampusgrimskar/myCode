import { DirectoryPicker } from "@/components/directory-picker"
import { PromptInput } from "@/components/prompt-input"
import { useAgent, type ChatEntry } from "@/lib/agent"
import { cn } from "@/lib/utils"

function Entry({ entry }: { entry: ChatEntry }) {
  switch (entry.role) {
    case "user":
      return (
        <div className="self-end max-w-[80%] rounded-lg bg-muted px-3 py-2">
          <div className="text-xs text-muted-foreground">To {entry.connectorName}</div>
          <div className="whitespace-pre-wrap">{entry.text}</div>
        </div>
      )
    case "agent":
      return <div className="whitespace-pre-wrap">{entry.text}</div>
    case "notice":
    case "error":
      return (
        <div
          role={entry.role === "error" ? "alert" : "status"}
          className={cn(
            "text-xs",
            entry.role === "error" ? "text-destructive" : "text-muted-foreground"
          )}
        >
          {entry.text}
        </div>
      )
  }
}

export function App() {
  const { status, connectors, cwd, setCwd, entries, running, send } = useAgent()

  return (
    <div className="mx-auto flex h-svh max-w-3xl flex-col gap-4 p-6 text-sm">
      <header className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="shrink-0 font-medium">my-code</h1>
          <DirectoryPicker
            cwd={cwd}
            disabled={status !== "connected" || running}
            onChange={setCwd}
          />
        </div>
        <p className="shrink-0 text-xs text-muted-foreground">
          Backend: <span className="font-mono">{status}</span>
        </p>
      </header>

      {status === "no token" && (
        <p className="text-muted-foreground">
          Open the link with <span className="font-mono">#token=</span> that the server prints
          on startup.
        </p>
      )}

      <main aria-label="Conversation" className="flex flex-1 flex-col gap-3 overflow-y-auto">
        {entries.map((entry, index) => (
          <Entry key={index} entry={entry} />
        ))}
        {running && entries.at(-1)?.role !== "agent" && (
          <div role="status" className="text-muted-foreground">
            Thinking…
          </div>
        )}
      </main>

      <PromptInput
        connectors={connectors}
        disabled={status !== "connected" || running}
        onSubmit={send}
      />
    </div>
  )
}

export default App

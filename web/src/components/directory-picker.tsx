import { useEffect, useRef, useState, type FormEvent } from "react"
import { ChevronDownIcon, CornerLeftUpIcon, FolderIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { apiFetch } from "@/lib/api"
import { cn } from "@/lib/utils"

// Mirrors DirectoryListing in server/src/dirs.ts.
interface Listing {
  path: string
  parent: string | null
  dirs: string[]
}

async function fetchListing(path: string): Promise<Listing> {
  const res = await apiFetch(`/api/dirs?path=${encodeURIComponent(path)}`)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`)
  return body as Listing
}

function join(dir: string, name: string) {
  return dir.endsWith("/") ? dir + name : `${dir}/${name}`
}

declare global {
  interface Window {
    /** Set by the Electron preload script; absent in a browser. */
    tangoDesktop?: {
      pickDirectory: (defaultPath: string | null) => Promise<string | null>
      openPath?: (file: string) => Promise<string>
      showItemInFolder?: (file: string) => Promise<void>
    }
  }
}

interface DirectoryPickerProps {
  cwd: string | null
  disabled: boolean
  onChange: (path: string) => void
  /** "outline" where it stands on its own (the new-conversation screen); ghost in the header. */
  /** "status": a small text button for the status bar that shows the folder's name only. */
  variant?: "ghost" | "outline" | "status"
  className?: string
}

/** Shows the agent's working directory; clicking it opens a dialog to pick another folder. */
export function DirectoryPicker({
  cwd,
  disabled,
  onChange,
  variant = "ghost",
  className,
}: DirectoryPickerProps) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState("")
  /** Listing for `requested`; "Use this folder" is enabled only while it matches the input. */
  const [listing, setListing] = useState<(Listing & { requested: string }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latestRequest = useRef(0)

  /** Loads the folder list. Responses for older requests are ignored (fast typing). */
  const load = async (path: string, { replaceInput }: { replaceInput: boolean }) => {
    const request = ++latestRequest.current
    try {
      const next = await fetchListing(path)
      if (request !== latestRequest.current) return
      setListing({ ...next, requested: replaceInput ? next.path : path })
      if (replaceInput) setInput(next.path)
      setError(null)
    } catch (e) {
      if (request !== latestRequest.current) return
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  // Typing updates the list after a short pause; there is no separate "Go" step.
  useEffect(() => {
    if (!open || !input.trim() || input === listing?.requested) return
    const timer = setTimeout(() => void load(input, { replaceInput: false }), 250)
    return () => clearTimeout(timer)
  }, [open, input, listing?.requested])

  const openDialog = () => {
    if (!cwd) return
    // The desktop app uses the system's folder dialog instead of the dialog below.
    if (window.tangoDesktop) {
      void window.tangoDesktop.pickDirectory(cwd).then((path) => {
        if (path && path !== cwd) onChange(path)
      })
      return
    }
    setOpen(true)
    setListing(null)
    setError(null)
    setInput(cwd)
    void load(cwd, { replaceInput: true })
  }

  const isCurrent = listing !== null && listing.requested === input && !error

  const choose = (event?: FormEvent) => {
    event?.preventDefault()
    if (!isCurrent) return
    if (listing.path !== cwd) onChange(listing.path)
    setOpen(false)
  }

  return (
    <>
      {variant === "status" ? (
        <button
          type="button"
          className={cn(
            "inline-flex h-6 max-w-full min-w-0 items-center gap-1 rounded-md px-1 font-mono text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
            className
          )}
          disabled={disabled || !cwd}
          onClick={openDialog}
          title={cwd ?? undefined}
          aria-label={`Working directory: ${cwd ?? "unknown"}. Change`}
        >
          <FolderIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() || cwd : "…"}</span>
        </button>
      ) : (
        <Button
          variant={variant}
          size="sm"
          className={cn("max-w-full min-w-0 justify-start font-mono font-normal", className)}
          disabled={disabled || !cwd}
          onClick={openDialog}
          title={cwd ?? undefined}
          aria-label={`Working directory: ${cwd ?? "unknown"}. Change`}
        >
          <FolderIcon />
          <span className="min-w-0 flex-1 truncate text-left">{cwd ?? "…"}</span>
          <ChevronDownIcon className="text-muted-foreground" />
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Working directory</DialogTitle>
            <DialogDescription>
              The folder the agent works in. Changing it starts a new conversation.
            </DialogDescription>
          </DialogHeader>

          {/* Enter in the field = "Use this folder". */}
          <form onSubmit={choose}>
            <Input
              aria-label="Folder path"
              className="font-mono"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              spellCheck={false}
            />
          </form>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <ul aria-label="Folders" className="max-h-64 overflow-y-auto rounded-lg border p-1">
            {listing?.parent && (
              <li>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => void load(listing.parent!, { replaceInput: true })}
                >
                  <CornerLeftUpIcon />
                  ..
                </Button>
              </li>
            )}
            {listing?.dirs.map((name) => (
              <li key={name}>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => void load(join(listing.path, name), { replaceInput: true })}
                >
                  <FolderIcon />
                  <span className="truncate">{name}</span>
                </Button>
              </li>
            ))}
            {listing && listing.dirs.length === 0 && (
              <li className="px-2 py-1.5 text-xs text-muted-foreground">No subfolders</li>
            )}
          </ul>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => choose()} disabled={!isCurrent}>
              Use this folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

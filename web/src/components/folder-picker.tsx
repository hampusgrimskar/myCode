import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { CornerLeftUpIcon, FolderIcon } from "lucide-react"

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

interface Request {
  start: string
  onChoose: (path: string) => void
}

interface FolderPickerText {
  title: string
  description: string
  /** The button that picks the folder shown. */
  action: string
}

/**
 * Picks a folder: the system's folder dialog in the desktop app, else a dialog that lists the
 * server's folders. `pick(start, onChoose)` opens it; `dialog` must be rendered.
 */
export function useFolderPicker(text: FolderPickerText): {
  pick: (start: string, onChoose: (path: string) => void) => void
  dialog: ReactNode
} {
  const [request, setRequest] = useState<Request | null>(null)
  const pick = (start: string, onChoose: (path: string) => void) => {
    if (window.tangoDesktop) {
      void window.tangoDesktop.pickDirectory(start).then((path) => {
        if (path) onChoose(path)
      })
      return
    }
    setRequest({ start, onChoose })
  }
  const dialog = (
    <Dialog open={request !== null} onOpenChange={(open) => !open && setRequest(null)}>
      {/* A new body for each request: it starts over in the folder asked for. */}
      {request && (
        <FolderDialogBody
          key={request.start}
          {...text}
          start={request.start}
          onCancel={() => setRequest(null)}
          onChoose={(path) => {
            setRequest(null)
            request.onChoose(path)
          }}
        />
      )}
    </Dialog>
  )
  return { pick, dialog }
}

function FolderDialogBody({
  title,
  description,
  action,
  start,
  onCancel,
  onChoose,
}: FolderPickerText & { start: string; onCancel: () => void; onChoose: (path: string) => void }) {
  const [input, setInput] = useState(start)
  /** Listing for `requested`; the action is enabled only while it matches the input. */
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

  // Typing updates the list after a short pause; there is no separate "Go" step. The first list,
  // of the folder it opens in, loads at once.
  useEffect(() => {
    if (!input.trim() || input === listing?.requested) return
    const timer = setTimeout(() => void load(input, { replaceInput: false }), listing ? 250 : 0)
    return () => clearTimeout(timer)
  }, [input, listing])

  const isCurrent = listing !== null && listing.requested === input && !error

  const choose = (event?: FormEvent) => {
    event?.preventDefault()
    if (isCurrent) onChoose(listing.path)
  }

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>

      {/* Enter in the field = the action. */}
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
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={() => choose()} disabled={!isCurrent}>
          {action}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

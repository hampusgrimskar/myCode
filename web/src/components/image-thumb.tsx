import { createContext, use, useEffect, useState } from "react"

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { apiFetch } from "@/lib/api"
import { imagePaths } from "@/lib/image-paths"

/** The conversation's folder: relative image paths in replies are resolved against it. */
export const FolderContext = createContext<string | null>(null)

/** An image; a click shows it full size. */
export function ImageThumb({
  src,
  alt,
  title,
}: {
  src: string
  alt: string
  title?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        title={title ?? "Show full size"}
        onClick={() => setOpen(true)}
        className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <img
          src={src}
          alt={alt}
          className="max-h-48 max-w-full cursor-zoom-in rounded-md border"
        />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-auto max-w-[calc(100vw-2rem)] p-2 sm:max-w-[calc(100vw-4rem)]">
          <DialogTitle className="sr-only">{alt}</DialogTitle>
          <img
            src={src}
            alt={alt}
            className="max-h-[85vh] max-w-full rounded-md object-contain"
          />
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * An image file on this computer that a reply names (absolute, "~/..." or relative to the
 * conversation's folder), loaded through the server. Nothing is shown while it loads or if the
 * file does not exist: replies also name images that are not there (yet).
 */
export function LocalImage({ path, alt }: { path: string; alt?: string }) {
  const base = use(FolderContext)
  const [src, setSrc] = useState<string | null>(null)

  useEffect(() => {
    let url: string | null = null
    let cancelled = false
    const query = new URLSearchParams({ path })
    if (base) query.set("base", base)
    apiFetch(`/api/image?${query}`)
      // 204: no such image (see server/src/images.ts).
      .then((response) => (response.status === 200 ? response.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return
        url = URL.createObjectURL(blob)
        setSrc(url)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
      setSrc(null)
    }
  }, [path, base])

  if (!src) return null
  const name = path.split("/").pop() ?? path
  return <ImageThumb src={src} alt={alt || name} title={path} />
}

/** The images a reply names, as thumbnails below it (like the images attached to a prompt). */
export function ReplyImages({ text }: { text: string }) {
  const paths = imagePaths(text)
  if (paths.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2 empty:hidden">
      {paths.map((path) => (
        <LocalImage key={path} path={path} />
      ))}
    </div>
  )
}

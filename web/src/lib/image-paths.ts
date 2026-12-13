// Image files named in agent replies (shown by components/image-thumb.tsx).

const IMAGE_EXTENSIONS = "png|jpe?g|gif|webp|avif|bmp|svg"

/**
 * A path to an image file in plain text: absolute, "~/...", "./..." or relative ("shots/a.png").
 * Not part of a URL (no ":" or "/" right before it) and not followed by more path characters.
 */
const IMAGE_PATH = new RegExp(
  String.raw`(?<![\w:/.~@-])((?:~/|/|\.{1,2}/)?(?:[\w.@-]+/)*[\w.@-]+\.(?:${IMAGE_EXTENSIONS}))(?![\w/-])`,
  "gi"
)

/** Markdown images: their sources are shown where they stand, not again below the reply. */
const MARKDOWN_IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)/g

/** Whether a Markdown image source is a file path rather than a URL (http:, data:, ...). */
export function isLocalPath(src: string) {
  return !/^[a-z][a-z0-9+.-]*:/i.test(src)
}

/** The image files a reply names in its text (not in code blocks), in order, without repeats. */
export function imagePaths(markdown: string, limit = 8): string[] {
  const text = markdown.replace(
    /^(```|~~~)[^\n]*\n[\s\S]*?(^\1|$(?![\s\S]))/gm,
    ""
  )
  const inline = new Set(
    [...text.matchAll(MARKDOWN_IMAGE)].map((match) => match[1])
  )
  const found: string[] = []
  for (const match of text.matchAll(IMAGE_PATH)) {
    const path = match[1]
    if (inline.has(path) || found.includes(path)) continue
    found.push(path)
    if (found.length === limit) break
  }
  return found
}

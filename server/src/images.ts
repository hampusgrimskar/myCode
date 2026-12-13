import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import type { ServerResponse } from "node:http"
import os from "node:os"
import path from "node:path"

/** The image files an agent reply can show (by extension). */
export const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
}

/** Larger files are not sent (bytes). */
export const MAX_IMAGE_SIZE = 25 * 1024 * 1024

/**
 * The absolute path of an image an agent named: absolute, "~/..." or relative to the
 * conversation's folder `base`. null if it is not an image path (by extension) or cannot be
 * resolved.
 */
export function resolveImagePath(input: string, base: string | null): string | null {
  const trimmed = input.trim()
  if (!trimmed || trimmed.includes("\0")) return null
  if (!IMAGE_TYPES[path.extname(trimmed).toLowerCase()]) return null
  const expanded = trimmed.startsWith("~/") ? path.join(os.homedir(), trimmed.slice(2)) : trimmed
  if (path.isAbsolute(expanded)) return path.resolve(expanded)
  if (!base || !path.isAbsolute(base)) return null
  return path.resolve(base, expanded)
}

/**
 * Sends an image file, or 204 (no content) if there is none to show: missing, not a file, not an
 * image or too large. Replies often name images that do not exist; a 404 would put an error in
 * the browser console for each, which agents reading the console take for a bug.
 */
export async function sendImage(res: ServerResponse, input: string, base: string | null) {
  const file = resolveImagePath(input, base)
  const info = file ? await stat(file).catch(() => undefined) : undefined
  if (!file || !info?.isFile() || info.size > MAX_IMAGE_SIZE) {
    res.writeHead(204, { "Cache-Control": "no-store" })
    res.end()
    return
  }
  res.writeHead(200, {
    "Content-Type": IMAGE_TYPES[path.extname(file).toLowerCase()],
    "Content-Length": info.size,
    // Agents overwrite screenshots under the same name; always send the current file.
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    // An SVG opened on its own must not run scripts.
    "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
  })
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res)
}

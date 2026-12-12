import { useEffect, useState } from "react"

import type { Image } from "@/lib/agent"
import { apiFetch } from "@/lib/api"

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"]
export const MAX_IMAGES = 8
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export function readImage(file: File): Promise<Image> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ mimeType: file.type, data: String(reader.result).split(",")[1] })
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** The files of the folder, for "@" completion; looked up each time `wanted` turns true. */
export function useFiles(cwd: string | null, wanted: boolean) {
  const [files, setFiles] = useState<string[]>([])
  useEffect(() => {
    if (!wanted || !cwd) return
    let stale = false
    void apiFetch(`/api/files?path=${encodeURIComponent(cwd)}`)
      .then((response) => (response.ok ? response.json() : { files: [] }))
      .then((body: { files: string[] }) => {
        if (!stale) setFiles(body.files)
      })
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [cwd, wanted])
  return files
}

/** The paths that match what was typed: by file name first, shorter ones first. */
export function matchFiles(files: string[], typed: string, limit = 50) {
  const query = typed.toLowerCase()
  const rank = (file: string) => {
    const lower = file.toLowerCase()
    const name = lower.slice(lower.lastIndexOf("/") + 1)
    if (name.startsWith(query)) return 0
    if (name.includes(query)) return 1
    return lower.includes(query) ? 2 : 3
  }
  return files
    .map((file) => ({ file, rank: rank(file) }))
    .filter((f) => f.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.file.length - b.file.length || a.file.localeCompare(b.file))
    .slice(0, limit)
    .map((f) => f.file)
}

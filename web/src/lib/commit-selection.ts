import type { BlockPicker } from "@/components/diff-view"
import type { ChangedFile, CommitPart } from "@/lib/agent"

/** Changes when the file does: its state in the list, and when it was last written. */
export const signatureOf = (f: ChangedFile) => `${f.status}:${f.added}:${f.removed}:${f.mtime}`

/** The blocks of changes of a file that are ticked, when not all of them are. */
export interface BlockPick {
  /** The file's signature when they were ticked. */
  signature: string
  /** How many blocks the file had then. */
  total: number
  ticked: number[]
}

/**
 * What goes into the next commit: every changed file, except the unticked ones; of some files
 * only some blocks of changes (picks), as of the file's state then. Kept by App, so the Git view
 * and a diff tab of a changed file tick the same things.
 */
export interface CommitSelection {
  unticked: Set<string>
  picks: Record<string, BlockPick>
}

export const emptySelection = (): CommitSelection => ({ unticked: new Set(), picks: {} })

/** The pick of a file, if its blocks were ticked one by one and it has not changed since. */
export function pickOf(selection: CommitSelection, file: ChangedFile) {
  const pick = selection.picks[file.path]
  return pick && pick.signature === signatureOf(file) ? pick : null
}

/** The ticked files, the parts of partly ticked ones, and whether everything is ticked. */
export function selected(selection: CommitSelection, files: ChangedFile[]) {
  const ticked = files.filter((f) => !selection.unticked.has(f.path)).map((f) => f.path)
  const parts: CommitPart[] = files.flatMap((f) => {
    const pick = selection.unticked.has(f.path) ? null : pickOf(selection, f)
    return pick ? [{ path: f.path, blocks: pick.ticked, total: pick.total }] : []
  })
  return { ticked, parts, all: ticked.length === files.length && parts.length === 0 }
}

const withoutPick = (picks: Record<string, BlockPick>, path: string) => {
  if (!(path in picks)) return picks
  const next = { ...picks }
  delete next[path]
  return next
}

/** A file's box: ticks or unticks it whole (partly ticked: ticks all of it). */
export function toggleFile(selection: CommitSelection, file: ChangedFile): CommitSelection {
  if (!selection.unticked.has(file.path) && pickOf(selection, file)) {
    return { ...selection, picks: withoutPick(selection.picks, file.path) }
  }
  const unticked = new Set(selection.unticked)
  if (unticked.has(file.path)) unticked.delete(file.path)
  else unticked.add(file.path)
  return { unticked, picks: withoutPick(selection.picks, file.path) }
}

/** The box above the list: everything, or nothing if everything was ticked. */
export function toggleAll(selection: CommitSelection, files: ChangedFile[]): CommitSelection {
  const { all } = selected(selection, files)
  return { unticked: all ? new Set(files.map((f) => f.path)) : new Set(), picks: {} }
}

/**
 * Ticking blocks of changes one by one in a diff of a modified file with more than one block
 * (`total`); undefined for any other file.
 */
export function blockPicker(
  selection: CommitSelection,
  onChange: (next: CommitSelection) => void,
  file: ChangedFile,
  total: number,
  disabled: boolean
): BlockPicker | undefined {
  if (file.status !== "M" || total <= 1) return undefined
  return {
    disabled,
    isTicked: (block) => {
      if (selection.unticked.has(file.path)) return false
      const pick = pickOf(selection, file)
      return pick ? pick.ticked.includes(block) : true
    },
    onToggle: (block) => {
      const current = new Set(
        selection.unticked.has(file.path)
          ? []
          : (pickOf(selection, file)?.ticked ?? Array.from({ length: total }, (_, i) => i))
      )
      if (current.has(block)) current.delete(block)
      else current.add(block)
      const unticked = new Set(selection.unticked)
      if (current.size === 0) unticked.add(file.path)
      else unticked.delete(file.path)
      let picks = withoutPick(selection.picks, file.path)
      if (current.size > 0 && current.size < total) {
        picks = { ...picks, [file.path]: { signature: signatureOf(file), total, ticked: [...current].sort((a, b) => a - b) } }
      }
      onChange({ unticked, picks })
    },
  }
}

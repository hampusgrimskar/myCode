/**
 * The opening of an agent's reply as plain text, for the session list: its first sentence (two
 * if the first is very short), skipping code and lead-ins such as "What changed:". The same rule
 * as the Outline tab of the UI (`firstSentence` in web/src/components/conversation-nav.tsx).
 */

const PREVIEW_MAX = 160

/** Shorter than this, the next sentence is added ("No." says little on its own). */
const PREVIEW_MIN = 25
const ABBREVIATION = /\b(e\.g|i\.e|etc|vs|cf)\.$/i

/** The preview of a Markdown reply, or null when it has no prose. */
export function previewFromReply(markdown: string): string | null {
  const paragraph = markdown
    .replace(/```[\s\S]*?(```|$)/g, "\n\n")
    .replace(/^\s*#{1,6}\s.*$/gm, "") // headings
    .split(/\n\s*\n/)
    // List / quote markers, then inline Markdown.
    .map((block) =>
      block
        .replace(/^\s*(#{1,6}\s|[-*+]\s|\d+\.\s|>\s?)/gm, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/(\*\*|__|\*|_|`)(.+?)\1/g, "$2")
        .replace(/\s+/g, " ")
        .trim()
    )
    .find((block) => block.length > 0 && !block.endsWith(":"))
  if (!paragraph) return null
  // Sentence ends: . ! ? followed by a space and a capital, digit, quote or bracket.
  let cut = paragraph.length
  for (const match of paragraph.matchAll(/[.!?](?=\s+["'([A-Z0-9])/g)) {
    const end = match.index + 1
    if (ABBREVIATION.test(paragraph.slice(0, end))) continue
    if (end >= PREVIEW_MIN) {
      cut = end
      break
    }
  }
  const sentence = paragraph.slice(0, cut)
  return sentence.length > PREVIEW_MAX
    ? `${sentence.slice(0, PREVIEW_MAX - 1).trimEnd()}…`
    : sentence
}

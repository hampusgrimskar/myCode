import { createContext } from "react"

/**
 * The rules for answering an agent's permission requests without asking (the server answers with
 * the agent's "allow once", see server/src/auto-approve.ts). They are kept here, in the browser,
 * and sent to the server on every connection and change.
 */

/** The groups of tool kinds the user can approve. */
export const AUTO_KINDS = [
  { id: "read", name: "Read and search", description: "Reading files and searching the code." },
  { id: "edit", name: "Edit files", description: "Changing, deleting and moving files." },
  { id: "execute", name: "Run commands", description: "Shell commands." },
  { id: "fetch", name: "Fetch from the web", description: "Reading web pages." },
  {
    id: "other",
    name: "Other tools",
    description:
      "Tools of no other kind. MyCode cannot tell which MCP server a Kiro tool belongs to, so Kiro's MCP tools may be in this group.",
  },
] as const

export type AutoKindId = (typeof AUTO_KINDS)[number]["id"]

export interface AutoApproveRules {
  kinds: AutoKindId[]
  /** MCP servers approved for each agent (by connector id): one agent's servers are not another's. */
  mcp: Record<string, string[]>
}

export const NO_RULES: AutoApproveRules = { kinds: [], mcp: {} }

/** Shown as the answer of a request MyCode approved by its rules (the server sends `auto`). */
export const AUTO_ANSWER = "automatic"

const KEY = "my-code.auto-approve"
const KIND_IDS: readonly string[] = AUTO_KINDS.map((k) => k.id)

export function loadAutoApprove(): AutoApproveRules {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<AutoApproveRules> | null
    const kinds = (Array.isArray(stored?.kinds) ? stored.kinds : []).filter(
      (k): k is AutoKindId => typeof k === "string" && KIND_IDS.includes(k)
    )
    const mcp: Record<string, string[]> = {}
    for (const [id, servers] of Object.entries(stored?.mcp ?? {})) {
      const names = Array.isArray(servers) ? servers.filter((s) => typeof s === "string" && s) : []
      if (names.length > 0) mcp[id] = names
    }
    return { kinds, mcp }
  } catch {
    return NO_RULES
  }
}

export function saveAutoApprove(rules: AutoApproveRules) {
  localStorage.setItem(KEY, JSON.stringify(rules))
}

/** What a request card needs to offer "auto-approve this MCP server" for the agent it belongs to. */
export interface AutoApproveContextValue {
  connectorId: string | null
  isApproved: (server: string) => boolean
  approve: (server: string) => void
}

export const AutoApproveContext = createContext<AutoApproveContextValue>({
  connectorId: null,
  isApproved: () => false,
  approve: () => {},
})

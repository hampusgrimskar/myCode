/**
 * The user's rules for answering an agent's permission requests without asking (the UI keeps
 * them and sends them with `set_auto_approve`). They only apply to what the agent asks about:
 * what it allows by itself never reaches MyCode, and nothing here can make it ask more.
 */

/** The tool kinds the rules name, and the ACP kinds each covers. `switch_mode` is never covered. */
export const AUTO_KINDS = {
  read: ["read", "search"],
  edit: ["edit", "delete", "move"],
  execute: ["execute"],
  fetch: ["fetch"],
  other: ["other", "think"],
} as const

export type AutoKind = keyof typeof AUTO_KINDS

export interface AutoApprove {
  /** Requests of these kinds are approved (MCP tools excepted, see `mcp`). */
  kinds: AutoKind[]
  /** MCP servers whose tools are approved, by connector id: a server of one agent is not another's. */
  mcp: Record<string, string[]>
}

export const NO_AUTO_APPROVE: AutoApprove = { kinds: [], mcp: {} }

/** Reads the rules from a message of the UI; null when it is not in the expected shape. */
export function parseAutoApprove(value: unknown): AutoApprove | null {
  const v = value as { kinds?: unknown; mcp?: unknown } | null
  if (!v || !Array.isArray(v.kinds) || !v.mcp || typeof v.mcp !== "object" || Array.isArray(v.mcp)) return null
  const kinds = v.kinds.filter((k): k is AutoKind => typeof k === "string" && Object.hasOwn(AUTO_KINDS, k))
  const mcp: Record<string, string[]> = {}
  for (const [connectorId, servers] of Object.entries(v.mcp)) {
    if (!Array.isArray(servers)) return null
    mcp[connectorId] = servers.filter((s): s is string => typeof s === "string" && s !== "")
  }
  return { kinds: [...new Set(kinds)], mcp }
}

/**
 * The option to answer with when the rules approve the request, else null (ask the user). Always
 * the agent's "allow once": nothing is written into the agent's own settings, and a request that
 * offers no such option is left to the user. An MCP tool follows its server's rule only, never the
 * kind rules, so approving "other" does not approve every MCP server.
 */
export function autoApproveOption(
  rules: AutoApprove,
  connectorId: string,
  request: {
    kind: string | null
    mcpServer: string | null
    options: Array<{ id: string; kind: string }>
  }
): string | null {
  const once = request.options.find((o) => o.kind === "allow_once")
  if (!once) return null
  if (request.mcpServer !== null) {
    return Object.hasOwn(rules.mcp, connectorId) && rules.mcp[connectorId].includes(request.mcpServer)
      ? once.id
      : null
  }
  const kind = request.kind
  if (kind === null) return null
  return rules.kinds.some((group) => (AUTO_KINDS[group] as readonly string[]).includes(kind)) ? once.id : null
}

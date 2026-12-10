/**
 * A connector is an ACP agent we can start as a child process. Connectors differ only in the
 * command that is run; everything else is the same ACP client (see acp-session.ts).
 */
export interface Connector {
  /** Stable id used by the UI, e.g. "kiro". */
  id: string
  /** Name shown in the UI. */
  name: string
  command: string
  args: string[]
}

export const DEFAULT_CONNECTORS: Connector[] = [
  { id: "kiro", name: "Kiro CLI", command: "kiro-cli", args: ["acp"] },
]

/** What the UI is allowed to see about a connector (not the command line). */
export function publicConnector({ id, name }: Connector) {
  return { id, name }
}

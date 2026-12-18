import { createRequire } from "node:module"
import path from "node:path"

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
  /** Extra environment variables for the process (added to the server's own). */
  env?: Record<string, string>
  /**
   * The id of the config option that picks one of its agent configs, if it has them (Kiro: its
   * "mode"; Claude Code: "agent", with custom agents only; its "mode" is the permission mode).
   */
  agentOption?: string
  /**
   * It tells its model the workspace folders only when a session is created: a session opened
   * again with other folders (session/load) has them in its tools, but its model does not know
   * them. Tango then tells it with the next prompt (foldersNote in agent-socket.ts). Kiro does
   * this; Claude Code tells its model again on every start.
   */
  foldersOnlyAtStart?: boolean
}

// Claude Code has no ACP mode of its own: the official adapter (a dependency of this package)
// runs it through the Claude Agent SDK, with the Claude CLI that the SDK installs. It is run
// with the Node that runs this server; in Electron that binary is Electron itself, which
// ELECTRON_RUN_AS_NODE turns into plain Node (ignored by Node).
const claudeAgentAcp = path.join(
  path.dirname(
    createRequire(import.meta.url).resolve("@agentclientprotocol/claude-agent-acp/package.json")
  ),
  "dist/index.js"
)

export const DEFAULT_CONNECTORS: Connector[] = [
  // The V3 engine explicitly: plain `acp` may start the V2 engine, which cannot fork a session
  // (no `sessionCapabilities.fork`) and never answers `session/fork`.
  { id: "kiro", name: "Kiro CLI", command: "kiro-cli", args: ["acp", "--agent-engine=v3"], agentOption: "mode", foldersOnlyAtStart: true },
  {
    id: "claude",
    name: "Claude Code",
    command: process.execPath,
    args: [claudeAgentAcp],
    agentOption: "agent",
    env: {
      ELECTRON_RUN_AS_NODE: "1",
      // Recent Claude models leave their reasoning out of the stream unless asked; with this the
      // adapter sends a summary of it (agent_thought_chunk), shown folded above the reply.
      // A value of the user's own environment wins.
      CLAUDE_CODE_THINKING_DISPLAY: process.env.CLAUDE_CODE_THINKING_DISPLAY ?? "summarized",
      // Recent models also get no task-list tool in these sessions unless asked; the list is
      // what the UI shows as the plan.
      CLAUDE_CODE_ENABLE_TODO_TOOLS: process.env.CLAUDE_CODE_ENABLE_TODO_TOOLS ?? "1",
    },
  },
]

/** What the UI is allowed to see about a connector (not the command line). */
export function publicConnector({ id, name, agentOption }: Connector) {
  return agentOption ? { id, name, agentOption } : { id, name }
}

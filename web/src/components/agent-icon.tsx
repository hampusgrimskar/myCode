import type { SVGProps } from "react"
import { BotIcon } from "lucide-react"

// Agent logos from the svgl registry in the shadcn directory (`@svgl/claude-code`, `@svgl/kiro`).
// Decorative: the agent's name is always shown or read next to them.

function ClaudeCodeLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden {...props}>
      <path
        clipRule="evenodd"
        d="M20.998 10.949H24v3.102h-3v3.028h-1.487V20H18v-2.921h-1.487V20H15v-2.921H9V20H7.488v-2.921H6V20H4.487v-2.921H3V14.05H0V10.95h3V5h17.998v5.949zM6 10.949h1.488V8.102H6v2.847zm10.51 0H18V8.102h-1.49v2.847z"
        fill="#D97757"
        fillRule="evenodd"
      />
    </svg>
  )
}

function KiroLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden {...props}>
      <path
        fill="#9046ff"
        d="M18.8 0H5.2A5.2 5.2 0 0 0 0 5.2v13.6A5.2 5.2 0 0 0 5.2 24h13.6a5.2 5.2 0 0 0 5.2-5.2V5.2A5.2 5.2 0 0 0 18.8 0"
      />
      <path
        fill="#fff"
        d="M7.97 16.38c-1.64 3.64 1.86 4.55 4.44 2.42.76 2.39 3.61.6 4.63-1.25a13 13 0 0 0 1.11-9.1c-1.6-5.86-9.6-5.87-10.97.03-.33 1.03-.33 2.2-.51 3.42-.1.61-.16 1-.4 1.65-.13.38-.32.7-.61 1.26-.46.86-.27 2.53 2.1 1.66l.22-.1z"
      />
      <path
        fill="#000"
        d="M12.72 10.99c-.65 0-.75-.79-.75-1.26q0-.63.21-.97a.6.6 0 0 1 .54-.28q.35 0 .57.29.24.34.24.96c0 .79-.3 1.25-.8 1.25m2.7 0c-.65 0-.75-.79-.75-1.26q0-.63.22-.97a.6.6 0 0 1 .53-.28q.35 0 .57.29.24.34.24.96c0 .79-.3 1.25-.8 1.25"
      />
    </svg>
  )
}

const LOGOS: Record<string, (props: SVGProps<SVGSVGElement>) => React.ReactNode> = {
  claude: ClaudeCodeLogo,
  kiro: KiroLogo,
}

/** The agent's logo by connector id; a generic bot for connectors without one. */
export function AgentIcon({ connectorId, className }: { connectorId: string; className?: string }) {
  const Logo = LOGOS[connectorId]
  if (Logo) return <Logo className={className} />
  return <BotIcon aria-hidden className={className} />
}

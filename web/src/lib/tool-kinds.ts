import { createElement, type ComponentProps } from "react"
import {
  FileTextIcon,
  GlobeIcon,
  PencilIcon,
  SearchIcon,
  TerminalIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react"

// ACP tool kinds; anything else gets the generic icon.
const KIND_ICONS: Record<string, LucideIcon> = {
  execute: TerminalIcon,
  edit: PencilIcon,
  delete: PencilIcon,
  move: PencilIcon,
  read: FileTextIcon,
  search: SearchIcon,
  fetch: GlobeIcon,
}

/** The icon for an ACP tool kind. */
export function ToolIcon({
  kind,
  ...props
}: { kind: string | null } & ComponentProps<LucideIcon>) {
  return createElement((kind && KIND_ICONS[kind]) || WrenchIcon, props)
}

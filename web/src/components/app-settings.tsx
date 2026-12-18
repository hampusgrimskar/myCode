import { useEffect, useRef } from "react"
import { RefreshCwIcon, SettingsIcon, StarIcon } from "lucide-react"

import { AgentIcon } from "@/components/agent-icon"
import { AutoApproveSettings } from "@/components/auto-approve-settings"
import { ChoiceSelect } from "@/components/choice-select"
import { useFolderPicker } from "@/components/folder-picker"
import { KeybindSettings } from "@/components/keybind-settings"
import { useTheme, type Theme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import type { ChoiceList, ConnectorInfo, ListRefresh } from "@/lib/agent"
import type { AutoApproveRules } from "@/lib/auto-approve"
import { useFavourites, type FavouriteKind } from "@/lib/favourite-models"
import type { NotificationSetting } from "@/lib/notifications"
import { CODE_SIZES, DEFAULT_PROJECTS_FOLDER, setSetting, useSetting } from "@/lib/settings"
import { cn } from "@/lib/utils"

const TABS = [
  { id: "general", name: "General" },
  { id: "models", name: "Models" },
  { id: "agents", name: "Agents" },
  { id: "auto-approve", name: "Auto-approve" },
  { id: "keybinds", name: "Keybinds" },
] as const

export type SettingsTab = (typeof TABS)[number]["id"]
/** The settings tabs, for the search. */
export const SETTINGS_TABS = TABS

interface AppSettingsProps {
  /** The dialog is controlled: the search opens it at a tab too. */
  open: boolean
  onOpenChange: (open: boolean) => void
  tab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  connectors: ConnectorInfo[]
  notifications: NotificationSetting
  autoApprove: AutoApproveRules
  onAutoApproveChange: (rules: AutoApproveRules) => void
  /** Each agent's model list and global agent configs, as it last reported them. */
  models: Record<string, ChoiceList>
  agents: Record<string, ChoiceList>
  listRefresh: Record<string, ListRefresh>
  /** Asks an agent for both lists again. */
  onRefreshLists: (connectorId: string) => void
}

/**
 * The app's own settings, for all conversations and agents: theme and notifications, favourite
 * models and agents, auto-approve. A cogwheel at the bottom of the sessions pane opens them.
 */
export function AppSettings(props: AppSettingsProps) {
  const { open, onOpenChange: setOpen, tab, onTabChange: setTab } = props
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="group hover:bg-sidebar-accent"
        aria-label="Settings"
        title="Settings"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <SettingsIcon className="transition-transform duration-500 ease-out group-hover:rotate-90 motion-reduce:transition-none" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Settings</DialogTitle>
          </DialogHeader>
          <div role="tablist" aria-label="Settings" className="flex gap-1 border-b pb-2">
            {TABS.map(({ id, name }) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`settings-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="settings-tabpanel"
                onClick={() => setTab(id)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-sm transition-colors",
                  tab === id ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {name}
              </button>
            ))}
          </div>
          <div
            id="settings-tabpanel"
            role="tabpanel"
            aria-labelledby={`settings-tab-${tab}`}
            className="-mr-4 min-h-0 flex-1 overflow-y-auto pr-4"
          >
            {tab === "general" && <GeneralSettings notifications={props.notifications} />}
            {tab === "models" && (
              <FavouriteSettings
                kind="favouriteModels"
                connectors={props.connectors}
                lists={props.models}
                listRefresh={props.listRefresh}
                onRefresh={props.onRefreshLists}
              />
            )}
            {tab === "agents" && (
              <FavouriteSettings
                kind="favouriteAgents"
                // Only agents that have agent configs.
                connectors={props.connectors.filter((c) => c.agentOption)}
                lists={props.agents}
                listRefresh={props.listRefresh}
                onRefresh={props.onRefreshLists}
              />
            )}
            {tab === "auto-approve" && (
              <AutoApproveSettings
                rules={props.autoApprove}
                connectors={props.connectors}
                onChange={props.onAutoApproveChange}
              />
            )}
            {tab === "keybinds" && <KeybindSettings />}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** One setting: its name and description on the left, its control on the right. */
function Row({ name, description, children }: { name: string; description: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="font-medium">{name}</div>
        <div className="text-xs text-muted-foreground">{description}</div>
      </div>
      {children}
    </div>
  )
}

const THEMES = [
  { id: "system", name: "System" },
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" },
  { id: "rounded-dark", name: "Rounded Dark" },
  { id: "rounded-light", name: "Rounded Light" },
  { id: "darcula", name: "Darcula" },
  { id: "rounded-darcula", name: "Rounded Darcula" },
]

function GeneralSettings({ notifications }: { notifications: NotificationSetting }) {
  const { theme, setTheme } = useTheme()
  const codeSize = useSetting("codeSize") ?? 12
  const projectsFolder = useSetting("projectsFolder") ?? DEFAULT_PROJECTS_FOLDER
  const folders = useFolderPicker({
    title: "Projects folder",
    description: "New empty projects get a folder of their own in this folder.",
    action: "Use this folder",
  })
  const notificationNote = !notifications.supported
    ? "This browser cannot show notifications."
    : notifications.blocked
      ? "Blocked in the browser's site settings; only those can allow them again."
      : "When a reply is done or needs your answer while the window is not in front."
  return (
    <div className="flex flex-col gap-4">
      <Row name="Theme" description="System follows the light or dark setting of your computer. Press D to switch.">
        <ChoiceSelect
          label="Theme"
          choices={THEMES}
          value={theme}
          placeholder="System"
          readOnly={false}
          onChange={(value) => setTheme(value as Theme)}
          className="w-40 max-w-none shrink-0 justify-between"
        />
      </Row>
      <Row name="Code font size" description="The size of code in diffs and in the code blocks of replies.">
        <ChoiceSelect
          label="Code font size"
          choices={CODE_SIZES.map((size) => ({ id: String(size), name: size === 12 ? "12 px (default)" : `${size} px` }))}
          value={String(codeSize)}
          placeholder="12 px"
          readOnly={false}
          onChange={(value) => setSetting("codeSize", Number(value))}
          className="w-32 max-w-none shrink-0 justify-between"
        />
      </Row>
      {/* Its own layout: the path needs the width that the description takes in a Row. */}
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="font-medium">Projects folder</div>
          <div className="text-xs text-muted-foreground">
            Where a new empty project gets its folder. Projects of an existing folder stay in that folder.
          </div>
          <div className="mt-1 truncate font-mono text-xs" title={projectsFolder}>
            {projectsFolder}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {projectsFolder !== DEFAULT_PROJECTS_FOLDER && (
            <Button
              variant="ghost"
              size="sm"
              title={`Back to ${DEFAULT_PROJECTS_FOLDER}`}
              onClick={() => setSetting("projectsFolder", DEFAULT_PROJECTS_FOLDER)}
            >
              Reset
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            // The folder may not exist yet (it is made with the first project): start at home then.
            onClick={() => folders.pick("~", (path) => setSetting("projectsFolder", path))}
          >
            Change…
          </Button>
        </div>
        {folders.dialog}
      </div>
      <Row name="Notifications" description={notificationNote}>
        <ChoiceSelect
          label="Notifications"
          choices={[
            { id: "on", name: "On" },
            { id: "off", name: "Off" },
          ]}
          value={notifications.enabled ? "on" : "off"}
          placeholder="Off"
          // Only the browser's settings can lift a block.
          readOnly={!notifications.supported || (notifications.blocked && !notifications.enabled)}
          onChange={(value) => (value === "on" ? void notifications.enable() : notifications.disable())}
          className="w-32 max-w-none shrink-0 justify-between"
        />
      </Row>
    </div>
  )
}

/** What the Models and Agents tabs say. */
const FAVOURITE_TEXT = {
  favouriteModels: {
    noun: "models",
    intro:
      "Star the models you use. The model picker shows them first, and the others under “Show more models…”. Without stars it shows all of them.",
    empty: (name: string) =>
      `No models known yet. They are saved when a conversation with ${name} starts, or with Refresh.`,
    none: (name: string) => `${name} reported no models.`,
  },
  favouriteAgents: {
    noun: "agents",
    intro:
      "Star the agents you use. The agent picker shows them first, and the others under “Show more agents…”. Only global agents are listed here (Kiro's own and ~/.kiro/agents, Claude Code's ~/.claude/agents); a project's own agents are in the picker only.",
    empty: (name: string) => `Asking ${name} for its agents…`,
    none: (name: string) =>
      name === "Claude Code"
        ? "Claude Code reported no agents. It lists custom agents only, from ~/.claude/agents."
        : `${name} reported no agents.`,
  },
} as const

/**
 * The Models or Agents tab: each agent's list with a star per row and a Refresh button. Agent lists
 * come only from a refresh (in the home folder), so the tab asks for a missing one once by itself.
 */
function FavouriteSettings({
  kind,
  connectors,
  lists,
  listRefresh,
  onRefresh,
}: {
  kind: FavouriteKind
  connectors: ConnectorInfo[]
  lists: Record<string, ChoiceList>
  listRefresh: Record<string, ListRefresh>
  onRefresh: (connectorId: string) => void
}) {
  const { favourites, toggle } = useFavourites(kind)
  const text = FAVOURITE_TEXT[kind]
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (kind !== "favouriteAgents") return
    for (const connector of connectors) {
      if (lists[connector.id] || listRefresh[connector.id] || asked.current.has(connector.id)) continue
      asked.current.add(connector.id)
      onRefresh(connector.id)
    }
  }, [kind, connectors, lists, listRefresh, onRefresh])
  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted-foreground">{text.intro}</p>
      {connectors.map((connector) => {
        const list = lists[connector.id]
        const refresh = listRefresh[connector.id]
        const starred = favourites[connector.id] ?? []
        const working = refresh?.status === "working"
        const headingId = `${kind}-${connector.id}`
        return (
          <section key={connector.id} aria-labelledby={headingId} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <AgentIcon connectorId={connector.id} className="size-4 shrink-0" />
              <h3 id={headingId} className="font-medium">
                {connector.name}
              </h3>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {list
                  ? `${list.choices.length} ${text.noun}, ${starred.length} starred · as of ${new Date(list.updatedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                  : null}
              </span>
              <Button
                variant="ghost"
                size="xs"
                disabled={working}
                onClick={() => onRefresh(connector.id)}
                title={`Start ${connector.name} briefly to ask for its models and agents`}
              >
                {working ? <Spinner /> : <RefreshCwIcon />}
                Refresh
              </Button>
            </div>
            {refresh?.status === "error" && (
              <p role="alert" className="text-xs text-destructive">
                {refresh.error}
              </p>
            )}
            {list && list.choices.length > 0 ? (
              <ul className="flex flex-col">
                {list.choices.map((item) => {
                  const on = starred.includes(item.id)
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(connector.id, item.id)}
                        title={item.description}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted"
                      >
                        <StarIcon
                          aria-hidden
                          className={cn(
                            "size-4 shrink-0",
                            on ? "fill-amber-400 text-amber-400" : "text-muted-foreground"
                          )}
                        />
                        <span className="min-w-0 truncate">{item.name}</span>
                        {item.name !== item.id && (
                          <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">{item.id}</span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                {list ? text.none(connector.name) : refresh?.status === "error" ? null : text.empty(connector.name)}
              </p>
            )}
          </section>
        )
      })}
    </div>
  )
}

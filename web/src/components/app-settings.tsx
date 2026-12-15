import { useState } from "react"
import { RefreshCwIcon, SettingsIcon, StarIcon } from "lucide-react"

import { AgentIcon } from "@/components/agent-icon"
import { AutoApproveSettings } from "@/components/auto-approve-settings"
import { ChoiceSelect } from "@/components/choice-select"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import type { ConnectorInfo, ModelList, ModelRefresh } from "@/lib/agent"
import type { AutoApproveRules } from "@/lib/auto-approve"
import { useFavouriteModels } from "@/lib/favourite-models"
import type { NotificationSetting } from "@/lib/notifications"
import { cn } from "@/lib/utils"

const TABS = [
  { id: "general", name: "General" },
  { id: "models", name: "Models" },
  { id: "auto-approve", name: "Auto-approve" },
] as const

type TabId = (typeof TABS)[number]["id"]

interface AppSettingsProps {
  connectors: ConnectorInfo[]
  notifications: NotificationSetting
  autoApprove: AutoApproveRules
  onAutoApproveChange: (rules: AutoApproveRules) => void
  /** Each agent's model list, as it last reported it. */
  models: Record<string, ModelList>
  modelRefresh: Record<string, ModelRefresh>
  onRefreshModels: (connectorId: string) => void
}

/**
 * The app's own settings, for all conversations and agents: theme and notifications, favourite
 * models, auto-approve. A cogwheel at the bottom of the sessions pane opens them.
 */
export function AppSettings(props: AppSettingsProps) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<TabId>("general")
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
              <ModelSettings
                connectors={props.connectors}
                models={props.models}
                modelRefresh={props.modelRefresh}
                onRefresh={props.onRefreshModels}
              />
            )}
            {tab === "auto-approve" && (
              <AutoApproveSettings
                rules={props.autoApprove}
                connectors={props.connectors}
                onChange={props.onAutoApproveChange}
              />
            )}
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
]

function GeneralSettings({ notifications }: { notifications: NotificationSetting }) {
  const { theme, setTheme } = useTheme()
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
          onChange={(value) => setTheme(value as "system" | "light" | "dark")}
          className="w-32 max-w-none shrink-0 justify-between"
        />
      </Row>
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

function ModelSettings({
  connectors,
  models,
  modelRefresh,
  onRefresh,
}: {
  connectors: ConnectorInfo[]
  models: Record<string, ModelList>
  modelRefresh: Record<string, ModelRefresh>
  onRefresh: (connectorId: string) => void
}) {
  const { favourites, toggle } = useFavouriteModels()
  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted-foreground">
        Star the models you use. The model picker shows them first, and the others under “Show
        more models…”. Without stars it shows all of them.
      </p>
      {connectors.map((connector) => {
        const list = models[connector.id]
        const refresh = modelRefresh[connector.id]
        const starred = favourites[connector.id] ?? []
        const working = refresh?.status === "working"
        return (
          <section key={connector.id} aria-labelledby={`models-${connector.id}`} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <AgentIcon connectorId={connector.id} className="size-4 shrink-0" />
              <h3 id={`models-${connector.id}`} className="font-medium">
                {connector.name}
              </h3>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {list
                  ? `${list.models.length} models, ${starred.length} starred · as of ${new Date(list.updatedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                  : null}
              </span>
              <Button
                variant="ghost"
                size="xs"
                disabled={working}
                onClick={() => onRefresh(connector.id)}
                title={`Start ${connector.name} briefly to ask for its models`}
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
            {list ? (
              <ul className="flex flex-col">
                {list.models.map((model) => {
                  const on = starred.includes(model.id)
                  return (
                    <li key={model.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(connector.id, model.id)}
                        title={model.description}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted"
                      >
                        <StarIcon
                          aria-hidden
                          className={cn(
                            "size-4 shrink-0",
                            on ? "fill-amber-400 text-amber-400" : "text-muted-foreground"
                          )}
                        />
                        <span className="min-w-0 truncate">{model.name}</span>
                        {model.name !== model.id && (
                          <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">{model.id}</span>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                No models known yet. They are saved when a conversation with {connector.name} starts,
                or with Refresh.
              </p>
            )}
          </section>
        )
      })}
    </div>
  )
}

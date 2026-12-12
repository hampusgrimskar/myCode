import { useState, type FormEvent, type KeyboardEvent } from "react"
import { ArrowUpIcon, BrainIcon, SquareIcon } from "lucide-react"

import { ChoiceSelect } from "@/components/choice-select"
import { SuggestionMenu, type Suggestion } from "@/components/command-menu"
import { SessionSettings } from "@/components/session-settings"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { isMainOption, type Command, type ConfigOption } from "@/lib/agent"

export interface Pickers {
  /** The conversation's agent (chosen in the empty conversation); null if there is none. */
  connectorName: string | null
  /** The session's settings, one picker each, in the agent's order; null while it starts. */
  options: ConfigOption[] | null
  onOptionChange: (optionId: string, value: string) => void
  /** Pickers cannot be changed (session starting, reply running, ...). */
  locked: boolean
}

interface PromptInputProps {
  pickers: Pickers
  /** The agent's slash commands. */
  commands: Command[]
  disabled: boolean
  /** A reply is running: Send becomes Stop, and typing the next prompt is still possible. */
  running: boolean
  /** Stop was clicked and the agent has not ended the turn yet. */
  stopping: boolean
  onStop: () => void
  /** Returns false if the prompt could not be sent (the text is then kept). */
  onSubmit: (text: string) => boolean
}

/** Prompt box with the session's settings at the right, next to Send. */
export function PromptInput({
  pickers,
  commands,
  disabled,
  running,
  stopping,
  onStop,
  onSubmit,
}: PromptInputProps) {
  const [text, setText] = useState("")
  const canSend =
    !disabled &&
    !running &&
    pickers.connectorName !== null &&
    text.trim().length > 0

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    if (canSend && onSubmit(text.trim())) setText("")
  }

  // A "/" at the start lists the matching commands until the name is complete (a space).
  const [index, setIndex] = useState(0)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const typed = /^\/(\S*)$/.exec(text)?.[1]?.toLowerCase()
  const suggestions: Suggestion[] =
    typed === undefined || dismissed === text
      ? []
      : commands
          .filter((c) => c.name.toLowerCase().includes(typed))
          // Names that start with what was typed first.
          .sort((a, b) => Number(b.name.toLowerCase().startsWith(typed)) - Number(a.name.toLowerCase().startsWith(typed)))
          .map((c) => ({ value: c.name, label: `/${c.name}`, detail: c.description }))
  const selected = Math.min(index, suggestions.length - 1)
  const pick = (item: Suggestion) => {
    setText(`/${item.value} `)
    setIndex(0)
  }

  /** The keys of the open list; true if the key was one of them. */
  const menuKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length === 0) return false
    const move = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
    if (move) setIndex((selected + move + suggestions.length) % suggestions.length)
    else if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) pick(suggestions[selected])
    else if (event.key === "Escape") setDismissed(text)
    else return false
    event.preventDefault()
    return true
  }

  // Enter sends, Shift+Enter adds a new line.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menuKey(event)) return
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    )
      submit(event)
  }

  const { options, locked, connectorName } = pickers

  return (
    <form onSubmit={submit} className="relative">
      {suggestions.length > 0 && (
        <SuggestionMenu label="Commands" items={suggestions} index={selected} onPick={pick} />
      )}
      <InputGroup>
        <InputGroupTextarea
          aria-label="Prompt"
          placeholder={`Ask ${connectorName ?? "the agent"}…`}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setIndex(0)
          }}
          onKeyDown={onKeyDown}
          disabled={disabled}
          rows={3}
        />
        {/* Wraps onto a second line when the box is too narrow for all pickers. */}
        <InputGroupAddon align="block-end" className="flex-wrap justify-end gap-2">
          {/* Model and effort here; the agent's other settings behind the cogwheel. */}
          {options?.filter(isMainOption).map((option) => (
            <ChoiceSelect
              key={option.id}
              label={option.name}
              choices={option.choices}
              value={option.currentId}
              placeholder="Default"
              readOnly={locked}
              onChange={(value) => pickers.onOptionChange(option.id, value)}
              icon={
                option.category === "thought_level" ? (
                  <BrainIcon className="text-muted-foreground" />
                ) : undefined
              }
            />
          ))}
          <SessionSettings
            title={`${connectorName ?? "Agent"} settings`}
            options={options?.filter((o) => !isMainOption(o)) ?? []}
            locked={locked}
            onOptionChange={pickers.onOptionChange}
          />
          {/* aria-disabled, not disabled: InputGroup dims itself when any child is disabled. */}
          {running ? (
            <InputGroupButton
              type="button"
              variant="default"
              size="icon-xs"
              className="rounded-full aria-disabled:pointer-events-none aria-disabled:opacity-50"
              aria-disabled={stopping}
              aria-label={stopping ? "Stopping" : "Stop"}
              title={stopping ? "Stopping…" : "Stop"}
              onClick={() => {
                if (!stopping) onStop()
              }}
            >
              <SquareIcon className="size-2 fill-current" />
            </InputGroupButton>
          ) : (
            <InputGroupButton
              type="submit"
              variant="default"
              size="icon-xs"
              className="rounded-full aria-disabled:pointer-events-none aria-disabled:opacity-50"
              aria-disabled={!canSend}
              aria-label="Send"
            >
              <ArrowUpIcon />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}

import { useState, type FormEvent, type KeyboardEvent } from "react"
import { ArrowUpIcon, BrainIcon, SquareIcon } from "lucide-react"

import { ChoiceSelect } from "@/components/choice-select"
import { SessionSettings } from "@/components/session-settings"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { isMainOption, type Choice, type ConfigOption } from "@/lib/agent"

export interface Pickers {
  connectors: Choice[]
  connectorId: string | null
  onConnectorChange: (id: string) => void
  /** The session's settings, one picker each, in the agent's order; null while it starts. */
  options: ConfigOption[] | null
  onOptionChange: (optionId: string, value: string) => void
  /** Pickers cannot be changed (session starting, reply running, ...). */
  locked: boolean
}

interface PromptInputProps {
  pickers: Pickers
  disabled: boolean
  /** A reply is running: Send becomes Stop, and typing the next prompt is still possible. */
  running: boolean
  /** Stop was clicked and the agent has not ended the turn yet. */
  stopping: boolean
  onStop: () => void
  /** Returns false if the prompt could not be sent (the text is then kept). */
  onSubmit: (text: string) => boolean
}

/** Prompt box with the connector picker and the session's settings at the right, next to Send. */
export function PromptInput({
  pickers,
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
    pickers.connectorId !== null &&
    text.trim().length > 0

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    if (canSend && onSubmit(text.trim())) setText("")
  }

  // Enter sends, Shift+Enter adds a new line.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    )
      submit(event)
  }

  const { options, locked } = pickers
  const connectorName = pickers.connectors.find((c) => c.id === pickers.connectorId)?.name

  return (
    <form onSubmit={submit}>
      <InputGroup>
        <InputGroupTextarea
          aria-label="Prompt"
          placeholder="Ask the agent…"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={disabled}
          rows={3}
        />
        {/* Wraps onto a second line when the box is too narrow for all pickers. */}
        <InputGroupAddon align="block-end" className="flex-wrap justify-end gap-2">
          <ChoiceSelect
            label="Connector"
            choices={pickers.connectors}
            value={pickers.connectorId}
            placeholder="No connectors"
            readOnly={locked || pickers.connectors.length === 0}
            onChange={pickers.onConnectorChange}
          />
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

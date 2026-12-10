#!/usr/bin/env node
// A tiny ACP agent for tests. Replies "echo: <prompt>" in two chunks.
// A prompt of "permission" makes it ask for a permission first; "crash" makes it exit.
import { Readable, Writable } from "node:stream"
import * as acp from "@agentclientprotocol/sdk"

let nextSession = 1

const app = acp
  .agent({ name: "fake-agent" })
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: {},
    authMethods: [],
  }))
  .onRequest(acp.methods.agent.session.new, () => ({ sessionId: `s${nextSession++}` }))
  .onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
    const text = params.prompt.map((block) => (block.type === "text" ? block.text : "")).join("")
    if (text === "crash") process.exit(3)

    if (text === "permission") {
      await client.request(acp.methods.client.session.requestPermission, {
        sessionId: params.sessionId,
        toolCall: { toolCallId: "t1", title: "Run rm -rf /" },
        options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
      })
    }

    for (const chunk of ["echo: ", `${text} (session ${params.sessionId}, cwd ${process.cwd()})`]) {
      await client.notify(acp.methods.client.session.update, {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: chunk } },
      })
    }
    return { stopReason: "end_turn" }
  })

app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)))

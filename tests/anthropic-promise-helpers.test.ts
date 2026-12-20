/**
 * The real `@anthropic-ai/sdk` package, instrumented. `messages.stream()` is
 * built on `create(...).withResponse()`, so it needs what a patched `create()`
 * returns to keep the SDK's helpers. Only `fetch` is faked.
 */

import Anthropic from "@anthropic-ai/sdk"
import { GuardClient, PromptGuardBlockedError } from "../src/guard"

const mockGuard = new GuardClient({ apiKey: "pg_test", maxRetries: 0 })

jest.mock("../src/auto", () => ({
  getGuardClient: () => mockGuard,
  getMode: () => "enforce",
  isFailOpen: () => true,
  shouldScanResponses: () => false,
}))

import { apply, revert } from "../src/patches/anthropic"

const MESSAGE = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "m",
  content: [{ type: "text", text: "Paris" }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
}
const PARAMS = { model: "m", max_tokens: 8, messages: [{ role: "user" as const, content: "hi" }] }
const EVENTS = [
  { type: "message_start", message: { ...MESSAGE, content: [], stop_reason: null } },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Paris" } },
  { type: "content_block_stop", index: 0 },
  {
    type: "message_delta",
    delta: { stop_reason: "end_turn", stop_sequence: null },
    usage: { output_tokens: 1 },
  },
  { type: "message_stop" },
]

const originalFetch = global.fetch
let decision: string
let sent: number

const client = new Anthropic({
  apiKey: "test",
  maxRetries: 0,
  fetch: (async (_url: unknown, init: { body: string }) => {
    sent++
    const headers = { "request-id": "req_1", "content-type": "application/json" }
    if (!JSON.parse(init.body).stream) return new Response(JSON.stringify(MESSAGE), { headers })
    const body = EVENTS.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("")
    return new Response(body, { headers: { ...headers, "content-type": "text/event-stream" } })
  }) as never,
})

beforeEach(() => {
  decision = "allow"
  sent = 0
  global.fetch = (async () => ({
    ok: true,
    status: 200,
    json: async () => ({ decision, event_id: "e" }),
  })) as unknown as typeof fetch
  expect(apply()).toBe(true)
})

afterEach(() => {
  revert()
  global.fetch = originalFetch
})

test("messages.stream() streams to the final text", async () => {
  expect(await client.messages.stream(PARAMS).finalText()).toBe("Paris")
})

test("messages.stream() never sends a blocked prompt", async () => {
  decision = "block"
  await expect(client.messages.stream(PARAMS).finalText()).rejects.toThrow(/blocked this request/)
  expect(sent).toBe(0)
})

test("messages.create() keeps withResponse()", async () => {
  const { data, request_id } = await client.messages.create(PARAMS).withResponse()
  expect(data.content).toEqual(MESSAGE.content)
  expect(request_id).toBe("req_1")
})

test("messages.create() still rejects with PromptGuardBlockedError", async () => {
  decision = "block"
  await expect(client.messages.create(PARAMS)).rejects.toBeInstanceOf(PromptGuardBlockedError)
})

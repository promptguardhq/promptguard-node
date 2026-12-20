/**
 * The real `openai` package, instrumented: `create()` on a patched class must
 * keep returning what the SDK's own helpers are built on. `parse()` chains a
 * private `_thenUnwrap` onto it, and `.withResponse()` / `.asResponse()` are
 * public. Only `fetch` is faked, for the Guard API and for OpenAI.
 */

import OpenAI from "openai"
import { GuardClient, PromptGuardBlockedError } from "../src/guard"

const mockState = { scanResponses: false }
const mockGuard = new GuardClient({ apiKey: "pg_test", maxRetries: 0 })

jest.mock("../src/auto", () => ({
  getGuardClient: () => mockGuard,
  getMode: () => "enforce",
  isFailOpen: () => true,
  shouldScanResponses: () => mockState.scanResponses,
}))

import { apply, revert } from "../src/patches/openai"

const ANSWER = '{"city":"Paris"}'
const COMPLETION = {
  id: "c1",
  object: "chat.completion",
  created: 1,
  model: "m",
  choices: [
    {
      index: 0,
      finish_reason: "stop",
      logprobs: null,
      message: { role: "assistant", content: ANSWER, refusal: null },
    },
  ],
}
const RESPONSE = {
  id: "r1",
  object: "response",
  created_at: 1,
  model: "m",
  status: "completed",
  output: [
    {
      id: "m1",
      type: "message",
      role: "assistant",
      status: "completed",
      content: [{ type: "output_text", text: ANSWER, annotations: [] }],
    },
  ],
}
const SCHEMA = {
  name: "place",
  schema: { type: "object", properties: { city: { type: "string" } } },
}
const CHAT = { model: "m", messages: [{ role: "user" as const, content: "hi" }] }

const originalFetch = global.fetch
/** What the Guard API answers, by the direction scanned. */
let verdicts: Record<string, string>
let guarded: string[]
let sent: string[]

const headers = { "content-type": "application/json", "x-request-id": "req_1" }

function sse(events: unknown[]): Response {
  const body = `${events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("")}data: [DONE]\n\n`
  return new Response(body, { headers: { ...headers, "content-type": "text/event-stream" } })
}

function openaiFetch(url: string, init: { body?: string }): Response {
  const body = JSON.parse(init.body ?? "{}")
  sent.push(url)
  if (body.stream) {
    const chunk = { id: "c1", object: "chat.completion.chunk", created: 1, model: "m" }
    return sse([
      { ...chunk, choices: [{ index: 0, delta: { role: "assistant", content: ANSWER } }] },
      { ...chunk, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
    ])
  }
  return new Response(JSON.stringify(url.endsWith("/responses") ? RESPONSE : COMPLETION), {
    headers,
  })
}

const client = new OpenAI({
  apiKey: "test",
  maxRetries: 0,
  fetch: (async (url: unknown, init: unknown) =>
    openaiFetch(String(url), init as { body?: string })) as never,
})

beforeEach(() => {
  mockState.scanResponses = false
  verdicts = {}
  guarded = []
  sent = []
  global.fetch = (async (_url: unknown, init: { body: string }) => {
    const { direction } = JSON.parse(init.body)
    guarded.push(direction)
    return {
      ok: true,
      status: 200,
      json: async () => ({ decision: verdicts[direction] ?? "allow", event_id: "e" }),
    }
  }) as unknown as typeof fetch
  expect(apply()).toBe(true)
})

afterEach(() => {
  revert()
  global.fetch = originalFetch
})

describe("structured outputs", () => {
  test("chat.completions.parse() returns the parsed object", async () => {
    const completion = await client.chat.completions.parse({
      ...CHAT,
      response_format: { type: "json_schema", json_schema: { ...SCHEMA, strict: true } },
    })
    expect(completion.choices[0].message.content).toBe(ANSWER)
    expect(completion._request_id).toBe("req_1")
    expect(guarded).toEqual(["input"])
  })

  test("responses.parse() returns the parsed response", async () => {
    const response = await client.responses.parse({
      model: "m",
      input: "hi",
      text: { format: { type: "json_schema", ...SCHEMA } },
    })
    expect(response.output_text).toBe(ANSWER)
    expect(response.output_parsed).toEqual({ city: "Paris" })
    expect(guarded).toEqual(["input"])
  })

  test("a blocked prompt is never sent", async () => {
    verdicts.input = "block"
    const call = client.chat.completions.parse({ ...CHAT })
    await expect(call).rejects.toBeInstanceOf(PromptGuardBlockedError)
    expect(sent).toEqual([])
  })

  test("a blocked answer is never returned", async () => {
    mockState.scanResponses = true
    verdicts.output = "block"
    const call = client.chat.completions.parse({ ...CHAT })
    await expect(call).rejects.toBeInstanceOf(PromptGuardBlockedError)
    expect(guarded).toEqual(["input", "output"])
  })
})

describe("raw response helpers", () => {
  test("withResponse() gives the data, the response and the request id", async () => {
    const { data, response, request_id } = await client.chat.completions.create(CHAT).withResponse()
    expect(data.choices[0].message.content).toBe(ANSWER)
    expect(response.headers.get("x-request-id")).toBe("req_1")
    expect(request_id).toBe("req_1")
  })

  test("asResponse() leaves the body for the caller to read", async () => {
    const response = await client.chat.completions.create(CHAT).asResponse()
    expect(await response.json()).toEqual(COMPLETION)
    expect(guarded).toEqual(["input"])
  })

  test.each(["withResponse", "asResponse"] as const)(
    "%s() does not hand over an answer the output scan blocked",
    async (helper) => {
      mockState.scanResponses = true
      verdicts.output = "block"
      const call = client.chat.completions.create(CHAT)[helper]()
      await expect(call).rejects.toBeInstanceOf(PromptGuardBlockedError)
    },
  )

  test("asResponse() still has a readable body after an output scan", async () => {
    mockState.scanResponses = true
    const response = await client.chat.completions.create(CHAT).asResponse()
    expect(await response.json()).toEqual(COMPLETION)
    expect(guarded).toEqual(["input", "output"])
  })
})

test("chat.completions.stream() streams to the final message", async () => {
  const final = await client.chat.completions.stream(CHAT).finalContent()
  expect(final).toBe(ANSWER)
  expect(guarded).toEqual(["input"])
})

test("one awaited call is one provider request and one scan", async () => {
  const call = client.chat.completions.create(CHAT)
  await Promise.all([call, call, call.withResponse()])
  expect(sent).toHaveLength(1)
  expect(guarded).toEqual(["input"])
})

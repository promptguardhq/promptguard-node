/** Scanning in bulk: `GuardClient.scanMany()`. */

import { GuardApiError, GuardClient, type ScanManyItem } from "../src/index"
import { json, rejection } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  global.fetch = originalFetch
  jest.restoreAllMocks()
})

interface Sent {
  body: {
    messages: Array<{ role: string; content: string }>
    direction: string
    model?: string
    context?: unknown
  }
  content: string
}

/** Answer each request by its first message; `peak` is the most in flight. */
function serve(
  answer: (content: string, attempt: number) => (() => Response) | Error,
  ms = 1,
): { sent: Sent[]; peak: () => number } {
  const sent: Sent[] = []
  let inFlight = 0
  let peak = 0
  global.fetch = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Sent["body"]
    const content = body.messages[0].content
    sent.push({ body, content })
    const attempt = sent.filter((s) => s.content === content).length
    peak = Math.max(peak, ++inFlight)
    await new Promise((r) => realSetTimeout(r, ms))
    inFlight--
    const result = answer(content, attempt)
    if (result instanceof Error) throw result
    return result()
  }) as unknown as typeof fetch
  return { sent, peak: () => peak }
}

const realSetTimeout = global.setTimeout

/** Make every wait of a second or more instant, and record how long it was. */
function skipWaits(): number[] {
  const waits: number[] = []
  jest.spyOn(global, "setTimeout").mockImplementation(((fn: () => void, ms = 0) => {
    if (ms >= 1000) waits.push(ms)
    return realSetTimeout(fn, ms >= 1000 ? 0 : ms)
  }) as typeof setTimeout)
  return waits
}

const allow = (eventId = "e") => json(200, { decision: "allow", event_id: eventId })
const refuse = (status: number, code: string, headers = {}, extra = {}) =>
  json(status, { error: { message: "no", code, ...extra } }, headers)
const guard = (maxRetries = 3) => new GuardClient({ apiKey: "pg_test", maxRetries, retryDelay: 1 })
const errorOf = (item: ScanManyItem) => item.error as GuardApiError

describe("results", () => {
  test("come back in input order, whatever order the scans finish in", async () => {
    serve((content) => allow(content))
    const results = await guard().scanMany(["a", "b", "c", "d", "e", "f"])
    expect(results.map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5])
    expect(results.map((r) => r.decision?.eventId)).toEqual(["a", "b", "c", "d", "e", "f"])
    expect(results.every((r) => r.error === undefined)).toBe(true)
  })

  test("an empty source is an empty result", async () => {
    const { sent } = serve(() => allow())
    expect(await guard().scanMany([])).toEqual([])
    expect(sent).toHaveLength(0)
  })

  test("one failure never loses the others, and is never an allow", async () => {
    serve((content) => (content === "bad" ? refuse(422, "invalid_request") : allow(content)))
    const results = await guard().scanMany(["a", "bad", "c"])
    expect(results[0].decision?.eventId).toBe("a")
    expect(results[1].decision).toBeUndefined()
    expect(errorOf(results[1])).toBeInstanceOf(GuardApiError)
    expect(errorOf(results[1]).code).toBe("invalid_request")
    expect(results[2].decision?.eventId).toBe("c")
  })

  test("a reply with no valid decision is that item's error", async () => {
    serve((content) => (content === "odd" ? json(200, { decision: "maybe" }) : allow()))
    const results = await guard().scanMany(["odd", "b"])
    expect(errorOf(results[0])).toBeInstanceOf(GuardApiError)
    expect(results[1].decision?.allowed).toBe(true)
  })
})

describe("what is sent", () => {
  test("a string is one message, in the direction's role", async () => {
    const { sent } = serve(() => allow())
    await guard().scanMany(["q"])
    await guard().scanMany(["a"], { direction: "output" })
    expect(sent.map((s) => s.body)).toEqual([
      { messages: [{ role: "user", content: "q" }], direction: "input" },
      { messages: [{ role: "assistant", content: "a" }], direction: "output" },
    ])
  })

  test("a message array is sent as given, with the scan options", async () => {
    const { sent } = serve(() => allow())
    const messages = [
      { role: "system", content: "s" },
      { role: "user", content: "u" },
    ]
    await guard().scanMany([messages], { model: "gpt-5-nano", context: { sessionId: "c1" } })
    expect(sent[0].body).toEqual({
      messages,
      direction: "input",
      model: "gpt-5-nano",
      context: { session_id: "c1" },
    })
  })

  test("an item that is neither is its own error, and is not sent", async () => {
    const { sent } = serve(() => allow())
    const results = await guard().scanMany([
      "a",
      { role: "user", content: "b" } as unknown as string,
      null as unknown as string,
    ])
    expect(results[1].error).toBeInstanceOf(TypeError)
    expect(results[2].error).toBeInstanceOf(TypeError)
    expect(sent).toHaveLength(1)
  })

  test("one string is refused: it would be scanned a character at a time", async () => {
    const { sent } = serve(() => allow())
    expect(await rejection(guard().scanMany("hello"))).toBeInstanceOf(TypeError)
    expect(sent).toHaveLength(0)
  })
})

describe("concurrency", () => {
  const twenty = Array.from({ length: 20 }, (_, i) => `i${i}`)

  test.each([
    [undefined, 4],
    [1, 1],
    [16, 16],
  ])("%p keeps %d in flight", async (concurrency, expected) => {
    const { peak, sent } = serve(() => allow(), 5)
    await guard().scanMany(twenty, { concurrency })
    expect(peak()).toBe(expected)
    expect(sent).toHaveLength(20)
  })

  test.each([0, 17, -1, 1.5, Number.NaN, "4"])("%p is refused", async (concurrency) => {
    const { sent } = serve(() => allow())
    const call = guard().scanMany(["a"], { concurrency: concurrency as number })
    expect(await rejection(call)).toBeInstanceOf(RangeError)
    expect(sent).toHaveLength(0)
  })

  test("the source is read only as scans free up", async () => {
    let read = 0
    let aheadOfSent = 0
    const { sent } = serve(() => allow(), 2)
    async function* source() {
      for (const item of twenty) {
        read++
        aheadOfSent = Math.max(aheadOfSent, read - sent.length)
        yield item
      }
    }
    const results = await guard().scanMany(source(), { concurrency: 3 })
    expect(results.map((r) => r.index)).toEqual(twenty.map((_, i) => i))
    // Never more than one read that has not become a request.
    expect(aheadOfSent).toBe(1)
  })

  test("the source is never asked for two items at once", async () => {
    serve(() => allow())
    let asking = 0
    let left = 8
    const source = {
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          expect(++asking).toBe(1)
          await new Promise((r) => realSetTimeout(r, 1))
          asking--
          return left-- > 0
            ? { done: false as const, value: "x" }
            : { done: true as const, value: undefined }
        },
      }),
    }
    expect(await guard().scanMany(source)).toHaveLength(8)
  })

  test("a source that fails keeps what was scanned and reports where it stopped", async () => {
    serve((content) => allow(content))
    function* source() {
      yield "a"
      yield "b"
      throw new Error("disk gone")
    }
    const results = await guard().scanMany(source())
    expect(results.map((r) => r.decision?.eventId)).toEqual(["a", "b", undefined])
    expect(results[2].error?.message).toBe("disk gone")
  })
})

describe("a refusal every other item would meet", () => {
  test.each([
    [401, "invalid_api_key"],
    [401, "expired_api_key"],
    [403, "scope_denied"],
    [429, "monthly_quota_exceeded"],
    [429, "spending_limit_exceeded"],
    [429, "api_key_request_cap_exceeded"],
    [429, "subscription_inactive"],
    [429, "bot_detected"],
    [402, "upstream_spend_cap_reached"],
  ])("%d %s stops the rest, each with that same error", async (status, code) => {
    const { sent } = serve((content) => (content === "b" ? refuse(status, code) : allow(content)))
    const results = await guard().scanMany(["a", "b", "c", "d"], { concurrency: 1 })
    expect(sent.map((s) => s.content)).toEqual(["a", "b"])
    expect(results[0].decision?.eventId).toBe("a")
    expect(errorOf(results[1]).code).toBe(code)
    expect(results[2].error).toBe(results[1].error)
    expect(results[3].error).toBe(results[1].error)
    expect(results.slice(1).every((r) => r.decision === undefined)).toBe(true)
  })

  test("scans already in flight still finish", async () => {
    serve((content) => (content === "b" ? refuse(401, "invalid_api_key") : allow(content)), 5)
    const results = await guard().scanMany(["a", "b", "c", "d"], { concurrency: 2 })
    expect(results[0].decision?.eventId).toBe("a")
    expect(results).toHaveLength(4)
    expect(results[3].error).toBe(results[1].error)
  })

  test("an item waiting out a rate limit is not sent again", async () => {
    const { sent } = serve((content) =>
      content === "slow"
        ? refuse(429, "rate_limit_exceeded", { "Retry-After": "60" })
        : refuse(401, "invalid_api_key"),
    )
    const started = Date.now()
    const results = await guard().scanMany(["slow", "b", "c"], { concurrency: 2 })
    expect(Date.now() - started).toBeLessThan(2000)
    expect(sent.filter((s) => s.content === "slow")).toHaveLength(1)
    expect(errorOf(results[0]).code).toBe("rate_limit_exceeded")
    expect(errorOf(results[2]).code).toBe("invalid_api_key")
  })

  test("a 403 of another kind stops only its own item", async () => {
    serve((content) => (content === "a" ? refuse(403, "access_list_block") : allow()))
    const results = await guard().scanMany(["a", "b"], { concurrency: 1 })
    expect(results[1].decision?.allowed).toBe(true)
  })
})

describe("retries", () => {
  test("a rate limit waits as long as the server says, and no other item is lost", async () => {
    const waits = skipWaits()
    const { sent } = serve((content, attempt) =>
      content === "a" && attempt === 1
        ? refuse(429, "rate_limit_exceeded", { "Retry-After": "7" })
        : allow(content),
    )
    const results = await guard().scanMany(["a", "b"])
    expect(results.map((r) => r.decision?.eventId)).toEqual(["a", "b"])
    expect(sent).toHaveLength(3)
    expect(waits).toHaveLength(1)
    expect(Math.floor(waits[0] / 1000)).toBe(7)
  })

  test("the body's retry_after is read when there is no header, and capped at 60 s", async () => {
    const waits = skipWaits()
    serve((_c, attempt) =>
      attempt === 1 ? refuse(429, "rate_limit_exceeded", {}, { retry_after: 900 }) : allow(),
    )
    await guard().scanMany(["a"])
    expect(waits).toHaveLength(1)
    expect(Math.floor(waits[0] / 1000)).toBe(60)
  })

  test("at most 3 times for one item", async () => {
    const { sent } = serve(() => refuse(429, "rate_limit_exceeded", { "Retry-After": "0" }))
    const results = await guard(10).scanMany(["a"])
    expect(sent).toHaveLength(4)
    expect(errorOf(results[0]).code).toBe("rate_limit_exceeded")
  })

  test("not at all when the client was told maxRetries: 0", async () => {
    const { sent } = serve(() => refuse(429, "rate_limit_exceeded", { "Retry-After": "0" }))
    await guard(0).scanMany(["a"])
    expect(sent).toHaveLength(1)
  })

  test.each([
    ["a 500", refuse(500, "INTERNAL_SERVER_ERROR")],
    ["a 503", refuse(503, "detection_unavailable")],
    ["a timeout", Object.assign(new Error("timed out"), { name: "TimeoutError" })],
    ["a lost reply", new TypeError("fetch failed")],
    ["a truncated reply", () => new Response("{", { status: 200 })],
  ])("never after %s: the scan may have been billed", async (_name, failure) => {
    const { sent } = serve((content) => (content === "a" ? failure : allow()))
    const results = await guard().scanMany(["a", "b"])
    expect(sent).toHaveLength(2)
    expect(results[0].error).toBeInstanceOf(GuardApiError)
    expect(results[1].decision?.allowed).toBe(true)
  })
})

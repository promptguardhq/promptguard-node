/** Writes a person must approve first: the refusal, the wait, and the retry. */

import { PromptGuard, PromptGuardError } from "../src/index"
import { json, mockFetch, rejection } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  jest.useRealTimers()
  global.fetch = originalFetch
})

const ROOT = "https://api.example.com/api/v1"
const APPROVAL_URL = "https://app.promptguard.co/dashboard/approvals/ap_1"
const EXPIRES = "2026-11-30T12:30:00Z"
const pg = new PromptGuard({ apiKey: "pg_test", baseUrl: ROOT, maxRetries: 2, retryDelay: 1 })

const required = (status = 403, code = "approval_required") =>
  json(status, {
    error: {
      code,
      type: code,
      message: "A person must approve this",
      doc_url: `https://docs.promptguard.co/production/error-handling#${code}`,
      approval_id: "ap_1",
      approval_url: APPROVAL_URL,
      expires_at: EXPIRES,
    },
  })

const approval = (status: string, retryAfter?: string) =>
  json(
    200,
    {
      id: "ap_1",
      status,
      change: { title: "Delete project", details: [{ some_key: 1 }] },
      approval_url: APPROVAL_URL,
      expires_at: EXPIRES,
    },
    retryAfter === undefined ? {} : { "Retry-After": retryAfter },
  )

const writes: Array<[string, (approvalId?: string) => Promise<unknown>]> = [
  ["projects.create", (approvalId) => pg.projects.create({ name: "n" }, { approvalId })],
  ["projects.delete", (approvalId) => pg.projects.delete("p1", { approvalId })],
  ["guardrails.update", (approvalId) => pg.guardrails.update("p1", {}, { approvalId })],
  ["overlays.apply", (approvalId) => pg.overlays.apply({ name: "n", delta: {} }, { approvalId })],
  ["api", (approvalId) => pg.api("PUT", "/projects/p1", { json: { a: 1 }, approvalId })],
]

describe.each(writes)("%s", (_name, write) => {
  test("a refusal names the approval to ask for", async () => {
    const calls = mockFetch(required())
    const err = await rejection<PromptGuardError>(write())
    expect(err).toBeInstanceOf(PromptGuardError)
    expect(err.code).toBe("approval_required")
    expect(err.approvalId).toBe("ap_1")
    expect(err.approvalUrl).toBe(APPROVAL_URL)
    expect(err.expiresAt).toBe(EXPIRES)
    expect(calls).toHaveLength(1)
    expect(calls[0].init.headers).not.toHaveProperty("PromptGuard-Approval")
  })

  test("the approved retry is the same request, with the approval", async () => {
    const calls = mockFetch(required(), json(200, {}))
    await rejection(write())
    await write("ap_1")
    expect(calls[1].init.headers["PromptGuard-Approval"]).toBe("ap_1")
    expect(calls[1].url).toBe(calls[0].url)
    expect(calls[1].init.method).toBe(calls[0].init.method)
    expect(calls[1].init.body).toBe(calls[0].init.body)
  })

  test("an approved write is not repeated when its reply is lost: it runs once", async () => {
    const calls = mockFetch(new TypeError("fetch failed"), json(200, {}))
    await rejection(write("ap_1"))
    expect(calls).toHaveLength(1)
  })
})

test("an approved write with an idempotency key may be repeated", async () => {
  const calls = mockFetch(new TypeError("fetch failed"), json(200, {}))
  await pg.api("PUT", "/x", { json: {}, approvalId: "ap_1", idempotencyKey: "k" })
  expect(calls).toHaveLength(2)
})

test.each(["approval_required", "approval_invalid"])(
  "%s is never retried, whatever its status",
  async (code) => {
    for (const status of [403, 429, 503]) {
      const calls = mockFetch(required(status, code))
      const err = await rejection<PromptGuardError>(pg.api("GET", "/x"))
      expect(err.code).toBe(code)
      expect(calls).toHaveLength(1)
    }
  },
)

test("other errors carry no approval, and a link only when it is a web URL", async () => {
  mockFetch(json(403, { error: { code: "scope_denied", approval_url: "javascript:x" } }))
  const err = await rejection<PromptGuardError>(pg.api("GET", "/x"))
  expect([err.approvalId, err.approvalUrl, err.expiresAt]).toEqual([
    undefined,
    undefined,
    undefined,
  ])
})

describe("get and cancel", () => {
  test("get", async () => {
    const calls = mockFetch(approval("pending", "5"))
    expect(await pg.approvals.get("ap_1")).toEqual({
      id: "ap_1",
      status: "pending",
      change: { title: "Delete project", details: [{ some_key: 1 }] },
      approvalUrl: APPROVAL_URL,
      expiresAt: EXPIRES,
    })
    expect(calls[0]).toMatchObject({ url: `${ROOT}/approvals/ap_1`, init: { method: "GET" } })
  })

  test("cancel", async () => {
    const calls = mockFetch(approval("cancelled"))
    expect(await pg.approvals.cancel("ap_1")).toMatchObject({ status: "cancelled" })
    expect(calls[0]).toMatchObject({
      url: `${ROOT}/approvals/ap_1/cancel`,
      init: { method: "POST" },
    })
  })

  test.each(["", ".."])("the id %j is refused", async (id) => {
    const calls = mockFetch(approval("pending"))
    for (const call of [pg.approvals.get(id), pg.approvals.cancel(id), pg.approvals.wait(id)]) {
      expect((await rejection<PromptGuardError>(call)).code).toBe("invalid_path")
    }
    expect(calls).toHaveLength(0)
  })
})

describe("wait", () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] })
  })

  /** Let real I/O-free work (a mocked response being read) finish. */
  const settle = async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r))
  }
  const advance = async (ms: number) => {
    await jest.advanceTimersByTimeAsync(ms)
    await settle()
  }

  test.each(["approved", "declined", "cancelled", "used", "expired"])(
    "resolves at once when it is already %s",
    async (status) => {
      const calls = mockFetch(approval(status))
      expect((await pg.approvals.wait("ap_1")).status).toBe(status)
      expect(calls).toHaveLength(1)
      expect(jest.getTimerCount()).toBe(0)
    },
  )

  test.each([
    ["as long as the server says", "7", 7],
    ["5 s when it does not say", undefined, 5],
    ["5 s when what it says is not a time", "soon", 5],
    ["at least 1 s", "0", 1],
    ["at most 60 s", "900", 60],
  ])("polls %s apart", async (_name, header, seconds) => {
    const calls = mockFetch(approval("pending", header), approval("approved"))
    const waiting = pg.approvals.wait("ap_1")
    await settle()
    expect(calls).toHaveLength(1)
    await advance(seconds * 1000 - 1)
    expect(calls).toHaveLength(1)
    await advance(1)
    expect((await waiting).status).toBe("approved")
    expect(calls).toHaveLength(2)
  })

  test("only ever reads the approval: it neither approves nor resends", async () => {
    const calls = mockFetch(approval("pending"), approval("pending"), approval("approved"))
    const waiting = pg.approvals.wait("ap_1")
    await settle()
    await advance(5000)
    await advance(5000)
    await waiting
    expect(calls.map((c) => [c.init.method, c.url])).toEqual(
      Array(3).fill(["GET", `${ROOT}/approvals/ap_1`]),
    )
    expect(calls.every((c) => !("PromptGuard-Approval" in c.init.headers))).toBe(true)
  })

  test("gives up after 30 minutes by default, naming the approval", async () => {
    mockFetch(approval("pending", "60"))
    const waiting = rejection<PromptGuardError>(pg.approvals.wait("ap_1"))
    await settle()
    for (let i = 0; i < 30; i++) await advance(60_000)
    const err = await waiting
    expect(err).toBeInstanceOf(PromptGuardError)
    expect(err.code).toBe("approval_wait_timeout")
    expect(err.approvalId).toBe("ap_1")
    expect(err.approvalUrl).toBe(APPROVAL_URL)
    expect(err.expiresAt).toBe(EXPIRES)
    expect(jest.getTimerCount()).toBe(0)
  })

  test("timeoutMs ends it in the middle of a delay", async () => {
    const calls = mockFetch(approval("pending", "60"))
    const waiting = rejection<PromptGuardError>(pg.approvals.wait("ap_1", { timeoutMs: 1500 }))
    await settle()
    await advance(1500)
    expect((await waiting).code).toBe("approval_wait_timeout")
    expect(calls).toHaveLength(1)
  })

  test("timeoutMs ends it in the middle of a poll", async () => {
    let signal: AbortSignal | null | undefined
    global.fetch = ((_url: string, init: RequestInit) => {
      signal = init.signal
      return new Promise(() => {})
    }) as unknown as typeof fetch
    const waiting = rejection<PromptGuardError>(pg.approvals.wait("ap_1", { timeoutMs: 1000 }))
    await settle()
    await advance(1000)
    expect((await waiting).code).toBe("approval_wait_timeout")
    expect(signal?.aborted).toBe(true)
  })

  test("a timeout longer than a timer can hold does not end it at once", async () => {
    mockFetch(approval("pending"), approval("approved"))
    const waiting = pg.approvals.wait("ap_1", { timeoutMs: Number.POSITIVE_INFINITY })
    await settle()
    await advance(5000)
    expect((await waiting).status).toBe("approved")
  })

  test.each([-1, Number.NaN])("timeoutMs %p is refused", async (timeoutMs) => {
    const calls = mockFetch(approval("approved"))
    expect(await rejection(pg.approvals.wait("ap_1", { timeoutMs }))).toBeInstanceOf(RangeError)
    expect(calls).toHaveLength(0)
  })

  test("an abort ends it", async () => {
    const calls = mockFetch(approval("pending"))
    const stop = new AbortController()
    const waiting = rejection<PromptGuardError>(pg.approvals.wait("ap_1", { signal: stop.signal }))
    await settle()
    stop.abort()
    expect((await waiting).code).toBe("approval_wait_aborted")
    expect(calls).toHaveLength(1)
    expect(jest.getTimerCount()).toBe(0)
  })

  test("a signal already aborted sends nothing", async () => {
    const calls = mockFetch(approval("approved"))
    const err = await rejection<PromptGuardError>(
      pg.approvals.wait("ap_1", { signal: AbortSignal.abort() }),
    )
    expect(err.code).toBe("approval_wait_aborted")
    expect(calls).toHaveLength(0)
  })

  test("the API's own error surfaces", async () => {
    mockFetch(json(404, { error: { code: "HTTP_ERROR", message: "Approval not found" } }))
    const err = await rejection<PromptGuardError>(pg.approvals.wait("ap_1"))
    expect(err.statusCode).toBe(404)
    expect(jest.getTimerCount()).toBe(0)
  })
})

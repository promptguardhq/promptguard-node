/** What an API error carries, read off the error each client throws. */

import { GuardApiError, GuardClient, PromptGuard, PromptGuardError } from "../src/index"
import { json, mockFetch, rejection, text } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  global.fetch = originalFetch
})

const proxyError = (...responses: Parameters<typeof mockFetch>) => {
  mockFetch(...responses)
  return rejection<PromptGuardError>(
    new PromptGuard({ apiKey: "pg_test", maxRetries: 0 }).security.scan("hi"),
  )
}

const guardError = (...responses: Parameters<typeof mockFetch>) => {
  mockFetch(...responses)
  return rejection<GuardApiError>(
    new GuardClient({ apiKey: "pg_test", maxRetries: 0 }).scan([{ role: "user", content: "hi" }]),
  )
}

const INVALID = {
  error: {
    message: "The request is invalid: body.messages.0.role: Field required",
    type: "invalid_request_error",
    code: "invalid_request",
    details: [{ type: "missing", loc: ["body", "messages", 0, "role"], msg: "Field required" }],
    error_id: "err-from-body",
    doc_url: "https://docs.promptguard.co/production/error-handling#invalid_request",
  },
}

const QUOTA = {
  error: {
    message: "Spent",
    type: "quota_exceeded",
    code: "monthly_quota_exceeded",
    retry_after: 1209600,
    resets_at: "2026-12-01T00:00:00Z",
    reactivate_url: "https://app.promptguard.co/dashboard/billing",
    on_demand_url: "https://app.promptguard.co/dashboard/on-demand",
  },
}

describe.each([
  ["PromptGuardError", proxyError],
  ["GuardApiError", guardError],
] as const)("%s", (_name, failWith) => {
  test("names the docs page, the field, the details and the request", async () => {
    const err = await failWith(json(422, INVALID, { "X-Request-ID": "req-1" }))
    expect(err.code).toBe("invalid_request")
    expect(err.statusCode).toBe(422)
    expect(err.docUrl).toBe(INVALID.error.doc_url)
    expect(err.details).toEqual(INVALID.error.details)
    expect(err.param).toBe("messages.0.role")
    expect(err.requestId).toBe("req-1")
    expect(err.body).toEqual(INVALID)
  })

  test("falls back to error_id when no X-Request-ID came back", async () => {
    expect((await failWith(json(422, INVALID))).requestId).toBe("err-from-body")
  })

  test("prefers the error's own param over the details", async () => {
    const body = { error: { ...INVALID.error, param: "X-Azure-Resource" } }
    expect((await failWith(json(400, body))).param).toBe("X-Azure-Resource")
  })

  test("keeps a loc that does not start with body whole", async () => {
    const body = { error: { code: "invalid_request", details: [{ loc: ["query", "limit"] }] } }
    expect((await failWith(json(422, body))).param).toBe("query.limit")
  })

  test("says when the quota resets and where to act, unclamped", async () => {
    const err = await failWith(json(429, QUOTA))
    expect(err.retryAfter).toBe(1209600)
    expect(err.resetsAt).toBe("2026-12-01T00:00:00Z")
    expect(err.reactivateUrl).toBe(QUOTA.error.reactivate_url)
    expect(err.onDemandUrl).toBe(QUOTA.error.on_demand_url)
  })

  test("reads the Retry-After header before the body", async () => {
    expect((await failWith(json(429, QUOTA, { "Retry-After": "7" }))).retryAfter).toBe(7)
  })

  test("reads a Retry-After date", async () => {
    const at = new Date(Date.now() + 90_000).toUTCString()
    const { retryAfter } = await failWith(json(429, QUOTA, { "Retry-After": at }))
    expect(retryAfter).toBeGreaterThan(80)
    expect(retryAfter).toBeLessThanOrEqual(90)
  })

  test("leaves every field undefined when the body says nothing", async () => {
    for (const response of [text(502, "<html>"), json(502, null), json(502, { error: {} })]) {
      const err = await failWith(response)
      expect(err.statusCode).toBe(502)
      for (const field of [
        "docUrl",
        "details",
        "param",
        "requestId",
        "retryAfter",
        "resetsAt",
        "reactivateUrl",
        "onDemandUrl",
      ] as const) {
        expect(err[field]).toBeUndefined()
      }
    }
  })

  test("passes on a link only when it is a web URL", async () => {
    const body = { error: { code: "x", doc_url: "javascript:alert(1)", reactivate_url: 5 } }
    const err = await failWith(json(400, body))
    expect(err.docUrl).toBeUndefined()
    expect(err.reactivateUrl).toBeUndefined()
  })

  test("reads a refusal that carries its code at the top level", async () => {
    const body = {
      code: "overlay_loosens_core_detectors",
      error: "overlay_loosens_core_detectors",
      message: "The overlay weakens protection",
      warnings: [{ kind: "loosen" }],
    }
    const err = await failWith(json(409, body))
    expect(err.code).toBe("overlay_loosens_core_detectors")
    expect(err.message).toContain("The overlay weakens protection")
    expect(err.body).toEqual(body)
  })

  test("does not print the body, which can echo content, when logged", async () => {
    const err = await failWith(json(400, { error: { code: "x", message: "m" }, echo: "secret" }))
    expect(Object.keys(err)).not.toContain("body")
  })
})

test("GuardApiError carries the type, and keeps its message and constructor", async () => {
  const err = await guardError(json(429, QUOTA))
  expect(err.type).toBe("quota_exceeded")
  expect(err.message).toMatch(/^Guard API returned 429: /)
  const plain = new GuardApiError("down", 503)
  expect(plain.statusCode).toBe(503)
  expect(plain.code).toBeUndefined()
  expect(new GuardApiError("down").statusCode).toBeUndefined()
})

test("PromptGuardError keeps its constructor", () => {
  const err = new PromptGuardError("m", "c", 400, { upgradeUrl: "https://u" })
  expect(err.upgradeUrl).toBe("https://u")
  expect(err.details).toBeUndefined()
  expect(err.dashboardUrl).toBeNull()
})

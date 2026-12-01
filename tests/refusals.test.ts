/**
 * Refusals a retry cannot fix: the API answers 429 (which is otherwise worth
 * retrying) with a code that says waiting does not help, often beside a
 * Retry-After of days. They surface at once, from both clients and from a call
 * auto-instrumentation patched.
 */

import { init, shutdown } from "../src/auto"
import { GuardApiError, GuardClient, PromptGuard, PromptGuardError } from "../src/index"
import { createPatchedMethod } from "../src/patches/base"
import { json, mockFetch, rejection, text } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  shutdown()
  global.fetch = originalFetch
})

const refused = (code: string, status = 429) =>
  json(
    status,
    { error: { message: "no", type: "quota_exceeded", code, retry_after: 1209600 } },
    { "Retry-After": "1209600" },
  )

const CODES = [
  "monthly_quota_exceeded",
  "spending_limit_exceeded",
  "api_key_request_cap_exceeded",
  "subscription_inactive",
  "upstream_spend_cap_reached",
  "bot_detected",
]

describe.each(CODES)("%s", (code) => {
  test("the proxy client refuses after one attempt", async () => {
    const calls = mockFetch(refused(code))
    const err = await rejection<PromptGuardError>(
      new PromptGuard({ apiKey: "pg_test" }).security.scan("hi"),
    )
    expect(err).toBeInstanceOf(PromptGuardError)
    expect(err.code).toBe(code)
    expect(calls).toHaveLength(1)
  })

  test("the Guard client refuses after one attempt", async () => {
    const calls = mockFetch(refused(code))
    const err = await rejection<GuardApiError>(
      new GuardClient({ apiKey: "pg_test" }).scan([{ role: "user", content: "hi" }]),
    )
    expect(err).toBeInstanceOf(GuardApiError)
    expect(err.statusCode).toBe(429)
    expect(err.message).toContain(code)
    expect(calls).toHaveLength(1)
  })

  test("an auto-instrumented call refuses after one attempt", async () => {
    const calls = mockFetch(refused(code))
    init({ apiKey: "pg_test", failOpen: false, silent: true })
    const provider = jest.fn()
    const patched = createPatchedMethod(provider, {
      framework: "test",
      extractMessages: () => ({ messages: [{ role: "user", content: "hi" }], model: "m" }),
    })
    await expect(patched()).rejects.toBeInstanceOf(GuardApiError)
    expect(calls).toHaveLength(1)
    expect(provider).not.toHaveBeenCalled()
  })
})

test("the code is honored on a 5xx too", async () => {
  const calls = mockFetch(refused("upstream_spend_cap_reached", 503))
  await rejection(new PromptGuard({ apiKey: "pg_test" }).security.scan("hi"))
  expect(calls).toHaveLength(1)
})

describe("a refusal that a retry can fix", () => {
  const ok = json(200, { decision: "allow", blocked: false })

  test("is retried by the proxy client", async () => {
    const calls = mockFetch(json(429, { error: { code: "rate_limit_exceeded" } }), ok)
    await new PromptGuard({ apiKey: "pg_test", retryDelay: 1 }).security.scan("hi")
    expect(calls).toHaveLength(2)
  })

  test("is retried by the Guard client", async () => {
    const calls = mockFetch(json(429, { error: { code: "rate_limit_exceeded" } }), ok)
    await new GuardClient({ apiKey: "pg_test", retryDelay: 1 }).scan([
      { role: "user", content: "hi" },
    ])
    expect(calls).toHaveLength(2)
  })

  test.each([
    ["a body that is not JSON", text(503, "<html>bad gateway</html>")],
    ["a JSON body that is not an object", json(503, null)],
    ["a body with no code", json(503, { error: "down" })],
  ])("is retried when it has %s", async (_name, response) => {
    const calls = mockFetch(response, ok)
    await new PromptGuard({ apiKey: "pg_test", retryDelay: 1 }).security.scan("hi")
    expect(calls).toHaveLength(2)
    const guardCalls = mockFetch(response, ok)
    await new GuardClient({ apiKey: "pg_test", retryDelay: 1 }).scan([
      { role: "user", content: "hi" },
    ])
    expect(guardCalls).toHaveLength(2)
  })
})

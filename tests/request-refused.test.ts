/**
 * A request the Guard API refuses (400, 413, 422) is never let through
 * unscanned. `failOpen` covers an unavailable Guard API; a refusal of the
 * request itself is not an outage, and letting it through would let a caller
 * pad a prompt past the Guard's limits to skip the scan.
 */

import { init, shutdown } from "../src/auto"
import { GuardApiError } from "../src/index"
import { createPatchedMethod } from "../src/patches/base"
import { json, mockFetch } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  shutdown()
  global.fetch = originalFetch
})

const refusal = (status: number) =>
  json(status, {
    error: { message: "too large", type: "invalid_request_error", code: "invalid_request" },
  })

function patchedCall(mode: "enforce" | "monitor" = "enforce") {
  init({ apiKey: "pg_test", failOpen: true, mode, silent: true, maxRetries: 0 })
  const provider = jest.fn().mockResolvedValue("model answer")
  const patched = createPatchedMethod(provider, {
    framework: "test",
    extractMessages: () => ({ messages: [{ role: "user", content: "hi" }], model: "m" }),
  })
  return { provider, patched }
}

describe.each([400, 413, 422])("a %i from the Guard API", (status) => {
  test("is a refused request, not an outage", () => {
    expect(new GuardApiError("x", status).requestRefused).toBe(true)
  })

  test.each(["enforce", "monitor"] as const)(
    "stops the call with failOpen=true in %s mode",
    async (mode) => {
      mockFetch(refusal(status))
      const { provider, patched } = patchedCall(mode)
      await expect(patched()).rejects.toBeInstanceOf(GuardApiError)
      expect(provider).not.toHaveBeenCalled()
    },
  )
})

describe.each([undefined, 429, 500, 503])("a %s from the Guard API", (status) => {
  test("is an outage, so failOpen still applies", () => {
    expect(new GuardApiError("x", status).requestRefused).toBe(false)
  })
})

test("a Guard 503 still fails open", async () => {
  mockFetch(json(503, { error: { code: "service_unavailable" } }))
  const { provider, patched } = patchedCall()
  await expect(patched()).resolves.toBe("model answer")
  expect(provider).toHaveBeenCalledTimes(1)
})

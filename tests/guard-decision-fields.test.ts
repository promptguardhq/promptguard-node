/** What a decision carries beyond the verdict, as a caller of `scan()` sees it. */

import { GuardClient, type GuardDecision } from "../src/index"
import { json, mockFetch } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  global.fetch = originalFetch
})

async function scanned(body: Record<string, unknown>): Promise<GuardDecision> {
  mockFetch(json(200, body))
  return new GuardClient({ apiKey: "pg_test" }).scan([{ role: "user", content: "hi" }])
}

const FULL = {
  decision: "allow",
  event_id: "evt-1",
  dashboard_url: "https://app.promptguard.co/e/1",
  confidence: 0.4,
  threat_type: null,
  reason: "An attachment was not read",
  flagged: true,
  detectors_agreeing: 2,
  basis: "detectors",
  threats: [],
  latency_ms: 3,
  unscanned: [{ index: 0, reason: "url_only", detail: "url_only" }],
  unavailable: [{ detector: "jailbreak_judge", reason: "llm_judge_not_configured" }],
  skipped: [{ type: "email", reason: "reserved_domain" }],
  billed_tokens: 12,
  entitlement: {
    plan: "free",
    seats: 1,
    scans_used: 5,
    scan_allowance: 100,
    mode: "full",
    as_of: "2026-11-30T00:00:00Z",
  },
  a_field_newer_than_this_sdk: 1,
}

test("an allow says which parts were never read, and why it was decided", async () => {
  const decision = await scanned(FULL)
  expect(decision.allowed).toBe(true)
  expect(decision.unscanned).toEqual([{ index: 0, reason: "url_only", detail: "url_only" }])
  expect(decision.unavailable[0].detector).toBe("jailbreak_judge")
  expect(decision.skipped).toEqual([{ type: "email", reason: "reserved_domain" }])
  expect(decision.reason).toBe("An attachment was not read")
  expect(decision.flagged).toBe(true)
  expect(decision.basis).toBe("detectors")
  expect(decision.detectorsAgreeing).toBe(2)
  expect(decision.billedTokens).toBe(12)
  expect(decision.dashboardUrl).toBe("https://app.promptguard.co/e/1")
  expect(decision.entitlement).toEqual({
    plan: "free",
    seats: 1,
    scansUsed: 5,
    scanAllowance: 100,
    mode: "full",
    asOf: "2026-11-30T00:00:00Z",
  })
})

test("raw is the response as sent, fields newer than the SDK included", async () => {
  expect((await scanned(FULL)).raw).toEqual(FULL)
})

test("an Engine that sends none of them leaves each one empty", async () => {
  const decision = await scanned({ decision: "allow", event_id: "e", confidence: 0 })
  expect(decision.reason).toBeUndefined()
  expect(decision.flagged).toBe(false)
  expect(decision.unscanned).toEqual([])
  expect(decision.unavailable).toEqual([])
  expect(decision.skipped).toEqual([])
  expect(decision.basis).toBeUndefined()
  expect(decision.detectorsAgreeing).toBeUndefined()
  expect(decision.billedTokens).toBeUndefined()
  expect(decision.entitlement).toBeNull()
  expect(decision.raw).not.toHaveProperty("unscanned")
})

test("null fields are read as not sent", async () => {
  const decision = await scanned({
    decision: "allow",
    reason: null,
    basis: null,
    unscanned: null,
    entitlement: null,
  })
  expect(decision.reason).toBeUndefined()
  expect(decision.basis).toBeUndefined()
  expect(decision.unscanned).toEqual([])
  expect(decision.entitlement).toBeNull()
})

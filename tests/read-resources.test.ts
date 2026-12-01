/** Reading projects, guardrails, usage, events, alerts and the audit trail. */

import { PromptGuard, PromptGuardError } from "../src/index"
import { json, mockFetch, rejection } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  global.fetch = originalFetch
})

const ROOT = "https://api.example.com/api/v1"
const pg = new PromptGuard({ apiKey: "pg_test", baseUrl: ROOT, maxRetries: 0 })

const PROJECT = {
  id: "p1",
  name: "support",
  description: null,
  fail_mode: "open",
  use_case: "default",
  strictness_level: "moderate",
  zero_retention: false,
  created_at: "2026-11-30T00:00:00Z",
}

describe("projects", () => {
  test("list", async () => {
    const calls = mockFetch(json(200, [PROJECT]))
    const projects = await pg.projects.list()
    expect(calls[0].url).toBe(`${ROOT}/projects`)
    expect(projects[0]).toEqual({
      id: "p1",
      name: "support",
      description: null,
      failMode: "open",
      useCase: "default",
      strictnessLevel: "moderate",
      zeroRetention: false,
      createdAt: "2026-11-30T00:00:00Z",
    })
  })

  test("get", async () => {
    const calls = mockFetch(json(200, PROJECT))
    expect((await pg.projects.get("p1")).failMode).toBe("open")
    expect(calls[0].url).toBe(`${ROOT}/projects/p1`)
  })

  test("get keeps an id inside its path segment", async () => {
    const calls = mockFetch(json(200, PROJECT))
    await pg.projects.get("a/b?c#d")
    expect(calls[0].url).toBe(`${ROOT}/projects/a%2Fb%3Fc%23d`)
  })

  test.each(["", "  ", "..", "../api-keys", undefined, null])("get(%j) is refused", async (id) => {
    const calls = mockFetch(json(200, PROJECT))
    const err = await rejection<PromptGuardError>(pg.projects.get(id as unknown as string))
    expect(err).toBeInstanceOf(PromptGuardError)
    expect(calls).toHaveLength(0)
  })
})

test("guardrails.get returns the configuration as the API writes it", async () => {
  const guardrails = { pii_detection: { enabled: true, mode: "redact" } }
  const calls = mockFetch(json(200, { guardrails }))
  expect(await pg.guardrails.get("p1")).toEqual({ guardrails })
  expect(calls[0].url).toBe(`${ROOT}/projects/p1/guardrails`)
})

test("usage.stats", async () => {
  const calls = mockFetch(
    json(200, { has_subscription: true, plan: "pro", used_this_month: 3, credit_usd: null }),
  )
  expect(await pg.usage.stats()).toEqual({
    hasSubscription: true,
    plan: "pro",
    usedThisMonth: 3,
    creditUsd: null,
  })
  expect(calls[0].url).toBe(`${ROOT}/usage/stats`)
})

describe.each([
  ["events", "interactions"],
  ["alerts", "alerts"],
  ["auditEvents", "audit-events"],
] as const)("%s", (resource, path) => {
  const page = (ids: string[], next: string | null, more: boolean) =>
    json(200, {
      organization_id: "org",
      organization_name: null,
      events: ids.map((id) => ({ event_id: id, details: { old_role: "admin" } })),
      next_cursor: next,
      has_more: more,
    })

  const collect = async (filters?: Parameters<typeof pg.events.iter>[0]) => {
    const ids: string[] = []
    for await (const record of pg[resource].iter(filters)) ids.push(record.eventId)
    return ids
  }

  test("list returns one page and its cursor", async () => {
    const calls = mockFetch(page(["a"], "c1", true))
    const result = await pg[resource].list({ since: new Date(0), until: "2026-12-01", limit: 2 })
    expect(result).toMatchObject({
      organizationId: "org",
      organizationName: null,
      nextCursor: "c1",
      hasMore: true,
    })
    expect(result.events).toEqual([{ eventId: "a", details: { old_role: "admin" } }])
    const url = new URL(calls[0].url)
    expect(url.pathname).toBe(`/api/v1/${path}`)
    expect(Object.fromEntries(url.searchParams)).toEqual({
      since: "1970-01-01T00:00:00.000Z",
      until: "2026-12-01",
      limit: "2",
    })
  })

  test("iter follows the cursor until no page is ready", async () => {
    const calls = mockFetch(
      page(["a", "b"], "c1", true),
      page([], "c2", true),
      page(["c"], "c3", false),
    )
    expect(await collect({ since: "2026-11-01", until: "2026-12-01", limit: 2 })).toEqual([
      "a",
      "b",
      "c",
    ])
    expect(calls.map((c) => Object.fromEntries(new URL(c.url).searchParams))).toEqual([
      { since: "2026-11-01", until: "2026-12-01", limit: "2" },
      { cursor: "c1", until: "2026-12-01", limit: "2" },
      { cursor: "c2", until: "2026-12-01", limit: "2" },
    ])
  })

  test("iter starts from a stored cursor", async () => {
    const calls = mockFetch(page(["z"], "c9", false))
    expect(await collect({ cursor: "c8" })).toEqual(["z"])
    expect(new URL(calls[0].url).search).toBe("?cursor=c8")
  })

  test.each([
    ["no cursor", null],
    ["the same cursor", "c1"],
  ])("iter stops when a page claims more but gives %s", async (_name, next) => {
    const calls = mockFetch(page(["a"], "c1", true), page(["b"], next, true))
    expect(await collect()).toEqual(["a", "b"])
    expect(calls).toHaveLength(2)
  })

  test("iter reads no further than the caller does", async () => {
    const calls = mockFetch(page(["a", "b"], "c1", true))
    for await (const _ of pg[resource].iter()) break
    expect(calls).toHaveLength(1)
  })

  test("iter surfaces the API's refusal", async () => {
    mockFetch(json(403, { error: { message: "no", code: "scope_denied" } }))
    const err = await rejection<PromptGuardError>(collect())
    expect(err.code).toBe("scope_denied")
  })
})

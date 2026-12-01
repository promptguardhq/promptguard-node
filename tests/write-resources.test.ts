/** Creating, deleting and changing: projects, guardrails, overlays, MCP pins. */

import { PromptGuard, PromptGuardError } from "../src/index"
import { empty, json, mockFetch, rejection } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  global.fetch = originalFetch
})

const ROOT = "https://api.example.com/api/v1"
const pg = new PromptGuard({ apiKey: "pg_test", baseUrl: ROOT, maxRetries: 2, retryDelay: 1 })
const sent = (call: { init: RequestInit }) => JSON.parse(String(call.init.body))

describe("projects", () => {
  test("create sends only what was given, in the wire's casing", async () => {
    const calls = mockFetch(json(200, { id: "p1", name: "bot", fail_mode: "closed" }))
    const project = await pg.projects.create({ name: "bot", failMode: "closed" })
    expect(project).toMatchObject({ id: "p1", failMode: "closed" })
    expect(calls[0]).toMatchObject({ url: `${ROOT}/projects`, init: { method: "POST" } })
    expect(sent(calls[0])).toEqual({ name: "bot", fail_mode: "closed" })
  })

  test("create sends every option", async () => {
    const calls = mockFetch(json(200, {}))
    await pg.projects.create({
      name: "bot",
      description: "d",
      failMode: "open",
      useCase: "support",
      strictnessLevel: "strict",
    })
    expect(sent(calls[0])).toEqual({
      name: "bot",
      description: "d",
      fail_mode: "open",
      use_case: "support",
      strictness_level: "strict",
    })
  })

  test("create is not repeated when the reply is lost, and sends no idempotency key", async () => {
    const calls = mockFetch(new TypeError("fetch failed"))
    await rejection(pg.projects.create({ name: "bot" }))
    expect(calls).toHaveLength(1)
    expect(calls[0].init.headers).not.toHaveProperty("Idempotency-Key")
  })

  test("delete resolves on the 204, after one call", async () => {
    const calls = mockFetch(empty(204))
    await expect(pg.projects.delete("p1")).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ url: `${ROOT}/projects/p1`, init: { method: "DELETE" } })
  })

  test("delete refuses an empty id", async () => {
    const calls = mockFetch(empty(204))
    expect(await rejection(pg.projects.delete(""))).toBeInstanceOf(PromptGuardError)
    expect(calls).toHaveLength(0)
  })
})

test("guardrails.update sends back what get returned", async () => {
  const config = { prompt_injection: { level: "strict" as const }, a_newer_one: { x: 1 } }
  const calls = mockFetch(json(200, { guardrails: config }))
  const { guardrails } = await pg.guardrails.get("p1")
  expect((await pg.guardrails.update("p1", guardrails)).guardrails).toEqual(config)
  expect(calls[1]).toMatchObject({
    url: `${ROOT}/projects/p1/guardrails`,
    init: { method: "PUT" },
  })
  expect(sent(calls[1])).toEqual({ guardrails: config })
})

describe("overlays", () => {
  const delta = { detection_levels: { prompt_injection: "strict" }, add_blocked_domains: ["x.co"] }

  test("preview", async () => {
    const calls = mockFetch(
      json(200, {
        total: 1,
        counts: { would_block: 1 },
        blocked_base: 0,
        blocked_candidate: 1,
        warnings: [],
        examples: {
          would_block: [{ text_preview: "hi", base_decision: "allow", candidate_confidence: 1 }],
        },
      }),
    )
    const report = await pg.overlays.preview({
      delta,
      sample: { kind: "inline", texts: ["hi"] },
      maxExamples: 3,
      projectId: "p1",
    })
    expect(calls[0].url).toBe(`${ROOT}/overlays/preview`)
    expect(sent(calls[0])).toEqual({
      delta,
      sample: { kind: "inline", texts: ["hi"] },
      max_examples: 3,
      project_id: "p1",
    })
    expect(report).toEqual({
      total: 1,
      counts: { would_block: 1 },
      blockedBase: 0,
      blockedCandidate: 1,
      warnings: [],
      examples: {
        would_block: [{ textPreview: "hi", baseDecision: "allow", candidateConfidence: 1 }],
      },
    })
  })

  test("apply", async () => {
    const calls = mockFetch(json(200, { id: "o1", version: 2, project_id: "p1", warnings: [] }))
    const overlay = await pg.overlays.apply({ name: "tighten", delta, projectId: "p1" })
    expect(overlay).toMatchObject({ id: "o1", version: 2, projectId: "p1" })
    expect(calls[0].url).toBe(`${ROOT}/overlays/apply`)
    expect(sent(calls[0])).toEqual({ name: "tighten", delta, project_id: "p1" })
  })

  test("apply acknowledges a loosening only when told to", async () => {
    const calls = mockFetch(
      json(409, {
        code: "overlay_loosens_core_detectors",
        error: "overlay_loosens_core_detectors",
        warnings: [{ kind: "disabled" }],
      }),
      json(200, {}),
    )
    const err = await rejection<PromptGuardError>(pg.overlays.apply({ name: "n", delta }))
    expect(err.code).toBe("overlay_loosens_core_detectors")
    expect(err.body).toMatchObject({ warnings: [{ kind: "disabled" }] })
    await pg.overlays.apply({ name: "n", delta, acknowledgeLoosening: true })
    expect(sent(calls[1]).acknowledge_loosening).toBe(true)
  })
})

test("mcp.scanManifest sends the tools as the server returned them", async () => {
  const calls = mockFetch(
    json(200, {
      sha256: "abc",
      ok: true,
      findings: [{ code: "W021", details: { some_key: 1 } }],
      tools: [],
      incomplete: false,
      unscanned_tools: ["t2"],
    }),
  )
  const tools = [
    { name: "t1", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
  ]
  const result = await pg.mcp.scanManifest({
    tools,
    pin: "abc",
    otherServers: [{ name: "s", tools: [{ name: "t1" }] }],
  })
  expect(calls[0].url).toBe(`${ROOT}/mcp/manifest-scan`)
  expect(sent(calls[0])).toEqual({
    tools,
    pin: "abc",
    other_servers: [{ name: "s", tools: [{ name: "t1" }] }],
  })
  expect(result.unscannedTools).toEqual(["t2"])
  expect(result.findings[0].details).toEqual({ some_key: 1 })
})

/** `client.api()`: any `/api/v1` path, on the root beside the proxy URL. */

import { PromptGuard, PromptGuardError } from "../src/index"
import { empty, json, mockFetch, rejection, text } from "./support/http"

const originalFetch = global.fetch
afterEach(() => {
  global.fetch = originalFetch
})

const client = (baseUrl = "https://api.example.com/api/v1", maxRetries = 2) =>
  new PromptGuard({ apiKey: "pg_test", baseUrl, maxRetries, retryDelay: 1 })

describe("where a call goes", () => {
  test.each([
    ["https://api.example.com/api/v1"],
    ["https://api.example.com/api/v1/"],
    ["https://api.example.com/api/v1/proxy"],
    ["https://api.example.com/api/v1/proxy/"],
  ])("base URL %s", async (baseUrl) => {
    const calls = mockFetch(json(200, []))
    const pg = client(baseUrl)
    await pg.api("GET", "/projects")
    expect(calls[0].url).toBe("https://api.example.com/api/v1/projects")
    expect(pg.apiRoot).toBe("https://api.example.com/api/v1")
    expect(pg.baseUrl).toMatch(/\/api\/v1\/proxy$/)
  })

  test("the default is the public API", () => {
    const before = process.env.PROMPTGUARD_BASE_URL
    Reflect.deleteProperty(process.env, "PROMPTGUARD_BASE_URL")
    try {
      expect(new PromptGuard({ apiKey: "pg_test" }).apiRoot).toBe(
        "https://api.promptguard.co/api/v1",
      )
    } finally {
      if (before !== undefined) process.env.PROMPTGUARD_BASE_URL = before
    }
  })

  test.each(["projects", "/projects", "/api/v1/projects"])("the path %s", async (path) => {
    const calls = mockFetch(json(200, []))
    await client().api("get", path)
    expect(calls[0].url).toBe("https://api.example.com/api/v1/projects")
    expect(calls[0].init.method).toBe("GET")
  })

  test("a base URL's own query string stays, beside the call's", async () => {
    const calls = mockFetch(json(200, []))
    await client("https://gw.example.com/api/v1?tenant=a").api("GET", "/projects", {
      query: { limit: 5 },
    })
    expect(calls[0].url).toBe("https://gw.example.com/api/v1/projects?tenant=a&limit=5")
  })

  test("request() still goes to the proxy", async () => {
    const calls = mockFetch(json(200, {}))
    await client().request("GET", "/models")
    expect(calls[0].url).toBe("https://api.example.com/api/v1/proxy/models")
  })
})

describe("what a call sends", () => {
  test("the key, the SDK headers, JSON and the query", async () => {
    const calls = mockFetch(json(200, { ok: true }))
    const since = new Date("2026-11-30T00:00:00Z")
    const result = await client().api<{ ok: boolean }>("POST", "/things", {
      json: { a: 1 },
      query: { since, flag: false, n: 0, none: undefined, nil: null, many: ["x", "y"] },
    })
    expect(result.ok).toBe(true)
    const { url, init } = calls[0]
    expect(new URL(url).search).toBe(
      "?since=2026-11-30T00%3A00%3A00.000Z&flag=false&n=0&many=x&many=y",
    )
    expect(init.headers["X-API-Key"]).toBe("pg_test")
    expect(init.headers["X-PromptGuard-SDK"]).toBe("node")
    expect(init.body).toBe('{"a":1}')
  })

  test("an idempotency key only when one is given", async () => {
    const calls = mockFetch(json(200, {}))
    await client().api("POST", "/things", { json: {} })
    await client().api("POST", "/things", { json: {}, idempotencyKey: "k-1" })
    expect(calls[0].init.headers).not.toHaveProperty("Idempotency-Key")
    expect(calls[1].init.headers["Idempotency-Key"]).toBe("k-1")
  })
})

describe("a path that would leave /api/v1", () => {
  test.each([
    "https://evil.example.com/steal",
    "HTTPS://evil.example.com",
    "//evil.example.com/steal",
    "/\\evil.example.com",
    "javascript:alert(1)",
    "/../internal",
    "/projects/../../internal",
    "/projects/..",
    "/./projects",
    "/%2e%2e/internal",
    "/.%2E/internal",
    "/%252e%252e/internal",
    "/projects/..%2f..%2finternal",
    "/projects/..%5c..%5cinternal",
    "/projects/.\t./internal",
    "/projects\n",
    "/projects?x=1",
    "/projects#x",
    "/%zz",
    "/projects//x",
    "/api/v1/../internal",
    "",
    "/",
  ])("%j is refused before anything is sent", async (path) => {
    const calls = mockFetch(json(200, {}))
    const err = await rejection<PromptGuardError>(client().api("GET", path))
    expect(err).toBeInstanceOf(PromptGuardError)
    expect(err.code).toBe("invalid_path")
    expect(calls).toHaveLength(0)
  })

  test("a redirect is an error, so the key never follows it to another host", async () => {
    const calls = mockFetch(empty(307, { location: "https://evil.example.com/" }))
    const err = await rejection<PromptGuardError>(client().api("GET", "/projects"))
    expect(err.statusCode).toBe(307)
    expect(err.code).toBe("unexpected_redirect")
    expect(calls).toHaveLength(1)
    expect(calls[0].init.redirect).toBe("manual")
  })
})

describe("what a call returns", () => {
  test("undefined for a 204, after one attempt", async () => {
    const calls = mockFetch(empty(204))
    await expect(client().api("DELETE", "/projects/p1")).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
  })

  test("undefined for a 204 from request() too", async () => {
    const calls = mockFetch(empty(204))
    await expect(client().request("DELETE", "/x")).resolves.toBeUndefined()
    expect(calls).toHaveLength(1)
  })

  test("the typed error the rest of the client throws", async () => {
    mockFetch(json(403, { error: { message: "no", code: "scope_denied" } }))
    const err = await rejection<PromptGuardError>(client().api("GET", "/projects"))
    expect(err).toBeInstanceOf(PromptGuardError)
    expect(err.code).toBe("scope_denied")
  })
})

describe("retries", () => {
  const down = json(503, { error: { code: "detection_unavailable" } })
  const lost = new TypeError("fetch failed")
  const ok = json(200, {})

  test.each(["GET", "PUT", "DELETE"])("%s is retried on a 5xx or a lost reply", async (method) => {
    const calls = mockFetch(down, lost, ok)
    await client().api(method, "/x")
    expect(calls).toHaveLength(3)
  })

  test.each([
    ["a 5xx", down],
    ["a lost reply", lost],
    ["a truncated reply", text(200, "{")],
  ])("POST is not repeated after %s: it may have been done", async (_name, first) => {
    const calls = mockFetch(first, ok)
    await rejection(client().api("POST", "/x", { json: {} }))
    expect(calls).toHaveLength(1)
  })

  test("POST is retried after a rate limit, which refused it", async () => {
    const calls = mockFetch(json(429, { error: { code: "rate_limit_exceeded" } }), ok)
    await client().api("POST", "/x", { json: {} })
    expect(calls).toHaveLength(2)
  })

  test("POST is retried like a GET when the caller gave an idempotency key", async () => {
    const calls = mockFetch(down, lost, ok)
    await client().api("POST", "/x", { json: {}, idempotencyKey: "k" })
    expect(calls).toHaveLength(3)
    expect(calls.every((c) => c.init.headers["Idempotency-Key"] === "k")).toBe(true)
  })
})

/** Building a client from the environment alone. */

import {
  GuardClient,
  type GuardClientConfig,
  PromptGuard,
  PromptGuardCallbackHandler,
  type PromptGuardConfig,
  PromptGuardError,
} from "../src/index"
import { json, mockFetch } from "./support/http"

const NAMES = ["PROMPTGUARD_API_KEY", "PROMPTGUARD_BASE_URL"] as const
const saved = NAMES.map((name) => [name, process.env[name]] as const)
const originalFetch = global.fetch

beforeEach(() => {
  for (const name of NAMES) Reflect.deleteProperty(process.env, name)
})
afterEach(() => {
  global.fetch = originalFetch
  for (const [name, value] of saved) {
    if (value === undefined) Reflect.deleteProperty(process.env, name)
    else process.env[name] = value
  }
})

const ok = json(200, { decision: "allow", blocked: false })
const messages = [{ role: "user", content: "hi" }]

describe("with PROMPTGUARD_API_KEY set", () => {
  beforeEach(() => {
    process.env.PROMPTGUARD_API_KEY = "pg_test_env"
  })

  test("new PromptGuard() needs no argument", async () => {
    const calls = mockFetch(ok)
    await new PromptGuard().security.scan("hi")
    expect(calls[0].init.headers["X-API-Key"]).toBe("pg_test_env")
  })

  test("new GuardClient() needs no argument", async () => {
    const calls = mockFetch(ok)
    await new GuardClient().scan(messages)
    expect(calls[0].init.headers["X-API-Key"]).toBe("pg_test_env")
    expect(calls[0].url).toBe("https://api.promptguard.co/api/v1/guard")
  })

  test("new PromptGuardCallbackHandler() needs no argument", () => {
    expect(() => new PromptGuardCallbackHandler()).not.toThrow()
  })

  test("an explicit key wins", async () => {
    const calls = mockFetch(ok)
    await new PromptGuard({ apiKey: "pg_test_arg" }).security.scan("hi")
    await new GuardClient({ apiKey: "pg_test_arg" }).scan(messages)
    expect(calls.map((c) => c.init.headers["X-API-Key"])).toEqual(["pg_test_arg", "pg_test_arg"])
  })

  test("both configurations may leave the key out", () => {
    const proxy: PromptGuardConfig = { maxRetries: 0 }
    const guard: GuardClientConfig = { maxRetries: 0 }
    expect(() => [new PromptGuard(proxy), new GuardClient(guard)]).not.toThrow()
  })
})

test("GuardClient reads PROMPTGUARD_BASE_URL, and an explicit baseUrl wins", async () => {
  process.env.PROMPTGUARD_BASE_URL = "https://self-hosted.example.com/api/v1"
  const calls = mockFetch(ok)
  await new GuardClient({ apiKey: "pg_test" }).scan(messages)
  await new GuardClient({ apiKey: "pg_test", baseUrl: "https://other.example.com/api/v1" }).scan(
    messages,
  )
  expect(calls.map((c) => c.url)).toEqual([
    "https://self-hosted.example.com/api/v1/guard",
    "https://other.example.com/api/v1/guard",
  ])
})

test.each([
  ["PromptGuard", () => new PromptGuard()],
  ["GuardClient", () => new GuardClient()],
])("%s refuses to start with no key anywhere", (_name, build) => {
  expect(build).toThrow(PromptGuardError)
  try {
    build()
  } catch (err) {
    expect((err as PromptGuardError).code).toBe("missing_api_key")
  }
})

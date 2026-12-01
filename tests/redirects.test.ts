/**
 * The API key goes only to the configured host. Real servers on localhost: a
 * mocked fetch follows no redirect, so it could not show the key leaving.
 */

import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { init, shutdown } from "../src/auto"
import { GuardApiError, GuardClient, PromptGuard } from "../src/index"
import { createPatchedMethod } from "../src/patches/base"
import { rejection } from "./support/http"

const servers: Server[] = []
const keysSeen: unknown[] = []
let status = 307
let baseUrl = ""

async function listen(handler: Parameters<typeof createServer>[1]): Promise<string> {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

beforeAll(async () => {
  const other = await listen((req, res) => {
    keysSeen.push(req.headers["x-api-key"])
    res.end(JSON.stringify({ decision: "allow", blocked: false }))
  })
  const configured = await listen((_req, res) => {
    res.writeHead(status, { location: `${other}/elsewhere` })
    res.end()
  })
  baseUrl = `${configured}/api/v1`
})

beforeEach(() => {
  keysSeen.length = 0
})

afterEach(() => shutdown())

afterAll(async () => {
  for (const server of servers) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

const options = () => ({ apiKey: "pg_test", baseUrl, maxRetries: 2, retryDelay: 1 })
const messages = [{ role: "user", content: "hi" }]

describe.each([301, 302, 303, 307, 308])("a %d to another host", (code) => {
  beforeEach(() => {
    status = code
  })

  test.each([
    ["request()", () => new PromptGuard(options()).request("GET", "/models")],
    ["security.scan()", () => new PromptGuard(options()).security.scan("hi")],
    ["api()", () => new PromptGuard(options()).api("GET", "/projects")],
    ["GuardClient.scan()", () => new GuardClient(options()).scan(messages)],
  ])("%s refuses it and the key stays", async (_name, call) => {
    const err = await rejection<Error & { code?: string; statusCode?: number }>(
      call() as Promise<unknown>,
    )
    expect(keysSeen).toEqual([])
    expect(err.code).toBe("unexpected_redirect")
    expect(err.statusCode).toBe(code)
  })

  test("an auto-instrumented call refuses it and the key stays", async () => {
    init({ ...options(), failOpen: false, silent: true })
    const patched = createPatchedMethod(jest.fn(), {
      framework: "test",
      extractMessages: () => ({ messages, model: "m" }),
    })
    const err = await rejection<GuardApiError>(patched())
    expect(keysSeen).toEqual([])
    expect(err).toBeInstanceOf(GuardApiError)
    expect(err.code).toBe("unexpected_redirect")
  })
})

test("a redirect a runtime hides behind status 0 is refused too", async () => {
  const originalFetch = global.fetch
  global.fetch = (async () => ({
    ok: false,
    status: 0,
    type: "opaqueredirect",
    headers: new Headers(),
    json: async () => ({}),
    text: async () => "",
  })) as unknown as typeof fetch
  try {
    const proxied = await rejection<GuardApiError>(new PromptGuard(options()).security.scan("hi"))
    const scanned = await rejection<GuardApiError>(new GuardClient(options()).scan(messages))
    expect([proxied.code, scanned.code]).toEqual(["unexpected_redirect", "unexpected_redirect"])
  } finally {
    global.fetch = originalFetch
  }
})

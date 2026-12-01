/** `client.apiKeys`: list, create and delete. */

import { PromptGuard } from "../src/index"

const originalFetch = global.fetch
afterEach(() => {
  global.fetch = originalFetch
})

const client = (maxRetries = 0) =>
  new PromptGuard({
    apiKey: "pg_test",
    baseUrl: "https://test.promptguard.co/api/v1",
    maxRetries,
    retryDelay: 1,
  })

function answer(status: number, body?: unknown) {
  global.fetch = jest
    .fn()
    .mockImplementation(async () =>
      status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify(body), { status }),
    )
}

const lastCall = () => (global.fetch as jest.Mock).mock.calls.slice(-1)[0]

const LISTED = {
  id: "key-1",
  name: "batch",
  prefix: "pg_live_abc",
  key: null,
  project_id: "p1",
  project_name: "gateway",
  permissions: ["scan:write"],
  is_active: true,
  last_used_at: null,
  expires_at: null,
  created_at: "2026-11-30T00:00:00Z",
  monthly_request_cap: 500,
  requests_this_month: 3,
}
const MADE = {
  key: "pg_live_secret",
  id: "key-1",
  name: "batch",
  prefix: "pg_live_abc",
  project_id: "p1",
  project_name: "gateway",
  organization_id: "o1",
  organization_name: "Acme",
  permissions: ["scan:write"],
  expires_at: "2026-12-31T00:00:00.000Z",
}

test("list reads the keys, camelCased, with no secret", async () => {
  answer(200, [LISTED])
  const [key] = await client().apiKeys.list()
  expect(key).toMatchObject({ projectName: "gateway", monthlyRequestCap: 500, isActive: true })
  expect(key).not.toHaveProperty("key")
  expect(String(lastCall()[0])).toBe("https://test.promptguard.co/api/v1/api-keys")
})

test("create sends what it is given and nothing else", async () => {
  answer(200, MADE)
  const key = await client().apiKeys.create({
    name: "batch",
    permissions: ["scan:write"],
    expiresAt: new Date("2026-12-31T00:00:00Z"),
    monthlyRequestCap: 500,
  })
  expect(key).toMatchObject({ key: "pg_live_secret", organizationName: "Acme" })
  expect(JSON.parse(lastCall()[1].body)).toEqual({
    name: "batch",
    permissions: ["scan:write"],
    expires_at: "2026-12-31T00:00:00.000Z",
    monthly_request_cap: 500,
  })
})

test("create needs its scopes named", async () => {
  answer(200, MADE)
  await expect(client().apiKeys.create({ name: "batch", permissions: [] })).rejects.toThrow(
    "permissions",
  )
  expect(global.fetch).not.toHaveBeenCalled()
})

test("create is never sent twice after a failure that may have made a key", async () => {
  const params = { name: "batch", permissions: ["scan:write"] }
  global.fetch = jest.fn().mockRejectedValue(new TypeError("fetch failed"))
  await expect(client(3).apiKeys.create(params)).rejects.toThrow()
  expect(global.fetch).toHaveBeenCalledTimes(1)

  answer(503, { error: { message: "down", code: "x" } })
  await expect(client(3).apiKeys.create(params)).rejects.toThrow()
  expect(global.fetch).toHaveBeenCalledTimes(1)
})

test("delete takes the empty answer, and an approval", async () => {
  answer(204)
  await expect(client().apiKeys.delete("key/1", { approvalId: "a1" })).resolves.toBeUndefined()
  expect(String(lastCall()[0])).toMatch(/\/api-keys\/key%2F1$/)
  expect(lastCall()[1].method).toBe("DELETE")
  expect(lastCall()[1].headers["PromptGuard-Approval"]).toBe("a1")
})

test("delete of no key sends nothing that could be the collection", async () => {
  answer(204)
  await expect(client().apiKeys.delete(" ")).rejects.toThrow()
  expect(global.fetch).not.toHaveBeenCalled()
})

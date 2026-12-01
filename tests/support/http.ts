/** Stand-ins for the API: real `Response` objects behind a mocked `fetch`. */

export interface Call {
  url: string
  init: RequestInit & { headers: Record<string, string> }
}

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): () => Response {
  return () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", ...headers },
    })
}

export const empty =
  (status: number, headers: Record<string, string> = {}): (() => Response) =>
  () =>
    new Response(null, { status, headers })

export const text =
  (status: number, body: string): (() => Response) =>
  () =>
    new Response(body, { status })

/**
 * Replace `fetch` with the given responses in order; the last one repeats.
 * A response that is an `Error` is thrown, as a network failure is.
 */
export function mockFetch(...responses: Array<(() => Response) | Error>): Call[] {
  const calls: Call[] = []
  global.fetch = (async (url: string | URL, init: RequestInit) => {
    const next = responses[Math.min(calls.length, responses.length - 1)]
    calls.push({ url: String(url), init: init as Call["init"] })
    if (next instanceof Error) throw next
    return next()
  }) as typeof fetch
  return calls
}

/** What a call rejected with; fails when it resolved. */
export async function rejection<E extends Error>(call: Promise<unknown>): Promise<E> {
  try {
    await call
  } catch (err) {
    return err as E
  }
  throw new Error("expected the call to reject")
}

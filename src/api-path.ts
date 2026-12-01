/**
 * Where a management call goes: the un-suffixed API root beside the proxy URL,
 * and a check that a caller's path stays under it. The path can come from an
 * agent, and the request carries the API key.
 */

/** A path `client.api()` refuses to send, and why. */
export class InvalidPath extends Error {}

/** The API root (`.../api/v1`) for a proxy base URL (`.../api/v1/proxy`). */
export function apiRootOf(proxyBaseUrl: string): string {
  const suffix = "/proxy"
  let url: URL
  try {
    url = new URL(proxyBaseUrl)
  } catch {
    // ensureProxySuffix keeps a value it cannot parse; so does this.
    return proxyBaseUrl.endsWith(suffix) ? proxyBaseUrl.slice(0, -suffix.length) : proxyBaseUrl
  }
  if (url.pathname.endsWith(suffix)) url.pathname = url.pathname.slice(0, -suffix.length)
  return url.toString()
}

/** Decode until it stops changing, so an encoded `..` cannot hide in layers. */
function fullyDecoded(segment: string): string {
  let current = segment
  for (;;) {
    let next: string
    try {
      next = decodeURIComponent(current)
    } catch {
      // "%zz", or a literal "%" left after an earlier round.
      if (current === segment) throw new InvalidPath("it is not valid percent-encoding")
      return current
    }
    if (next === current) return current
    current = next
  }
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * Normalize a path to `/<segments>` relative to the API root, accepting
 * `projects`, `/projects` and `/api/v1/projects` (the API reference's form).
 *
 * @throws {InvalidPath} for an absolute URL, a path that could leave the root,
 *   or one carrying its own query or fragment.
 */
export function normalizeApiPath(path: string): string {
  if (typeof path !== "string" || path === "") throw new InvalidPath("it is empty")
  // URL parsing drops tabs and newlines and reads "\" as "/", so either could
  // turn a harmless-looking path into another one.
  if (hasControlCharacter(path)) throw new InvalidPath("it has a control character")
  if (path.includes("\\")) throw new InvalidPath("it has a backslash")
  if (path.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(path)) {
    throw new InvalidPath("it is an absolute URL")
  }
  if (path.includes("?") || path.includes("#")) {
    throw new InvalidPath("it has a query or fragment; pass `query` instead")
  }
  let relative = path.startsWith("/") ? path.slice(1) : path
  if (relative.startsWith("api/v1/")) relative = relative.slice("api/v1/".length)
  for (const segment of relative.split("/")) {
    if (segment === "") throw new InvalidPath("it has an empty segment")
    const decoded = fullyDecoded(segment)
    if (hasControlCharacter(decoded)) throw new InvalidPath("it has a control character")
    if (decoded.split(/[/\\]/).some((part) => part === "." || part === "..")) {
      throw new InvalidPath("it leaves the API root")
    }
  }
  return `/${relative}`
}

export type QueryValue = string | number | boolean | Date | null | undefined

/** A URL with `query` added; `null` and `undefined` values are left out. */
export function withQuery(
  url: string,
  query: Record<string, QueryValue | readonly QueryValue[]> | undefined,
): string {
  if (!query) return url
  const parsed = new URL(url)
  for (const [name, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item === null || item === undefined) continue
      parsed.searchParams.append(name, item instanceof Date ? item.toISOString() : String(item))
    }
  }
  return parsed.toString()
}

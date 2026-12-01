/**
 * Reading the API's error envelope, for both clients.
 *
 * Every error is `{ "error": { message, code, type, ... } }`. Two older shapes
 * still exist: the overlay endpoints answer a refusal with the code at the top
 * level (as both `code` and `error`), and a gateway in front of the API can
 * answer with no JSON at all.
 */

type JsonObject = Record<string, unknown>

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

/** Parse an error body, or `undefined` when it is not JSON. */
export function parseErrorBody(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The object carrying the error's fields: `error`, or the body itself. */
function envelope(body: unknown): JsonObject {
  const top = asObject(body) ?? {}
  return asObject(top.error) ?? top
}

/** The error's machine-readable code, when the body names one. */
export function errorCode(body: unknown): string | undefined {
  const fields = envelope(body)
  return asString(fields.code)
}

/** One field a request failed validation on. `input` echoes what was sent. */
export interface ApiErrorDetail {
  type?: string
  loc?: Array<string | number>
  msg?: string
  input?: unknown
}

/** What an API error says beyond its message, code and status. */
export interface ApiErrorInfo {
  /** The docs page for this error's code. */
  docUrl?: string
  /** On `invalid_request`, one entry per field that failed validation. */
  details?: ApiErrorDetail[]
  /** The field or header at fault, such as `messages.0.role`. */
  param?: string
  /** Quote it to support: `X-Request-ID`, else the body's `error_id`. */
  requestId?: string
  /** Seconds to wait, as the server said it (the header, else the body). */
  retryAfter?: number
  /** When a spent allowance resets, ISO 8601. */
  resetsAt?: string
  /** Where to reactivate an inactive subscription. */
  reactivateUrl?: string
  /** Where to turn on usage beyond the plan, on plans that sell it. */
  onDemandUrl?: string
  /** The response body as parsed JSON, when it was JSON. May echo content. */
  body?: unknown
}

interface HeaderSource {
  headers?: { get?: (name: string) => string | null }
}

/** A value that is an http(s) URL, or `undefined`: it may be rendered as a link. */
export function webUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return undefined
  try {
    const { protocol } = new URL(value)
    return protocol === "https:" || protocol === "http:" ? value : undefined
  } catch {
    return undefined
  }
}

/** Seconds to wait: the `Retry-After` header, else the body's number. */
export function retryAfterSeconds(
  header: string | null | undefined,
  body?: unknown,
): number | undefined {
  if (header) {
    const seconds = Number(header)
    if (Number.isFinite(seconds) && seconds >= 0) return seconds
    const dateMs = Date.parse(header)
    if (!Number.isNaN(dateMs)) return Math.max(0, Math.round((dateMs - Date.now()) / 1000))
  }
  return typeof body === "number" && Number.isFinite(body) && body >= 0 ? body : undefined
}

function paramOf(fields: JsonObject, details: ApiErrorDetail[] | undefined): string | undefined {
  const named = asString(fields.param)
  if (named) return named
  const loc = asObject(details?.[0])?.loc
  if (!Array.isArray(loc)) return undefined
  const path = loc[0] === "body" ? loc.slice(1) : loc
  return path.length > 0 ? path.join(".") : undefined
}

export interface ParsedApiError extends ApiErrorInfo {
  message?: string
  code?: string
  type?: string
  upgradeUrl?: string
  currentPlan?: string
  requestsUsed?: number
  requestsLimit?: number
  dashboardUrl?: string
  approvalId?: string
  approvalUrl?: string
  expiresAt?: string
}

/** Read an error response's parsed body and headers. */
export function parseApiError(body: unknown, response: HeaderSource): ParsedApiError {
  const header = (name: string) => response.headers?.get?.(name)
  const fields = envelope(body)
  const details = Array.isArray(fields.details) ? (fields.details as ApiErrorDetail[]) : undefined
  const count = (value: unknown) => (typeof value === "number" ? value : undefined)
  return {
    message: asString(fields.message),
    code: errorCode(body),
    type: asString(fields.type),
    upgradeUrl: asString(fields.upgrade_url),
    currentPlan: asString(fields.current_plan),
    requestsUsed: count(fields.requests_used),
    requestsLimit: count(fields.requests_limit),
    // The decided event's page: in the error body, and in a header on every
    // proxy response that recorded an event.
    dashboardUrl: webUrl(fields.dashboard_url) ?? webUrl(header("x-promptguard-dashboard-url")),
    approvalId: asString(fields.approval_id),
    approvalUrl: webUrl(fields.approval_url),
    expiresAt: asString(fields.expires_at),
    docUrl: webUrl(fields.doc_url),
    details,
    param: paramOf(fields, details),
    requestId: asString(header("x-request-id")) ?? asString(fields.error_id),
    retryAfter: retryAfterSeconds(header("retry-after"), fields.retry_after),
    resetsAt: asString(fields.resets_at),
    reactivateUrl: webUrl(fields.reactivate_url),
    onDemandUrl: webUrl(fields.on_demand_url),
    body,
  }
}

/**
 * Put the fields on an error. `body` is not enumerable: it can echo prompt
 * content, and printing an error must not put that in a log.
 */
export function assignErrorInfo(target: ApiErrorInfo, info: ApiErrorInfo | undefined): void {
  target.docUrl = info?.docUrl
  target.details = info?.details
  target.param = info?.param
  target.requestId = info?.requestId
  target.retryAfter = info?.retryAfter
  target.resetsAt = info?.resetsAt
  target.reactivateUrl = info?.reactivateUrl
  target.onDemandUrl = info?.onDemandUrl
  Object.defineProperty(target, "body", { value: info?.body, enumerable: false, writable: true })
}

/** The code both clients give a redirect, which neither follows. */
export const UNEXPECTED_REDIRECT = "unexpected_redirect"

export const REDIRECT_MESSAGE =
  "The API answered with a redirect, which is not followed because it would send the API key " +
  "to another address. Check the base URL."

/**
 * Whether a response is a redirect. Node reports the real 3xx for
 * `redirect: "manual"`; other runtimes report an opaque one with status 0.
 */
export function isRedirect(response: { status: number; type?: string }): boolean {
  return response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)
}

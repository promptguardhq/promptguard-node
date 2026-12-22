/**
 * Guard client - calls the PromptGuard Guard API for content scanning.
 *
 * Used internally by auto-instrumentation patches and framework
 * integrations.  Sends messages to POST /api/v1/guard and returns
 * the decision (allow / block / redact).
 */

import { buildRequestUrl, eventPageUrl } from "./client"
import {
  type ApiErrorDetail,
  type ApiErrorInfo,
  assignErrorInfo,
  isRedirect,
  parseApiError,
  parseErrorBody,
  REDIRECT_MESSAGE,
  UNEXPECTED_REDIRECT,
} from "./error-body"
import { resolveCredentials } from "./resolve"
import {
  clampRetryAfterMs,
  computeRetryDelayMs,
  isRetryableNetworkError,
  isRetryableResponse,
  NON_RETRYABLE_ERROR_CODES,
  parseRetryAfterMs,
  sleep,
} from "./retry"
import { type BulkResult, MAX_CONCURRENCY, scanAll } from "./scan-many"
import { SDK_VERSION } from "./version"

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface GuardMessage {
  role: string
  content: string
}

export interface GuardContext {
  framework?: string
  /** Chain/pipeline name (camelCase, preferred). */
  chainName?: string
  /** Agent identifier (camelCase, preferred). */
  agentId?: string
  /** Session identifier (camelCase, preferred). */
  sessionId?: string
  /** Tool-call records for this turn (camelCase, preferred). */
  toolCalls?: Array<Record<string, unknown>>
  metadata?: Record<string, unknown>
  /** @deprecated snake_case alias for `chainName`; kept for back-compat. */
  chain_name?: string
  /** @deprecated snake_case alias for `agentId`; kept for back-compat. */
  agent_id?: string
  /** @deprecated snake_case alias for `sessionId`; kept for back-compat. */
  session_id?: string
  /** @deprecated snake_case alias for `toolCalls`; kept for back-compat. */
  tool_calls?: Array<Record<string, unknown>>
}

/** Wire-format context (snake_case) sent in the request body. */
export interface GuardContextWire {
  framework?: string
  chain_name?: string
  agent_id?: string
  session_id?: string
  tool_calls?: Array<Record<string, unknown>>
  metadata?: Record<string, unknown>
}

/**
 * Normalize a public {@link GuardContext} (camelCase, with deprecated
 * snake_case aliases) into the snake_case wire shape. camelCase fields win
 * over their deprecated snake_case aliases; only defined fields are emitted so
 * the serialized body carries no camelCase keys and no explicit `undefined`s.
 */
export function serializeGuardContext(context: GuardContext): GuardContextWire {
  const wire: GuardContextWire = {}
  if (context.framework !== undefined) wire.framework = context.framework
  const chainName = context.chainName ?? context.chain_name
  if (chainName !== undefined) wire.chain_name = chainName
  const agentId = context.agentId ?? context.agent_id
  if (agentId !== undefined) wire.agent_id = agentId
  const sessionId = context.sessionId ?? context.session_id
  if (sessionId !== undefined) wire.session_id = sessionId
  const toolCalls = context.toolCalls ?? context.tool_calls
  if (toolCalls !== undefined) wire.tool_calls = toolCalls
  if (context.metadata !== undefined) wire.metadata = context.metadata
  return wire
}

export interface GuardRequestBody {
  messages: GuardMessage[]
  direction: "input" | "output"
  model?: string
  context?: GuardContextWire
}

/** Options-object form for {@link GuardClient.scan}. */
export interface ScanOptions {
  direction?: "input" | "output"
  model?: string
  context?: GuardContext
}

/** One item for {@link GuardClient.scanMany}: a string is one message. */
export type ScanManyInput = string | GuardMessage[]

/** Options for {@link GuardClient.scanMany}; the scan options apply to every item. */
export interface ScanManyOptions extends ScanOptions {
  /** Scans in flight at once, 1 to 16. Default: 4. */
  concurrency?: number
}

/** One item's outcome: exactly one of `decision` and `error` is set. */
export type ScanManyItem = BulkResult<GuardDecision>

export interface ThreatDetail {
  type: string
  confidence: number
  details: string
}

/** One part of the content the scan could not read, and why. */
export interface UnscannedPart {
  /** Position within the list the reason names; `-1` when it has none. */
  index: number
  /** Stable machine-readable code, such as `url_only` or `too_large`. */
  reason: string
  detail: string
}

/** A detector this scan would have run but the deployment cannot. */
export interface UnavailableCheck {
  detector: string
  reason: string
}

/** A match deliberately left unredacted. */
export interface SkippedMatch {
  type: string
  reason: string
}

/** What the account is entitled to, when the scan was answered. */
export interface GuardEntitlement {
  plan: string
  seats: number
  scansUsed: number
  scanAllowance: number
  /** `full` or `redact_only`; treat any other value as unknown. */
  mode: string
  /** ISO 8601, UTC. */
  asOf: string
}

export interface GuardEntitlementWire {
  plan: string
  seats: number
  scans_used: number
  scan_allowance: number
  mode: string
  as_of: string
}

export interface GuardResponseBody {
  decision: "allow" | "block" | "redact"
  event_id: string
  /**
   * The recorded event's page in the dashboard. Null when no event was
   * recorded; absent from an Engine older than the field.
   */
  dashboard_url?: string | null
  confidence: number
  threat_type?: string
  redacted_messages?: GuardMessage[]
  threats: ThreatDetail[]
  latency_ms: number
  reason?: string | null
  flagged?: boolean
  unscanned?: UnscannedPart[] | null
  unavailable?: UnavailableCheck[] | null
  skipped?: SkippedMatch[] | null
  basis?: string | null
  detectors_agreeing?: number
  billed_tokens?: number
  entitlement?: GuardEntitlementWire | null
}

// ---------------------------------------------------------------------------
// GuardDecision - immutable result object
// ---------------------------------------------------------------------------

const VALID_DECISIONS = new Set(["allow", "block", "redact"])

function toEntitlement(wire: GuardEntitlementWire | null | undefined): GuardEntitlement | null {
  if (!wire) return null
  return {
    plan: wire.plan,
    seats: wire.seats,
    scansUsed: wire.scans_used,
    scanAllowance: wire.scan_allowance,
    mode: wire.mode,
    asOf: wire.as_of,
  }
}

export class GuardDecision {
  readonly decision: string
  readonly eventId: string
  /**
   * The dashboard page of the event this decision recorded, to open it from a
   * log or an error. `null` when the Guard API recorded no event (a
   * `pgshadow doctor` probe) or is an Engine too old to return it.
   */
  readonly dashboardUrl: string | null
  readonly confidence: number
  readonly threatType?: string
  readonly redactedMessages?: GuardMessage[]
  readonly threats: ThreatDetail[]
  readonly latencyMs: number
  /** Why it was decided, in the words the event records. May quote content. */
  readonly reason?: string
  /** A finding was reported and not enforced; `decision` can still be `allow`. */
  readonly flagged: boolean
  /**
   * Parts that were never read. An `allow` with a non-empty `unscanned` does
   * NOT mean the content is clean: these parts were not looked at. Empty when
   * the Engine predates the field (then `raw` has no `unscanned` either).
   */
  readonly unscanned: UnscannedPart[]
  /**
   * Detectors that could not run. An `allow` with a non-empty `unavailable`
   * does not mean every check passed.
   */
  readonly unavailable: UnavailableCheck[]
  /** Matches deliberately left in the text. */
  readonly skipped: SkippedMatch[]
  /** On a block, what it rests on: `secret`, `organisation_rule` or `detectors`. */
  readonly basis?: string
  /** On a block, how many independent detectors found the deciding threat. */
  readonly detectorsAgreeing?: number
  /** Tokens of content this call scanned. */
  readonly billedTokens?: number
  /** `null` means unknown, never "not entitled". */
  readonly entitlement: GuardEntitlement | null
  /** The response as sent (snake_case), fields newer than this SDK included. */
  readonly raw: Partial<GuardResponseBody>

  /**
   * @throws {GuardApiError} when `data.decision` is missing or not one of
   *   `allow` / `block` / `redact`. A malformed body must never silently
   *   default to "allow": surfacing it as a {@link GuardApiError} lets the
   *   caller's explicit `failOpen` policy govern instead.
   */
  constructor(data: Partial<GuardResponseBody>) {
    if (typeof data?.decision !== "string" || !VALID_DECISIONS.has(data.decision)) {
      throw new GuardApiError(
        `Guard API returned invalid decision: ${String(JSON.stringify(data?.decision)).slice(0, 50)}`,
      )
    }
    this.decision = data.decision
    this.eventId = data.event_id ?? ""
    this.dashboardUrl = eventPageUrl(data.dashboard_url)
    this.confidence = data.confidence ?? 0
    this.threatType = data.threat_type
    this.redactedMessages = data.redacted_messages
    this.threats = data.threats ?? []
    this.latencyMs = data.latency_ms ?? 0
    this.reason = data.reason ?? undefined
    this.flagged = data.flagged ?? false
    this.unscanned = data.unscanned ?? []
    this.unavailable = data.unavailable ?? []
    this.skipped = data.skipped ?? []
    this.basis = data.basis ?? undefined
    this.detectorsAgreeing = data.detectors_agreeing ?? undefined
    this.billedTokens = data.billed_tokens ?? undefined
    this.entitlement = toEntitlement(data.entitlement)
    this.raw = data
  }

  get blocked(): boolean {
    return this.decision === "block"
  }
  get redacted(): boolean {
    return this.decision === "redact"
  }
  get allowed(): boolean {
    return this.decision === "allow"
  }
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * Guard API statuses that mean the request itself is the problem (too large,
 * malformed), not an outage. Failing open on these would let a caller pad a
 * prompt past the Guard's limits to get it through unscanned.
 */
const REQUEST_FAULT_STATUSES: ReadonlySet<number> = new Set([400, 413, 422])

export class GuardApiError extends Error implements ApiErrorInfo {
  readonly statusCode?: number
  /** The API's machine-readable error code, when it answered with one. */
  readonly code?: string
  /** The error's broad category, such as `quota_exceeded`. */
  readonly type?: string
  /** The docs page for this error's code. */
  docUrl?: string
  /** On `invalid_request`, one entry per field that failed validation. */
  details?: ApiErrorDetail[]
  /** The field or header at fault, such as `messages.0.role`. */
  param?: string
  /** Quote it to support: `X-Request-ID`, else the body's `error_id`. */
  requestId?: string
  /** Seconds to wait, as the server said it; often days for a spent quota. */
  retryAfter?: number
  /** When a spent allowance resets, ISO 8601. */
  resetsAt?: string
  /** Where to reactivate an inactive subscription. */
  reactivateUrl?: string
  /** Where to turn on usage beyond the plan, on plans that sell it. */
  onDemandUrl?: string
  /**
   * The response body as parsed JSON, for a field this class does not name.
   * Not enumerable: it can echo content, so printing the error leaves it out.
   */
  body?: unknown

  constructor(
    message: string,
    statusCode?: number,
    extra?: ApiErrorInfo & { code?: string; type?: string },
  ) {
    super(message)
    this.name = "GuardApiError"
    this.statusCode = statusCode
    this.code = extra?.code
    this.type = extra?.type
    assignErrorInfo(this, extra)
  }

  /**
   * The Guard API refused this request itself (`400`, `413` or `422`). That is
   * not an outage: `failOpen` never lets such a request through.
   */
  get requestRefused(): boolean {
    return this.statusCode !== undefined && REQUEST_FAULT_STATUSES.has(this.statusCode)
  }

  /**
   * A content-free description safe to write to logs.
   *
   * The `.message` of a {@link GuardApiError} may embed the raw Guard API
   * response body (see {@link GuardClient.scan}), which can echo prompt
   * content. Loggers must use this instead of `.message` so they never
   * leak prompt content, response bodies, or the API key.
   */
  safeDescription(): string {
    return this.statusCode !== undefined
      ? `Guard API error (HTTP ${this.statusCode})`
      : "Guard API unreachable (network error)"
  }
}

/**
 * Return a log-safe description for an error caught on the fail-open path.
 *
 * For a {@link GuardApiError} this emits only HTTP status + a static message
 * (never the response body or prompt content). Any other error type is a real
 * bug that the fail-open paths re-throw before reaching here, so we fall back
 * to a generic label rather than risk logging arbitrary contents.
 */
export function safeErrorLabel(err: unknown): string {
  if (err instanceof GuardApiError) return err.safeDescription()
  return "unexpected error"
}

/**
 * How a log line names a decision's event: its id, and its dashboard page when
 * the Guard API returned one.
 */
export function eventRef(decision: GuardDecision): string {
  const page = decision.dashboardUrl ? `, ${decision.dashboardUrl}` : ""
  return `event=${decision.eventId}${page}`
}

export class PromptGuardBlockedError extends Error {
  readonly decision: GuardDecision
  /**
   * The blocked request's event page in the dashboard, also named in the
   * message. `null` when the Guard API returned none (see
   * {@link GuardDecision.dashboardUrl}).
   */
  readonly dashboardUrl: string | null

  constructor(decision: GuardDecision) {
    const threat = decision.threatType ?? "policy_violation"
    super(
      `PromptGuard blocked this request: ${threat} ` +
        `(confidence=${decision.confidence.toFixed(2)}, event_id=${decision.eventId})` +
        (decision.dashboardUrl ? `. Event: ${decision.dashboardUrl}` : ""),
    )
    this.name = "PromptGuardBlockedError"
    this.decision = decision
    this.dashboardUrl = decision.dashboardUrl
  }
}

// ---------------------------------------------------------------------------
// GuardClient
// ---------------------------------------------------------------------------

/** Most times {@link GuardClient.scanMany} waits out a rate limit for one item. */
const MAX_BULK_RETRIES = 3

/** Whether an error would meet every other item of a bulk scan too. */
function stopsBulkScan(error: Error): boolean {
  if (!(error instanceof GuardApiError)) return false
  const { statusCode, code } = error
  if (statusCode === 401) return true
  if (statusCode === 403) return code === "scope_denied"
  return code !== undefined && NON_RETRYABLE_ERROR_CODES.has(code)
}

function serializeScan(
  messages: GuardMessage[],
  direction: "input" | "output",
  model?: string,
  context?: GuardContext,
): string {
  const payload: GuardRequestBody = { messages, direction }
  if (model) payload.model = model
  // Normalize camelCase context (and deprecated snake_case aliases) into the
  // snake_case wire shape, the wire format stays snake_case regardless of
  // which field names the caller used.
  if (context) payload.context = serializeGuardContext(context)
  return JSON.stringify(payload)
}

export interface GuardClientConfig {
  /** Default: `PROMPTGUARD_API_KEY`. One of the two is required. */
  apiKey?: string
  /** Default: `PROMPTGUARD_BASE_URL`, else the public API. */
  baseUrl?: string
  timeout?: number
  /**
   * Number of retry attempts for transient Guard API failures
   * (network errors and 429/5xx responses). Default: `3`. Set to `0` for
   * strict at-most-once semantics. Retries never change the eventual
   * decision: after they are exhausted a {@link GuardApiError} is thrown so
   * the caller's `failOpen` policy governs, exactly as with no retries.
   */
  maxRetries?: number
  /** Base delay in ms between retries (exponential backoff). Default: `1000`. */
  retryDelay?: number
}

export class GuardClient {
  private readonly apiKey: string
  private readonly guardUrl: string
  private readonly timeout: number
  private readonly maxRetries: number
  private readonly retryDelay: number

  constructor(config: GuardClientConfig = {}) {
    const { apiKey, baseUrl } = resolveCredentials(config.apiKey, config.baseUrl)
    this.apiKey = apiKey
    // Splice /guard onto the URL path (not string concat) so a base URL
    // carrying a query string or fragment keeps it after the endpoint path.
    this.guardUrl = buildRequestUrl(baseUrl, "/guard")
    this.timeout = config.timeout ?? 10_000
    // Clamp to >= 0 so a negative value can never collapse the request loop.
    this.maxRetries = Math.max(0, config.maxRetries ?? 3)
    this.retryDelay = Math.max(0, config.retryDelay ?? 1000)
  }

  private headers(): Record<string, string> {
    return {
      "X-API-Key": this.apiKey,
      "Content-Type": "application/json",
      "X-PromptGuard-SDK": "node-auto",
      "X-PromptGuard-Version": SDK_VERSION,
    }
  }

  /**
   * Scan messages via the Guard API.
   *
   * Throws {@link GuardApiError} on network/API errors so the caller
   * can decide whether to fail open or closed.
   *
   * Two call styles are supported:
   * ```ts
   * // Options object (preferred, matches the rest of the SDK):
   * await guard.scan(messages, { direction: "input", model: "gpt-5-nano" })
   * // Positional (back-compat):
   * await guard.scan(messages, "input", "gpt-5-nano")
   * ```
   */
  async scan(messages: GuardMessage[], options?: ScanOptions): Promise<GuardDecision>
  async scan(
    messages: GuardMessage[],
    direction?: "input" | "output",
    model?: string,
    context?: GuardContext,
  ): Promise<GuardDecision>
  async scan(
    messages: GuardMessage[],
    directionOrOptions: "input" | "output" | ScanOptions = "input",
    model?: string,
    context?: GuardContext,
  ): Promise<GuardDecision> {
    let direction: "input" | "output"
    if (typeof directionOrOptions === "object") {
      direction = directionOrOptions.direction ?? "input"
      model = directionOrOptions.model
      context = directionOrOptions.context
    } else {
      direction = directionOrOptions
    }

    return this.send(serializeScan(messages, direction, model, context))
  }

  /**
   * Scan many items, each a string or a message array, and return one result
   * per item in input order. Each item is one scan, billed as such.
   *
   * - `items` may be any iterable or async iterable. It is read as scans free
   *   up, so a large source is never held in memory, and at most `concurrency`
   *   scans (1 to 16, default 4) are in flight.
   * - One failure never loses the others: it is that item's `error`, never an
   *   allow. `failOpen` does not apply. A source that throws part way is the
   *   `error` of the last result.
   * - A refusal every other item would meet (a 401, a `scope_denied`, or a
   *   refusal no retry can fix, such as a spent quota) stops the run. The rest
   *   of the source is still read, and each item in it gets that same error.
   * - A rate limit is waited out for as long as the server says, up to 60
   *   seconds, at most 3 times per item (fewer when the client's `maxRetries`
   *   is lower). Nothing else is retried: a timeout or a 5xx may already have
   *   been billed.
   *
   * @throws {RangeError} when `concurrency` is not an integer from 1 to 16.
   */
  async scanMany(
    items: Iterable<ScanManyInput> | AsyncIterable<ScanManyInput>,
    options: ScanManyOptions = {},
  ): Promise<ScanManyItem[]> {
    const { concurrency = 4, direction = "input", model, context } = options
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
      throw new RangeError(`concurrency must be an integer from 1 to ${MAX_CONCURRENCY}`)
    }
    if (typeof items === "string") {
      throw new TypeError("items must be a list: one string would be scanned by the character")
    }
    return scanAll(
      items,
      concurrency,
      async (item, stopped) => {
        if (typeof item !== "string" && !Array.isArray(item)) {
          throw new TypeError("each item must be a string or an array of messages")
        }
        const messages =
          typeof item === "string"
            ? [{ role: direction === "output" ? "assistant" : "user", content: item }]
            : item
        return this.send(serializeScan(messages, direction, model, context), stopped)
      },
      stopsBulkScan,
    )
  }

  /**
   * One scan, retried. With `bulk` (aborted once the run has stopped) only a
   * rate limit is retried, as {@link scanMany} says.
   */
  private async send(serialized: string, bulk?: AbortSignal): Promise<GuardDecision> {
    const maxRetries = bulk ? Math.min(this.maxRetries, MAX_BULK_RETRIES) : this.maxRetries

    // Retry only transient failures (network errors, 429/5xx). Every terminal
    // outcome is still surfaced as a GuardApiError so the caller's `failOpen`
    // policy governs, retries never turn a would-be error into an allow, and
    // a block/redact decision (a successful 2xx) is never retried. This
    // preserves the exact enforcement semantics of the no-retry path.
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let resp: Response
      try {
        resp = await fetch(this.guardUrl, {
          method: "POST",
          headers: this.headers(),
          body: serialized,
          // fetch would carry X-API-Key along to wherever a redirect points.
          redirect: "manual",
          signal: AbortSignal.timeout(this.timeout),
        })
      } catch (err) {
        // Deterministic pre-flight failures can never succeed on retry;
        // only retry genuine transient network dispatch failures.
        if (!bulk && isRetryableNetworkError(err) && attempt < maxRetries) {
          await sleep(computeRetryDelayMs(this.retryDelay, attempt))
          continue
        }
        throw new GuardApiError(
          `Guard API call failed: ${err instanceof Error ? err.message : String(err)}`,
        )
      }

      if (!resp.ok) {
        // The body comes first: its code decides whether a retry can help.
        // Reading it also releases the connection to the keep-alive pool.
        const text = await resp.text().catch(() => "")
        const info = parseApiError(parseErrorBody(text), resp)
        if (isRedirect(resp)) {
          throw new GuardApiError(REDIRECT_MESSAGE, resp.status, {
            ...info,
            code: UNEXPECTED_REDIRECT,
          })
        }
        if (
          attempt < maxRetries &&
          (!bulk || resp.status === 429) &&
          isRetryableResponse(resp.status, info.code)
        ) {
          const retryAfterMs = bulk
            ? clampRetryAfterMs(info.retryAfter)
            : parseRetryAfterMs(resp.headers?.get?.("retry-after"))
          await sleep(computeRetryDelayMs(this.retryDelay, attempt, retryAfterMs), bulk)
          // A run that stopped during the wait sends nothing more.
          if (!bulk?.aborted) continue
        }
        throw new GuardApiError(
          `Guard API returned ${resp.status}: ${text.slice(0, 200)}`,
          resp.status,
          info,
        )
      }

      // A 2xx with a malformed body must not escape as a raw SyntaxError,
      // wrap it in GuardApiError so the caller's failOpen policy governs. A
      // truncated 2xx body can be transient, so it is retried like other
      // transient failures before finally surfacing.
      let body: GuardResponseBody
      try {
        body = (await resp.json()) as GuardResponseBody
      } catch {
        if (!bulk && attempt < maxRetries) {
          await sleep(computeRetryDelayMs(this.retryDelay, attempt))
          continue
        }
        throw new GuardApiError("invalid JSON in Guard response", resp.status)
      }
      // A valid 2xx body with an invalid `decision` is a definitive response,
      // not a transient failure, GuardDecision throws GuardApiError and we do
      // NOT retry it (mirrors the no-retry path).
      return new GuardDecision(body)
    }

    // Unreachable in practice: every loop exit above either returns or throws.
    throw new GuardApiError("Guard API unreachable after retries")
  }
}

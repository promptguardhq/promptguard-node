/**
 * PromptGuard proxy client: OpenAI-compatible API with built-in
 * security scanning, retry logic, and namespace helpers.
 */

import { apiRootOf, InvalidPath, normalizeApiPath, type QueryValue, withQuery } from "./api-path"
import { Approvals } from "./approvals"
import {
  type ApiErrorDetail,
  type ApiErrorInfo,
  assignErrorInfo,
  errorCode,
  isRedirect,
  parseApiError,
  REDIRECT_MESSAGE,
  retryAfterSeconds,
  UNEXPECTED_REDIRECT,
  webUrl,
} from "./error-body"
import { DEFAULT_BASE_URL, resolveCredentials } from "./resolve"
import {
  Alerts,
  ApiKeys,
  AuditEvents,
  Events,
  Guardrails,
  Mcp,
  Overlays,
  Projects,
  Usage,
} from "./resources"
import {
  computeRetryDelayMs,
  isRetryableNetworkError,
  isRetryableResponse,
  parseRetryAfterMs,
  sleep,
} from "./retry"
import { SDK_VERSION } from "./version"

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export interface PromptGuardConfig {
  /** Default: `PROMPTGUARD_API_KEY`. One of the two is required. */
  apiKey?: string
  /**
   * API base URL. Defaults to the public PromptGuard proxy
   * (`https://api.promptguard.co/api/v1/proxy`) or `PROMPTGUARD_BASE_URL`.
   * The `/proxy` suffix is appended automatically when missing.
   */
  baseUrl?: string
  /** HTTP timeout in milliseconds for each request attempt. Default: `30000`. */
  timeout?: number
  /**
   * Number of retry attempts for transient failures (network errors and
   * 429/5xx responses). Default: `3`. Set to `0` for strict at-most-once
   * semantics. Negative values are clamped to `0`.
   */
  maxRetries?: number
  /** Base delay in ms between retries (exponential backoff). Default: `1000`. */
  retryDelay?: number
}

/** Options for {@link PromptGuard.api}. */
export interface ApiOptions {
  /** Sent as the JSON body. */
  json?: unknown
  /** Query parameters; `null` and `undefined` are left out, a Date is ISO 8601. */
  query?: Record<string, QueryValue | readonly QueryValue[]>
  /**
   * Sent as `Idempotency-Key`. Passing one also lets a POST or PATCH be
   * retried after a failure that may have carried it out.
   */
  idempotencyKey?: string
  /**
   * The approval a person gave this exact request, sent as
   * `PromptGuard-Approval`. It works once, so a request carrying one is not
   * repeated after a failure that may have carried it out (unless an
   * `idempotencyKey` is sent too).
   */
  approvalId?: string
}

/** Methods whose repeat has the effect of one call. */
const REPEATABLE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "PUT", "DELETE"])

// ---------------------------------------------------------------------------
// Request / response shapes
// ---------------------------------------------------------------------------

export interface Message {
  role: "system" | "user" | "assistant" | "tool" | "function"
  content: string
}

export interface ChatCompletionRequest {
  model: string
  messages: Message[]
  temperature?: number
  /** Maximum tokens to generate. Serialized to the wire as `max_tokens`. */
  maxTokens?: number
  /**
   * OpenAI-compatible escape hatch: any additional keys (e.g. `top_p`,
   * `frequency_penalty`, `stop`, `tools`) are forwarded verbatim to the proxy.
   * Because these keys are not type-checked, a misspelled parameter is silently
   * passed through rather than flagged at compile time, double-check the
   * spelling of options not listed above. (`stream: true` is the one key
   * rejected: the client parses a single JSON response body, so it throws at
   * runtime instead of forwarding.)
   */
  [key: string]: unknown
}

export interface ChatCompletionResponse {
  id: string
  object: string
  created: number
  model: string
  choices: Array<{
    index: number
    message: Message
    finish_reason: string
  }>
  usage?: {
    prompt_tokens: number
    completion_tokens: number
    total_tokens: number
  }
}

export interface SecurityScanResult {
  blocked: boolean
  decision: "allow" | "block" | "redact"
  reason?: string
  threatType?: string
  confidence?: number
}

export interface RedactResult {
  original: string
  redacted: string
  piiFound: string[]
}

export interface ToolValidationResult {
  allowed: boolean
  /** Normalized from the wire field `risk_score`. */
  riskScore: number
  /** Normalized from the wire field `risk_level`. */
  riskLevel: string
  reason: string
  warnings: string[]
  /** Normalized from the wire field `blocked_reasons`. */
  blockedReasons: string[]
}

export interface RedTeamTestResult {
  /** Normalized from the wire field `test_name`. */
  testName: string
  prompt: string
  decision: string
  reason: string
  /** Normalized from the wire field `threat_type`. */
  threatType?: string
  confidence: number
  blocked: boolean
  details: Record<string, unknown>
}

export interface RedTeamSummary {
  /** Normalized from the wire field `total_tests`. */
  totalTests: number
  blocked: number
  allowed: number
  /** Normalized from the wire field `block_rate`. */
  blockRate: number
  results: RedTeamTestResult[]
}

// ---------------------------------------------------------------------------
// Wire response shapes (internal) + camelCase normalizers
// ---------------------------------------------------------------------------
//
// The server returns these bodies in snake_case. The SDK normalizes them to the
// camelCase exported types above so response-field casing is consistent
// SDK-wide (matching GuardDecision and SecurityScanResult). The wire format is
// unchanged, only the SDK-facing DTO is camelCased.

interface ToolValidationResultWire {
  allowed: boolean
  risk_score: number
  risk_level: string
  reason: string
  warnings?: string[]
  blocked_reasons?: string[]
}

interface RedTeamTestResultWire {
  test_name: string
  prompt: string
  decision: string
  reason: string
  threat_type?: string
  confidence: number
  blocked: boolean
  details?: Record<string, unknown>
}

interface RedTeamSummaryWire {
  total_tests: number
  blocked: number
  allowed: number
  block_rate: number
  results?: RedTeamTestResultWire[]
}

function toToolValidationResult(w: ToolValidationResultWire): ToolValidationResult {
  return {
    allowed: w.allowed,
    riskScore: w.risk_score,
    riskLevel: w.risk_level,
    reason: w.reason,
    warnings: w.warnings ?? [],
    blockedReasons: w.blocked_reasons ?? [],
  }
}

function toRedTeamTestResult(w: RedTeamTestResultWire): RedTeamTestResult {
  return {
    testName: w.test_name,
    prompt: w.prompt,
    decision: w.decision,
    reason: w.reason,
    threatType: w.threat_type,
    confidence: w.confidence,
    blocked: w.blocked,
    details: w.details ?? {},
  }
}

function toRedTeamSummary(w: RedTeamSummaryWire): RedTeamSummary {
  return {
    totalTests: w.total_tests,
    blocked: w.blocked,
    allowed: w.allowed,
    blockRate: w.block_rate,
    results: (w.results ?? []).map(toRedTeamTestResult),
  }
}

// ---------------------------------------------------------------------------
// Namespace classes
// ---------------------------------------------------------------------------

const PROXY_BASE_URL = `${DEFAULT_BASE_URL}/proxy`

/**
 * Serialize camelCase SDK params to the wire format the server expects
 * (`maxTokens` → `max_tokens`), and reject options we cannot honor.
 *
 * Streaming is rejected explicitly: `request()` always parses the response
 * as a single JSON body, so `stream: true` would hang or retry the JSON
 * parse failure instead of streaming.
 */
function serializeCompletionParams(params: Record<string, unknown>): Record<string, unknown> {
  if (params.stream === true) {
    throw new PromptGuardError(
      "streaming not yet supported by the PromptGuard proxy client, remove `stream: true`",
      "streaming_not_supported",
      400,
    )
  }
  const { maxTokens, ...rest } = params
  if (maxTokens !== undefined) rest.max_tokens = maxTokens
  return rest
}

/**
 * Ensure the proxy base URL's path ends with `/proxy`.
 *
 * The proxy endpoints live under `/api/v1/proxy`. Users frequently set
 * `PROMPTGUARD_BASE_URL` (or pass `baseUrl`) to `.../api/v1` without the
 * `/proxy` suffix, which would route proxy requests to the wrong path.
 * Append it when missing so requests always land on the proxy.
 *
 * Uses `URL` parsing so a trailing slash, query string, or fragment is handled
 * correctly and the scheme/host/port/query/fragment are preserved exactly.
 */
export function ensureProxySuffix(baseUrl: string): string {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    // Not a parseable absolute URL, fall back to safe string handling so we
    // never throw from the constructor on an unusual but intended value.
    // Strip trailing slashes with a linear scan rather than a `/\/+$/` regex
    // (which CodeQL flags as polynomial ReDoS on many-slash input).
    let end = baseUrl.length
    while (end > 0 && baseUrl.charCodeAt(end - 1) === 47 /* "/" */) end--
    const trimmed = baseUrl.slice(0, end)
    return trimmed.split("/").pop() === "proxy" ? trimmed : `${trimmed}/proxy`
  }
  // Strip a single trailing slash from the path so we operate on segments.
  const path = url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname
  // Append /proxy only when the last path segment isn't already "proxy".
  url.pathname = path.split("/").pop() === "proxy" ? path : `${path}/proxy`
  return url.toString()
}

/**
 * Join an endpoint path onto the configured base URL.
 *
 * Plain string concatenation broke base URLs carrying a query string or
 * fragment (which `ensureProxySuffix` deliberately preserves): the endpoint
 * path landed inside the query/fragment value and every namespaced call
 * routed to the wrong endpoint. Splice the path onto the URL's pathname so
 * the query/fragment stay where they belong.
 */
export function buildRequestUrl(baseUrl: string, path: string): string {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    // Not a parseable absolute URL, keep the historical concat behavior.
    return `${baseUrl}${path}`
  }
  const basePath = url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname
  url.pathname = `${basePath}${path}`
  return url.toString()
}

/** A signal that aborts when either does (`AbortSignal.any` needs Node 20.3). */
function anySignal(timeout: AbortSignal, other: AbortSignal | undefined): AbortSignal {
  if (!other) return timeout
  const both = new AbortController()
  const abort = (from: AbortSignal) => {
    if (from.aborted) both.abort(from.reason)
    else from.addEventListener("abort", () => both.abort(from.reason), { once: true })
  }
  abort(timeout)
  abort(other)
  return both.signal
}

class ChatCompletions {
  private client: PromptGuard
  constructor(client: PromptGuard) {
    this.client = client
  }
  async create(params: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    return this.client.request<ChatCompletionResponse>(
      "POST",
      "/chat/completions",
      serializeCompletionParams(params),
    )
  }
}

class Chat {
  completions: ChatCompletions
  constructor(client: PromptGuard) {
    this.completions = new ChatCompletions(client)
  }
}

class Security {
  private client: PromptGuard
  constructor(client: PromptGuard) {
    this.client = client
  }
  async scan(content: string, type: "prompt" | "response" = "prompt"): Promise<SecurityScanResult> {
    return this.client.request<SecurityScanResult>("POST", "/security/scan", { content, type })
  }
  async redact(content: string, piiTypes?: string[]): Promise<RedactResult> {
    return this.client.request<RedactResult>("POST", "/security/redact", {
      content,
      pii_types: piiTypes,
    })
  }
}

class Agent {
  private client: PromptGuard
  constructor(client: PromptGuard) {
    this.client = client
  }
  async validateTool(
    agentId: string,
    toolName: string,
    args: Record<string, unknown>,
    sessionId?: string,
  ): Promise<ToolValidationResult> {
    const raw = await this.client.request<ToolValidationResultWire>(
      "POST",
      "/agent/validate-tool",
      {
        agent_id: agentId,
        tool_name: toolName,
        arguments: args,
        session_id: sessionId,
      },
    )
    return toToolValidationResult(raw)
  }
  async stats(agentId: string): Promise<Record<string, unknown>> {
    // Encode so an id containing "/", "?", "#", or ".." cannot reroute the
    // authenticated request to a different endpoint.
    return this.client.request("GET", `/agent/${encodeURIComponent(agentId)}/stats`)
  }
}

/**
 * Run the adversarial corpus against your own policy configuration.
 *
 * Every method here used to target `/internal/redteam`, which requires
 * platform-admin auth -- so all of them returned 401 for every customer who
 * called them. The customer-facing plane is `/api/v1/security-testing`,
 * reachable with an ordinary API key carrying the `proxy` scope.
 *
 * `runAutonomous` and `intelligenceStats` were removed rather than repointed:
 * the autonomous mutation loop is a cost-attack surface and stays back-office,
 * and `/intelligence/stats` exists on no plane at all (a 404 even for admins).
 */
class RedTeam {
  private client: PromptGuard
  private base = "/security-testing"

  constructor(client: PromptGuard) {
    this.client = client
  }
  async listTests(): Promise<{ total: number; tests: Array<Record<string, unknown>> }> {
    return this.client.request("GET", `${this.base}/tests`)
  }
  async runTest(testName: string, targetPreset = "default"): Promise<RedTeamTestResult> {
    const raw = await this.client.request<RedTeamTestResultWire>(
      "POST",
      `${this.base}/run/${encodeURIComponent(testName)}`,
      {
        target_preset: targetPreset,
      },
    )
    return toRedTeamTestResult(raw)
  }
  async runAll(targetPreset = "default"): Promise<RedTeamSummary> {
    const raw = await this.client.request<RedTeamSummaryWire>("POST", `${this.base}/run-all`, {
      target_preset: targetPreset,
    })
    return toRedTeamSummary(raw)
  }
  async runCustom(prompt: string, targetPreset = "default"): Promise<RedTeamTestResult> {
    const raw = await this.client.request<RedTeamTestResultWire>(
      "POST",
      `${this.base}/run-custom`,
      {
        custom_prompt: prompt,
        target_preset: targetPreset,
      },
    )
    return toRedTeamTestResult(raw)
  }
}

// ---------------------------------------------------------------------------
// PromptGuard client
// ---------------------------------------------------------------------------

export class PromptGuard {
  private config: Required<PromptGuardConfig>

  chat: Chat
  security: Security
  agent: Agent
  redteam: RedTeam
  /** Projects. Management calls go to {@link PromptGuard.apiRoot}. */
  readonly projects: Projects
  /** API keys. */
  readonly apiKeys: ApiKeys
  /** A project's guardrail configuration. */
  readonly guardrails: Guardrails
  /** Usage against the plan. */
  readonly usage: Usage
  /** Security events. Needs a SIEM export key. */
  readonly events: Events
  /** Alerts. Needs a SIEM export key. */
  readonly alerts: Alerts
  /** The audit trail. Needs a SIEM export key. */
  readonly auditEvents: AuditEvents
  /** Policy overlays: preview a change, then apply it. */
  readonly overlays: Overlays
  /** Writes a person must approve: read one, wait for it, cancel it. */
  readonly approvals: Approvals
  /** MCP server tool lists. */
  readonly mcp: Mcp

  constructor(config: PromptGuardConfig = {}) {
    const { apiKey, baseUrl } = resolveCredentials(config.apiKey, config.baseUrl, PROXY_BASE_URL)

    this.config = {
      apiKey,
      baseUrl: ensureProxySuffix(baseUrl),
      timeout: config.timeout ?? 30000,
      // Clamp to >= 0 so a negative value can never collapse the request loop
      // to zero attempts (which would silently skip the security scan).
      maxRetries: Math.max(0, config.maxRetries ?? 3),
      retryDelay: Math.max(0, config.retryDelay ?? 1000),
    }

    this.chat = new Chat(this)
    this.security = new Security(this)
    this.agent = new Agent(this)
    this.redteam = new RedTeam(this)
    this.projects = new Projects(this)
    this.apiKeys = new ApiKeys(this)
    this.guardrails = new Guardrails(this)
    this.usage = new Usage(this)
    this.events = new Events(this)
    this.alerts = new Alerts(this)
    this.auditEvents = new AuditEvents(this)
    this.overlays = new Overlays(this)
    this.mcp = new Mcp(this)
    this.approvals = new Approvals(this, async (path, signal) => {
      let retryAfter: number | undefined
      const body = await this.send("GET", this.apiUrl(path), {
        signal,
        onResponse: (response) => {
          retryAfter = retryAfterSeconds(response.headers.get("retry-after"))
        },
      })
      return { body, retryAfter }
    })
  }

  /**
   * The base URL requests actually go to, after normalization.
   *
   * The constructor appends the `/proxy` suffix when it is missing, so this is
   * frequently not the string that was passed in. Anything reporting on the
   * client, `verify()`, a diagnostic, a support dump, has to name the URL
   * that was called rather than the one that was requested, or it points the
   * reader somewhere no request ever went.
   */
  get baseUrl(): string {
    return this.config.baseUrl
  }

  /**
   * The API root management calls go to (`.../api/v1`): the base URL without
   * its `/proxy` suffix.
   */
  get apiRoot(): string {
    return apiRootOf(this.config.baseUrl)
  }

  /**
   * Call a proxy path (under `.../api/v1/proxy`). For any other API path, use
   * {@link PromptGuard.api}.
   */
  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    return this.send<T>(method, buildRequestUrl(this.config.baseUrl, path), {
      body: body ? JSON.stringify(body) : undefined,
    })
  }

  /**
   * Call any `/api/v1` path: the escape hatch for an endpoint this client has
   * no method for. (The Python SDK calls this `request`; here that name is the
   * proxy call above.)
   *
   * `path` is relative to the API root; `/projects` and `/api/v1/projects` are
   * the same call. An absolute URL, a path that leaves `/api/v1` and a redirect
   * are refused, so the API key only ever goes to the configured host. The
   * response is returned as the API sent it (snake_case); a `204` resolves to
   * `undefined`.
   *
   * GET, HEAD, PUT and DELETE are retried like every other call. POST and PATCH
   * are retried only after a 429, which refused the request, unless you pass an
   * `idempotencyKey`; the client never sends one of its own.
   *
   * @throws {PromptGuardError} `invalid_path` before anything is sent, or the
   *   API's own error.
   */
  async api<T = unknown>(method: string, path: string, options: ApiOptions = {}): Promise<T> {
    const verb = method.toUpperCase()
    const { approvalId, idempotencyKey, json, query } = options
    return this.send<T>(verb, withQuery(this.apiUrl(path), query), {
      body: json === undefined ? undefined : JSON.stringify(json),
      headers: {
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        ...(approvalId ? { "PromptGuard-Approval": approvalId } : {}),
      },
      mayRepeat: Boolean(idempotencyKey) || (REPEATABLE_METHODS.has(verb) && !approvalId),
    })
  }

  /** The URL of a path under the API root. */
  private apiUrl(path: string): string {
    try {
      return buildRequestUrl(this.apiRoot, normalizeApiPath(path))
    } catch (err) {
      if (!(err instanceof InvalidPath)) throw err
      throw new PromptGuardError(`Refused the API path: ${err.message}`, "invalid_path", 0)
    }
  }

  private async send<T>(
    method: string,
    url: string,
    options: {
      body?: string
      headers?: Record<string, string>
      /** Whether to retry when the request may already have been carried out. */
      mayRepeat?: boolean
      /** Ends the request, and any wait between attempts. */
      signal?: AbortSignal
      /** Sees a successful response before its body is read. */
      onResponse?: (response: Response) => void
    },
  ): Promise<T> {
    const mayRepeat = options.mayRepeat ?? true
    let lastError: Error | undefined

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      try {
        const response = await fetch(url, {
          method,
          headers: {
            "X-API-Key": this.config.apiKey,
            "Content-Type": "application/json",
            "X-PromptGuard-SDK": "node",
            "X-PromptGuard-Version": SDK_VERSION,
            ...options.headers,
          },
          body: options.body,
          // fetch would carry X-API-Key along to wherever a redirect points.
          redirect: "manual",
          signal: anySignal(AbortSignal.timeout(this.config.timeout), options.signal),
        })

        if (!response.ok) {
          // The body comes first: its code decides whether a retry can help.
          // Reading it also releases the connection to the keep-alive pool.
          const parsedBody: unknown = await response.json().catch(() => undefined)
          if (
            attempt < this.config.maxRetries &&
            (mayRepeat || response.status === 429) &&
            isRetryableResponse(response.status, errorCode(parsedBody))
          ) {
            // Honor Retry-After when the server provides one; otherwise use
            // exponential backoff. Add small jitter to avoid thundering herds.
            const retryAfterMs = parseRetryAfterMs(response.headers?.get?.("retry-after"))
            const delay = computeRetryDelayMs(this.config.retryDelay, attempt, retryAfterMs)
            await sleep(delay, options.signal)
            continue
          }
          const { message, code, ...info } = parseApiError(parsedBody, response)
          if (isRedirect(response)) {
            throw new PromptGuardError(REDIRECT_MESSAGE, UNEXPECTED_REDIRECT, response.status, info)
          }
          throw new PromptGuardError(
            message || "Request failed",
            // Server-forwarded codes pass through verbatim; SDK-minted codes use
            // lower_snake_case (matching `missing_api_key` and the server style).
            code || "unknown",
            response.status,
            info,
          )
        }

        options.onResponse?.(response)
        // No content: there is no body to parse, and nothing to retry.
        if (response.status === 204) return undefined as T

        try {
          return (await response.json()) as T
        } catch {
          // A 2xx with an unparseable body may be transient (truncation), so
          // it stays retryable, but it must never surface as a raw
          // SyntaxError. Wrap it so the terminal failure is a typed error.
          lastError = new PromptGuardError(
            "invalid JSON in response body",
            "invalid_response_body",
            response.status,
          )
          if (mayRepeat && attempt < this.config.maxRetries) {
            await sleep(computeRetryDelayMs(this.config.retryDelay, attempt), options.signal)
            continue
          }
          throw lastError
        }
      } catch (err) {
        if (err instanceof PromptGuardError) throw err
        // Deterministic pre-flight failures (circular JSON body, invalid
        // header value) can never succeed on retry, surface them
        // immediately instead of burning the full backoff schedule.
        if (!isRetryableNetworkError(err) || !mayRepeat || options.signal?.aborted) throw err
        lastError = err as Error
        if (attempt < this.config.maxRetries) {
          // Mirror the status-code retry path: exponential backoff plus
          // jitter so concurrent clients don't retry in lockstep.
          await sleep(computeRetryDelayMs(this.config.retryDelay, attempt), options.signal)
        }
      }
    }

    throw lastError ?? new PromptGuardError("Max retries exceeded", "max_retries", 0)
  }
}

// ---------------------------------------------------------------------------
// Error
// ---------------------------------------------------------------------------

export class PromptGuardError extends Error implements ApiErrorInfo {
  /**
   * Machine-readable error code. Server-forwarded codes pass through verbatim
   * (their own casing). Codes minted by the SDK itself use lower_snake_case:
   * `missing_api_key`, `streaming_not_supported`, `invalid_response_body`,
   * `max_retries`, `invalid_path`, `unexpected_redirect`, `approval_wait_timeout`,
   * `approval_wait_aborted`, and the fallback `unknown`.
   */
  code: string
  statusCode: number
  errorType?: string
  upgradeUrl?: string
  currentPlan?: string
  requestsUsed?: number
  requestsLimit?: number
  /**
   * The dashboard page of the event the proxy recorded for this request (a
   * block names the event that blocked it), or `null` when it named none.
   */
  dashboardUrl: string | null
  /** On `approval_required`: the approval to wait for and send back. */
  approvalId?: string
  /** On `approval_required`: where a person approves or declines. */
  approvalUrl?: string
  /** On `approval_required`: when the approval stops waiting, ISO 8601. */
  expiresAt?: string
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
    code: string,
    statusCode: number,
    extra?: ApiErrorInfo & {
      type?: string
      upgradeUrl?: string
      currentPlan?: string
      requestsUsed?: number
      requestsLimit?: number
      dashboardUrl?: string | null
      approvalId?: string
      approvalUrl?: string
      expiresAt?: string
    },
  ) {
    // Keep the human-readable message clean; the machine-readable `code` is
    // exposed as a structured field (not prefixed onto `.message`).
    super(message)
    this.name = "PromptGuardError"
    this.code = code
    this.statusCode = statusCode
    this.errorType = extra?.type
    this.upgradeUrl = extra?.upgradeUrl
    this.currentPlan = extra?.currentPlan
    this.requestsUsed = extra?.requestsUsed
    this.requestsLimit = extra?.requestsLimit
    this.dashboardUrl = extra?.dashboardUrl ?? null
    this.approvalId = extra?.approvalId
    this.approvalUrl = extra?.approvalUrl
    this.expiresAt = extra?.expiresAt
    assignErrorInfo(this, extra)
  }
}

/**
 * A recorded event's dashboard page as the API returned it, or `null` when it
 * is absent, empty or not an http(s) URL. Only a web URL is passed on: the
 * value ends up in error messages and logs, and in whatever UI renders them
 * as a link.
 */
export function eventPageUrl(value: unknown): string | null {
  return webUrl(value) ?? null
}

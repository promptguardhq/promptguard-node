/**
 * PromptGuard proxy client: OpenAI-compatible API with built-in
 * security scanning, retry logic, and namespace helpers.
 */

import { DEFAULT_BASE_URL, resolveCredentials } from "./resolve"
import {
  computeRetryDelayMs,
  isRetryableNetworkError,
  parseRetryAfterMs,
  RETRYABLE_STATUS_CODES,
} from "./retry"
import { SDK_VERSION } from "./version"

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export interface PromptGuardConfig {
  apiKey: string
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

/** An API key as it is listed: never its secret. */
export interface ApiKey {
  id: string
  name: string
  prefix: string
  projectId: string | null
  projectName: string | null
  permissions: string[]
  isActive: boolean
  lastUsedAt: string | null
  expiresAt: string | null
  createdAt: string
  monthlyRequestCap: number | null
  requestsThisMonth: number
}

/** An API key just created. `key` is its secret, returned this once. */
export interface CreatedApiKey {
  key: string
  id: string
  name: string
  prefix: string
  projectId: string
  projectName: string
  organizationId: string
  organizationName: string | null
  permissions: string[]
  expiresAt: string | null
}

export interface CreateApiKeyOptions {
  /** What the key may reach, such as `["scan:write", "proxy:write"]`. */
  permissions: string[]
  /** Defaults to the calling key's project. */
  projectId?: string
  expiresAt?: Date | string
  monthlyRequestCap?: number
}

interface ApiKeyWire {
  id: string
  name: string
  prefix: string
  project_id: string | null
  project_name: string | null
  permissions: string[]
  is_active: boolean
  last_used_at: string | null
  expires_at?: string | null
  created_at: string
  monthly_request_cap?: number | null
  requests_this_month?: number
}

interface CreatedApiKeyWire {
  key: string
  id: string
  name: string
  prefix: string
  project_id: string
  project_name: string
  organization_id: string
  organization_name: string | null
  permissions: string[]
  expires_at: string | null
}

function toApiKey(w: ApiKeyWire): ApiKey {
  return {
    id: w.id,
    name: w.name,
    prefix: w.prefix,
    projectId: w.project_id,
    projectName: w.project_name,
    permissions: w.permissions,
    isActive: w.is_active,
    lastUsedAt: w.last_used_at,
    expiresAt: w.expires_at ?? null,
    createdAt: w.created_at,
    monthlyRequestCap: w.monthly_request_cap ?? null,
    requestsThisMonth: w.requests_this_month ?? 0,
  }
}

function toCreatedApiKey(w: CreatedApiKeyWire): CreatedApiKey {
  return {
    key: w.key,
    id: w.id,
    name: w.name,
    prefix: w.prefix,
    projectId: w.project_id,
    projectName: w.project_name,
    organizationId: w.organization_id,
    organizationName: w.organization_name,
    permissions: w.permissions,
    expiresAt: w.expires_at,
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

/**
 * Manage API keys, in the organization the client's own key acts in.
 *
 * Needs a key with `keys:read` to list and `keys:write` to create and delete. A
 * key creates only keys within its own scopes, expiry and caps. For a first
 * key, use `promptguard key create` in the CLI: an SDK has no browser to ask
 * you in.
 */
class ApiKeys {
  private client: PromptGuard

  constructor(client: PromptGuard) {
    this.client = client
  }

  /** The keys you created in this organization. Never their secrets. */
  async list(): Promise<ApiKey[]> {
    const raw = await this.client.request<ApiKeyWire[]>("GET", "/api-keys")
    return raw.map(toApiKey)
  }

  /**
   * Create a key. Its secret is `key`, returned this once.
   *
   * Never retried: a create whose answer was lost may have made a key, and a
   * second one would leave the first with nobody holding it.
   */
  async create(name: string, options: CreateApiKeyOptions): Promise<CreatedApiKey> {
    // The API reads no permissions as full access, until 2027-02-06. A key
    // made from code names what it may reach.
    if (!options?.permissions?.length) {
      throw new PromptGuardError(
        "permissions must name at least one scope, such as ['scan:write', 'proxy:write']",
        "missing_permissions",
        400,
      )
    }
    const { permissions, projectId, expiresAt, monthlyRequestCap } = options
    const raw = await this.client.request<CreatedApiKeyWire>(
      "POST",
      "/api-keys",
      {
        name,
        permissions,
        project_id: projectId,
        expires_at: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt,
        monthly_request_cap: monthlyRequestCap,
      },
      { retry: false },
    )
    return toCreatedApiKey(raw)
  }

  /** Delete a key. It stops working at once. */
  async delete(keyId: string): Promise<void> {
    await this.client.request("DELETE", `/api-keys/${encodeURIComponent(keyId)}`)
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
  apiKeys: ApiKeys

  constructor(config: PromptGuardConfig) {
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
    this.apiKeys = new ApiKeys(this)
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

  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options: { retry?: boolean } = {},
  ): Promise<T> {
    const url = buildRequestUrl(this.config.baseUrl, path)
    let lastError: Error | undefined
    const maxRetries = options.retry === false ? 0 : this.config.maxRetries

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await fetch(url, {
          method,
          headers: {
            "X-API-Key": this.config.apiKey,
            "Content-Type": "application/json",
            "X-PromptGuard-SDK": "node",
            "X-PromptGuard-Version": SDK_VERSION,
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(this.config.timeout),
        })

        if (RETRYABLE_STATUS_CODES.has(response.status) && attempt < maxRetries) {
          // Consume the body so undici can release the connection back to
          // the keep-alive pool instead of leaking it per retried attempt.
          await response.body?.cancel().catch(() => {})
          // Honor Retry-After when the server provides one; otherwise use
          // exponential backoff. Add small jitter to avoid thundering herds.
          const retryAfterMs = parseRetryAfterMs(response.headers?.get?.("retry-after"))
          const delay = computeRetryDelayMs(this.config.retryDelay, attempt, retryAfterMs)
          await new Promise((r) => setTimeout(r, delay))
          continue
        }

        if (!response.ok) {
          const errorBody = (await response.json().catch(() => ({}))) as {
            error?: {
              message?: string
              code?: string
              type?: string
              upgrade_url?: string
              current_plan?: string
              requests_used?: number
              requests_limit?: number
              dashboard_url?: string | null
            }
          }
          const err = errorBody.error
          throw new PromptGuardError(
            err?.message || "Request failed",
            // Server-forwarded codes pass through verbatim; SDK-minted codes use
            // lower_snake_case (matching `missing_api_key` and the server style).
            err?.code || "unknown",
            response.status,
            {
              type: err?.type,
              upgradeUrl: err?.upgrade_url,
              currentPlan: err?.current_plan,
              requestsUsed: err?.requests_used,
              requestsLimit: err?.requests_limit,
              // The decided event's page: in the error body, and in a header
              // on every proxy response that recorded an event.
              dashboardUrl:
                eventPageUrl(err?.dashboard_url) ??
                eventPageUrl(response.headers?.get?.("x-promptguard-dashboard-url")),
            },
          )
        }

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
          if (attempt < maxRetries) {
            await new Promise((r) =>
              setTimeout(r, computeRetryDelayMs(this.config.retryDelay, attempt)),
            )
            continue
          }
          throw lastError
        }
      } catch (err) {
        if (err instanceof PromptGuardError) throw err
        // Deterministic pre-flight failures (circular JSON body, invalid
        // header value) can never succeed on retry, surface them
        // immediately instead of burning the full backoff schedule.
        if (!isRetryableNetworkError(err)) throw err
        lastError = err as Error
        if (attempt < maxRetries) {
          // Mirror the status-code retry path: exponential backoff plus
          // jitter so concurrent clients don't retry in lockstep.
          await new Promise((r) =>
            setTimeout(r, computeRetryDelayMs(this.config.retryDelay, attempt)),
          )
        }
      }
    }

    throw lastError ?? new PromptGuardError("Max retries exceeded", "max_retries", 0)
  }
}

// ---------------------------------------------------------------------------
// Error
// ---------------------------------------------------------------------------

export class PromptGuardError extends Error {
  /**
   * Machine-readable error code. Server-forwarded codes pass through verbatim
   * (their own casing). Codes minted by the SDK itself use lower_snake_case:
   * `missing_api_key`, `streaming_not_supported`, `invalid_response_body`,
   * `max_retries`, and the fallback `unknown`.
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

  constructor(
    message: string,
    code: string,
    statusCode: number,
    extra?: {
      type?: string
      upgradeUrl?: string
      currentPlan?: string
      requestsUsed?: number
      requestsLimit?: number
      dashboardUrl?: string | null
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
  }
}

/**
 * A recorded event's dashboard page as the API returned it, or `null` when it
 * is absent, empty or not an http(s) URL. Only a web URL is passed on: the
 * value ends up in error messages and logs, and in whatever UI renders them
 * as a link.
 */
export function eventPageUrl(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null
  try {
    const { protocol } = new URL(value)
    return protocol === "https:" || protocol === "http:" ? value : null
  } catch {
    return null
  }
}

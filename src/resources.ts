/**
 * Management resources: thin calls over {@link PromptGuard.api}.
 *
 * Fields are camelCase, like the rest of the SDK. Two things stay exactly as
 * the API writes them, in both directions, because they are documents a caller
 * stores and sends back unchanged: policy (guardrail configurations and overlay
 * deltas) and MCP tool lists. Free-form maps (`details`, `threshold`) are also
 * left alone.
 */

import type { ApiOptions } from "./client"
import type {
  GuardrailsConfig,
  GuardrailsResponse,
  ManifestFinding,
  McpOtherServer,
  McpTool,
  OverlayDelta,
  OverlayWarningOut,
  SampleSource,
  ToolHash,
} from "./generated/api-types"

export type {
  GuardrailsConfig,
  GuardrailsResponse,
  ManifestFinding,
  McpOtherServer,
  McpTool,
  OverlayDelta,
  SampleSource,
  ToolHash,
} from "./generated/api-types"

/** One way an overlay loosens the policy it lands on. */
export type OverlayWarning = OverlayWarningOut

/** The part of the client a resource needs. */
export interface ApiCaller {
  api<T>(method: string, path: string, options?: ApiOptions): Promise<T>
}

/** Options for a write a person may have to approve. */
export interface WriteOptions {
  /**
   * The approval a person gave this exact write, from the `approvalId` of the
   * `approval_required` error it was refused with.
   */
  approvalId?: string
}

type Wire = Record<string, unknown>

/** Rename an object's own keys to camelCase; values are left as they are. */
export function camelized<T>(wire: unknown): T {
  if (typeof wire !== "object" || wire === null || Array.isArray(wire)) return wire as T
  return Object.fromEntries(
    Object.entries(wire).map(([key, value]) => [
      key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase()),
      value,
    ]),
  ) as T
}

const projectPath = (projectId: string) => `/projects/${segment(projectId)}`

/**
 * One path segment. An empty id is refused by `api()` (it would name the
 * collection), as is one that would leave its place in the path.
 */
export function segment(id: string): string {
  return encodeURIComponent((id ?? "").trim())
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export interface Project {
  id: string
  name: string
  description: string | null
  failMode: string
  useCase: string
  strictnessLevel: string
  zeroRetention?: boolean
  createdAt: string
}

export interface CreateProjectParams {
  name: string
  description?: string
  /** What happens when detection itself fails: forward, or refuse with 503. */
  failMode?: "open" | "closed"
  useCase?: string
  strictnessLevel?: "strict" | "moderate" | "permissive"
}

export class Projects {
  constructor(private readonly client: ApiCaller) {}

  /** The projects this key can see. Needs `projects:read`. */
  async list(): Promise<Project[]> {
    const projects = await this.client.api<Wire[]>("GET", "/projects")
    return projects.map((project) => camelized<Project>(project))
  }

  /** One project. Needs `projects:read`. */
  async get(projectId: string): Promise<Project> {
    return camelized(await this.client.api("GET", projectPath(projectId)))
  }

  /** Create a project in the key's Organization. Needs `projects:write`. */
  async create(params: CreateProjectParams, options: WriteOptions = {}): Promise<Project> {
    return camelized(
      await this.client.api("POST", "/projects", {
        json: {
          name: params.name,
          description: params.description,
          fail_mode: params.failMode,
          use_case: params.useCase,
          strictness_level: params.strictnessLevel,
        },
        approvalId: options.approvalId,
      }),
    )
  }

  /** Delete a project. Needs `projects:write`. */
  async delete(projectId: string, options: WriteOptions = {}): Promise<void> {
    await this.client.api("DELETE", projectPath(projectId), { approvalId: options.approvalId })
  }
}

// ---------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------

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

/** An API key just made. `key` is its secret, returned this once. */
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

export interface CreateApiKeyParams {
  name: string
  /** What the key may reach, such as `["scan:write", "proxy:write"]`. */
  permissions: string[]
  /** Defaults to the calling key's project. */
  projectId?: string
  expiresAt?: Date | string
  monthlyRequestCap?: number
}

/**
 * The API keys you made, in the Organization the client's own key acts in.
 *
 * A key makes only keys within its own scopes, expiry and caps. For a first
 * key, use `promptguard key create` in the CLI, where you approve it in your
 * browser.
 */
export class ApiKeys {
  constructor(private readonly client: ApiCaller) {}

  /** Every key, never its secret. Needs `keys:read`. */
  async list(): Promise<ApiKey[]> {
    const keys = await this.client.api<Wire[]>("GET", "/api-keys")
    return keys.map((wire) => {
      const { key: _never, ...listed } = camelized<ApiKey & { key?: unknown }>(wire)
      return listed
    })
  }

  /**
   * Make a key; its secret is `key`, returned this once. Needs `keys:write`.
   *
   * Not repeated after a failure that may have made one: a second would leave
   * the first with nobody holding it.
   */
  async create(params: CreateApiKeyParams, options: WriteOptions = {}): Promise<CreatedApiKey> {
    // The API reads no permissions as full access, until 2027-02-06. A key
    // made from code names what it may reach.
    if (!Array.isArray(params.permissions) || params.permissions.length === 0) {
      throw new TypeError(
        "permissions must list at least one scope, such as ['scan:write', 'proxy:write']",
      )
    }
    const { expiresAt } = params
    return camelized(
      await this.client.api("POST", "/api-keys", {
        json: {
          name: params.name,
          permissions: params.permissions,
          project_id: params.projectId,
          expires_at: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt,
          monthly_request_cap: params.monthlyRequestCap,
        },
        approvalId: options.approvalId,
      }),
    )
  }

  /** Delete a key, at once. Needs `keys:write`. */
  async delete(keyId: string, options: WriteOptions = {}): Promise<void> {
    await this.client.api("DELETE", `/api-keys/${segment(keyId)}`, {
      approvalId: options.approvalId,
    })
  }
}

// ---------------------------------------------------------------------------
// Guardrails
// ---------------------------------------------------------------------------

export class Guardrails {
  constructor(private readonly client: ApiCaller) {}

  /**
   * A project's effective guardrail configuration, under `guardrails`, as the
   * API writes it (snake_case), so it can be stored and sent back. Needs
   * `policies:read`.
   */
  async get(projectId: string): Promise<GuardrailsResponse> {
    return this.client.api("GET", `${projectPath(projectId)}/guardrails`)
  }

  /**
   * Replace a project's whole guardrail configuration, and return the one now
   * in effect. Not a merge: start from `(await get(projectId)).guardrails` and
   * change that. Needs `policies:write`.
   */
  async update(
    projectId: string,
    guardrails: GuardrailsConfig,
    options: WriteOptions = {},
  ): Promise<GuardrailsResponse> {
    return this.client.api("PUT", `${projectPath(projectId)}/guardrails`, {
      json: { guardrails },
      approvalId: options.approvalId,
    })
  }
}

// ---------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------

export interface UsageStats {
  hasSubscription: boolean
  plan: string
  status?: string | null
  monthlyLimit: number
  usedThisMonth: number
  remaining: number
  usagePercentage: number
  creditUsd?: number | null
  creditUsedUsd?: number
  creditRemainingUsd?: number | null
  billedTokensThisMonth?: number
  /** ISO 8601. */
  resetDate?: string | null
}

export class Usage {
  constructor(private readonly client: ApiCaller) {}

  /** Usage against the allowance this key is metered on. Needs `usage:read`. */
  async stats(): Promise<UsageStats> {
    return camelized(await this.client.api("GET", "/usage/stats"))
  }
}

// ---------------------------------------------------------------------------
// Exports: events, alerts, audit events
// ---------------------------------------------------------------------------

export interface ExportFilters {
  /** Read from this time. Default: 24 hours ago. Ignored once `cursor` is sent. */
  since?: string | Date
  /** Read up to this time. */
  until?: string | Date
  /** `nextCursor` of an earlier page. */
  cursor?: string
  /** Records per page, 1 to 1000. Default: 100. */
  limit?: number
}

export interface ExportPage<T> {
  organizationId: string
  organizationName: string | null
  events: T[]
  /** Where this page ended; store it to read on later, even after a short page. */
  nextCursor: string | null
  /** Whether another page is ready now. */
  hasMore: boolean
}

export interface SecurityEvent {
  schemaVersion: string
  /** `threat_detected` or `scan_completed`. */
  event: string
  eventId: string
  timestamp: string
  organizationId: string | null
  organizationName: string | null
  projectId: string | null
  project: string | null
  deviceId: string | null
  deviceHostname: string | null
  /** Never validated; read `identityVerified` before trusting it. */
  attributionLabelUnverified: string | null
  identityVerified: boolean | null
  threatType: string | null
  decision: string
  confidence: number | null
  reason: string | null
  direction: string | null
  surface: string | null
  segment?: string | null
  dashboardUrl: string
  text: string
  threshold?: Record<string, unknown> | null
}

export interface AuditEvent {
  schemaVersion: string
  event: string
  eventId: string
  timestamp: string
  organizationId: string | null
  organizationName: string | null
  projectId: string | null
  project: string | null
  category: string
  /** What was done, such as `member_role_changed`. */
  action: string
  severity: string
  outcome: string
  actorType: string
  actorId: string | null
  actorIp: string | null
  resourceType: string | null
  resourceId: string | null
  description: string
  details: Record<string, unknown>
  integrityHash: string | null
  dashboardUrl: string
  text: string
}

class Export<T> {
  constructor(
    private readonly client: ApiCaller,
    private readonly path: string,
  ) {}

  /** One page, oldest first. */
  async list(filters: ExportFilters = {}): Promise<ExportPage<T>> {
    const { since, until, cursor, limit } = filters
    const page = await this.client.api<Wire & { events?: unknown[] }>("GET", this.path, {
      query: { since, until, cursor, limit },
    })
    return camelized<ExportPage<T>>({
      ...page,
      events: (page.events ?? []).map((record) => camelized<T>(record)),
    })
  }

  /**
   * Every record from `filters` up to the newest one ready now, oldest first,
   * reading pages as they are needed. To poll, page with {@link list} and store
   * its `nextCursor`.
   */
  async *iter(filters: ExportFilters = {}): AsyncGenerator<T, void, undefined> {
    let next: ExportFilters = filters
    for (;;) {
      const page = await this.list(next)
      yield* page.events
      // A page that claims more without moving on would be read forever.
      if (!page.hasMore || !page.nextCursor || page.nextCursor === next.cursor) return
      // The cursor replaces `since`; the rest of the filters still apply.
      next = { ...filters, since: undefined, cursor: page.nextCursor }
    }
  }
}

/**
 * Every security event in the Organization, threat or not (`GET
 * /interactions`). Needs a SIEM export key (`events:read`): no other key can
 * read it, and an export key can call nothing else on this client but
 * {@link Alerts} and {@link AuditEvents}.
 * https://docs.promptguard.co/integrations/siem-export#pull-with-an-export-key
 */
export class Events extends Export<SecurityEvent> {
  constructor(client: ApiCaller) {
    super(client, "/interactions")
  }
}

/**
 * The Organization's alerts (`GET /alerts`): every threat that was blocked, or
 * found at the alert confidence. Needs a SIEM export key (`events:read`).
 */
export class Alerts extends Export<SecurityEvent> {
  constructor(client: ApiCaller) {
    super(client, "/alerts")
  }
}

/**
 * The Organization's audit trail (`GET /audit-events`). Needs a SIEM export key
 * (`audit:read`) and a plan that includes the audit log.
 */
export class AuditEvents extends Export<AuditEvent> {
  constructor(client: ApiCaller) {
    super(client, "/audit-events")
  }
}

// ---------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------

export interface OverlayPreviewParams {
  /** The change, as the API writes it (snake_case). */
  delta: OverlayDelta
  /**
   * The traffic to try it on. The hosted API has no built-in corpus, so pass
   * `{ kind: "inline", texts: [...] }`.
   */
  sample?: SampleSource
  /** Examples returned per kind of difference, 1 to 50. Default: 5. */
  maxExamples?: number
  projectId?: string
}

export interface OverlayApplyParams {
  name: string
  /** The change, as the API writes it (snake_case). */
  delta: OverlayDelta
  projectId?: string
  /**
   * Apply even though the overlay weakens protection. Without it the API
   * refuses with `overlay_loosens_core_detectors` (409) and names each change
   * in the error body's `warnings`.
   */
  acknowledgeLoosening?: boolean
}

export interface OverlayDivergence {
  textPreview: string
  category: string
  baseDecision: string
  baseConfidence: number
  candidateDecision: string
  candidateConfidence: number
  divergence: string
}

export interface OverlayPreview {
  total: number
  /** Keyed by kind of difference, such as `would_block`. */
  counts: Record<string, number>
  blockedBase: number
  blockedCandidate: number
  warnings: OverlayWarning[]
  /** Keyed like `counts`. */
  examples: Record<string, OverlayDivergence[]>
}

export interface Overlay {
  id: string
  name: string
  version: number
  status: string
  projectId: string | null
  warnings: OverlayWarning[]
}

export class Overlays {
  constructor(private readonly client: ApiCaller) {}

  /** Try an overlay on sample traffic; changes nothing. Needs `policies:write`. */
  async preview(params: OverlayPreviewParams): Promise<OverlayPreview> {
    const report = await this.client.api<Wire & { examples?: Record<string, unknown[]> }>(
      "POST",
      "/overlays/preview",
      {
        json: {
          delta: params.delta,
          sample: params.sample,
          max_examples: params.maxExamples,
          project_id: params.projectId,
        },
      },
    )
    const examples = Object.entries(report.examples ?? {}).map(([kind, items]) => [
      kind,
      items.map((item) => camelized<OverlayDivergence>(item)),
    ])
    return camelized<OverlayPreview>({ ...report, examples: Object.fromEntries(examples) })
  }

  /** Put an overlay in force as a new version. Needs `policies:write`. */
  async apply(params: OverlayApplyParams, options: WriteOptions = {}): Promise<Overlay> {
    return camelized(
      await this.client.api("POST", "/overlays/apply", {
        json: {
          name: params.name,
          delta: params.delta,
          project_id: params.projectId,
          acknowledge_loosening: params.acknowledgeLoosening,
        },
        approvalId: options.approvalId,
      }),
    )
  }
}

// ---------------------------------------------------------------------------
// MCP
// ---------------------------------------------------------------------------

export interface ManifestScanParams {
  /** The server's `tools/list` result, as the server returned it. */
  tools: ReadonlyArray<McpTool | (McpTool & Record<string, unknown>)>
  /** The `sha256` an earlier scan returned, to learn whether the list changed. */
  pin?: string
  /** The agent's other MCP servers, to find tool names that shadow theirs. */
  otherServers?: ReadonlyArray<McpOtherServer>
}

export interface ManifestScanResult {
  /** This tool list's pin: send it as `pin` on the next scan. */
  sha256: string
  /** False when a finding is `high`, or the scan is incomplete. */
  ok: boolean
  findings: ManifestFinding[]
  tools: ToolHash[]
  incomplete: boolean
  /** Names of the tools the scan did not reach. */
  unscannedTools: string[]
}

export class Mcp {
  constructor(private readonly client: ApiCaller) {}

  /**
   * Scan an MCP server's tool list for poisoned descriptions and pin it.
   * Counts one request against the plan. Needs `scan:write`.
   */
  async scanManifest(params: ManifestScanParams): Promise<ManifestScanResult> {
    return camelized(
      await this.client.api("POST", "/mcp/manifest-scan", {
        json: { tools: params.tools, pin: params.pin, other_servers: params.otherServers },
      }),
    )
  }
}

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
import type { GuardrailsConfig } from "./generated/api-types"

export type { GuardrailsConfig } from "./generated/api-types"

/** The part of the client a resource needs. */
export interface ApiCaller {
  api<T>(method: string, path: string, options?: ApiOptions): Promise<T>
}

type Wire = Record<string, unknown>

/** Rename an object's own keys to camelCase; values are left as they are. */
function camelized<T>(wire: unknown): T {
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
function segment(id: string): string {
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
}

// ---------------------------------------------------------------------------
// Guardrails
// ---------------------------------------------------------------------------

export class Guardrails {
  constructor(private readonly client: ApiCaller) {}

  /**
   * A project's effective guardrail configuration, as the API writes it
   * (snake_case), so it can be stored and sent back. Needs `policies:read`.
   */
  async get(projectId: string): Promise<GuardrailsConfig> {
    const { guardrails } = await this.client.api<{ guardrails: GuardrailsConfig }>(
      "GET",
      `${projectPath(projectId)}/guardrails`,
    )
    return guardrails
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

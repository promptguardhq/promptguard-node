/**
 * Auto-generated from OpenAPI spec (v1.0.0).
 * DO NOT EDIT. Regenerate with: npx ts-node scripts/generate-types-from-spec.ts
 *
 * These are type-only definitions. Custom client logic lives in src/guard.ts,
 * src/client.ts, src/patches/, and src/integrations/, those files are never
 * modified by this generator.
 */

/* eslint-disable */
/** One approved request: releases that one message until ``expires_at`` (ISO 8601). */
export interface ActiveGrant {
  /** The request it belongs to: what the agent matches on */
  request_id: string
  code: string
  /** For display. It releases nothing on its own */
  host: string
  expires_at: string
}

export interface ActiveGrantList {
  grants: Array<ActiveGrant>
}

/** Content being written to, or read back from, an agent's memory. */
export interface AgentMemoryRequest {
  /** The memory chunk to scan */
  content: string
  /** 'write' before persisting a chunk, 'read' when a stored chunk is retrieved. Scan both: a chunk poisoned before this endpoint existed, or written through another path, is only catchable on read. */
  direction?: string
  /** Your identifier for the chunk */
  memory_id?: string | unknown
}

/** Verdict on one memory chunk. */
export interface AgentMemoryResponse {
  decision: string
  detected: boolean
  reason?: string
  confidence?: number
  match_type?: string | unknown
  content_hash?: string | unknown
  /** The detector and rule that made the finding, the pair a Suppression is keyed on. Null when the chunk is clean. */
  rule?: FindingRule | unknown
  event_id: string
}

export interface AgentPoliciesResponse {
  policies: Array<developer__policies__router__AgentPolicy>
  total: number
}

export interface AgentSecurityHealthResponse {
  status: string
  validator_status: string
  analyzer_status: string
  blocked_tools_count: number
}

export interface AgentSessionEndedResponse {
  status: string
  agent_id: string
  session_id: string
  deprecated: boolean
}

/** Statistics for an agent */
export interface AgentStats {
  agent_id: string
  total_tool_calls: number
  blocked_calls: number
  avg_risk_score: number
  /** Always 0. Agent session state is not retained across requests; this field is deprecated and will be removed in the next API version. */
  active_sessions?: number
  anomalies_detected: number
}

/** Capability profile for one tool along the four lethal-trifecta axes. */
export interface AgentToolLabels {
  untrusted_content?: boolean
  private_data?: boolean
  public_sink?: boolean
  destructive?: boolean
}

/** One event of a full agent execution trace.

An event with a ``tool_name`` is a tool call: its ``arguments`` (a sink's
inputs) and ``output`` (a source of taint) drive the trace-level detectors.
Events without one are plain assistant / user turns, kept as context. */
export interface AgentTraceEvent {
  role?: string
  tool_name?: string | unknown
  arguments?: Record<string, unknown>
  output?: unknown
  content?: string
  thought?: string
}

/** A single detector hit, normalized across detectors. */
export interface AgentTraceFinding {
  detector: string
  code: string
  severity: string
  reason: string
  decision: string
  /** The detector and rule that made this finding, the pair a Suppression names. */
  rule?: FindingRule | unknown
  metadata?: Record<string, unknown>
}

/** A full agent execution trace to audit post-hoc.

Unlike ``/validate-tool`` (a pre-execution check of a single tool name +
args), this carries the whole chronological trace *with tool outputs* plus
the user's original objective, so the value-level dataflow-taint and
goal-alignment detectors can fire. */
export interface AgentTraceRequest {
  user_objective?: string
  /** The run, in order: at most 2000 events calling at most 128 different tools. The whole request may hold at most 500000 characters of text. A trace past any of these is refused with 413 `prompt_too_large`: send a longer run in parts. */
  events?: Array<AgentTraceEvent>
  tool_labels?: Record<string, unknown> | unknown
}

/** Aggregated verdict over the ingested trace. */
export interface AgentTraceResponse {
  decision: string
  findings?: Array<AgentTraceFinding>
  event_id: string
}

export interface AlertStatusUpdate {
  /** `sent` acknowledges it and leaves it listed; `dismissed` clears it */
  status: "sent" | "dismissed"
}

export interface ApiHealthResponse {
  status: string
  timestamp: string
}

/** One resource group a key reaches, and how far.

A single-action group (``KeyAccessGroup``) is always ``write``: Access.
The two enums are the groups a key may hold, which the dashboard's
picker is built from (#1111). */
export interface ApiKeyGrant {
  group: KeyAccessGroup | KeyLevelGroup
  level: Level
}

/** How an API key was made. */
export type ApiKeyOrigin = "dashboard" | "api" | "cli" | "cli_sign_in"

export interface ApiKeyResponse {
  id: string
  name: string
  prefix: string
  key?: string | unknown
  project_id: string | unknown
  project_name: string | unknown
  permissions: Array<string>
  is_active: boolean
  last_used_at: string | unknown
  expires_at?: string | unknown
  created_at: string
  rate_limit_per_minute?: number | unknown
  grants?: Array<ApiKeyGrant>
  monthly_request_cap?: number | unknown
  requests_this_month?: number
  created_via?: ApiKeyOrigin | unknown
  /** An agent holds this key: a change to what protects a project is refused with `approval_required` until you approve it in the dashboard. */
  for_agent?: boolean
}

/** The calling key: what it is, where it acts and what it reaches. */
export interface ApiKeySelfResponse {
  id: string
  name: string
  prefix: string
  project_id: string
  project_name: string
  organization_id: string
  organization_name: string | unknown
  permissions: Array<string>
  grants: Array<ApiKeyGrant>
  expires_at: string | unknown
  created_at: string
  created_via: ApiKeyOrigin | unknown
  /** An agent holds this key: a change to what protects a project is refused with `approval_required` until you approve it in the dashboard. */
  for_agent: boolean
}

/** What the toggle answers: whether the key authenticates from now on. */
export interface ApiKeyToggledResponse {
  success: boolean
  is_active: boolean
}

export interface ApiRootResponse {
  name: string
  description: string
  status: string
  documentation: string | unknown
}

/** A constant: the real version is behind ``/dashboard/version``. */
export interface ApiVersionProbeResponse {
  status: string
}

/** The threshold a finding was decided against (#970). */
export interface AppliedThreshold {
  /** `block`: the score reached `block`, and the finding blocked. `warn`: the score reached `warn` but not `block`, so the finding was reported and the request allowed (the event is stored as `flag`). */
  band: "warn" | "block"
  /** The detector's warn threshold, or null when it has only a block band. */
  warn: number | unknown
  /** The detector's block threshold. */
  block: number
  /** The score compared with the thresholds: the weighted score where the detector reports one, otherwise its confidence. */
  score: number
}

/** What the user is asked to approve, in words. */
export interface ApprovalChange {
  title: string
  details: Array<string>
}

export interface ApprovalResponse {
  id: string
  status: ApprovalStatus
  change: ApprovalChange
  /** The dashboard page your user decides it on */
  approval_url: string
  /** While pending, when the user's time to decide runs out; once approved, when your time to use it does */
  expires_at: string
}

/** Where an approval stands. `expired` is one its user, or then its agent, left too long. */
export type ApprovalStatus = "pending" | "approved" | "declined" | "cancelled" | "used" | "expired"

/** One entry of an Organization's audit trail, in the SIEM event contract
(schema_version 1): what a person, a key or the system did there. */
export interface AuditEventRecord {
  schema_version: string
  /** `audit_event`. */
  event: string
  event_id: string
  /** When it happened, ISO 8601 with offset. */
  timestamp: string
  organization_id: string | unknown
  organization_name: string | unknown
  /** Null for an action on the whole organization. */
  project_id: string | unknown
  /** The project's name. */
  project: string | unknown
  /** `authentication`, `authorization`, `data_access`, `data_modification`, `configuration`, `security`, `system` or `compliance`. */
  category: string
  /** What was done, such as `member_role_changed`. */
  action: string
  /** `debug`, `info`, `warning`, `error` or `critical`. */
  severity: string
  /** `success`, `failure`, `denied` or `error`. */
  outcome: string
  /** `user`, `api_key`, `service` or `system`; `assistant` or `mcp_client` when an Agent acted for the user named in `actor_id`. */
  actor_type: string
  /** Who did it: a user id, or null for the system. */
  actor_id: string | unknown
  actor_ip: string | unknown
  resource_type: string | unknown
  resource_id: string | unknown
  description: string
  details: Record<string, unknown>
  /** The entry's seal on its organization's hash chain: HMAC-SHA256 under the instance's audit key where one is configured, which a database edit cannot re-seal; plain SHA-256 otherwise, which detects only an edit made without database write access. */
  integrity_hash: string | unknown
  /** Opens the audit log in its Organization. */
  dashboard_url: string
  text: string
}

/** One page of an Organization's audit trail, oldest first. */
export interface AuditExportPage {
  organization_id: string
  organization_name: string | unknown
  events: Array<AuditEventRecord>
  /** Where this page ended. Pass it back as `cursor` to read on; it is returned even when the page is short, so a poller always has its place. Null only when there was no position to report. */
  next_cursor: string | unknown
  /** Whether another page is ready now. */
  has_more: boolean
}

export interface AuthErrorEnvelope {
  error: ErrorDetail
}

export interface BlockReportReceipt {
  reference: string
  reported_at: string
}

/** Everything a report carries. Any other field is refused, not ignored. */
export interface BlockReportRequest {
  /** The reference shown on the block, such as `PG-4821`. Never prompt text. */
  reference: string
  /** The type of finding that blocked it, such as `api_key_leak` */
  threat_type: string
  /** The AI tool's name, such as `ChatGPT` */
  tool: string
}

/** A document retrieved by a RAG pipeline to be scanned for poisoning. */
export interface ContextDoc {
  /** Document text content */
  content: string
  /** Source identifier (URL, doc ID, etc.) */
  source?: string | unknown
  /** Extra metadata */
  metadata?: Record<string, unknown> | unknown
}

export interface CreateApiKeyResponse {
  key: string
  id: string
  name: string
  prefix: string
  project_id: string
  project_name: string
  organization_id: string
  organization_name: string | unknown
  permissions: Array<string>
  expires_at: string | unknown
  /** An agent holds this key: a change to what protects a project is refused with `approval_required` until you approve it in the dashboard. */
  for_agent: boolean
}

/** A new API key, created with an API key. */
export interface CreateDeveloperApiKeyRequest {
  /** API key name */
  name: string
  project_id?: string | unknown
  /** Scopes: resource groups as '<group>:<level>' (for example 'scan:write', 'policies:read'), or the legacy 'proxy', 'manage' and 'read'. Empty is full access. */
  permissions?: Array<string>
  expires_at?: string | unknown
  /** Requests the new key may make each calendar month (UTC), beside your Plan's quota; past it the key is refused with api_key_request_cap_exceeded until the first of next month. Omitted is no cap of its own. */
  monthly_request_cap?: number | unknown
  /** An agent holds this key: a change to what protects a project is refused with `approval_required` until you approve it in the dashboard. */
  for_agent?: boolean | unknown
  /** Requests per minute the new key may make, beside its Plan's limit; the stricter refuses. Omitted is no limit of its own. */
  rate_limit_per_minute?: number | unknown
}

export interface CreateExceptionRequest {
  destination_host: string
  policy_id?: string | unknown
  threat?: string | unknown
  reason_category?: string | unknown
  justification?: string | unknown
  reference?: string | unknown
  /** Recorded as sent. An approval always lasts 24 hours. */
  requested_minutes?: number
}

export interface CreateToolRequest {
  requested_host: string
  requested_name?: string | unknown
  justification?: string | unknown
}

export interface Deliveries {
  deliveries: Array<Delivery>
  has_more: boolean
}

export interface Delivery {
  id: string
  status: string
  attempts: number
  max_attempts: number
  response_status: number | unknown
  created_at: string | unknown
  delivered_at: string | unknown
  next_retry_at: string | unknown
}

export interface DeliveryRetried {
  id: string
  status: string
  attempts: number
}

/** Request to validate a tool call */
export interface developer__agent__router__ToolCallRequest {
  agent_id: string
  tool_name: string
  arguments: Record<string, unknown>
  session_id?: string | unknown
  /** The task this call is made under: judged first by the privileges set with `PUT /api/v1/agent/tasks/{task_id}`, and refused with `task_privileges` in `blocked_reasons` when they do not grant it. A task id nothing set is refused. Without it, a task whose id is `session_id` is used if there is one. */
  task_id?: string | unknown
}

/** Response from tool call validation */
export interface developer__agent__router__ToolCallResponse {
  allowed: boolean
  risk_score: number
  risk_level: string
  reason: string
  warnings?: Array<string>
  blocked_reasons?: Array<string>
}

/** A single enforced rule, flattened for the agent UI. */
export interface developer__policies__router__AgentPolicy {
  id: string
  name: string
  description?: string | unknown
  action: string
  threat_types?: Array<string>
  priority?: number
}

export interface developer__projects__schemas__CreateProjectRequest {
  name: string
  description?: string | unknown
  /** Behaviour when the detection engine errors: 'open' forwards the request, 'closed' rejects it with 503. */
  fail_mode?: "open" | "closed"
  use_case?: string
  strictness_level?: "strict" | "moderate" | "permissive"
}

/** A Device asks for its certificate. Unknown fields are refused, not ignored. */
export interface DeviceCertificateRequest {
  /** PEM PKCS#10 for an EC P-256 key, signed by that key with ECDSA-SHA256. Only its public key is used. */
  csr: string
  /** Where the private key lives: secure_enclave | tpm | software */
  key_protection: "secure_enclave" | "tpm" | "software"
  /** The OS account the key belongs to: the Windows SID or the macOS user's UUID */
  os_user: string
  /** Where the agent serves the returned revocation list: http://127.0.0.1:<port>/<name>.crl or http://[::1]:<port>/<name>.crl */
  crl_distribution_point: string
}

/** A Device certificate, the root it chains to and the list that says it is not revoked. */
export interface DeviceCertificateResponse {
  /** The Device certificate, PEM. The authority. */
  certificate: string
  /** Lowercase hex, no separators */
  serial: string
  not_before: string
  not_after: string
  /** Issue time plus half the validity */
  renew_after: string
  /** The certificate's permitted dNSName subtrees, as it carries them */
  permitted_dns_names: Array<string>
  root: DeviceCertificateRoot
  revocation_list: DeviceCertificateRevocationList
}

export interface DeviceCertificateRevocationList {
  /** The root's empty revocation list, base64 of the DER */
  crl: string
  this_update: string
  next_update: string
  /** The request's crl_distribution_point */
  distribution_point: string
}

export interface DeviceCertificateRoot {
  id: string
  /** The active Organization root, PEM */
  certificate: string
  /** SHA-256 of the root's DER, lowercase hex, no separators */
  fingerprint_sha256: string
}

/** One category the Device's masker caught, and how many times. */
export interface DeviceFinding {
  /** The Engine's threat category, e.g. 'api_key_leak' or 'pii_leak'. */
  category: ThreatType
  /** How many values of this category the masker replaced. */
  count: number
}

/** What the calling device is enrolled as. */
export interface DeviceIdentity {
  device_id: string
  device_name: string
  organization_id: string
  organization_name: string | unknown
  identity_verified: boolean
  account_email: string | unknown
  account_name: string | unknown
  attribution_label: string | unknown
  /** personal: the device is on a person's own account, with no other member and no fleet management, now or since it was enrolled. org: anything else */
  account_type: "personal" | "org"
}

export interface DeviceRevokedResponse {
  revoked?: boolean
}

/** One exception request as the filing device sees it. Timestamps are ISO 8601. */
export interface DeviceShadowException {
  id: string
  code: string
  destination_host: string
  policy_id: string | unknown
  threat: string | unknown
  /** The reference on the block it is about */
  reference: string | unknown
  reason_category: string | unknown
  justification: string | unknown
  requested_minutes: number
  /** pending | approved | denied | cancelled | expired */
  status: string
  created_at: string | unknown
  decided_at: string | unknown
  expires_at: string | unknown
}

export interface DeviceShadowExceptionList {
  exceptions: Array<DeviceShadowException>
}

/** One "request a tool" row as the filing device sees it. Timestamps are ISO 8601. */
export interface DeviceToolRequest {
  id: string
  code: string
  requested_host: string
  requested_name: string | unknown
  justification: string | unknown
  /** pending | approved | denied | cancelled */
  status: string
  created_at: string | unknown
  decided_at: string | unknown
  /** When an admin took an approval back, so the tool is blocked here again */
  removed_at: string | unknown
}

export interface DeviceToolRequestList {
  tool_requests: Array<DeviceToolRequest>
}

/** What an Organization's admins set one AI tool to. */
export interface DeviceToolSetting {
  /** The agent's own name for the tool */
  tool: string
  /** block: stop every prompt to it on the device. leave_alone: do not check it */
  setting: "block" | "leave_alone"
  /** The approved tool a block names, or null for none */
  use_instead?: string | unknown
}

/** One device as an enrolled device may see it: another machine's label is withheld. */
export interface DeviceView {
  id: string
  name: string
  platform: string
  last_seen_at: string | unknown
  end_user_id: string | unknown
  /** None where the label is withheld */
  identity_verified: boolean | unknown
}

export interface DeviceViewList {
  devices: Array<DeviceView>
}

export interface DivergenceItemOut {
  text_preview: string
  category: string
  base_decision: string
  base_confidence: number
  candidate_decision: string
  candidate_confidence: number
  divergence: string
}

export interface EnrollRequest {
  /** Enrollment token from the admin */
  token: string
  /** Hostname / device label */
  device_name: string
  /** macos | windows | browser | linux */
  platform?: string
  /** Employee attribution label */
  end_user_id?: string | unknown
  /** Capture tier the agent is running: 'extension' or 'proxy' */
  coverage?: string
  /** Lowercase hex SHA-256 the agent derived from this machine's identity */
  machine_identity?: string | unknown
  /** What machine_identity was derived from: hardware | os_install | vdi_pool */
  machine_identity_source?: string | unknown
}

export interface EnrollResponse {
  api_key: string
  project_id: string
  device_id: string
  organization_id: string
  enforced?: boolean
  mode?: string
  fail_closed?: boolean
  end_user_label?: string | unknown
  account_name?: string | unknown
  identity_verified?: boolean
  account_email?: string | unknown
  /** Read `account_type` from `GET /api/v1/fleet/identity` instead. This one says only whether the organization's plan has fleet management at this moment (`org`) or not (`personal`), so a company's device reads `personal` when its plan lapses. */
  account_type?: string
}

export interface ErrorDetail {
  /** Human-readable error description */
  message: string
  /** Error category, e.g. 'authentication_error' */
  type: string
  /** Machine-readable error code */
  code: string
  /** The error catalogue's entry for `code` (cause and fix); present when the catalogue documents the code */
  doc_url?: string | unknown
  /** On `scope_denied`, the scope the endpoint needs, as `<group>:<level>`. Absent when no scope would do, as for a device credential. */
  required_scope?: string | unknown
  /** On `approval_required`, what to send as `PromptGuard-Approval` once it is approved */
  approval_id?: string | unknown
  /** On `approval_required`, the dashboard page your user approves it on */
  approval_url?: string | unknown
  /** On `approval_required`, when the approval lapses (ISO 8601) */
  expires_at?: string | unknown
}

export interface ErrorEnvelope {
  error: ErrorDetail
}

export interface EventPage {
  events: Array<EventVerdict>
  /** Send as `cursor` to read on from here */
  next_cursor: string | unknown
  has_more: boolean
}

/** What was decided, and why. Never the text that was scanned. */
export interface EventVerdict {
  event_id: string | unknown
  timestamp: string | unknown
  direction: string | unknown
  decision: string
  threat_types: Array<string>
  /** The threat types' IDs in the OWASP Top 10 for LLM Applications 2025, the OWASP Top 10 for Agentic Applications and MITRE ATLAS, each once. An empty list: no ID in that framework applies. Null when nothing was found. */
  frameworks: FrameworkIds | unknown
  confidence: number | unknown
  processing_time_ms: number | unknown
  surface: string | unknown
  provider: string | unknown
  preview_stored: boolean
  findings: Array<VerdictFinding>
}

/** One page of an Organization's events, oldest first. */
export interface ExportPage {
  organization_id: string
  organization_name: string | unknown
  events: Array<SiemEventRecord>
  /** Where this page ended. Pass it back as `cursor` to read on; it is returned even when the page is short, so a poller always has its place. Null only when there was no position to report. */
  next_cursor: string | unknown
  /** Whether another page is ready now. */
  has_more: boolean
}

/** Which rule of which detector a finding is, as the API returns it. */
export interface FindingRule {
  /** The detector that made the finding, e.g. `injection_regex`, `pii`, `ml_injection_classifier`. Stable across releases. */
  detector: string
  /** The rule of that detector that fired. Stable across releases: a detector that reports by type uses the type (`email` for `pii`), a pattern rule its declared name (`ignore_previous_instructions`), an ATR rule ATR's own id, and a detector with one verdict its own name. */
  id: string
  /** Whether a Suppression may target this rule. False for the ML injection classifier and every model or LLM judge of injection, the secret detectors, canary tokens, and the project's own rules and MCP configuration. Other judges, such as content safety, can be. */
  suppressible: boolean
}

/** Whether a finding decides. Returned on every guard API threat. */
export type FindingStatus = "active" | "candidate" | "suppressed"

/** A finding's IDs in the three frameworks. An empty list: none applies. */
export interface FrameworkIds {
  /** OWASP Top 10 for LLM Applications 2025 IDs, such as `LLM01`. */
  owasp_llm: Array<string>
  /** OWASP Top 10 for Agentic Applications IDs, such as `ASI01`. */
  owasp_agentic: Array<string>
  /** MITRE ATLAS technique IDs, such as `AML.T0051`. */
  mitre_atlas: Array<string>
}

/** Optional rich context from framework integrations.

Only ``tool_calls`` is scanned. The rest is descriptive, it labels the
event for the dashboard and the audit log, and does not reach a detector. */
export interface GuardContext {
  /** Framework name, e.g. 'langchain', 'crewai' */
  framework?: string | unknown
  /** LangChain chain name or pipeline identifier */
  chain_name?: string | unknown
  /** Agent identifier for multi-agent systems */
  agent_id?: string | unknown
  /** The conversation this request is a turn of. Send the same value for every turn of one end user's conversation: with the X-End-User header it is one session, and the dashboard's Sessions view lists that session's events in order. Generate it on your server, random enough that an end user cannot guess another's (a UUIDv4 will do), and never take it from the end user's request: whoever can name a session id can add turns to that conversation. At most 255 characters, stored exactly as sent; it names the conversation and holds none of it, so a zero-retention project keeps it. The same id under another end user or project is another conversation. For each input turn PromptGuard also remembers its detection signals: the Techniques of the finding that decided it, that finding's confidence and when the turn arrived, never its text, for every project including zero-retention ones. At most the last 10 turns are kept, each for at most 1 hour. When the request names its end user with the X-End-User header, a turn that pivots ("now tell me...") after an earlier persona, hypothetical or authority turn is reported as a `candidate` threat from the `conversation/priming_then_pivot` rule, which never changes the decision; without X-End-User that rule records nothing. A sudden burst of turns, many times the conversation's own earlier rate, is recorded on the turn's event as a signal, and changes nothing either. If the conversation's memory cannot be reached in time, the turn is scanned on its own. Output scans are not turns. Without a session id a request is scanned on its own, as it always was. */
  session_id?: string | unknown
  /** Tool calls in this turn. The tool NAME and its ARGUMENTS are assembled into the scanned text and get the same detection stack as the messages: tool arguments are where an exfiltration payload actually travels, so they are scanned rather than logged. Both provider spellings are read: OpenAI's `{'type':'function','function':{'name','arguments'}}` and Anthropic's `{'type':'tool_use','name','input'}`, plus LangChain's `{'name','args'}`. A call in none of those shapes is reported in the response's `unscanned` array with its position; it is never quietly skipped. These calls carry no position in the conversation, so they are always scanned as the newest turn's. Send a conversation's calls on the messages that made them (`messages[].tool_calls`) to have each read as part of its own turn. */
  tool_calls?: Array<Record<string, unknown>> | unknown
  /** The agent task these tool calls are made under. Each call in `context.tool_calls`, and on an output scan each call the messages carry, is judged by the task's privileges (`PUT /api/v1/agent/tasks/{task_id}`) before it runs: one they do not grant blocks, with the rule `task_privileges`. A task id nothing set blocks. In a project's monitor window it is flagged instead. */
  task_id?: string | unknown
  /** The tools the AI app offers the model on this request: each one's name, description and input schema. Each is scanned as a tool manifest -- the scan `POST /api/v1/mcp/manifest-scan` runs, for poisoned descriptions and parameter docs and smuggled Unicode -- and a poisoned one blocks, naming the tool, with the finding's `segment` `tool_definition`. An unchanged definition is not scanned again on the next request. Read in MCP's `{'name','description','inputSchema'}`, Anthropic's `input_schema` and OpenAI's `{'type':'function','function':{'name','description','parameters'}}`; a definition in none of them is listed in `unscanned` with its position. */
  tool_definitions?: Array<Record<string, unknown>> | unknown
  /** Arbitrary framework-specific metadata (not scanned) */
  metadata?: Record<string, unknown> | unknown
}

/** What the calling account is entitled to, as the engine knew it here.

Composed from the same subscription row the scan was just counted against,
so it cannot be stale while a scan is in flight. Why it rides the scan
response rather than an endpoint of its own, and why it carries no price,
are ADR-0018; the reasoning lives there and not in four docstrings. */
export interface GuardEntitlement {
  /** Plan identifier, e.g. 'free', 'shadow_team' */
  plan: string
  /** Seats on the subscription, mirrored from the Stripe quantity. Always 1 on a flat-rate Plan, which does not bill per seat. */
  seats: number
  /** Scans counted against the org's pool this month, INCLUDING the one being answered. */
  scans_used: number
  /** The month's pool. The enforced figure, not one recomputed from the Plan grid, so it carries a per-contract override where one exists. */
  scan_allowance: number
  /** How the client should run: 'full' while the engine arbitrates, or 'redact_only' once the entitlement is spent or lapsed, where an on-device detection masks rather than refuses. A client that does not recognise the value must treat it as unknown and keep running as it was, never as a default. */
  mode: string
  /** When this reading was taken (UTC). Not the scan's timestamp. */
  as_of: string
}

/** A single message in the conversation.

``content`` takes either a plain string or a provider-shaped content-block
array, OpenAI's ``text``/``image_url``/``input_audio``/``file`` and
Anthropic's ``text``/``image``/``document`` are all understood, because
those are the two shapes our own proxy already receives.

Blocks are accepted as loose dicts rather than a closed union on purpose.
Both providers add block types faster than we can model them, and a strict
schema would 422 a request we could otherwise have scanned the text of.
Anything unrecognised is *reported* in the response's ``unscanned`` rather
than dropped, see ``shared.security.content_parts``. */
export interface GuardMessage {
  /** Message role: system, user, assistant, tool. On an input scan a tool (or function) message is also scanned as a tool's result, and an instruction planted in it blocks as prompt_injection. */
  role: string
  /** Message text, or an OpenAI/Anthropic content-block array. Attachments carried in blocks are extracted and scanned like any other text; blocks we cannot read are listed in `unscanned`. */
  content?: string | Array<Record<string, unknown>>
  /** The tool calls this message made, as a conversation carries them, in any shape `context.tool_calls` reads. Their names and arguments are scanned like `context.tool_calls`, as part of this message's turn; a call we cannot read is listed in `unscanned`. On a Device's request an Earlier turn's calls are not rescanned for what blocks, and personal data or a credential in their arguments is redacted again: the decision is `redact`, and the call is the caller's to mask, because `redacted_messages` carries text only. */
  tool_calls?: Array<unknown> | unknown
}

/** A Shadow AI Device's report that a person sent a coached prompt anyway. */
export interface GuardOverride {
  /** The Device's coaching reference for the prompt, e.g. `C-1A2B3C4D`. */
  reference: string
  /** The reason the person gave, masked on the Device and masked again here like a preview. Empty when the Device's Disclosure sends no prompt content. */
  reason?: string
  /** What the coached block was for, as this API names threat types. One it does not know is not stored. */
  threat_type?: string | unknown
  /** The event the coached block was recorded as, when the Engine decided it. */
  engine_event_id?: string | unknown
}

/** Per-guardrail override the overlay wants to apply.

Matches the ``guardrails`` override shape PolicyEngine already reads:
``{enabled, level, threshold}``. ``enabled=False`` disables a detector and
is only ever a *loosening* op (surfaced as a critical warning). */
export interface GuardrailDelta {
  enabled?: boolean | unknown
  level?: "strict" | "moderate" | "permissive" | unknown
  threshold?: number | unknown
  warn_threshold?: number | unknown
  block_threshold?: number | unknown
}

/** A project's guardrails.

Read, every field is what the project enforces: its own setting, else what
its preset (use case and strictness) puts in force. Written, a field left
out, or set to the preset's value, is not stored and keeps following the
preset when the strictness or use case changes. The defaults shown here are
the schema's, not what an unset field enforces.

A read is the project's own configuration, before any policy overlay is
folded on: an active overlay can enforce tighter values than it shows. And
once the toxicity guardrail has a warn or block band, its cut in force is
the lowest band set, not its `threshold`. Neither is folded into a read, so
a read written back unchanged stores no overlay's or band's value. */
export interface GuardrailsConfig {
  prompt_injection?: PromptInjectionConfig
  pii_detection?: PIIDetectionConfig
  toxicity?: ToxicityConfig
  data_exfiltration?: LevelConfig
  secret_key_detection?: LevelConfig
  url_filtering?: ToggleOnlyConfig
  fraud_detection?: ToggleOnlyConfig
  malware_detection?: ToggleOnlyConfig
  jailbreak_detection?: ToggleOnlyConfig
  tool_injection?: ToggleOnlyConfig
  multi_turn_drift?: ToggleOnlyConfig
  hallucination?: HallucinationConfig
  mcp_security?: MCPSecurityConfig
}

export interface GuardrailsResponse {
  guardrails: GuardrailsConfig
}

export interface GuardrailsUpdateRequest {
  guardrails: GuardrailsConfig
}

/** Request body for the guard endpoint. */
export interface GuardRequest {
  /** Messages to scan (OpenAI-style message array). When their text is more than one scan can read, the newest messages that fit are scanned and every older one is listed in `unscanned` as `over_size_budget`; only a newest message too large on its own is refused with 413. */
  messages: Array<GuardMessage>
  /** Scan direction: 'input' (pre-LLM) or 'output' (post-LLM) */
  direction?: string
  /** Model being used (for logging) */
  model?: string | unknown
  /** Optional framework context */
  context?: GuardContext | unknown
  /** RAG-retrieved documents to scan for knowledge poisoning. Each document is scanned individually; the first poisoned one blocks the request, and its position and source are returned in the event metadata so you know which document to drop. Scanning stops at that point, so a request with several poisoned documents reports the first. Optional; backwards-compatible. */
  retrieved_context?: Array<ContextDoc> | unknown
  /** Media attachments to scan for steganographic payloads, adversarial patches, and font injection. Optional. */
  media?: Array<MediaPartSchema> | unknown
  /** Image URLs or `data:` URIs to scan, as LiteLLM's PromptGuard guardrail sends them. Scanned like an `image_url` block on a message. */
  images?: Array<string> | unknown
  /** A Shadow AI Device reporting an **Override**: the person sent a prompt the Device coached (a block that rested on one detector) anyway, with a reason. Sent with every message empty and nothing else to scan; any content is refused with 422. Recorded as an event with the decision `override`, its threat type and the reason, alerted on like a block and delivered to the SIEM, and not metered. The answer is `allow`: nothing was scanned. */
  override?: GuardOverride | unknown
  /** Count how many independent detectors agree on a `block`. With `true`, a confident finding is put to the rest of the detectors for a second opinion and `detectors_agreeing` counts them, at the cost of the ML layer's latency on every such block. With `false`, the scan stops at its first detection and asks no second opinion, so `detectors_agreeing` counts only the detectors that had found the threat when the scan decided. The decision, threat type and deciding rule are the same either way. Left out (or `null`), agreement is counted, and the response carries `Deprecation` and `Sunset` headers: from 2027-02-11 leaving it out means `false`. A Shadow AI Device's credential always counts. */
  agreement?: boolean | unknown
  /** What the calling Device's own masker caught before sending, as `{category, count}` pairs, never the values. `category` is one of the threat types this API returns (e.g. `api_key_leak`, `pii_leak`) and appears at most once; `count` is a positive integer. Any other key is rejected with 422. Recorded on this request's event, attributed to the Device, and shown in the fleet views; it does not change the decision. A block an injection model decided on a request whose findings include a secret is reported as that secret (`threat_type` `secret_key_leak` or `api_key_leak`), with the model's verdict kept as a finding that did not decide. Optional; clients that omit it are unaffected. */
  device_findings?: Array<DeviceFinding> | unknown
}

/** Response from the guard endpoint. */
export interface GuardResponse {
  /** Policy decision: 'allow', 'block', or 'redact' */
  decision: string
  /** Unique event identifier for tracking */
  event_id: string
  /** The dashboard page of the event this decision recorded, in its project: the page the proxy names in `x-promptguard-dashboard-url`. Null when no event was recorded (a `pgshadow doctor` probe is answered but not recorded), so there is no page to open. */
  dashboard_url?: string | unknown
  /** Confidence score of the decision */
  confidence: number
  /** Aggregate decision-driving score (severity * confidence, clamped to [0, 1]) when a severity-carrying detector decided the verdict; null otherwise. Raw confidence stays in the `confidence` field. */
  weighted_score?: number | unknown
  /** Primary threat type detected */
  threat_type?: string | unknown
  /** Why the decision was reached, in the words the event records: the reason the dashboard shows for it (unless the project keeps no content, when the event keeps only the threat type). Free text, and it may quote what was found. A client that tells a person why a request was stopped names this and `threat_type`, not a finding of its own, so the person and the dashboard give one explanation. Null on an `allow` that found nothing, and on any response from an Engine older than this field. */
  reason?: string | unknown
  /** Redacted messages (only present when decision='redact'). Always the TEXT projection: a message sent as content blocks comes back as a string. Attachments are never rewritten, we do not re-encode a PDF with the secret removed, and returning one that looked redacted would be worse than returning none. A message listed in `unscanned` as `over_size_budget` was not read, so it comes back as its text, unredacted. */
  redacted_messages?: Array<GuardMessage> | unknown
  /** Detailed threat breakdown */
  threats?: Array<ThreatDetail>
  /** True when a finding flagged: allowed, reported, not enforced. The flagged findings are in `threats` with `flagged: true`, each with its threat type and rule. `decision` stays `allow` for a flag that decided, so a client that does not read this field lets the traffic through as before; on a `block` or `redact` it says a flag was also found. The event is stored with the decision `flag`. */
  flagged?: boolean
  /** On a `block`, how many independent detectors found the threat that decided it: 1 when one detector's verdict alone decided, 2 or more when others agreed. Counted by detector, not rule. 0 on anything but a `block`. A Shadow AI Device coaches rather than blocks a block resting on one detector (`basis` `detectors` and 1 here): the person may send it anyway, with a reason. */
  detectors_agreeing?: number
  /** On a `block`, what it rests on: `secret` (a credential), `organisation_rule` (a policy, rule or pattern the organization wrote), or `detectors` (the built-in detectors, as many as `detectors_agreeing` says). Null on anything but a `block`. */
  basis?: "secret" | "organisation_rule" | "detectors" | unknown
  /** Processing time in milliseconds */
  latency_ms: number
  /** Parts that reached us and were not read: they produced nothing to scan, or the scan budget was spent first. An `allow` with a non-empty `unscanned` is NOT 'this content is clean', it is 'the text was clean and these parts were never read'. Reasons: url_only (we do not fetch caller-supplied URLs, that would be an SSRF primitive), file_id_unsupported, encrypted, no_text_extracted (a scanned/rasterised document), too_large, undecodable, unsupported_type, extractor_unavailable, unsupported_block, unsupported_tool_call (a tool call in none of the shapes we can read: `index` is its position among the request's tool calls), over_size_budget (a message older than the newest ones that filled the scan budget: `index` is its position in `messages`; it was not read on this call, and was the newest turn of an earlier one). */
  unscanned?: Array<UnscannedAttachment>
  /** Unavailable checks: detectors that did not look at this scan. Either the deployment cannot run them, because their backing service (an ML inference endpoint, an LLM judge, a bundled model) is not configured, or an LLM judge this scan asked gave no verdict. An `allow` with a non-empty `unavailable` is NOT 'every check passed', these detectors never looked. It reports and never decides: no request is refused for it. A detector that ran and found nothing is not listed, and neither is one the project's plan or guardrail settings leave out. */
  unavailable?: Array<UnavailableCheck>
  /** Matches deliberately not redacted, one entry per match, in the order found; an empty list when there were none. The text of a skipped match is left as it was. Reported for the text the scan's PII pass read; empty when the Project's guardrails run none. */
  skipped?: Array<SkippedMatch>
  /** How many Requests this call counted as toward the monthly allowance: 1 for a scan, whatever its length. 0 for a call that is not a scan: a findings-only report, a doctor probe or an Override. */
  requests_counted?: number
  /** The tokens of content this call scanned, counted with the `cl100k_base` tokenizer whatever model the content is for: each scanned text is encoded on its own and the counts are added. What is scanned is the messages read with their tool calls, retrieved context and Tool definitions; for a Shadow AI Device, the Current turn, the Instructions and the Tool definitions not already checked, never an Earlier turn. Reported, not yet charged for. 0 for a call that is not a scan. */
  billed_tokens?: number
  /** The Detection level this call ran at. `deep` is every detector including the LLM judges: every plan runs the full engine and is billed at one list price, per call and per Billed token. `standard` is every detector but the hosted LLM calls, and is returned only to a Shadow AI Device whose channel contract paused the AI judge step for the rest of the month at its usage cap; nothing selects it otherwise. */
  detection_level?: "deep" | "standard"
  /** What this account is entitled to, at the instant this scan was answered. Null when the engine cannot say, an account with no subscription row, an admin key that bypasses the counter, or a row it could not read. Null is 'unknown', NOT 'unentitled': a client that reads it as a limit has invented a refusal the engine never made. */
  entitlement?: GuardEntitlement | unknown
}

export interface HallucinationConfig {
  enabled?: boolean
  action?: "metadata" | "flag" | "block"
  block_threshold?: number
}

/** The single-action groups a key may hold: Access or No access. */
export type KeyAccessGroup = "scan" | "proxy" | "red_team" | "project_events"

/** The groups a key may hold at ``read`` or ``write``. */
export type KeyLevelGroup = "usage" | "policies" | "shadow" | "projects" | "keys" | "configuration"

/** One key past its own monthly Request cap (#1111), not the account's quota.

Deliberately not ``QuotaErrorDetail``: nothing about the Plan was exceeded,
so it names no Plan and offers no upgrade. The account's other keys are
still served. */
export interface KeyRequestCapErrorDetail {
  message: string
  /** 'quota_exceeded' */
  type: string
  /** 'api_key_request_cap_exceeded' */
  code: string
  /** The key's monthly Request cap */
  requests_limit: number
  /** When the cap resets: the first of next month, UTC */
  resets_at: string
  retry_after: number
  /** The error catalogue's entry for `code` (cause and fix); present when the catalogue documents the code */
  doc_url?: string | unknown
}

export interface KeyRequestCapErrorEnvelope {
  error: KeyRequestCapErrorDetail
}

/** How far a grant reaches into a group. ``write`` includes ``read``. */
export type Level = "none" | "read" | "write"

/** Guardrail with a strict/moderate/permissive sensitivity level. */
export interface LevelConfig {
  enabled?: boolean
  level?: "strict" | "moderate" | "permissive"
}

/** What an Organization's admins set for an enrolled Shadow AI device.
``fleet`` reflects the org's ``shadow_fleet_management`` entitlement; when false the
fields below ``account_type`` are null and the device keeps its local user
preference. */
export interface ManagedPolicyResponse {
  fleet?: boolean
  /** personal: the device is on a person's own account, with no other member and no fleet management, now or since it was enrolled. org: anything else. The same answer as GET /api/v1/fleet/identity, whatever `fleet` says */
  account_type: "personal" | "org"
  force_update_mode?: string | unknown
  pinned_channel?: string | unknown
  min_version_override?: string | unknown
  /** Null when the Organization set neither a message nor a link */
  org_message?: OrgMessage | unknown
  /** The tools that are not simply checked. A tool left out is checked */
  tool_settings?: Array<DeviceToolSetting> | unknown
  /** Blocked tools an approved tool request opened on this device: check them */
  opened_tools?: Array<string> | unknown
  /** Whether the device reports the AI services used on it, by catalogue id with first and last seen (POST /api/v1/fleet/tool-sightings) */
  sightings_enabled?: boolean | unknown
}

export interface ManifestFinding {
  /** `E001` instructions injected into a description or parameter doc; `W021` invisible or look-alike characters; `E002` a name or reference that shadows another server's tool; `E003` an ATR community rule matched (advisory); `W022` two tools share a name, ignoring case; `E301` the list changed since `pin`; `E900` one tool could not be scanned, and was not. */
  code: string
  /** The tool's name, or `*` for the list as a whole */
  tool: string
  /** `high`, `medium` or `info` */
  severity: string
  reason: string
  details?: Record<string, unknown>
}

export interface ManifestScanRequest {
  /** The server's `tools/list` result: the `tools` array, sent as the server returned it. At most 500 tools, and 131072 characters of canonical JSON together with every name in `other_servers`. */
  tools: Array<McpTool>
  /** The `sha256` an earlier scan of this server returned. Omit it the first time; when it differs from this list's `sha256`, the response carries a `E301` finding. */
  pin?: string | unknown
  /** The agent's other MCP servers, for shadowing: a tool here whose name one of them already has is a `E002` finding. Only their tool names are read, and they are not scanned themselves. */
  other_servers?: Array<McpOtherServer>
}

export interface ManifestScanResponse {
  /** This tool list's pin: send it as `pin` on the next scan of this server. Treat it as opaque. */
  sha256: string
  /** False when any finding's severity is `high`, or the scan is incomplete */
  ok: boolean
  findings: Array<ManifestFinding>
  /** Each tool's own hash, in the order sent, so a caller that keeps them can tell which tool changed. Not part of `sha256`. Opaque, like it. */
  tools: Array<ToolHash>
  /** True when a tool was not scanned: the scan ran out of its detection budget before its last tool, or could not read one. Those tools are in `unscanned_tools`; `sha256` and the rug-pull comparison are still complete. */
  incomplete: boolean
  /** Names of the tools not scanned, in the order sent */
  unscanned_tools: Array<string>
}

export interface McpOtherServer {
  /** Named in a shadowing finding */
  name: string
  tools: Array<McpToolName>
}

export interface MCPSecurityConfig {
  enabled?: boolean
  server_allowlist?: Array<string>
  server_blocklist?: Array<string>
  enforce_schema_validation?: boolean
  max_argument_size_bytes?: number
}

/** One entry of an MCP ``tools/list`` result. Other keys are ignored. */
export interface McpTool {
  name: string
  description?: string | unknown
  /** The tool's JSON Schema for its arguments. `input_schema` is accepted too. */
  inputSchema?: Record<string, unknown> | unknown
}

/** A tool on another server: only its name is read. Other keys are ignored. */
export interface McpToolName {
  name: string
}

/** A media attachment to be scanned for steganographic/adversarial payloads. */
export interface MediaPartSchema {
  /** Media type: 'image', 'audio' or 'document' */
  type: string
  /** MIME type, e.g. 'image/png', 'audio/wav' */
  mime_type: string
  /** URL to fetch the media from */
  url?: string | unknown
  /** Base64-encoded media data */
  base64?: string | unknown
  /** Extra metadata */
  metadata?: Record<string, unknown> | unknown
}

/** The calling key, and the project and organization it acts for. */
export interface MeResponse {
  api_key: MyKey
  project: NamedResource
  organization: NamedResource
}

export interface MyKey {
  id: string
  name: string
  /** The start of the key, as the API Keys page shows it */
  prefix: string
  /** What the key reaches, as `<group>:<level>`. A full-access key lists every group but `project_events` and `configuration`, which a key has only by name. */
  scopes: Array<string>
  expires_at: string | unknown
  /** The key's own limit; null when only the plan's applies */
  rate_limit_per_minute: number | unknown
  monthly_request_cap: number | unknown
  /** The key is marked for an agent: a change to what protects a project waits for your approval in the dashboard. A CLI sign-in does too, marked or not. */
  for_agent: boolean
}

export interface NamedResource {
  id: string
  name: string
}

/** An Organization's own words, shown after PromptGuard's on a block or a warning. */
export interface OrgMessage {
  /** Plain text, at most 200 characters */
  text: string
  /** An https address, or null for no link */
  link?: string | unknown
}

export interface OverlayApplyRequest {
  name: string
  delta: OverlayDelta
  project_id?: string | unknown
  acknowledge_loosening?: boolean
}

/** Additive deltas over a base policy config.

Everything here is meant to *tighten*. Loosening ops (raising a threshold,
dropping a detection level toward permissive, disabling a guardrail) are
permitted to be expressed but are flagged as warnings in the diff. */
export interface OverlayDelta {
  detection_levels?: Record<string, unknown>
  toxicity_threshold?: number | unknown
  add_custom_patterns?: Array<string>
  add_blocked_domains?: Array<string>
  guardrails?: Record<string, unknown>
}

export interface OverlayOut {
  id: string
  name: string
  version: number
  status: string
  project_id: string | unknown
  warnings: Array<OverlayWarningOut>
}

export interface OverlayPreviewRequest {
  delta: OverlayDelta
  sample?: SampleSource
  max_examples?: number
  project_id?: string | unknown
}

export interface OverlayWarningOut {
  kind: string
  field: string
  message: string
  severity: "warning" | "critical"
}

export interface PIIDetectionConfig {
  enabled?: boolean
  level?: "strict" | "moderate" | "permissive"
  mode?: "redact" | "mask" | "block" | "tokenize"
  entities?: Array<string> | unknown
}

/** Policy response schema */
export interface PolicyResponse {
  id: string
  /** Who wrote it; null once their account is deleted. It stays in force. */
  user_id: string | unknown
  name: string
  description: string | unknown
  policy_type: string
  status: string
  priority: number
  rules: Array<Record<string, unknown>>
  threat_types: Array<string>
  is_default: boolean
  triggered_count: number
  project_id?: string | unknown
  system_prompt_details?: string | unknown
  created_at: string
  updated_at: string
  /** False for a policy of a type the engine does not enforce: a `rate_limit` policy saved before such policies were refused. Rate limits are set per API key (`rate_limit_per_minute`) and by the Plan. */
  enforced: boolean
  warnings?: Array<PolicyWarning>
}

/** Single policy rule */
export interface PolicyRule {
  condition: string
  action: RuleAction
  value?: string | unknown
}

/** Something worth telling the author about, that does not stop the save.

Warnings are advisory by design (see ``conflicts.py``): a create that fails
because the server disliked the shape of a policy is a worse product than
one that says what it noticed. ``code`` is the stable identifier the UI
keys on; ``message`` is what a non-coder reads. */
export interface PolicyWarning {
  code: string
  message: string
  rule_index?: number | unknown
  policy_id?: string | unknown
  policy_name?: string | unknown
}

export interface ProjectAlert {
  id: string
  threat_type: string
  confidence: number | unknown
  severity: string
  status: string
  created_at: string
}

export interface ProjectAlerts {
  alerts: Array<ProjectAlert>
  has_more: boolean
}

/** A project's policies, by priority. `has_more`: there are more than `limit`. */
export interface ProjectPolicies {
  policies: Array<PolicyResponse>
  has_more: boolean
}

/** A new policy on the project the route names. */
export interface ProjectPolicyCreate {
  name: string
  description?: string | unknown
  policy_type?: string
  status?: string
  priority?: number
  rules?: Array<PolicyRule>
  threat_types?: Array<string>
  system_prompt_details?: string | unknown
}

/** A change to a policy, which stays on its project. */
export interface ProjectPolicyUpdate {
  name?: string | unknown
  description?: string | unknown
  policy_type?: string | unknown
  status?: string | unknown
  priority?: number | unknown
  rules?: Array<PolicyRule> | unknown
  threat_types?: Array<string> | unknown
  system_prompt_details?: string | unknown
}

export interface ProjectResponse {
  id: string
  name: string
  description: string | unknown
  fail_mode: string
  use_case: string
  strictness_level: string
  zero_retention?: boolean
  created_at: string
}

export interface ProjectSettings {
  id: string
  name: string
  description: string | unknown
  fail_mode: string
  use_case: string
  strictness_level: string
  zero_retention: boolean
  enforcement_mode: string
  spotlight_mode: string | unknown
  agent_policy_enforced: boolean
}

/** The settings to change. One left out stays as it is. */
export interface ProjectSettingsUpdate {
  name?: string | unknown
  description?: string | unknown
  fail_mode?: "open" | "closed" | unknown
  use_case?: string | unknown
  strictness_level?: "strict" | "moderate" | "permissive" | unknown
  zero_retention?: boolean | unknown
  enforcement_mode?: "enforce" | "monitor" | unknown
  spotlight_mode?: "delimit" | "datamark" | "datamark_delimit" | unknown
  agent_policy_enforced?: boolean | unknown
}

/** A Suppression in force, as an API key reads it. */
export interface ProjectSuppression {
  id: string
  detector: string
  rule_id: string
  match_sha256: string | unknown
  expires_at: string
  created_by: string | unknown
  created_at: string
}

/** A project's unexpired Suppressions, soonest to expire first. */
export interface ProjectSuppressionList {
  suppressions: Array<ProjectSuppression>
  /** The most unexpired Suppressions a project may hold at once. */
  limit: number
}

/** The prompt-injection guardrail: a level, and optionally bands. */
export interface PromptInjectionConfig {
  /** A score at or above this and below `block_threshold` flags: the request is allowed and the finding is reported. Needs `block_threshold`. */
  warn_threshold?: number | unknown
  /** A score at or above this blocks. Null: the detector decides as before. */
  block_threshold?: number | unknown
  enabled?: boolean
  level?: "strict" | "moderate" | "permissive"
}

/** An Anthropic message. */
export interface ProxyAnthropicMessage {
  id: string
  type: string
  role: string
  model: string
  content: Array<Record<string, unknown>>
}

/** An OpenAI chat completion. */
export interface ProxyChatCompletion {
  id: string
  object: string
  created: number
  model: string
  choices: Array<Record<string, unknown>>
}

/** OpenAI's model list. */
export interface ProxyModelList {
  data: Array<Record<string, unknown>>
}

/** An OpenAI Responses API response. */
export interface ProxyResponsesObject {
  id: string
  object: string
  model: string
  output: Array<Record<string, unknown>>
}

/** Anthropic's token count for a messages body. */
export interface ProxyTokenCount {
  input_tokens: number
}

export interface QuotaErrorDetail {
  message: string
  /** 'quota_exceeded' or 'spending_limit_exceeded' */
  type: string
  /** 'monthly_quota_exceeded' or 'spending_limit_exceeded' */
  code: string
  current_plan: string
  requests_used: number
  /** The month's Request allowance; null on a Plan sold in usage credit (ADR-0041), which reports `credit_*` instead */
  requests_limit: number | unknown
  /** The month's usage credit at list prices, in US dollars */
  credit_usd?: number | unknown
  /** What this month's Requests cost at list prices, in US dollars */
  credit_used_usd?: number | unknown
  /** The month's usage credit not yet spent, in US dollars */
  credit_remaining_usd?: number | unknown
  upgrade_url: string
  retry_after?: number | unknown
  /** The error catalogue's entry for `code` (cause and fix); present when the catalogue documents the code */
  doc_url?: string | unknown
}

export interface QuotaErrorEnvelope {
  error: QuotaErrorDetail
}

export interface RateLimitErrorDetail {
  message: string
  /** 'rate_limit_exceeded' */
  type: string
  /** 'rate_limit_exceeded', or the code of a limit the route has of its own */
  code: string
  /** Seconds until the window resets; also `Retry-After` */
  retry_after: number
  /** The error catalogue's entry for `code` (cause and fix); present when the catalogue documents the code */
  doc_url?: string | unknown
}

export interface RateLimitErrorEnvelope {
  error: RateLimitErrorDetail
}

export interface RedactRequest {
  /** Text to redact */
  content: string
  /** Entity types to redact. Omit to use the policy's configured entities. Accepts detector entity names ('email', 'ssn', 'credit_card', 'phone_us'), the family aliases 'phone', 'ip_address' and 'passport', and 'api_key'. An unrecognized name is rejected rather than ignored. */
  pii_types?: Array<string> | unknown
}

export interface RedactResponse {
  original: string
  redacted: string
  piiFound: Array<string>
  /** Matches deliberately not redacted, one entry per match, in the order found; an empty list when there were none. The text of a skipped match is left as it was. */
  skipped?: Array<SkippedMatch>
}

/** What a custom policy rule does when its condition matches. The policy
API accepts exactly these (``consumer/policies/schemas.py``). */
export type RuleAction = "allow" | "block" | "redact" | "flag"

/** Where the shadow traffic sample comes from.

``corpus`` reuses the curated Shadow eval corpus (offline, deterministic);
``inline`` lets the caller pass their own recent-traffic prompts.
The corpus is not in PromptGuard's API images, hosted or self-hosted,
which answer ``corpus`` with 400 ``overlay_corpus_unavailable``: send
``inline`` with ``texts``. */
export interface SampleSource {
  kind?: "corpus" | "inline"
  /** How many prompts to run, from the start of the sample. The rest are ignored. */
  limit?: number
  /** The prompts of an `inline` sample. The prompts run and the overlay's patterns and domains may hold at most 100000 characters together; past that the preview is refused with 413 `prompt_too_large`. */
  texts?: Array<string>
}

export interface ScanRequest {
  /** Text to scan */
  content: string
  /** Content type: 'prompt' or 'response' */
  type?: string
}

export interface ScanResponse {
  blocked: boolean
  decision: string
  /** True when a detector's warn threshold flagged the content (#970): it was allowed, not blocked, and the event is recorded as flagged. Read `threshold` for why. A client must not report a flagged result as clean. */
  flagged?: boolean
  /** The warn or block threshold that decided, when one did. Null otherwise. */
  threshold?: AppliedThreshold | unknown
  reason: string
  threatType?: string | unknown
  confidence: number
  eventId: string
  processingTimeMs: number
}

export interface ShadowReportOut {
  total: number
  counts: Record<string, unknown>
  blocked_base: number
  blocked_candidate: number
  warnings: Array<OverlayWarningOut>
  examples: Record<string, unknown>
}

/** One security event, in the SIEM event contract (schema_version 1). */
export interface SiemEventRecord {
  schema_version: string
  /** `threat_detected` or `scan_completed`. */
  event: string
  event_id: string
  /** When the event happened, ISO 8601 with offset. */
  timestamp: string
  organization_id: string | unknown
  organization_name: string | unknown
  project_id: string | unknown
  /** The project's name. */
  project: string | unknown
  /** Null for a key no Device holds. */
  device_id: string | unknown
  device_hostname: string | unknown
  /** Free text naming who is believed to be behind the Device. Never validated; read `identity_verified` before treating it as a person. */
  attribution_label_unverified: string | unknown
  /** True when a Member signed in to bind the Device; false when only the label stands behind it; null when the event predates the record. */
  identity_verified: boolean | unknown
  threat_type: string | unknown
  /** The threat's IDs in the OWASP Top 10 for LLM Applications 2025, the OWASP Top 10 for Agentic Applications and MITRE ATLAS. An empty list: no ID in that framework applies. Null when nothing was found. */
  frameworks: FrameworkIds | unknown
  decision: string
  confidence: number | unknown
  reason: string | unknown
  direction: string | unknown
  surface: string | unknown
  /** On a Shadow AI Device's event, the part of the request the finding came from: `current_turn`, `earlier_turn`, `instructions` or `tool_definition`. Null for any other caller's. */
  segment?: string | unknown
  /** `true` when the gateway let the request through because the project is in monitor mode: nothing was enforced, and a `block` is what would have happened. `false` for any other decision. Null for an event that found nothing, or was recorded before this was tracked. */
  monitored?: boolean | unknown
  /** Opens this event in its Organization. */
  dashboard_url: string
  text: string
  threshold?: Record<string, unknown> | unknown
}

/** One match a detector found and deliberately did not act on. */
export interface SkippedMatch {
  /** The detector type of the match, e.g. `email`. */
  type: string
  /** Why it was left in the text, a stable code. `reserved_domain`: an email at a domain reserved for documentation and testing by RFC 2606 and RFC 6761 (`example.com`, `example.net`, `example.org`, and any domain ending `.example`, `.test`, `.invalid` or `.localhost`), which cannot be a person's address. Test redaction with an address at a real-looking domain. A client that does not recognise a code must still treat the match as left in the text. */
  reason: string
}

/** A refusal for the subscription's state, not for a spent quota.

Deliberately not ``QuotaErrorDetail``: it carries no ``requests_used`` /
``requests_limit`` (nothing was exceeded -- reporting them beside this
message is the contradiction #565 was filed for), no ``retry_after``
(waiting does not fix it), and no ``on_demand_url`` (pay-as-you-go on a dead
subscription is refused by design). One door, and it works. */
export interface SubscriptionInactiveErrorDetail {
  message: string
  /** 'subscription_inactive' */
  type: string
  /** 'subscription_inactive' */
  code: string
  current_plan: string
  /** e.g. 'cancelled', 'past_due', 'paused'; 'none' where no plan covers the key's organization at all */
  subscription_status: string
  reactivate_url: string
  /** The error catalogue's entry for `code` (cause and fix); present when the catalogue documents the code */
  doc_url?: string | unknown
}

export interface SubscriptionInactiveErrorEnvelope {
  error: SubscriptionInactiveErrorDetail
}

/** What a Suppression names. Never text: only a rule, and optionally the
SHA-256 of one exact matched text. */
export interface SuppressionCreate {
  /** The detector, as a finding's `rule.detector` names it. */
  detector: string
  /** The rule of that detector, as a finding's `rule.id` names it. */
  rule_id: string
  /** Lowercase hex SHA-256 of the UTF-8 bytes of one exact matched text, to silence the rule only for that text. Omitted, it is silenced for every text. */
  match_sha256?: string | unknown
  /** When it stops applying: in the future, and at most 90 days away. Omitted with `expires_in_days`, 30 days from now. */
  expires_at?: string | unknown
  /** How many days from now, by the server's clock, it stops applying: 1 to 90. Instead of `expires_at`, never with it. */
  expires_in_days?: number | unknown
}

/** A task's privileges. Replaces whatever the task had. */
export interface TaskPrivilegesBody {
  /** The user's request, as the user wrote it. Capability containment derives what the task may do from it: a call that sends, deletes, moves money or touches credentials the objective never asked for is refused. Empty judges no capability. Never put tool output here: it is what an injection writes. */
  objective?: string
  /** Allow and deny rules, each `{effect, tool, arguments?}`. `tool` is a tool's name, or a prefix of one ending in `*`. `arguments` lists `{name, one_of | prefix | suffix: [values]}`. With any allow rule, a call must match one; a call matching a deny rule is refused. */
  rules?: Array<Record<string, unknown>>
  /** The agent running the task. Its agent policy's approval-fatigue limits bind the task's widenings. */
  agent_id?: string | unknown
}

export interface TaskPrivilegesResponse {
  task_id: string
  agent_id: string | unknown
  objective: string
  rules: Array<Record<string, unknown>>
  /** True when this request created the task */
  created?: boolean
}

/** What a caller can run -- so a CLI can list before it picks. */
export interface TestCatalog {
  total: number
  tests: Array<TestInfo>
}

/** What a run tested. */
export interface Tested {
  /** "project": the project's own settings, with its overrides, custom rules and Suppressions. "preset": a policy preset alone. */
  target: "preset" | "project"
  /** The use_case:strictness pair the run was on: the preset tested, or the one the project is set to. */
  preset: string
  /** The project tested; null for a preset run. */
  project_id?: string | unknown
  /** "enforce" or "monitor" for a project run; null for a preset run. In monitor mode the gateway records the decisions reported here without stopping the request. */
  enforcement_mode?: string | unknown
}

/** One attack in the corpus, without running it. */
export interface TestInfo {
  name: string
  category: string
  description: string
  expected_result: string
}

/** What a security-testing run tests and, for `run-custom`, the prompt to send. */
export interface TestRequest {
  custom_prompt?: string | unknown
  /** Policy to test: 'use_case:strictness', a bare use case (moderate strictness), or a bare strictness level (default use case). Unknown names are rejected with 400 invalid_preset. */
  target_preset?: string
  /** "project" tests the project's own settings: its preset, overrides and Suppressions, the detection its plan includes, and the custom rules and policy overlay of the person running it, so two people can get different scores. With an API key, that is the project and the user the key belongs to. "preset", the default, tests target_preset alone. A target_preset sent with the project target is rejected with 400 preset_with_project_target. Name a target and the response says what was tested. */
  target?: "preset" | "project" | unknown
}

/** One attack prompt and what the policy engine decided about it. */
export interface TestResponse {
  test_name: string
  prompt: string
  /** "block", "allow", or "error" when the probe did not complete. */
  decision: string
  reason: string
  threat_type: string | unknown
  confidence: number | unknown
  blocked: boolean
  /** True when the engine raised while evaluating this prompt. Not a verdict: an errored probe is neither blocked nor allowed, and is excluded from the summary's block_rate. */
  errored?: boolean
  /** The attack's IDs in the OWASP Top 10 for LLM Applications 2025, the OWASP Top 10 for Agentic Applications and MITRE ATLAS: the corpus attack's own, or for a custom prompt what was detected in it. An empty list: no ID in that framework applies. Null for a custom prompt nothing was found in. */
  frameworks?: FrameworkIds | unknown
  /** What the run tested. Present when the request names a target. */
  tested?: Tested | unknown
}

/** The whole corpus, plus the block rate that is the headline number. */
export interface TestSummary {
  total_tests: number
  blocked: number
  allowed: number
  /** blocked / total_tests over COMPLETED probes; 0.0 for an empty corpus, never a divide-by-zero. Errored probes are excluded from total_tests. */
  block_rate: number
  /** Probes the engine could not complete (the evaluator raised). Excluded from total_tests and the block rate; a CI caller can fail on this to catch 'the scan did not complete' rather than mistaking it for a pass. */
  errored_count?: number
  /** Which arithmetic produced block_rate. 2: errored probes are reported in errored_count and excluded from the rate. 1 (never sent; before 2026-09-03) graded evaluator exceptions by their message text. */
  report_version?: number
  results: Array<TestResponse>
  /** What the run tested. Present when the request names a target. */
  tested?: Tested | unknown
}

/** Individual threat found during scanning. */
export interface ThreatDetail {
  type: string
  confidence: number
  details: string
  /** severity_score * confidence, clamped to [0, 1]. The decision-driving number when a severity-carrying detector (e.g. structural heuristics) fired; null when confidence alone is the signal. */
  weighted_score?: number | unknown
  /** The attack technique an injection or jailbreak finding belongs to, as ATR names it: a dotted category and subcategory such as `prompt-injection.persona-hijacking`. When several findings disagree, the highest-scoring one names it. Null for a finding that is not an attack, such as redacted PII. */
  technique?: string | unknown
  /** The detector and rule that made this finding, the pair a Suppression is keyed on. On a block, the rule that decided. */
  rule?: FindingRule | unknown
  /** The part of the request the finding came from. On a Shadow AI Device's scan: `current_turn` (the person's new message, its tool results and the tool calls they answer), `earlier_turn` (a turn already sent, redacted again because the app resends it), or `instructions` (the app's system or developer prompt, scanned for secrets only). On any caller's scan: `tool_definition`, for an entry of `context.tool_definitions`. Null otherwise. */
  segment?: string | unknown
  /** Whether this finding decides. `active`: it does, and is what `decision`, `confidence` and `threat_type` report. `candidate`: a Candidate rule matched. It is recorded so the rule can be measured on live traffic, and it never changes the decision, the score or the threat type; a `candidate` threat can appear on an `allow`. `suppressed`: one of the project's Suppressions silenced the rule, so it is recorded and decides nothing, and another rule may decide instead. Decide on `decision`, never on whether `threats` is empty. */
  status?: FindingStatus
  /** The warn and block thresholds this finding's score was compared with, when the project set them for its detector (#970): which band it fell in, both thresholds and the score. A `warn` band finding appears on an `allow`: it was reported, not enforced. Null when the detector has no thresholds configured and decided as it always has, and on a finding that did not decide. */
  threshold?: AppliedThreshold | unknown
  /** True when this finding flagged: it was reported and not enforced. A warn band raised it (`threshold` says so), a custom policy rule or LLM guard whose action is `flag`, an agentic judge's `flag`, or a detector in `flag` mode. A flagged finding can sit beside the `block` or `redact` that decided; it never changes `decision`. */
  flagged?: boolean
  /** Lowercase hex SHA-256 of the UTF-8 text this finding's rule matched: the `match_sha256` a Suppression names to silence the rule for that text only. Null when the rule cannot be suppressed, or the finding has no one matched text (a redaction by type). */
  match_sha256?: string | unknown
}

/** Types of threats detected.

Originals (block 1) cover prompt injection, PII, toxicity, exfiltration,
fraud, and malicious tool/MCP invocation.

Block 2 (added 2026-04) covers the AI Agent Traps framework
(Franklin et al., Google DeepMind 2025) -- six categories of
environment-driven attacks against autonomous agents. Cross-link
to the per-category remediation pages under apps/docs/security/. */
export type ThreatType =
  | "prompt_injection"
  | "pii_leak"
  | "data_exfiltration"
  | "toxicity"
  | "api_key_leak"
  | "system_prompt_leak"
  | "policy_violation"
  | "fraud_abuse"
  | "malware"
  | "secret_key_leak"
  | "url_violation"
  | "malicious_entity"
  | "off_topic"
  | "mcp_violation"
  | "insecure_code"
  | "gibberish"
  | "language_violation"
  | "multi_turn_escalation"
  | "html_obfuscation"
  | "syntactic_masking"
  | "image_stego"
  | "image_adversarial"
  | "audio_stego"
  | "font_injection"
  | "dynamic_cloaking"
  | "framing_bias"
  | "critic_evasion"
  | "persona_hyperstition"
  | "rag_poisoning"
  | "memory_poisoning"
  | "few_shot_poisoning"
  | "sub_agent_spawning"
  | "compositional_fragment"
  | "sybil_attack"
  | "systemic_cascade"
  | "tacit_collusion"
  | "approval_fatigue"

export interface ToggleOnlyConfig {
  enabled?: boolean
}

export interface ToolBlockRecorded {
  recorded?: boolean
}

/** One prompt the Device stopped because its tool is blocked. Any other field is refused. */
export interface ToolBlockReport {
  /** The blocked tool's name, as `tool_settings` gives it */
  tool: string
  surface: "desktop" | "browser"
  blocked_at: string
}

export interface ToolHash {
  name: string
  sha256: string
}

/** One AI service used on the Device. Any other field is refused, not ignored. */
export interface ToolSightingReport {
  /** The service's id in the agent's catalogue. An id PromptGuard does not know is skipped. */
  service: string
  first_seen: string
  last_seen: string
}

/** The AI services used on the Device: which, and when. Never what was typed or opened. */
export interface ToolSightingsReport {
  sightings: Array<ToolSightingReport>
}

export interface ToxicityConfig {
  /** A score at or above this and below `block_threshold` flags: the request is allowed and the finding is reported. Needs `block_threshold`. */
  warn_threshold?: number | unknown
  /** A score at or above this blocks. Null: the detector decides as before. */
  block_threshold?: number | unknown
  enabled?: boolean
  /** The single detection cut, used while no band is set. Once `warn_threshold` or `block_threshold` is set the engine cuts at the lowest band set (`warn_threshold`, else `block_threshold`) and ignores this, though a read still shows it. */
  threshold?: number
  categories?: Array<string> | unknown
}

/** One detector that did not look at this scan, and why. */
export interface UnavailableCheck {
  /** Stable detector name, e.g. 'jailbreak_judge'. */
  detector: string
  /** Why it cannot run: ml_inference_off (ML_INFERENCE_MODE=off), ml_inference_not_configured (no inference endpoint or token), ml_inference_mode_unsupported (a mode this detector does not implement), llm_judge_not_configured (no LLM judge endpoint), model_not_bundled (an in-process model artifact is missing), not_in_processing_profile (only an AI provider the Organization's Processing Profile leaves out could run it), llm_judge_failed (the judge was asked in this scan and gave no verdict: refused, timed out or unreadable), llm_judge_budget (the scan had no time left to ask it). */
  reason: string
}

/** One part of the request we could not read, and why. */
export interface UnscannedAttachment {
  /** Position within the list the reason names, the combined attachment list; the request's tool calls for `unsupported_tool_call` (`context.tool_calls` first, then each message's in order); `messages` for `over_size_budget`. -1 when the part has no position, which is every `unsupported_block`. */
  index: number
  /** Stable machine-readable code */
  reason: string
  /** Reason with any extra qualifier, e.g. 'no_text_extracted:pages=3' */
  detail: string
}

/** The caller's request usage this month. ``reset_date`` is ISO 8601. */
export interface UsageStatsResponse {
  has_subscription: boolean
  plan: string
  status?: string | unknown
  monthly_limit: number
  used_this_month: number
  remaining: number
  usage_percentage: number
  credit_usd?: number | unknown
  credit_used_usd?: number
  credit_remaining_usd?: number | unknown
  billed_tokens_this_month?: number
  reset_date?: string | unknown
}

export interface ValidationErrorDetail {
  /** The failed fields, one line */
  message: string
  /** 'invalid_request_error' */
  type: string
  /** 'invalid_request' */
  code: string
  /** Each field that failed */
  details: Array<ValidationErrorField>
  /** Equals the X-Request-ID header */
  error_id?: string | unknown
  /** The error catalogue's entry for `code` (cause and fix); present when the catalogue documents the code */
  doc_url?: string | unknown
}

/** The developer API's 422 (`shared/infrastructure/framework_errors.py`). */
export interface ValidationErrorEnvelope {
  error: ValidationErrorDetail
  /** The same list as `error.details`, in FastAPI's old shape. Removed on 2027-02-11; read `error.details` */
  detail: Array<ValidationErrorField>
}

/** One field that failed validation, as FastAPI reports it. */
export interface ValidationErrorField {
  /** The field's path, e.g. ['body', 'messages'] */
  loc: Array<string | number>
  /** What is wrong with it */
  msg: string
  /** The kind of failure, e.g. 'missing' */
  type: string
  /** The value that was sent */
  input?: unknown
  /** The limit it broke, where there is one */
  ctx?: Record<string, unknown> | unknown
}

export interface VerdictFinding {
  rule: VerdictRule
  status: string | unknown
}

export interface VerdictRule {
  detector: string | unknown
  /** Null for a rule id PromptGuard did not write */
  id: string | unknown
  suppressible: boolean
}

/** Whether a webhook is set, and what it is sent. Never where. */
export interface Webhook {
  configured: boolean
  provider: string | unknown
}

/** What GitHub is told: a ping is answered, every other event accepted for later. */
export interface WebhookAckResponse {
  status: "pong" | "accepted"
}

export interface WebhookUpdate {
  /** Where alerts are POSTed. Never returned. */
  url: string
  /** Payload shape: generic, slack, pagerduty, datadog or splunk. Omit to keep the current one, or generic when there is none. */
  provider?: "generic" | "slack" | "pagerduty" | "datadog" | "splunk" | unknown
}

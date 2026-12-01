/**
 * PromptGuard Node.js SDK
 *
 * Drop-in security for AI applications.
 *
 * **Option 1 - Auto-instrumentation (recommended)**
 * @example
 * ```ts
 * import { init } from 'promptguard-sdk';
 * init({ apiKey: 'pg_live_xxx' });
 * // All LLM calls are now secured automatically.
 * ```
 *
 * **Option 2 - Proxy mode**
 * @example
 * ```ts
 * import { PromptGuard } from 'promptguard-sdk';
 * const pg = new PromptGuard({ apiKey: 'pg_live_xxx' });
 * const response = await pg.chat.completions.create({ ... });
 * ```
 *
 * **Option 3 - Framework integrations**
 * @example
 * ```ts
 * import { PromptGuardCallbackHandler } from 'promptguard-sdk/integrations/langchain';
 * import { promptGuardMiddleware } from 'promptguard-sdk/integrations/vercel-ai';
 * ```
 */

// Values `client.api()` accepts in a query
export type { QueryValue } from "./api-path"
// Approvals
export type { Approval, ApprovalWaitOptions } from "./approvals"
// Auto-instrumentation
export {
  detectedUnpatched,
  getAppliedPatches,
  type InitOptions,
  init,
  instrumentationReport,
  shutdown,
} from "./auto"
// Proxy client types (for `import type { ... } from 'promptguard-sdk'`)
export type {
  ApiOptions,
  ChatCompletionRequest,
  ChatCompletionResponse,
  Message,
  PromptGuardConfig,
  RedactResult,
  RedTeamSummary,
  RedTeamTestResult,
  SecurityScanResult,
  ToolValidationResult,
} from "./client"
// Proxy client
export { PromptGuard, PromptGuardError } from "./client"
// What both API error classes carry
export type { ApiErrorDetail, ApiErrorInfo } from "./error-body"
// Guard client (standalone scanning)
export {
  GuardApiError,
  GuardClient,
  type GuardClientConfig,
  type GuardContext,
  type GuardContextWire,
  GuardDecision,
  type GuardEntitlement,
  type GuardEntitlementWire,
  type GuardMessage,
  type GuardRequestBody,
  type GuardResponseBody,
  PromptGuardBlockedError,
  type ScanManyInput,
  type ScanManyItem,
  type ScanManyOptions,
  type ScanOptions,
  type SkippedMatch,
  type ThreatDetail,
  type UnavailableCheck,
  type UnscannedPart,
} from "./guard"
// Framework integrations (re-exported for convenience)
export { PromptGuardCallbackHandler } from "./integrations/langchain"
export { promptGuardMiddleware, promptguard } from "./integrations/vercel-ai"
// Logging controls
export { getLogLevel, type LogLevel, setLogLevel } from "./logger"
// Management resources
export type {
  ApiKey,
  AuditEvent,
  CreateApiKeyParams,
  CreatedApiKey,
  CreateProjectParams,
  ExportFilters,
  ExportPage,
  GuardrailsConfig,
  GuardrailsResponse,
  ManifestFinding,
  ManifestScanParams,
  ManifestScanResult,
  McpOtherServer,
  McpTool,
  Overlay,
  OverlayApplyParams,
  OverlayDelta,
  OverlayDivergence,
  OverlayPreview,
  OverlayPreviewParams,
  OverlayWarning,
  Project,
  SampleSource,
  SecurityEvent,
  ToolHash,
  UsageStats,
  WriteOptions,
} from "./resources"
// Integration self-check
export {
  type CheckStatus,
  type VerifyCheck,
  type VerifyOptions,
  type VerifyReport,
  verify,
} from "./verify"

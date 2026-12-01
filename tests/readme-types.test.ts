/**
 * README "TypeScript Support" smoke test.
 *
 * The README advertises an `import type { ... } from 'promptguard-sdk'` block.
 * Every type it lists MUST be a public export or the snippet fails to compile
 * for users. ts-jest type-checks this file when the suite runs, so a missing
 * export here fails CI: keeping the README snippet honest.
 *
 * This mirrors the exact identifiers in README.md "TypeScript Support", plus
 * the other proxy/redteam types the SDK re-exports, and exercises the
 * proxy `Message` role union (finding 6: `tool` / `function`).
 */

import type {
  ApiErrorDetail,
  ApiErrorInfo,
  ApiOptions,
  Approval,
  ApprovalWaitOptions,
  AuditEvent,
  ChatCompletionRequest,
  ChatCompletionResponse,
  CheckStatus,
  CreateProjectParams,
  ExportFilters,
  ExportPage,
  GuardContext,
  GuardDecision,
  GuardEntitlement,
  GuardMessage,
  GuardrailsConfig,
  GuardrailsResponse,
  InitOptions,
  ManifestFinding,
  ManifestScanParams,
  ManifestScanResult,
  McpOtherServer,
  McpTool,
  Message,
  Overlay,
  OverlayApplyParams,
  OverlayDelta,
  OverlayDivergence,
  OverlayPreview,
  OverlayPreviewParams,
  OverlayWarning,
  Project,
  PromptGuardConfig,
  QueryValue,
  RedactResult,
  RedTeamSummary,
  RedTeamTestResult,
  SampleSource,
  ScanManyInput,
  ScanManyItem,
  ScanManyOptions,
  SecurityEvent,
  SecurityScanResult,
  SkippedMatch,
  ToolHash,
  ToolValidationResult,
  UnavailableCheck,
  UnscannedPart,
  UsageStats,
  VerifyCheck,
  VerifyOptions,
  VerifyReport,
  WriteOptions,
} from "../src/index"
import { GuardClient, PromptGuard, PromptGuardError } from "../src/index"

describe("README TypeScript Support snippet", () => {
  test("every advertised type is a public export (compile-time)", () => {
    // The assignments below only need to type-check; if any imported name were
    // not exported, ts-jest would fail to compile this file. `satisfies`-style
    // typed locals keep biome's noUnusedVariables happy while exercising each
    // type in a value position.
    const scan: SecurityScanResult = { blocked: false, decision: "allow" }
    const redact: RedactResult = { original: "a", redacted: "a", piiFound: [] }
    const guardMsg: GuardMessage = { role: "user", content: "hi" }
    // camelCase request-side fields (README claims request options are camelCase).
    const ctx: GuardContext = {
      framework: "test",
      chainName: "chain",
      agentId: "agent",
      sessionId: "sess",
      toolCalls: [{ name: "lookup" }],
    }
    const init: InitOptions = { apiKey: "pg_test", maxRetries: 2, retryDelay: 100 }
    const checkStatus: CheckStatus = "warn"
    const verifyCheck: VerifyCheck = { name: "connectivity", status: checkStatus, detail: "" }
    const verifyOpts: VerifyOptions = { apiKey: "pg_test", maxRetries: 1 }
    const verifyReport: VerifyReport = {
      ok: true,
      checks: [verifyCheck],
      checksPassed: 1,
      checksFailed: 0,
      checksWarned: 0,
      instrumentation: { patched: [], detectedUnpatched: [], middleware: [], adviceUrl: "" },
      baseUrl: "",
      sdkVersion: "",
    }
    const cfg: PromptGuardConfig = { apiKey: "pg_test", maxRetries: 1 }
    const tool: ToolValidationResult = {
      allowed: true,
      riskScore: 0,
      riskLevel: "low",
      reason: "",
      warnings: [],
      blockedReasons: [],
    }
    const rtTest: RedTeamTestResult = {
      testName: "t",
      prompt: "p",
      decision: "allow",
      reason: "",
      confidence: 0,
      blocked: false,
      details: {},
    }
    const rtSummary: RedTeamSummary = {
      totalTests: 0,
      blocked: 0,
      allowed: 0,
      blockRate: 0,
      results: [],
    }

    // Message role union must accept tool-calling roles (finding 6).
    const toolMsg: Message = { role: "tool", content: "result" }
    const fnMsg: Message = { role: "function", content: "result" }
    const chatReq: ChatCompletionRequest = {
      model: "gpt-5-nano",
      messages: [
        { role: "system", content: "s" },
        { role: "user", content: "u" },
        { role: "assistant", content: "a" },
        toolMsg,
        fnMsg,
      ],
    }
    const chatResp: ChatCompletionResponse = {
      id: "1",
      object: "chat.completion",
      created: 0,
      model: "gpt-5-nano",
      choices: [],
    }

    // A GuardDecision-typed local proves the type is importable (value class,
    // used here purely as a type annotation on a nullable local).
    const decision: GuardDecision | null = null

    expect(scan.decision).toBe("allow")
    expect(redact.piiFound).toEqual([])
    expect(guardMsg.role).toBe("user")
    expect(ctx.framework).toBe("test")
    expect(ctx.chainName).toBe("chain")
    expect(init.maxRetries).toBe(2)
    expect(cfg.maxRetries).toBe(1)
    expect(tool.allowed).toBe(true)
    expect(rtTest.decision).toBe("allow")
    expect(rtSummary.totalTests).toBe(0)
    expect(toolMsg.role).toBe("tool")
    expect(fnMsg.role).toBe("function")
    expect(chatReq.messages).toHaveLength(5)
    expect(chatResp.model).toBe("gpt-5-nano")
    expect(decision).toBeNull()
    expect(verifyReport.ok).toBe(true)
    expect(verifyOpts.maxRetries).toBe(1)
  })
})

// The README's "For agents" snippets, as written (compile-time).
async function forAgents(messages: GuardMessage[]): Promise<void> {
  const pg = new PromptGuard()
  const guard = new GuardClient()

  const [project] = await pg.projects.list()
  const usage = await pg.usage.stats()
  console.log(project.name, usage.creditRemainingUsd)

  const { guardrails } = await pg.guardrails.get(project.id)
  guardrails.pii_detection = { ...guardrails.pii_detection, mode: "redact" }
  await pg.guardrails.update(project.id, guardrails)

  const siem = new PromptGuard({ apiKey: process.env.PROMPTGUARD_EXPORT_KEY })
  for await (const event of siem.events.iter({ since: new Date("2026-11-30") })) {
    console.log(event.timestamp, event.decision, event.threatType, event.dashboardUrl)
  }

  await pg.api("GET", "/overlays/active")

  try {
    await pg.projects.delete(project.id)
  } catch (error) {
    if (!(error instanceof PromptGuardError) || !error.approvalId) throw error
    console.log("Please approve:", error.approvalUrl)
    const wait: ApprovalWaitOptions = {}
    const approval: Approval = await pg.approvals.wait(error.approvalId, wait)
    if (approval.status !== "approved") throw error
    const write: WriteOptions = { approvalId: approval.id }
    await pg.projects.delete(project.id, write)
  }

  const items: ScanManyInput[] = ["a document", messages]
  const bulk: ScanManyOptions = { concurrency: 8 }
  const results: ScanManyItem[] = await guard.scanMany(items, bulk)
  for (const { index, decision, error } of results) {
    if (error) console.error(index, "not scanned:", error.message)
    else if (decision?.blocked) console.log(index, decision.threatType)
  }

  const decision = await guard.scan(messages)
  if (decision.allowed && (decision.unscanned.length || decision.unavailable.length)) {
    console.warn("Allowed, but not fully scanned", decision.unscanned, decision.unavailable)
  }
}

// Every type a management call takes or returns can be named by a caller.
type ManagementTypes = [
  ApiErrorDetail,
  ApiErrorInfo,
  ApiOptions,
  AuditEvent,
  CreateProjectParams,
  ExportFilters,
  ExportPage<SecurityEvent>,
  GuardEntitlement,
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
  QueryValue,
  SampleSource,
  SkippedMatch,
  ToolHash,
  UnavailableCheck,
  UnscannedPart,
  UsageStats,
]

test("the For agents snippets and the management types compile", () => {
  const named: ManagementTypes | null = null
  expect(named).toBeNull()
  expect(typeof forAgents).toBe("function")
})

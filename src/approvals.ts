/**
 * Approvals: a risky write by a key marked for an agent is refused with
 * `approval_required` until a person approves it. Nothing here can approve, and
 * nothing here sends the write again: that is the caller's to do.
 */

import { PromptGuardError } from "./client"
import { type ApiCaller, camelized, segment } from "./resources"
import { sleep } from "./retry"

export interface Approval {
  id: string
  status: "pending" | "approved" | "declined" | "cancelled" | "used" | "expired"
  /** What the person is asked to approve. */
  change: { title: string; details: unknown }
  /** Where a person approves or declines. */
  approvalUrl: string
  /** ISO 8601. */
  expiresAt: string
}

export interface ApprovalWaitOptions {
  /** Give up after this long. Default: 1800000 (30 minutes). */
  timeoutMs?: number
  /** Give up when this aborts. */
  signal?: AbortSignal
}

/** Read a path with the server's `Retry-After`, ending when `signal` aborts. */
export type Poll = (
  path: string,
  signal: AbortSignal,
) => Promise<{ body: unknown; retryAfter: number | undefined }>

const DEFAULT_TIMEOUT_MS = 1_800_000
/** The longest a timer can hold; a longer one would fire at once. */
const MAX_TIMER_MS = 2_147_483_647

/** Between polls: what the server says, 1 to 60 seconds, else 5. */
function pollDelayMs(retryAfter: number | undefined): number {
  return Math.min(Math.max(retryAfter ?? 5, 1), 60) * 1000
}

export class Approvals {
  constructor(
    private readonly client: ApiCaller,
    private readonly poll: Poll,
  ) {}

  /** One approval. Only the key that asked for it may read it. */
  async get(approvalId: string): Promise<Approval> {
    return camelized(await this.client.api("GET", `/approvals/${segment(approvalId)}`))
  }

  /** Withdraw an approval this key asked for. */
  async cancel(approvalId: string): Promise<Approval> {
    return camelized(await this.client.api("POST", `/approvals/${segment(approvalId)}/cancel`))
  }

  /**
   * Wait until a person has decided: resolves with the approval once it is no
   * longer pending, whatever the outcome, so check its `status`. It only reads:
   * it never approves and never sends the write again. Polls as often as the
   * server asks (1 to 60 seconds, default 5). Safe to call again.
   *
   * @throws {PromptGuardError} `approval_wait_timeout` after `timeoutMs`,
   *   `approval_wait_aborted` when `signal` aborts, or the API's own error.
   */
  async wait(approvalId: string, options: ApprovalWaitOptions = {}): Promise<Approval> {
    const { timeoutMs = DEFAULT_TIMEOUT_MS, signal } = options
    if (!(timeoutMs >= 0)) throw new RangeError("timeoutMs must be zero or more")

    let last: Approval | undefined
    const stop = new AbortController()
    let end: (code: string, message: string) => void = () => {}
    const ended = new Promise<never>((_, reject) => {
      end = (code, message) => {
        reject(
          new PromptGuardError(message, code, 0, {
            approvalId,
            approvalUrl: last?.approvalUrl,
            expiresAt: last?.expiresAt,
          }),
        )
        stop.abort()
      }
    })
    // Handled by the races below; this one only covers an end between them.
    ended.catch(() => {})
    const onAbort = () => end("approval_wait_aborted", "Stopped waiting for the approval")
    const timer = setTimeout(
      () => end("approval_wait_timeout", "The approval was not decided in time"),
      Math.min(timeoutMs, MAX_TIMER_MS),
    )
    signal?.addEventListener("abort", onAbort)
    try {
      if (signal?.aborted) {
        onAbort()
        return await ended
      }
      const path = `/approvals/${segment(approvalId)}`
      for (;;) {
        const { body, retryAfter } = await Promise.race([this.poll(path, stop.signal), ended])
        last = camelized<Approval>(body)
        if (last.status !== "pending") return last
        await Promise.race([sleep(pollDelayMs(retryAfter), stop.signal), ended])
      }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
      stop.abort()
    }
  }
}

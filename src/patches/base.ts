/**
 * Shared patch wrapper: the single place where pre-call scan,
 * block/redact handling, original call, and post-call scan live.
 *
 * Every SDK-specific patch provides a {@link PatchConfig} describing
 * how to extract messages and responses; this module handles the rest.
 */

import {
  eventRef,
  GuardApiError,
  type GuardClient,
  type GuardMessage,
  PromptGuardBlockedError,
  safeErrorLabel,
} from "../guard"
import { logger } from "../logger"

export interface PatchConfig {
  framework: string
  /**
   * The call's messages and model, and the Conversation it belongs to when
   * the provider API names one (`sessionId`, sent as `context.session_id`).
   */
  extractMessages: (
    args: unknown[],
    thisArg: unknown,
  ) => { messages: GuardMessage[]; model?: string; sessionId?: string }
  extractResponseText?: (response: unknown, args: unknown[]) => string | null
  /**
   * Rewrite the call args with the redacted message contents.
   * Return `null` when the message shape cannot be redacted safely, in
   * enforce mode that escalates the redact decision to a block.
   */
  applyRedaction?: (args: unknown[], redactedMessages: GuardMessage[]) => unknown[] | null
  shouldIntercept?: (args: unknown[], thisArg: unknown) => boolean
}

/**
 * How a patch loads the provider module it hooks: `require` for the CommonJS
 * build (what `init()` patches), or a lookup into modules that the `register`
 * entry already loaded with `import()`, for the ES module build. A provider
 * that ships both builds has two copies of every class, and each needs its
 * own patch.
 */
export type ModuleLoader = (specifier: string) => unknown

/**
 * Marks a wrapper with the method it replaced. The marker is the patch state:
 * it is what makes wrapping idempotent per class (the CommonJS and ES module
 * copies of a class are wrapped independently, and the same copy is never
 * wrapped twice) and what revert restores. `Symbol.for`, so a second copy of
 * this SDK in the process sees the first one's wrappers.
 */
const ORIGINAL = Symbol.for("promptguard-sdk.patched-original")

type Method = (...args: unknown[]) => unknown

/** `module[exportName].prototype`, or undefined when any step is missing. */
export function loadPrototype(
  load: ModuleLoader,
  specifier: string,
  exportName: string,
): object | undefined {
  try {
    const mod = load(specifier) as Record<string, { prototype?: object } | undefined> | undefined
    return mod?.[exportName]?.prototype
  } catch {
    return undefined
  }
}

/**
 * Replace `owner[key]` with a scanning wrapper, once. Returns whether
 * `owner[key]` is wrapped afterwards (false when there is no such method).
 */
export function wrapMethod(owner: object | undefined, key: string, config: PatchConfig): boolean {
  if (!owner) return false
  const target = owner as Record<string, unknown>
  const current = target[key]
  if (typeof current !== "function") return false
  if (ORIGINAL in current) return true
  const wrapped = createPatchedMethod(current as Method, config)
  Object.defineProperty(wrapped, ORIGINAL, { value: current })
  target[key] = wrapped
  return true
}

/** Restore what {@link wrapMethod} replaced; a no-op when it is not wrapped. */
export function unwrapMethod(owner: object | undefined, key: string): void {
  if (!owner) return
  const target = owner as Record<string, unknown>
  const current = target[key] as (Method & { [ORIGINAL]?: Method }) | undefined
  if (typeof current === "function" && ORIGINAL in current) target[key] = current[ORIGINAL]
}

/** The parts of a provider's `APIPromise` the helpers below need. */
interface ProviderCall {
  asResponse(): Promise<Response>
  withResponse(): Promise<Record<string, unknown>>
  /** Public in the shipped JavaScript, marked private in its types. */
  responsePromise?: Promise<unknown>
}

/**
 * The provider's return value, boxed: an `APIPromise` is a thenable, so an
 * async function that returned it bare would read the body.
 */
interface StartedCall {
  call: unknown
  /** Scan an answer. Throws to withhold it. */
  scanOutput?: (data: unknown) => Promise<void>
}

/**
 * What a patched method returns: the provider's promise, with the scans in
 * front of the request and behind the answer.
 *
 * OpenAI's and Anthropic's methods do not return a plain `Promise`. They
 * return an `APIPromise`, which has `.withResponse()` and `.asResponse()`, and
 * which the SDKs build on themselves: OpenAI's `parse()` chains a private
 * `_thenUnwrap()` onto `create()`, and Anthropic's `messages.stream()` calls
 * `create().withResponse()`. Returning a plain `Promise` broke all of them.
 *
 * So the request starts at once, as the provider's does, and the body is read
 * only when the caller asks for the data: `.asResponse()` must leave it unread.
 */
class ScannedCall extends Promise<unknown> {
  readonly #started: Promise<StartedCall>
  readonly #transform: (data: unknown) => Promise<unknown>
  #data: Promise<unknown> | undefined

  /** Derived promises (`.then()` and the rest) are plain ones. */
  static get [Symbol.species](): PromiseConstructor {
    return Promise
  }

  constructor(
    started: Promise<StartedCall>,
    transform: (data: unknown) => Promise<unknown> = async (data) => data,
  ) {
    // The base promise is never used: then, catch and finally are overridden,
    // as `APIPromise` does, so that the body is not read before it is wanted.
    super((resolve) => resolve(undefined))
    this.#started = started
    this.#transform = transform
  }

  /** The scanned answer. Read and scanned once, however often it is awaited. */
  #read(): Promise<unknown> {
    this.#data ??= this.#started.then(async ({ call, scanOutput }) => {
      const data = await call
      await scanOutput?.(data)
      return this.#transform(data)
    })
    return this.#data
  }

  // biome-ignore lint/suspicious/noThenProperty: a lazy Promise subclass, as the provider's is
  override then<T = unknown, E = never>(
    onfulfilled?: ((value: unknown) => T | PromiseLike<T>) | null,
    onrejected?: ((reason: unknown) => E | PromiseLike<E>) | null,
  ): Promise<T | E> {
    return this.#read().then(onfulfilled, onrejected)
  }

  override catch<E = never>(
    onrejected?: ((reason: unknown) => E | PromiseLike<E>) | null,
  ): Promise<unknown> {
    return this.#read().catch(onrejected)
  }

  override finally(onfinally?: (() => void) | null): Promise<unknown> {
    return this.#read().finally(onfinally)
  }

  /**
   * The raw response, its body unread. When answers are scanned, the answer is
   * read from a copy and scanned first, so this is not a way around the scan.
   */
  async asResponse(): Promise<Response> {
    const { call, scanOutput } = await this.#started
    const response = await (call as ProviderCall).asResponse()
    if (!scanOutput) return response
    const unread = response.clone()
    await this.#read()
    return unread
  }

  /** The scanned answer beside what the provider gives with it. */
  async withResponse(): Promise<Record<string, unknown>> {
    const { call } = await this.#started
    const data = await this.#read()
    return { ...(await (call as ProviderCall).withResponse()), data }
  }

  /** The SDKs' own hook for `parse()`: the same call, its answer transformed. */
  _thenUnwrap(transform: (data: unknown, props?: unknown) => unknown): ScannedCall {
    return new ScannedCall(this.#started, async (data) => {
      const { call } = await this.#started
      const before = await this.#transform(data)
      const after = transform(before, await (call as ProviderCall).responsePromise)
      return keepRequestId(before, after)
    })
  }
}

/** The SDKs put the request id on the answer, hidden; a transform drops it. */
function keepRequestId(before: unknown, after: unknown): unknown {
  const id = (before as { _request_id?: unknown } | null)?._request_id
  if (id === undefined || !after || typeof after !== "object" || "_request_id" in after) {
    return after
  }
  return Object.defineProperty(after, "_request_id", { value: id, enumerable: false })
}

/**
 * Best-effort detection of streaming calls/results across the patched SDKs.
 *
 * Covers `{ stream: true }` request params (OpenAI/Anthropic/Cohere),
 * async-iterable results (OpenAI/Anthropic `Stream`), and Bedrock's
 * `ConverseStreamCommand` / `InvokeModelWithResponseStreamCommand`.
 */
function isStreaming(args: unknown[], response: unknown): boolean {
  const params = args[0] as Record<string, unknown> | undefined
  if (params && typeof params === "object") {
    if (params.stream === true) return true
    const commandName = (params.constructor as { name?: string } | undefined)?.name ?? ""
    if (commandName.includes("Stream")) return true
  }
  if (response && typeof response === "object" && Symbol.asyncIterator in response) return true
  return false
}

/**
 * Wrap an SDK method with pre-call (and optionally post-call) Guard scans.
 *
 * Returns a {@link ScannedCall}, which keeps the provider's own promise
 * helpers (`.withResponse()`, `.asResponse()`, and what `parse()` builds on).
 * Output scanning (`scanResponses: true`) is also skipped for streaming
 * calls, since the stream is consumed incrementally by the caller; a debug
 * log is emitted when that happens. See README "Limitations".
 */
export function createPatchedMethod(
  original: (...args: unknown[]) => unknown,
  config: PatchConfig,
): (...args: unknown[]) => Promise<unknown> {
  async function start(thisArg: unknown, args: unknown[]): Promise<StartedCall> {
    const { getGuardClient, getMode, isFailOpen, shouldScanResponses } = require("../auto")

    if (config.shouldIntercept && !config.shouldIntercept(args, thisArg)) {
      return { call: original.apply(thisArg, args) }
    }

    const guard: GuardClient | null = getGuardClient()
    if (!guard) return { call: original.apply(thisArg, args) }

    const { messages, model, sessionId } = config.extractMessages(args, thisArg)

    if (!messages.length) {
      // An intercepted call whose body we could not extract anything from
      // proceeds unscanned, say so instead of failing silently, since a
      // provider body shape we don't recognize is an enforcement gap.
      logger.debug(
        `[${config.framework}] intercepted call yielded no scannable messages; proceeding unscanned`,
      )
    }

    if (messages.length) {
      let decision = null

      try {
        decision = await guard.scan(messages, "input", model, {
          framework: config.framework,
          ...(sessionId !== undefined ? { sessionId } : {}),
        })
      } catch (err: unknown) {
        // Only the Guard API being unreachable is eligible for fail-open.
        // Any other error is a real bug and must surface.
        if (!(err instanceof GuardApiError)) throw err
        if (!isFailOpen() || err.requestRefused) throw err
        logger.warn(
          `Guard API unavailable, allowing request unscanned (failOpen=true): ${safeErrorLabel(err)}`,
        )
      }

      if (decision?.blocked) {
        if (getMode() === "enforce") throw new PromptGuardBlockedError(decision)
        logger.warn(`[monitor] would block: ${decision.threatType} (${eventRef(decision)})`)
      }

      if (decision?.redacted) {
        const redactedMessages = decision.redactedMessages ?? []
        // A redactedMessages list SHORTER than the scanned guard messages
        // would leave the unmatched trailing messages unredacted, the
        // per-SDK mappers silently keep original content for guard indices
        // past the end of the list. Treat a partial list like an
        // unredactable shape.
        const isPartial = redactedMessages.length < messages.length
        if (getMode() === "enforce") {
          // A redact decision with missing/empty/partial redactedMessages
          // cannot be honored either, treat it exactly like an
          // unredactable shape.
          const redactedArgs =
            redactedMessages.length && !isPartial && config.applyRedaction
              ? config.applyRedaction(args, redactedMessages)
              : null
          if (redactedArgs === null) {
            // Redaction cannot be applied to this call shape (or the Guard
            // API returned no/partial redacted messages). Sending the
            // unredacted content would silently leak what the Guard API
            // asked us to redact, so escalate to a block in enforce mode.
            logger.error(
              `redact decision could not be applied for ${config.framework}` +
                (isPartial
                  ? ` (${redactedMessages.length} redacted messages for ${messages.length} scanned)`
                  : "") +
                `; escalating to block (${eventRef(decision)})`,
            )
            throw new PromptGuardBlockedError(decision)
          }
          args = redactedArgs
        } else {
          logger.warn(
            `[monitor] would redact: content passed through unredacted` +
              (isPartial
                ? ` (partial: ${redactedMessages.length} redacted messages for ${messages.length} scanned)`
                : "") +
              ` (${eventRef(decision)})`,
          )
        }
      }
    }

    const call = original.apply(thisArg, args)
    const extract = config.extractResponseText
    if (!shouldScanResponses() || !extract) return { call }
    if (isStreaming(args, undefined)) {
      logStreamSkipped()
      return { call }
    }
    return { call, scanOutput: (response) => scanOutput(guard, response, args, extract, model) }
  }

  function logStreamSkipped(): void {
    // Streaming bodies are consumed incrementally by the caller; we cannot
    // buffer them here without breaking stream semantics.
    logger.debug(`output scanning skipped for streaming response (framework=${config.framework})`)
  }

  /** Scan an answer; throws when it must not reach the caller. */
  async function scanOutput(
    guard: GuardClient,
    response: unknown,
    args: unknown[],
    extract: NonNullable<PatchConfig["extractResponseText"]>,
    model: string | undefined,
  ): Promise<void> {
    if (!response) return
    if (isStreaming(args, response)) {
      logStreamSkipped()
      return
    }
    const { getMode, isFailOpen } = require("../auto")
    try {
      const text = extract(response, args)
      if (!text) return
      const decision = await guard.scan([{ role: "assistant", content: text }], "output", model)
      if (decision.blocked || decision.redacted) {
        // A response cannot be rewritten after the fact, so an
        // output-direction redact decision is enforced as a block
        // (mirrors the framework integrations).
        if (getMode() === "enforce") throw new PromptGuardBlockedError(decision)
        logger.warn(
          `[monitor] would ${decision.redacted ? "redact" : "block"} response: ${decision.threatType}`,
        )
      }
    } catch (err: unknown) {
      // Only swallow Guard API outages under fail-open; surface blocks and real bugs.
      if (!(err instanceof GuardApiError)) throw err
      if (!isFailOpen() || err.requestRefused) throw err
      logger.warn(
        `Guard API unavailable, response left unscanned (failOpen=true): ${safeErrorLabel(err)}`,
      )
    }
  }

  return function patched(this: unknown, ...args: unknown[]) {
    return new ScannedCall(start(this, args))
  }
}

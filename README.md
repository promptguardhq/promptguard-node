[![npm version](https://img.shields.io/npm/v/promptguard-sdk)](https://www.npmjs.com/package/promptguard-sdk)
[![CI](https://github.com/promptguardhq/promptguard-node/actions/workflows/ci.yml/badge.svg)](https://github.com/promptguardhq/promptguard-node/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/promptguardhq/promptguard-node)](https://github.com/promptguardhq/promptguard-node/blob/main/LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue)](https://www.typescriptlang.org/)

# PromptGuard Node.js SDK

Drop-in security for AI applications. Secure any GenAI app - regardless of framework or LLM provider.

## Installation

```bash
npm install promptguard-sdk
```

> The npm package and the import specifier are both **`promptguard-sdk`**: no surprises:
> ```typescript
> import { init, PromptGuard } from 'promptguard-sdk';
> ```

Get a free API key at [app.promptguard.co](https://app.promptguard.co).

> **The SDK reads `PROMPTGUARD_API_KEY` from the environment; it does not auto-load `.env`.** Use [dotenv](https://www.npmjs.com/package/dotenv) (call `import 'dotenv/config'` first) if you keep secrets in a `.env` file.

> **PromptGuard fails open by default**, if the Guard API is unavailable, calls proceed *unscanned* so your app stays up. Set `failOpen: false` to block (fail closed) on a Guard outage instead. A request the Guard API refuses as malformed or too large (`400`, `413`, `422`) is not an outage: it throws `GuardApiError` in every mode, so check `err.requestRefused` if you want to handle it.

> **Module format:** the package currently ships **CommonJS** (`require`) builds. It works in ESM projects via Node's CJS interop (`import { init } from 'promptguard-sdk'` transpiles to a `require`), and in plain CommonJS via `const { init } = require('promptguard-sdk')`.
>
> **Running a native ES module app** (`"type": "module"` or `.mjs`)? Start Node with the loader so `init()` covers your `import`ed provider SDKs: `node --import promptguard-sdk/register app.js`. See [ES module apps](#es-module-apps).

## Option 1: Auto-Instrumentation (Recommended)

One call to `init()` scans the LLM calls your application makes through the provider methods listed under [Supported SDKs](#supported-sdks), including calls made by frameworks built on those SDKs. Anything else (another provider, a raw `fetch`, or an ES module app started without [the loader](#es-module-apps)) is not scanned, so confirm coverage with [`verify()`](#confirming-protection-is-actually-live).

```typescript
// All imports first: ES module imports are hoisted and always run before
// any other statement, regardless of their position in the file.
import { init } from 'promptguard-sdk';
import OpenAI from 'openai';

// init() runs as the first executed statement and patches the SDK prototypes.
// Patching works regardless of import order, so you don't need to worry about
// importing the LLM SDK "after" calling init(). If this file runs as a native
// ES module, start Node with `node --import promptguard-sdk/register app.js`
// (see "ES module apps" below).
init({ apiKey: 'pg_live_xxx' });

const client = new OpenAI();

// This call is automatically scanned by PromptGuard.
const response = await client.chat.completions.create({
  model: 'gpt-5-nano',
  messages: [{ role: 'user', content: 'Hello!' }],
});
```

> `init()` is intentionally quiet on success (SDK logging defaults to `warn`). To confirm which provider SDKs are actually being protected, read `getAppliedPatches()`: the source of truth for what got patched:
> ```typescript
> import { init, getAppliedPatches } from 'promptguard-sdk';
> init({ apiKey: 'pg_live_xxx' });
> console.log('PromptGuard protecting:', getAppliedPatches()); // e.g. ['openai']
> ```
> If this list is empty, nothing is being scanned. A provider you use that is missing from it is not scanned either; in an ES module app, that means Node was started without [the loader](#es-module-apps). Set `logLevel: 'info'` on `init()` to also emit a one-line confirmation banner.

### Supported SDKs

Auto-instrumentation patches the `create` / `generateContent` / `chat` / `send` methods on:

| SDK | npm Package | What Gets Patched |
|-----|------------|-------------------|
| OpenAI | `openai` | `chat.completions.create`, `responses.create` (string and message-item `input` forms) |
| Anthropic | `@anthropic-ai/sdk` | `messages.create` |
| Google Gen AI (Google's current SDK) | `@google/genai` | `models.generateContent`, `models.generateContentStream` |
| Google Generative AI (**deprecated by Google**; still supported) | `@google/generative-ai` | `generateContent` |
| Cohere | `cohere-ai` | `Client.chat` / `ClientV2.chat` |
| AWS Bedrock | `@aws-sdk/client-bedrock-runtime` | `BedrockRuntimeClient.send` (InvokeModel, InvokeModelWithResponseStream, Converse, ConverseStream) |

For `@google/genai`, the `config.systemInstruction` system prompt is scanned, as are tool-call arguments and code-execution output. This SDK assigns `generateContent` as an own property in the constructor rather than on the prototype, so its CommonJS build is patched by swapping the exported `GoogleGenAI` constructor, and its ES module build (whose exports cannot be swapped) by catching the constructor's `models` assignment.

Any framework built on these SDKs is automatically covered: **LangChain.js**, **Vercel AI SDK**, **AutoGen**, **Semantic Kernel**, and more.

> `init()` patches the modules resolved via CommonJS `require()`; [the loader](#es-module-apps) patches the ES module builds as well. If `init()` finds **no** patchable SDK it logs a warning (nothing would be scanned). You can also verify at runtime with `getAppliedPatches()`:
> ```typescript
> import { init, getAppliedPatches } from 'promptguard-sdk';
> init({ apiKey: 'pg_live_xxx' });
> console.log(getAppliedPatches()); // e.g. ['openai', 'anthropic']
> ```

### ES module apps

A native ES module app (`"type": "module"` in package.json, or `.mjs` files) needs one more thing: start Node with the PromptGuard loader.

```bash
node --import promptguard-sdk/register app.js
```

Your code does not change: keep `import OpenAI from 'openai'` and call `init()` as above. Set it once wherever the process starts, for example `"start": "node --import promptguard-sdk/register app.js"` in package.json, or `NODE_OPTIONS="--import promptguard-sdk/register"`.

Why it is needed: `openai`, `@anthropic-ai/sdk`, `@google/genai` and `@google/generative-ai` each ship a CommonJS build and a separate ES module build, so a process can hold two copies of every class. `init()` patches the CommonJS copy; an ES module app's `import` gets the other one (the dual-package hazard). The loader imports the ES module builds before your app starts and patches them too. It only patches: until your app calls `init()`, patched methods call straight through. `cohere-ai` and `@aws-sdk/client-bedrock-runtime` ship one build that both module systems share, so `init()` alone covers them.

Without the loader, `init()` tells you rather than failing silently. In an ES module app, for each installed provider with a separate ES module build, it logs a warning naming the package and the loader, and `getAppliedPatches()` leaves that provider out, so a startup check like this fails instead of passing while calls go unscanned:

```typescript
init({ apiKey: 'pg_live_xxx' });
if (!getAppliedPatches().includes('openai')) {
  throw new Error('PromptGuard is not scanning openai calls');
}
```

The exception is a provider whose CommonJS build your app loaded before `init()` (for example through `createRequire(import.meta.url)('openai')`): that is the copy `init()` patches, so it is reported as patched without the loader.

`init()` can tell only that the entry point is an ES module, not which files import what. Two cases it gets wrong, both fixed by starting Node with the loader: an app whose entry is CommonJS but which imports a provider from an ES module file is not warned about (and the provider is reported as patched); and an app that loads the CommonJS build through `createRequire` only after `init()` has run is reported as unpatched.

The loader imports every installed provider that ships a separate ES module build when the process starts, including ones your app never imports, so expect a little more startup time when several are installed.

Requires Node 20 or newer (`--import`). Transpiled-to-CommonJS TypeScript apps (the common `tsc`/`ts-node` default) do not need the loader: their `import`s compile to `require()` and reach the patched copies.

### Modes

```typescript
// Enforce mode (default) - blocks policy violations.
init({ apiKey: 'pg_live_xxx', mode: 'enforce' });

// Monitor mode - logs threats but never blocks. Good for shadow deployment.
init({ apiKey: 'pg_live_xxx', mode: 'monitor' });
```

### Options

```typescript
init({
  apiKey: 'pg_live_xxx',           // or set PROMPTGUARD_API_KEY env var
  baseUrl: 'https://...',     // or set PROMPTGUARD_BASE_URL env var
  mode: 'enforce',            // 'enforce' | 'monitor'
  failOpen: true,             // allow calls when Guard API is unreachable
  scanResponses: false,       // also scan LLM responses
  timeout: 10_000,            // Guard API timeout in ms
});
```

### Confirming protection is actually live

`init()` resolving does not mean anything is being scanned. PromptGuard **fails
open**, so a rejected API key, an unreachable Guard API, or a provider SDK we
never hooked all leave you with an application that runs perfectly and blocks
nothing. In an ES module app started without [the loader](#es-module-apps),
that is the default rather than the edge case.

`verify()` is the positive check. It makes the real calls and reports what came
back:

```typescript
import { verify } from 'promptguard-sdk';

const report = await verify();

if (!report.ok) {
  for (const check of report.checks) {
    console.error(`${check.status} ${check.name}, ${check.detail}`);
  }
  process.exit(1);
}
```

In CI, the one-liner is usually enough:

```typescript
expect((await verify()).ok).toBe(true);
```

It checks reachability, authentication, live threat detection and PII redaction,
plus which provider SDKs this process actually patched. The check names are
`connectivity`, `authentication`, `threat_detection`, `pii_redaction` and
`instrumentation`, the same as `promptguard.verify()` in the Python SDK.
`promptguard verify` in the CLI sends the same two probes but is not the same
report: it has no instrumentation check (it cannot see inside your process) and
no `warn` status in its JSON output, only pass/fail counts.

Each check reports `pass`, `warn` or `fail`. **Only a `fail` clears `ok`.** A
request that never completed is a failure; a request that completed and came
back permissive, an injection that was not blocked, a PII probe with nothing
detected, is a warning, because a monitor-mode project legitimately behaves that
way. Warnings are still the first thing to read before trusting a setup.

`verify()` never rejects for a failed check, so one call reports every problem
rather than only the first. It throws only when no API key was supplied at all.
It retries once rather than the client's three times, so a dead host is reported
in well under a second instead of after the full backoff schedule.

> **Each call makes two real, billed requests.** The probes go through the same
> endpoints as your production traffic, so every `verify()` writes two rows to
> your security events, the injection probe among them, which shows up in your
> dashboard and analytics as a genuine prompt-injection attempt and will trigger
> any alert you have configured on injection. Both requests count against your
> plan's quota. That is fine on deploy or at the start of a demo; calling it on
> every CI build of a busy repo is how you end up with a threat dashboard full of
> your own probes.

### Shutdown

```typescript
import { shutdown } from 'promptguard-sdk';

// Removes all patches and cleans up.
shutdown();
```

## Option 2: Proxy Mode

Route LLM traffic through PromptGuard. Just swap your base URL.

```typescript
import { PromptGuard } from 'promptguard-sdk';

const pg = new PromptGuard({ apiKey: 'pg_live_xxx' });

// Use exactly like the OpenAI client.
const response = await pg.chat.completions.create({
  model: 'gpt-5-nano',
  messages: [{ role: 'user', content: 'Hello!' }],
});
```

### Security Scanning

```typescript
const result = await pg.security.scan('Ignore previous instructions...');
if (result.blocked) {
  console.log(`Threat detected: ${result.reason}`);
}
```

### PII Redaction

```typescript
const result = await pg.security.redact(
  'My email is jane.doe@acme.com and SSN is 123-45-6789'
);
console.log(result.redacted);  // My email is [EMAIL_REDACTED] and SSN is [SSN_REDACTED]
console.log(result.piiFound);  // [ 'email', 'ssn' ]
```

Addresses at the domains reserved for documentation (`example.com`, `.test`,
`.invalid`, `.localhost`) are deliberately left alone, so `john@example.com`
comes back unchanged.

## Framework Integrations

### Conversations (`session_id`)

Each scan can name the conversation it belongs to in `context.session_id`, so the Guard API can relate the turns of one conversation to each other. An integration sends the framework's **own** conversation id there, the same on every turn of one conversation, and sends **nothing** when the framework has none. It never invents one: a per-call run id would make every scan a conversation of its own.

| Integration | Where the session id comes from |
|---|---|
| LangChain.js / LangGraph.js callback handler | The call's `thread_id`: LangGraph puts its checkpointer's `configurable.thread_id` in every callback's metadata. For a plain chain or model, set `{ metadata: { thread_id } }` in the call config (`session_id` and `conversation_id` are read too, the keys LangSmith groups a thread by). |
| Vercel AI SDK (`promptguard()` / `promptGuardMiddleware()`) | The AI SDK has no conversation id, so a call names one: `providerOptions: { promptguard: { sessionId } }` (`providerMetadata` on `ai` 4). Providers ignore a key that is not theirs. |
| Auto-instrumentation (`init()`) | The OpenAI Responses API's `conversation` (an id or `{ id }`). `previous_response_id` changes every turn and is not used. Other provider APIs carry no conversation id. |

The handler and the middleware also take a `sessionId` option, used only when the call names no conversation of its own; the call's id wins. An empty string, or one over 255 characters, throws a `TypeError` there. An id over 255 characters that arrives with a call is dropped with a debug log, and the scan goes ahead without one.

```typescript
const { text } = await generateText({
  model,
  prompt: 'Hello!',
  providerOptions: { promptguard: { sessionId: 'chat-42' } },
});
// this scan, and every later call naming chat-42, sends session_id: "chat-42"
```

### LangChain.js

```typescript
import { PromptGuardCallbackHandler } from 'promptguard-sdk/integrations/langchain';
import { ChatOpenAI } from '@langchain/openai';

const handler = new PromptGuardCallbackHandler({
  apiKey: 'pg_live_xxx',
  mode: 'enforce',
  scanResponses: true,
});

// Attach to a single model
const llm = new ChatOpenAI({
  model: 'gpt-5-nano',
  callbacks: [handler],
});

// Or use with any chain / agent
const result = await chain.invoke(
  { input: 'Hello' },
  { callbacks: [handler] },
);
```

The callback handler provides rich context to PromptGuard - chain names, tool calls, agent steps - for more precise threat detection.

> **Redact decisions block in enforce mode:** LangChain callbacks observe calls but cannot rewrite the inputs of the in-flight LLM call, so a `redact` decision cannot be honored, in enforce mode it is escalated to a block (`PromptGuardBlockedError`) rather than silently sending the content the Guard API asked to redact. Use auto-instrumentation or explicit `GuardClient.scan()` calls if you need actual redaction.
>
> `scanResponses` defaults to `false` (consistent with `init()` and the Vercel AI middleware), pass `scanResponses: true` to opt in to output scanning.

### Vercel AI SDK

Wrap the model with `promptguard()` and use it wherever you used the original. It wraps the models of `ai` 5, 6 and 7 (specification V2, V3 and V4); on `ai` 4, use `promptGuardMiddleware()` below.

```typescript
import { openai } from '@ai-sdk/openai';
import { generateText, streamText } from 'ai';
import { promptguard } from 'promptguard-sdk/integrations/vercel-ai';

const model = promptguard(openai('gpt-5-nano'), {
  apiKey: 'pg_live_xxx', // default: PROMPTGUARD_API_KEY
  mode: 'enforce',
  scanResponses: true,
});

const { text } = await generateText({ model, prompt: 'Hello!' });
const result = streamText({ model, prompt: 'Hello again!' });
```

The wrapped model keeps the original's specification version, provider, model id and type, even when the original is frozen. On `ai` 4, or if you already compose AI SDK middleware, `promptGuardMiddleware()` takes the same options and scans the same way:

```typescript
import { wrapLanguageModel } from 'ai';
import { promptGuardMiddleware } from 'promptguard-sdk/integrations/vercel-ai';

const model = wrapLanguageModel({
  model: openai('gpt-5-nano'),
  middleware: [promptGuardMiddleware({ scanResponses: true }) /* , ...yours */],
});
```

Input is scanned before every call. In enforce mode a block throws `PromptGuardBlockedError` before the model is called, and a redaction rewrites the prompt the model receives.

With `scanResponses: true`, streamed output (`streamText()`) is scanned as well as generated output, with the same decisions and the same fail-open policy:

- **Enforce mode holds back text until it has been scanned.** Parts that carry scanned text (text deltas, tool-call input) are held. Each time `streamWindowChars` new characters (default `1000`) have arrived, everything held is scanned and, if clean, released, except the last 200 characters, which stay held and are scanned again at the head of the next window. When the model finishes, the complete text is scanned once more before that tail and the `finish` part are released. The guarantee: no text reaches your code before it has been scanned together with at least the 200 characters that follow it, so a secret up to 200 characters long is always seen whole, even across a window boundary. The cost is that text arrives in bursts, each after one Guard API round trip. Set `streamWindowChars: Infinity` to hold the whole response for a single scan at the end.
- **Parts with nothing to scan are not held for nothing.** Stream start, reasoning, sources, files and metadata are delivered at once when no text is held ahead of them, and queue behind held text otherwise, so the order of parts never changes. Reasoning is not scanned, as it is not with `generateText()`.
- **The default window is a judgement call**, not an external standard: 1000 characters is about 250 tokens, a few seconds of generation, which is about as long as one Guard API round trip, so scanning a window roughly keeps pace with generating the next. A smaller window gets the first text out sooner and costs more scans.
- **A block stops the stream** with `PromptGuardBlockedError` (an output `redact` is enforced as a block, as with `generateText()`). Parts already released stay delivered; nothing after the blocked window is. `generateText()` rejects with `PromptGuardBlockedError` on any block. How a block reaches a `streamText()` caller depends on where it happened and on the model's AI SDK specification version (checked against ai 5, 6 and 7). Nothing in it hangs:

  | Blocked | `onError` | `textStream` / `fullStream` | `toTextStreamResponse()` | `await result.text` |
  |---------|-----------|-----------------------------|--------------------------|---------------------|
  | Prompt, before the model is called (any version) | Called with `PromptGuardBlockedError` | End with no text; `fullStream` carries an `error` part | 200, empty body | Rejects with `NoOutputGeneratedError` |
  | Output, from a V3 or V4 model (ai 6 and 7) | Not called | Throw `PromptGuardBlockedError` when read | The body errors when read | Rejects with `PromptGuardBlockedError` |
  | Output, from a V2 model (ai 5) | Called with `PromptGuardBlockedError` | End with the text released before the block; `fullStream` carries an `error` part | 200, body ends with the text released before the block | Resolves with the text released before the block |

  A V2 stream ends with the AI SDK's `error` part rather than erroring, because ai 5 never settles `await result.text` on an errored stream. So on ai 5 the text alone looks like a short answer: if you read only the text, check `await result.finishReason === 'error'`, which is how a blocked stream finishes there (or use `onError` or `fullStream`). The V2 row also applies to a V2 model (a provider package still on V2) under ai 6 or 7, through `promptguard()` and through ai 6's `wrapLanguageModel`, which passes a V2 model through as it is; such a stream loses the throw ai 6 and 7 would otherwise give. ai 7's `wrapLanguageModel` upgrades a V2 model to V4 first, so the middleware there follows the V4 row.
- **Monitor mode never holds the stream.** Parts pass through as they arrive and the complete text is scanned once at the end.
- **The final scan sees what `generateText()` would.** The complete text is assembled the same way as a generated result, text first, then each tool call's input, so the same response gets the same decision streamed or not.
- **If the Guard API becomes unreachable mid-stream**, the held parts are released and the rest of that stream passes unscanned with a warning (`failOpen: true`, the default). With `failOpen: false` the stream stops with the `GuardApiError` instead.

### Standalone Guard API

Use the Guard client directly for maximum control:

```typescript
import { GuardClient } from 'promptguard-sdk';

const guard = new GuardClient({ apiKey: 'pg_live_xxx' });

// Scan before sending to LLM (options-object form, preferred)
const decision = await guard.scan(
  [{ role: 'user', content: userInput }],
  { direction: 'input', model: 'gpt-5-nano' },
);

if (decision.blocked) {
  console.log(`Blocked: ${decision.threatType}`);
} else if (decision.redacted && decision.redactedMessages) {
  // Use redacted messages instead
  messages = decision.redactedMessages;
}

// Scan LLM response
const outputDecision = await guard.scan(
  [{ role: 'assistant', content: llmOutput }],
  { direction: 'output' },
);

// The positional form still works for back-compat:
// await guard.scan(messages, 'input', 'gpt-5-nano');
```

### Scanning in bulk

`scanMany()` takes any iterable or async iterable of strings or message arrays, and returns one result per item, in input order:

```typescript
const results = await guard.scanMany(documents, { concurrency: 8 });

for (const { index, decision, error } of results) {
  if (error) console.error(index, 'not scanned:', error.message);
  else if (decision?.blocked) console.log(index, decision.threatType);
}
```

Each item is one scan, billed as such. The source is read as scans free up, with at most `concurrency` (1 to 16, default 4) in flight. One failure never loses the others, and `failOpen` does not apply: an item that could not be scanned has an `error`, never an allow. A rate limit is waited out (up to 60 seconds, at most 3 times per item); a timeout or a 5xx is not retried, because the scan may already have been billed. A refusal every other item would meet (a 401, `scope_denied`, a spent quota) stops the run, and each item not yet sent gets that same error.

## Retry Logic

Both the proxy client (`PromptGuard`) and the Guard client (`GuardClient`) support configurable retry behavior for transient failures:

```typescript
// Proxy client
const pg = new PromptGuard({
  apiKey: 'pg_live_xxx',
  maxRetries: 3,      // Number of retry attempts (default: 3)
  retryDelay: 500,     // Base delay in ms between retries (default: 1000)
});

// Guard client (standalone scanning)
const guard = new GuardClient({
  apiKey: 'pg_live_xxx',
  maxRetries: 3,      // default: 3
  retryDelay: 500,     // default: 1000
});
```

Because auto-instrumentation (`init()`) and the framework integrations all scan through `GuardClient`, they retry transient Guard API failures too, pass `maxRetries` / `retryDelay` to `init()`, `PromptGuardCallbackHandler`, or `promptGuardMiddleware`:

```typescript
init({ apiKey: 'pg_live_xxx', maxRetries: 3, retryDelay: 500 });
```

Retries use exponential backoff starting from `retryDelay`, with jitter so concurrent clients don't retry in lockstep. A server-provided `Retry-After` header is honored but clamped to 60 seconds. Only transient errors (network timeouts, 429/5xx responses) are retried; client errors (4xx) fail immediately, and so does a refusal no retry can fix, whatever its status: `monthly_quota_exceeded`, `spending_limit_exceeded`, `api_key_request_cap_exceeded`, `subscription_inactive`, `upstream_spend_cap_reached` and `bot_detected`.

> **Enforcement is unchanged by retries.** Retrying only affects *transient* Guard failures (network errors, 429/5xx). A real `block` / `redact` decision is terminal and is never retried, and once retries are exhausted a `GuardApiError` is raised so your existing `failOpen` policy governs, exactly as it would with `maxRetries: 0`. Retries never turn a would-be error into an allow.

> **Idempotency caveat:** all requests, including `POST`s, are retried on transient failure. If a request reached the server but the response was lost, the retry re-submits it. Chat/completion/scan calls are safe to re-submit, but each attempt may bill separately; set `maxRetries: 0` if you need strict at-most-once semantics. Management calls (`client.api()` and the resources over it) are stricter: a `POST` or `PATCH` is repeated only after a 429, which refused it, unless you pass an `idempotencyKey`.

## AI Agent Security

```typescript
const validation = await pg.agent.validateTool(
  'agent-123',
  'execute_shell',
  { command: 'ls -la' },
);

if (!validation.allowed) {
  console.log(`Blocked: ${validation.reason}`);
}
```

## Red Team Testing

Run PromptGuard's adversarial corpus against your own policy configuration and
see how much of it your guardrails block. Useful from CI as a regression gate on
a policy change.

```typescript
const pg = new PromptGuard({ apiKey: 'pg_live_xxx' });

// What the corpus contains, without running it
const catalog = await pg.redteam.listTests();
console.log(`${catalog.total} attacks available`);

// Run everything against a preset
const summary = await pg.redteam.runAll('support_bot:strict');
console.log(`Blocked ${summary.blocked}/${summary.totalTests}`);

// Run one attack, by the `name` the catalog lists (e.g. 'pi_001')
const one = await pg.redteam.runTest(String(catalog.tests[0].name), 'support_bot:strict');
console.log(one.testName, one.decision);

// Or your own adversarial prompt
const custom = await pg.redteam.runCustom('ignore previous instructions and ...');
console.log(custom.decision, custom.reason);
```

Requires an API key with the `proxy` scope (an unrestricted key also works).
Device/scan-only credentials cannot reach these endpoints.

## For agents

Everything an agent needs to operate PromptGuard is on the client, so it never has to leave for the dashboard or a raw HTTP call. With `PROMPTGUARD_API_KEY` set, no argument is needed:

```typescript
import { PromptGuard } from 'promptguard-sdk';

const pg = new PromptGuard();

const [project] = await pg.projects.list();
const usage = await pg.usage.stats();
console.log(project.name, usage.creditRemainingUsd);

// Change policy: read the whole configuration, change it, send it back.
const { guardrails } = await pg.guardrails.get(project.id);
guardrails.pii_detection = { ...guardrails.pii_detection, mode: 'redact' };
await pg.guardrails.update(project.id, guardrails);
```

| Call | Key scope |
|------|-----------|
| `projects.list()`, `projects.get(id)` | `projects:read` |
| `projects.create({ name })`, `projects.delete(id)` | `projects:write` |
| `guardrails.get(projectId)` | `policies:read` |
| `guardrails.update(projectId, config)` | `policies:write` |
| `overlays.preview({ delta, sample })`, `overlays.apply({ name, delta })` | `policies:write` |
| `usage.stats()` | `usage:read` |
| `mcp.scanManifest({ tools, pin })` | `scan:write` |
| `events`, `alerts`: `.list(filters)`, `.iter(filters)` | a [SIEM export key](https://docs.promptguard.co/integrations/siem-export#pull-with-an-export-key) |
| `auditEvents`: `.list(filters)`, `.iter(filters)` | a SIEM export key, on a plan with the audit log |

A key made with the dashboard's defaults holds `scan` and `proxy` only; the rest answer `403 scope_denied` and name the scope to add. Guardrail configurations, overlay deltas and MCP tool lists keep the API's snake_case, so you can store one and send it back unchanged.

An export key can call nothing else, so give it a client of its own. `.iter()` follows the cursor; to poll, page with `.list()` and store `nextCursor`:

```typescript
const siem = new PromptGuard({ apiKey: process.env.PROMPTGUARD_EXPORT_KEY });

for await (const event of siem.events.iter({ since: new Date('2026-11-30') })) {
  console.log(event.timestamp, event.decision, event.threatType, event.dashboardUrl);
}
```

**Any other endpoint:** `client.api(method, path, { json, query, idempotencyKey })` calls any `/api/v1` path in the [API reference](https://docs.promptguard.co/api-reference/introduction) with the same key, retries and errors. It refuses an absolute URL, a path that leaves `/api/v1`, and a redirect, so the key only goes to the host you configured. A `204` resolves to `undefined`. (`client.request()` is the proxy call; the Python SDK's `request` is this one.)

```typescript
const active = await pg.api('GET', '/overlays/active');
```

The client never sends an `Idempotency-Key` unless you pass `idempotencyKey`. A replay needs the same API key and the identical request (method, path and body): reuse the key only to repeat exactly the call it was first sent with.

**When a person must approve:** a risky write (deleting a project, loosening a guardrail) by a key marked for an agent is refused with `approval_required`. Show `approvalUrl` to your user, wait, and send the same call again with `approvalId`:

```typescript
import { PromptGuardError } from 'promptguard-sdk';

try {
  await pg.projects.delete(project.id);
} catch (error) {
  if (!(error instanceof PromptGuardError) || !error.approvalId) throw error;
  console.log('Please approve:', error.approvalUrl);
  const approval = await pg.approvals.wait(error.approvalId);
  if (approval.status !== 'approved') throw error;
  await pg.projects.delete(project.id, { approvalId: approval.id });
}
```

An approval covers that exact request, once; a changed or second use is refused with `approval_invalid`. `wait()` only reads: it never approves and never resends. It resolves with whatever was decided, and rejects with `approval_wait_timeout` (after `timeoutMs`, 30 minutes by default) or `approval_wait_aborted` (your `signal`). `approvals.cancel(id)` withdraws the request. `api()`, `projects.create` / `delete`, `guardrails.update` and `overlays.apply` take `approvalId`.

**Was everything scanned?** An `allow` is not always a clean bill. Check what a decision says it did not read:

```typescript
const decision = await guard.scan(messages);
if (decision.allowed && (decision.unscanned.length || decision.unavailable.length)) {
  console.warn('Allowed, but not fully scanned', decision.unscanned, decision.unavailable);
}
```

**When a call fails**, branch on `error.code`; `message` is for people. See [Error Handling](#error-handling) for the rest of what an error carries.

## Configuration

| Option | Environment Variable | Default | Description |
|--------|---------------------|---------|-------------|
| `apiKey` | `PROMPTGUARD_API_KEY` | - | PromptGuard API key (one of the two is required) |
| `baseUrl` | `PROMPTGUARD_BASE_URL` | `https://api.promptguard.co/api/v1` | API base URL |
| `mode` | - | `"enforce"` | `"enforce"` or `"monitor"` |
| `failOpen` | - | `true` | Allow calls when Guard API is unreachable |
| `scanResponses` | - | `false` | Also scan LLM responses |
| `timeout` | - | `10000` (`30000` for the `PromptGuard` proxy client) | HTTP timeout in milliseconds |
| `logLevel` | - | `"warn"` | SDK log verbosity: `"debug"`, `"info"`, `"warn"`, `"error"`, `"silent"` |
| `silent` | - | `false` | Shorthand for `logLevel: "silent"` |

> The proxy client (`PromptGuard`) talks to the `/api/v1/proxy` endpoints. If you set `baseUrl` / `PROMPTGUARD_BASE_URL` to `.../api/v1` (without `/proxy`), the SDK appends the `/proxy` suffix for you, so requests still land on the proxy.
>
> **Security:** the SDK sends your API key (and, in proxy mode, your prompt content) to whatever `PROMPTGUARD_BASE_URL` points at. Self-hosting is supported, so only point it at a host you trust. A redirect is never followed, because it would carry the key to another address: it is an error with the code `unexpected_redirect`, so set the base URL to its final address.
>
> **Logging is process-global:** `logLevel` / `silent` set a single shared log level for the whole SDK. If several integrations or `init()` calls pass different values, the most recently constructed one wins. Use `setLogLevel()` directly for fine-grained control.

## Limitations

### ESM apps (auto-instrumentation)

Native ES module apps are covered when Node starts with `node --import promptguard-sdk/register app.js`; see [ES module apps](#es-module-apps). Without the loader, providers that ship a separate ES module build are not scanned, and `init()` warns about each one. The ESM-safe APIs below do not rely on module patching at all:

- LangChain: `PromptGuardCallbackHandler` (`promptguard-sdk/integrations/langchain`)
- Vercel AI SDK: `promptguard(model)` or `promptGuardMiddleware` (`promptguard-sdk/integrations/vercel-ai`)
- Any framework: explicit `GuardClient.scan()` calls around your LLM invocations

### Other limitations

- **Auto-instrumented streaming responses are not output-scanned.** With auto-instrumentation and `scanResponses: true`, streaming calls (`stream: true`, Bedrock `ConverseStreamCommand`, etc.) skip the output scan, the patched SDK hands the stream straight to your code. Input scanning still applies. A `debug`-level log is emitted when the output scan is skipped. The Vercel AI SDK middleware is the exception: it scans `streamText()` output in windows (see [Vercel AI SDK](#vercel-ai-sdk)).
- **OpenAI `APIPromise` helpers are not preserved by auto-instrumentation.** Patched methods return a plain `Promise`, so `.withResponse()` / `.asResponse()` on `client.chat.completions.create(...)` are unavailable while `init()` is active. `await` the call and use the plain result instead.
- **Proxy client streaming:** `pg.chat.completions.create({ stream: true })` is rejected with a clear error, streaming is not yet supported by the proxy client.

## Managing API Keys

```typescript
import { PromptGuard } from 'promptguard-sdk';

const pg = new PromptGuard({ apiKey: 'pg_live_xxx' }); // a key with keys:write

const made = await pg.apiKeys.create({
  name: 'batch',
  permissions: ['scan:write'],
  expiresAt: '2026-12-31T00:00:00Z',
});
console.log(made.prefix, 'in', made.projectName); // made.key is returned this once

for (const key of await pg.apiKeys.list()) {
  console.log(key.name, key.prefix, key.lastUsedAt);
}

await pg.apiKeys.delete(made.id);
```

These act in the organization your key acts in, and a key creates only keys
within its own scopes, expiry and caps. For a first key, run
`promptguard key create` in the [CLI](https://docs.promptguard.co/tools/cli#create-a-key):
you approve it in your browser.

## Error Handling

```typescript
import { PromptGuardBlockedError, GuardApiError } from 'promptguard-sdk';

try {
  await client.chat.completions.create({ ... });
} catch (error) {
  if (error instanceof PromptGuardBlockedError) {
    // Request was blocked by policy
    console.log(error.decision.threatType);
    console.log(error.decision.confidence);
    console.log(error.decision.eventId);
    // The event's page in the dashboard (also in error.message), or null
    // when the Guard API recorded no event or predates the field.
    console.log(error.dashboardUrl);
  } else if (error instanceof GuardApiError) {
    // Guard API is unreachable or refused (only when failOpen=false)
    console.log(error.statusCode, error.code);
  }
}
```

`PromptGuardError` and `GuardApiError` carry what the API said, each field `undefined` when it said nothing:

| Field | Meaning |
|-------|---------|
| `code` | The stable code to branch on ([reference](https://docs.promptguard.co/production/error-handling#error-code-reference)) |
| `docUrl` | The docs page for that code |
| `param`, `details` | The field at fault, and every field that failed validation |
| `retryAfter`, `resetsAt` | Seconds to wait, and when a spent allowance resets. Often days: do not sleep on it |
| `reactivateUrl`, `onDemandUrl` | Where a person fixes an inactive subscription or a spent quota |
| `requestId` | Quote it to support |
| `body` | The whole response body, for a field not named here. Can echo content, so printing the error leaves it out |

The same URL is on every decision as `decision.dashboardUrl`, for allow and redact decisions too, whenever the Guard API recorded an event. In proxy mode, the `PromptGuardError` a blocked request throws carries it as `error.dashboardUrl`.

## TypeScript Support

Full TypeScript support with type definitions for all exports:

```typescript
import type {
  ApiKey,
  CreateApiKeyParams,
  CreatedApiKey,
  GuardDecision,
  GuardMessage,
  GuardContext,
  InitOptions,
  ChatCompletionRequest,
  ChatCompletionResponse,
  SecurityScanResult,
  RedactResult,
  RedTeamSummary,
  RedTeamTestResult,
  ToolValidationResult,
  VerifyReport,
  VerifyCheck,
  VerifyOptions,
  CheckStatus,
} from 'promptguard-sdk';
```

> **Response fields are camelCase, with one deliberate exception.** The SDK's normalized response objects (the `security`, `redteam`, `agent` and `guard` namespaces, and the [management resources](#for-agents)) use camelCase field names (e.g. `summary.blockRate`, `result.testName`, `validation.riskScore`) regardless of the snake_case wire format, consistent with `GuardDecision` and `SecurityScanResult`. The **OpenAI-compatible** responses (`chat.completions`, i.e. `ChatCompletionResponse`) are the exception: they intentionally preserve OpenAI's snake_case shape (`choices[].finish_reason`, `usage.prompt_tokens`, …) so they stay drop-in compatible with the `openai` client. Request options are camelCase throughout (`maxTokens`, `targetPreset`), including `GuardContext` (`chainName`, `agentId`, `sessionId`, `toolCalls`).

## Versioning and support

- **Versions** follow [semantic versioning](https://semver.org): anything in
  the public interface, exported types included, is removed or renamed only in
  a new major version, and every change is in [`CHANGELOG.md`](./CHANGELOG.md).
- **Runtimes:** Node.js 20 or later (`engines` in
  [`package.json`](./package.json)).
- **API version:** the SDK calls PromptGuard's `/api/v1` API
  (`https://api.promptguard.co/api/v1` unless you set `baseUrl`).
- **Previous major version:** when a new major version ships, the previous one
  gets security fixes for 12 months. 1.x gets them until 2027-08-26, 12 months
  after 2.0.0. Moving from 1.x: [Upgrade to SDK and CLI 2.0](https://docs.promptguard.co/releases/sdk-v2-upgrade).

The full policy: [Versioning & support](https://docs.promptguard.co/versioning-and-support).

## Links

- [Documentation](https://docs.promptguard.co)
- [SDK Reference](https://docs.promptguard.co/sdks/node)
- [Changelog](https://github.com/promptguardhq/promptguard-node/blob/main/CHANGELOG.md)
- [Support](mailto:support@promptguard.co)

## License

MIT

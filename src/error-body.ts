/**
 * Reading the API's error envelope, for both clients.
 *
 * Every error is `{ "error": { message, code, type, ... } }`. Two older shapes
 * still exist: the overlay endpoints answer a refusal with the code at the top
 * level (as both `code` and `error`), and a gateway in front of the API can
 * answer with no JSON at all.
 */

type JsonObject = Record<string, unknown>

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

/** Parse an error body, or `undefined` when it is not JSON. */
export function parseErrorBody(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The object carrying the error's fields: `error`, or the body itself. */
function envelope(body: unknown): JsonObject {
  const top = asObject(body) ?? {}
  return asObject(top.error) ?? top
}

/** The error's machine-readable code, when the body names one. */
export function errorCode(body: unknown): string | undefined {
  const fields = envelope(body)
  return asString(fields.code)
}

/** The scheduling behind `GuardClient.scanMany()`: order, concurrency, stopping. */

export const MAX_CONCURRENCY = 16

/** One item's outcome: exactly one of `decision` and `error` is set. */
export interface BulkResult<D> {
  /** The item's position in the input. */
  index: number
  decision?: D
  error?: Error
}

const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

/**
 * Run `scan` over `items`, at most `concurrency` at a time, reading the next
 * item only when a slot is free.
 *
 * Once `stops` says an error would meet every other item too, nothing more is
 * sent: `scan`'s signal aborts (so a wait ends early), and each remaining item
 * gets that error. The source is still read to its end, to report each one.
 */
export async function scanAll<T, D>(
  items: Iterable<T> | AsyncIterable<T>,
  concurrency: number,
  scan: (item: T, stopped: AbortSignal) => Promise<D>,
  stops: (error: Error) => boolean,
): Promise<Array<BulkResult<D>>> {
  const iterator =
    Symbol.asyncIterator in items ? items[Symbol.asyncIterator]() : items[Symbol.iterator]()
  const results: Array<BulkResult<D>> = []
  const stop = new AbortController()
  let stoppedBy: Error | undefined
  let exhausted = false
  let count = 0

  // Reads are queued: an iterator need not support overlapping next() calls.
  let lastRead: Promise<unknown> = Promise.resolve()
  const read = (): Promise<{ index: number; item: T } | undefined> => {
    const next = lastRead.then(async () => {
      if (exhausted) return undefined
      try {
        const step = await iterator.next()
        if (!step.done) return { index: count++, item: step.value }
        exhausted = true
      } catch (err) {
        // The source failed: keep what was scanned, and say where it ended.
        exhausted = true
        const index = count++
        results[index] = { index, error: asError(err) }
      }
      return undefined
    })
    lastRead = next
    return next
  }

  const worker = async (): Promise<void> => {
    for (let next = await read(); next; next = await read()) {
      const { index, item } = next
      if (stoppedBy) {
        results[index] = { index, error: stoppedBy }
        continue
      }
      try {
        results[index] = { index, decision: await scan(item, stop.signal) }
      } catch (err) {
        const error = asError(err)
        results[index] = { index, error }
        if (!stoppedBy && stops(error)) {
          stoppedBy = error
          stop.abort()
        }
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker))
  return results
}

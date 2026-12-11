// Small concurrency helpers for the pricing run. Provider calls that do not depend on each other run
// side by side, a few at a time, so a trip no longer waits on them one by one.

/** How many provider calls run at once. */
export const PROVIDER_CONCURRENCY = 8;

/** Runs `fn` over `items`, at most `limit` at a time. Results keep the order of `items`. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Runs promise-returning jobs one after another, in the order they were queued. Never rejects the chain. */
export function serialQueue(): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (job) => {
    const run = tail.then(job, job);
    tail = run.catch(() => undefined);
    return run;
  };
}

/**
 * Admits items in order, up to `limit` running at once. `prepare` is the async look-up for one item
 * (a cache read); `reserve` then decides synchronously whether the item fits under the budget and
 * returns the job to run, or null. Because admission is sequential, the budget goes to items in
 * priority order whatever the timing. When an item does not fit but jobs are still running, it waits
 * for them (they may hand budget back); with nothing running it stops. Returns the index of the first
 * item that was not admitted, or -1 when every item ran.
 */
export async function runBounded<T, C>(
  items: readonly T[],
  limit: number,
  prepare: (item: T, index: number) => Promise<C>,
  reserve: (context: C, item: T, index: number) => (() => Promise<void>) | null,
): Promise<number> {
  const running = new Set<Promise<void>>();
  let failure: { error: unknown } | null = null;
  let stoppedAt = -1;
  for (const [index, item] of items.entries()) {
    while (running.size >= limit) await Promise.race(running);
    const context = await prepare(item, index);
    let job = reserve(context, item, index);
    while (!job && running.size > 0) {
      await Promise.race(running);
      job = reserve(context, item, index);
    }
    if (!job) {
      stoppedAt = index;
      break;
    }
    const started: Promise<void> = job()
      .catch((error: unknown) => {
        failure ??= { error };
      })
      .finally(() => running.delete(started));
    running.add(started);
  }
  await Promise.all(running);
  if (failure) throw (failure as { error: unknown }).error;
  return stoppedAt;
}

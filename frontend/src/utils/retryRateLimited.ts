// Retry a request that the nginx rate limit turned away (api-spec 0.7: 429 RATE_LIMITED + Retry-After).

import { ApiError } from '@/api/http'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Runs `request`; on a 429 it waits `Retry-After` seconds (1 when absent) and tries again,
 * at most `retries` more times. Other errors and the last 429 are thrown as they are.
 */
export async function retryRateLimited<T>(
  request: () => Promise<T>,
  retries = 2,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request()
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 429 || attempt >= retries) throw err
      await wait((err.retryAfterSec ?? 1) * 1000)
    }
  }
}

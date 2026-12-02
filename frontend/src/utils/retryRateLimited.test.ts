import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/http'
import { retryRateLimited } from './retryRateLimited'

const limited = (retryAfter: number | null = 1): ApiError =>
  new ApiError('RATE_LIMITED', '요청이 너무 잦습니다.', 429, [], retryAfter)

describe('retryRateLimited', () => {
  it('waits Retry-After seconds and returns the later success', async () => {
    const request = vi.fn<() => Promise<string>>().mockRejectedValueOnce(limited(2)).mockResolvedValueOnce('ok')
    const wait = vi.fn(() => Promise.resolve())
    await expect(retryRateLimited(request, 2, wait)).resolves.toBe('ok')
    expect(wait).toHaveBeenCalledWith(2000)
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('waits one second when Retry-After is missing', async () => {
    const request = vi.fn<() => Promise<string>>().mockRejectedValueOnce(limited(null)).mockResolvedValueOnce('ok')
    const wait = vi.fn(() => Promise.resolve())
    await retryRateLimited(request, 2, wait)
    expect(wait).toHaveBeenCalledWith(1000)
  })

  it('throws the last 429 after the allowed retries', async () => {
    const request = vi.fn<() => Promise<string>>().mockRejectedValue(limited())
    await expect(retryRateLimited(request, 2, () => Promise.resolve())).rejects.toMatchObject({ status: 429 })
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('does not retry other errors', async () => {
    const request = vi.fn<() => Promise<string>>().mockRejectedValue(new ApiError('INTERNAL_ERROR', 'x', 500))
    await expect(retryRateLimited(request, 2, () => Promise.resolve())).rejects.toMatchObject({ status: 500 })
    expect(request).toHaveBeenCalledTimes(1)
  })
})

import { isRecord } from '@/types/api'

/**
 * Where to go after login: the in-app path saved by the auth guard, otherwise `/chat`.
 *
 * Only same-origin paths pass. `//host` and `/\host` are read as another origin by browsers; the
 * router normalizes them since 7.x, and this check keeps the guard independent of the router version.
 */
export function returnPath(state: unknown): string {
  const from = isRecord(state) && typeof state.from === 'string' ? state.from : null
  return from !== null && /^\/(?![/\\])/.test(from) ? from : '/chat'
}

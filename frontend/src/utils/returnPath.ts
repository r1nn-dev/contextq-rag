import { isRecord } from '@/types/api'

/**
 * Where to go after login: the in-app path saved by the auth guard, otherwise `/chat`.
 *
 * Only same-origin paths pass. `//host` and `/\host` are read as another origin by browsers and,
 * through react-router 6.x navigate (open redirect advisory fixed only in 7.x), would leave the app.
 */
export function returnPath(state: unknown): string {
  const from = isRecord(state) && typeof state.from === 'string' ? state.from : null
  return from !== null && /^\/(?![/\\])/.test(from) ? from : '/chat'
}

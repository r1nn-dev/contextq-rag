import { useCallback, useSyncExternalStore } from 'react'

/** Below this width the source panel and sidebar become drawers (styles use the same value). */
export const NARROW_QUERY = '(max-width: 1099px)'

/** Subscribes to a CSS media query so layout decisions match the stylesheet. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', listener)
      return () => media.removeEventListener('change', listener)
    },
    [query],
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

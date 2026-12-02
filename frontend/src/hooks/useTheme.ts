// Light/dark theme (docs/ui/design.md §5).
// Follows the OS setting; a manual choice lives in module memory only, so a reload goes back
// to the OS setting. Nothing is written to storage (frontend/AGENTS.md §1).

import { useCallback, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const QUERY = '(prefers-color-scheme: dark)'
let manual: Theme | null = null
const listeners = new Set<() => void>()

function systemTheme(): Theme {
  return typeof window !== 'undefined' && window.matchMedia(QUERY).matches ? 'dark' : 'light'
}

function current(): Theme {
  return manual ?? systemTheme()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const media = window.matchMedia(QUERY)
  media.addEventListener('change', listener)
  return () => {
    listeners.delete(listener)
    media.removeEventListener('change', listener)
  }
}

/** Sets the theme for this page load. The CSS reads <html data-theme>. */
export function setTheme(theme: Theme): void {
  manual = theme
  const root = document.documentElement
  // switch every color at once; elements with a color transition would otherwise fade late
  // and leave a trail (design.md §5 전환 순간)
  root.classList.add('theme-switching')
  root.dataset.theme = theme
  listeners.forEach((listener) => listener())
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')))
}

export function useTheme(): { theme: Theme; toggle: () => void } {
  const theme = useSyncExternalStore(subscribe, current, () => 'light' as const)
  const toggle = useCallback(() => setTheme(current() === 'dark' ? 'light' : 'dark'), [])
  return { theme, toggle }
}

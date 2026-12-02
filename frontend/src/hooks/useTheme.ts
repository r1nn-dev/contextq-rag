// Light/dark theme (docs/ui/design.md §5).
// Follows the OS setting until the reader picks one; the pick is kept in localStorage so a
// reload keeps it. This file and public/theme-init.js are the only storage users
// (frontend/AGENTS.md §1) and hold the theme value alone, never tokens.

import { useCallback, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const QUERY = '(prefers-color-scheme: dark)'
export const THEME_KEY = 'contextq-theme'

function readSaved(): Theme | null {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return saved === 'light' || saved === 'dark' ? saved : null
  } catch {
    return null
  }
}

function save(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // storage unavailable: the choice lasts until the page is reloaded
  }
}

let manual: Theme | null = typeof window !== 'undefined' ? readSaved() : null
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
  save(theme)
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

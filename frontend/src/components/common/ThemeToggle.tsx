import { useTheme } from '@/hooks/useTheme'
import { Icon } from './Icon'

/** Switches between light and dark for this page load (docs/ui/design.md §5). */
export function ThemeToggle(): JSX.Element {
  const { theme, toggle } = useTheme()
  const label = theme === 'dark' ? '밝은 화면으로 전환' : '어두운 화면으로 전환'
  return (
    <button type="button" className="icon-btn theme-toggle" onClick={toggle} title={label} aria-label={label}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
    </button>
  )
}

// Logo (docs/ui/design.md §4.1): a Q split into two halves (documents kept apart by version)
// with a footnote square (the cited source). Drawn inline so it follows the theme colours;
// the same shape is in public/logo/ for the browser tab and documents.

export function LogoMark({ size = 28 }: { size?: number }): JSX.Element {
  return (
    <svg className="logo-mark" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <g fill="none" stroke="var(--logo-ink)" strokeWidth={2.8}>
        <path d="M13.3 25.9A10 10 0 0 1 13.3 6.1" />
        <path d="M16.7 6.1A10 10 0 0 1 16.7 25.9" />
        <path d="M19.6 21l5.4 5.6" />
      </g>
      <rect x={25} y={3.5} width={4.6} height={4.6} rx={0.8} fill="var(--logo-cite)" />
    </svg>
  )
}

/** Mark + wordmark "ContextQ | RAG"; `subtitle` adds a small line under it (admin panel). */
export function Logo({ subtitle, size = 28 }: { subtitle?: string; size?: number }): JSX.Element {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-text">
        <span className="logo-word">
          ContextQ<span className="logo-divider" aria-hidden="true" />
          <span className="logo-rag">RAG</span>
        </span>
        {subtitle !== undefined && <span className="logo-sub">{subtitle}</span>}
      </span>
    </span>
  )
}

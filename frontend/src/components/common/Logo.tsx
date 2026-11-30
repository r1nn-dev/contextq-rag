// Plain lettermark in the navy fill (design.md §4); no generic AI glyphs.

export function LogoMark(): JSX.Element {
  return (
    <span className="logo-mark" aria-hidden="true">
      Q
    </span>
  )
}

export function Logo({ subtitle }: { subtitle?: string }): JSX.Element {
  return (
    <>
      <LogoMark />
      <span>
        <span className="logo-title">ContextQ-RAG</span>
        {subtitle !== undefined && <span className="logo-sub">{subtitle}</span>}
      </span>
    </>
  )
}

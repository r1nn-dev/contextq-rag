import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown, type CitationContext } from './Markdown'

function render(text: string, valid: string[], invalid: string[] = []): string {
  const cite: CitationContext = { valid: new Set(valid), invalid: new Set(invalid), onSelect: () => undefined }
  return renderToStaticMarkup(createElement(Markdown, { text, cite }))
}

const button = (rank: string): string => `<button type="button" class="cite">[${rank}]</button>`
const inactive = (rank: string): string =>
  `<span class="cite cite-invalid" title="확인되지 않은 인용 번호">[${rank}]</span>`

describe('Markdown citations (policy §7, INV-08)', () => {
  it('renders a valid citation as a button', () => {
    expect(render('설명 [1].', ['1'])).toContain(button('1'))
  })

  it('renders out-of-range and invalidated numbers as inactive', () => {
    const html = render('설명 [1] [7] [2].', ['1', '2'], ['2'])
    expect(html).toContain(button('1'))
    expect(html).toContain(inactive('7'))
    expect(html).toContain(inactive('2'))
  })

  it('renders each number of a grouped citation on its own (F-2-3 회귀)', () => {
    const html = render('도구 [1, 2]와 비교 [A1, A3]', ['1', '2', 'A1'])
    expect(html).toContain(button('1') + button('2'))
    expect(html).toContain(button('A1') + inactive('A3'))
    expect(html).not.toContain('[1, 2]')
  })

  it('does not turn brackets in code into citations (F-2-3 회귀)', () => {
    const html = render('`items[1]`\n~~~python\nx = a[2]\n~~~\n   ```\n   b[1]\n   ```', ['1', '2'])
    expect(html).not.toContain('class="cite')
    expect(html).toContain('<pre class="md-code" data-lang="python"><code>x = a[2]</code></pre>')
    expect(html).toContain('<code>b[1]</code>')
  })
})

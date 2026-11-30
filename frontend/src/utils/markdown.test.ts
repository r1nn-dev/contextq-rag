import { describe, expect, it } from 'vitest'
import { parseBlocks, parseInline } from './markdown'

describe('parseInline citations (QA-UI-04)', () => {
  it('reads single and grouped citations as rank lists', () => {
    expect(parseInline('도구는 [1] 또는 [2, 3]으로 [10]')).toEqual([
      { kind: 'text', text: '도구는 ' },
      { kind: 'cite', ranks: ['1'] },
      { kind: 'text', text: ' 또는 ' },
      { kind: 'cite', ranks: ['2', '3'] },
      { kind: 'text', text: '으로 ' },
      { kind: 'cite', ranks: ['10'] },
    ])
  })

  it('reads compare citations with spaces inside the brackets', () => {
    expect(parseInline('[A1, A2] 대비 [ B3 ]')).toEqual([
      { kind: 'cite', ranks: ['A1', 'A2'] },
      { kind: 'text', text: ' 대비 ' },
      { kind: 'cite', ranks: ['B3'] },
    ])
  })

  it('does not read brackets inside inline code as citations', () => {
    expect(parseInline('`items[0]`처럼 [1]')).toEqual([
      { kind: 'code', text: 'items[0]' },
      { kind: 'text', text: '처럼 ' },
      { kind: 'cite', ranks: ['1'] },
    ])
  })
})

describe('parseBlocks fences (QA-UI-04)', () => {
  it('reads a tilde fence as code', () => {
    expect(parseBlocks('앞 [1]\n~~~python\nx = a[0]\n~~~\n뒤')).toEqual([
      { kind: 'p', text: '앞 [1]' },
      { kind: 'code', lang: 'python', text: 'x = a[0]' },
      { kind: 'p', text: '뒤' },
    ])
  })

  it('reads an indented fence under a list item and removes the indent', () => {
    const blocks = parseBlocks('1. 설치합니다\n   ```bash\n   pip install x\n   ```\n2. 실행합니다')
    expect(blocks).toEqual([
      { kind: 'ol', items: ['설치합니다'] },
      { kind: 'code', lang: 'bash', text: 'pip install x' },
      { kind: 'ol', items: ['실행합니다'] },
    ])
  })

  it('closes a fence only with the same marker', () => {
    expect(parseBlocks('```\n~~~\n```')).toEqual([{ kind: 'code', lang: '', text: '~~~' }])
  })

  it('runs an unclosed fence to the end of the text', () => {
    expect(parseBlocks('설명\n```python\ncut_off[8]')).toEqual([
      { kind: 'p', text: '설명' },
      { kind: 'code', lang: 'python', text: 'cut_off[8]' },
    ])
  })
})

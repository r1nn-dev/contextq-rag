// Parser for answer text, kept apart from rendering so the rules can be unit tested.
// Code and citation rules follow the server (ai-server/src/pipeline/citations.py,
// compare_checks.py): ``` and ~~~ fences, indented fences, [n] / [n, m] / [A1, A2].

export type Block =
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'cite'; ranks: string[] }

const FENCE_OPEN = /^(\s*)(`{3,}|~{3,})\s*([\w+-]*)\s*$/
const FENCE_CLOSE = /^\s*(`{3,}|~{3,})\s*$/
const BULLET = /^\s*[-*]\s+(.*)$/
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^#{1,6}\s+(.*)$/
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[\s*[AB]?\d+(?:\s*,\s*[AB]?\d+)*\s*\])/g
const CITATION = /^\[\s*([AB]?\d+(?:\s*,\s*[AB]?\d+)*)\s*\]$/

/** A closing fence uses the same character and is at least as long as the opening one. */
function closes(line: string, marker: string): boolean {
  const m = FENCE_CLOSE.exec(line)
  return m !== null && m[1][0] === marker[0] && m[1].length >= marker.length
}

/** Removes up to `indent` leading spaces, as a fence nested in a list is indented. */
function dedent(line: string, indent: number): string {
  let i = 0
  while (i < indent && i < line.length && line[i] === ' ') i += 1
  return line.slice(i)
}

export function parseBlocks(source: string): Block[] {
  const lines = source.split('\n')
  const blocks: Block[] = []
  let para: string[] = []
  const flush = (): void => {
    if (para.length > 0) blocks.push({ kind: 'p', text: para.join('\n') })
    para = []
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const fence = FENCE_OPEN.exec(line)
    if (fence !== null) {
      flush()
      const [, indent, marker, lang] = fence
      const body: string[] = []
      i += 1
      // an unclosed fence (still streaming, or cut by max_tokens) runs to the end of the text
      while (i < lines.length && !closes(lines[i], marker)) {
        body.push(dedent(lines[i], indent.length))
        i += 1
      }
      blocks.push({ kind: 'code', lang, text: body.join('\n') })
      continue
    }
    const listMatch = BULLET.exec(line) ?? NUMBERED.exec(line)
    if (listMatch !== null) {
      flush()
      const kind = BULLET.test(line) ? 'ul' : 'ol'
      const pattern = kind === 'ul' ? BULLET : NUMBERED
      const items: string[] = []
      while (i < lines.length) {
        const m = pattern.exec(lines[i])
        if (m === null) break
        items.push(m[1])
        i += 1
      }
      i -= 1
      blocks.push({ kind, items })
      continue
    }
    const heading = HEADING.exec(line)
    if (heading !== null) {
      flush()
      blocks.push({ kind: 'h', text: heading[1] })
      continue
    }
    if (line.trim() === '') {
      flush()
      continue
    }
    para.push(line)
  }
  flush()
  return blocks
}

/** Splits one line of prose into text, inline code, bold and citation groups. */
export function parseInline(text: string): Inline[] {
  const parts: Inline[] = []
  for (const part of text.split(INLINE)) {
    if (part === '') continue
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
      parts.push({ kind: 'code', text: part.slice(1, -1) })
      continue
    }
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
      parts.push({ kind: 'bold', text: part.slice(2, -2) })
      continue
    }
    const cite = CITATION.exec(part)
    if (cite !== null) {
      parts.push({ kind: 'cite', ranks: cite[1].split(',').map((r) => r.trim()) })
      continue
    }
    parts.push({ kind: 'text', text: part })
  }
  return parts
}

// Send-key rule for the question box (docs/ui/design.md §4.3).
// Enter sends, Shift+Enter adds a line. The key press that commits an IME composition
// (Korean, Japanese, ...) is ignored: sending there would post the value before the last
// syllable is committed. Browsers that follow it with a plain Enter then send once with
// the full text, and the caller's send lock stops a second send of the same text.

export interface KeyInput {
  key: string
  shiftKey: boolean
  /** KeyboardEvent.isComposing */
  isComposing: boolean
  /** legacy KeyboardEvent.keyCode; 229 marks a key handled by an IME */
  keyCode: number
}

const IME_KEY_CODE = 229

export function isSendKey(input: KeyInput): boolean {
  if (input.key !== 'Enter' || input.shiftKey) return false
  return !input.isComposing && input.keyCode !== IME_KEY_CODE
}

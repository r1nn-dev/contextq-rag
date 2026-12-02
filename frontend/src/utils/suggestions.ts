// Example questions under the compare start screen and the no-context card (design.md §4.2 예시 질문).

/**
 * Questions that found sources in both versions and in compare mode on the active index
 * (top-1 similarity 0.40 or more). Short noun phrases such as "invoke() 사용법" fell under the
 * threshold on one version, so each entry is a full sentence with the English term in parentheses.
 * No version names: the same list serves every version (policy §3, UI-01).
 */
export const EXAMPLE_QUESTIONS: readonly string[] = [
  '채팅 모델에 도구(tool)를 연결해서 호출하게 하려면 어떻게 하나요?',
  '모델 출력을 Pydantic 객체 같은 구조화된 형식(structured output)으로 받으려면 어떻게 해야 하나요?',
  '도구(tool)를 정의하는 방법을 알려 주세요.',
  '채팅 모델 답변을 토큰 단위로 스트리밍(streaming)하는 방법은 무엇인가요?',
  '프롬프트 템플릿(prompt template)에 변수를 넣어 메시지를 만드는 방법은?',
  '리트리버(retriever)로 벡터 저장소에서 관련 문서를 검색하려면 어떻게 하나요?',
  '여러 입력을 한 번에 배치(batch)로 처리하려면 어떻게 하나요?',
  '텍스트 분할기(text splitter)로 긴 문서를 청크로 나누는 방법은?',
  '임베딩(embeddings) 모델로 문장을 벡터로 바꾸려면 어떻게 하나요?',
]

/** `count` distinct entries of `pool` in random order; the whole pool when it is smaller. */
export function pickQuestions(
  pool: readonly string[],
  count: number,
  random: () => number = Math.random,
): string[] {
  const rest = [...pool]
  const picked: string[] = []
  while (picked.length < count && rest.length > 0) {
    const i = Math.min(Math.floor(random() * rest.length), rest.length - 1)
    picked.push(rest.splice(i, 1)[0])
  }
  return picked
}

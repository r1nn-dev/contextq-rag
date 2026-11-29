"""Mock LLM 생성기 — 정책서 §5.7, E6 부하 테스트 (docs/experiments/protocol.md > 실험 E6).

- 검색은 실제로 하고 생성만 대체한다. 고정 토큰 `tokens`개를 `interval_ms` 간격으로 낸다
  (`configs/models.yaml` `mock`, 정책서 §5.7 200토큰 · 20ms).
- `OpenAIGenerationStream`과 같은 형식이다: 토큰 `AsyncIterator[str]`, 끝까지 읽으면
  `model`·`finish_reason`·`usage`가 채워진다. OpenAI를 부르지 않으므로 사용량은 0이다.
- 문구에 인용 번호를 넣지 않는다 — 인용 검증 결과가 비어 있어 부하 결과에 섞이지 않는다.
- `LLM_MOCK`은 `local`·`loadtest` 프로필에서만 허용된다(설정 검증, INV-17·정책서 §9.1).
"""

import asyncio
from collections.abc import AsyncGenerator, Sequence

from src.config.rag_config import MockLlmConfig
from src.domain.retrieval import RetrievedChunk
from src.pipeline.generator import TokenUsage

MOCK_MODEL = "mock-llm"
_WORD = "모의 "  # 토큰 하나 — 실제 답변처럼 공백으로 끝난다


class MockGenerationStream:
    def __init__(self, tokens: int, interval_seconds: float) -> None:
        self.model: str | None = None
        self.finish_reason: str | None = None
        self.usage: TokenUsage | None = None
        self._tokens = tokens
        self._interval = interval_seconds
        self._inner = self._run()

    def __aiter__(self) -> "MockGenerationStream":
        return self

    async def __anext__(self) -> str:
        return await self._inner.__anext__()

    async def aclose(self) -> None:
        await self._inner.aclose()

    async def _run(self) -> AsyncGenerator[str]:
        for _ in range(self._tokens):
            await asyncio.sleep(self._interval)
            yield _WORD
        self.model = MOCK_MODEL
        self.finish_reason = "stop"
        self.usage = TokenUsage(prompt=0, completion=0)


class MockAnswerGenerator:
    """`SingleModePipeline`의 `Generator` 자리에 들어간다. 프롬프트 파일은 읽지 않는다."""

    def __init__(self, config: MockLlmConfig) -> None:
        self.config = config

    def generate_stream(
        self,
        query: str,
        chunks: Sequence[RetrievedChunk],
        *,
        display_name: str,
        prompt_version: str,
        interpreted_question: str | None = None,
    ) -> MockGenerationStream:
        return MockGenerationStream(self.config.tokens, self.config.interval_ms / 1000)

"""Mock LLM 생성기 — 정책서 §5.7 (고정 200토큰 · 20ms), E6."""

import asyncio
import time

from src.config.rag_config import MockLlmConfig, load_mock_llm_config
from src.pipeline.mock_generator import MOCK_MODEL, MockAnswerGenerator


def collect(config: MockLlmConfig) -> tuple[list[str], object, float]:
    stream = MockAnswerGenerator(config).generate_stream(
        "q", [], display_name="LangChain v1.x", prompt_version="single_v2"
    )

    async def run() -> list[str]:
        return [token async for token in stream]

    started = time.perf_counter()
    tokens = asyncio.run(run())
    return tokens, stream, time.perf_counter() - started


def test_streams_fixed_tokens_then_fills_stream_metadata() -> None:
    tokens, stream, _ = collect(MockLlmConfig(tokens=5, interval_ms=0))

    assert len(tokens) == 5
    assert "[" not in "".join(tokens)  # 인용 번호 없음
    assert (stream.model, stream.finish_reason) == (MOCK_MODEL, "stop")  # type: ignore[attr-defined]
    assert stream.usage == {"prompt": 0, "completion": 0}  # type: ignore[attr-defined]


def test_interval_spaces_out_tokens() -> None:
    _, _, elapsed = collect(MockLlmConfig(tokens=5, interval_ms=20))

    assert elapsed >= 0.09  # 5 × 20ms (스케줄러 여유)


def test_repository_config_matches_policy() -> None:
    config = load_mock_llm_config()

    assert (config.tokens, config.interval_ms) == (200, 20)

"""검색용 영어 질의 병행 — 정책서 §5.2, rag-pipeline.md §3.1b."""

from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import openai
import pytest

from src.config.rag_config import QueryExpansionConfig, RewriteModelConfig
from src.domain.retrieval import RetrievedChunk
from src.pipeline.expansion import (
    ExpandingSearcher,
    ExpansionResult,
    ExpansionStatus,
    FileCachedExpander,
    OpenAIQueryExpander,
    merge_results,
)
from src.retrieval.pointers import ActiveIndex
from src.retrieval.search import RetrievalResult

INDEX = ActiveIndex(
    source_key="langchain_v03",
    version="v0.3",
    run_id=6,
    commit_sha="a" * 40,
    ingested_at=None,
    chunk_count=None,
    embedding_model="text-embedding-3-small",
)
MODEL = RewriteModelConfig(
    model="m", temperature=0, max_tokens=50, timeout_seconds=3, max_retries=0
)


def chunk(chunk_id: str, similarity: float) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=chunk_id,
        content="",
        permalink="",
        source_key="langchain_v03",
        file_path="f",
        heading_path="h",
        token_count=1,
        site_url="",
        similarity=similarity,
    )


def result(*chunks: RetrievedChunk, embed: int = 10, retrieve: int = 5) -> RetrievalResult:
    return RetrievalResult(INDEX, list(chunks), embed, retrieve)


def test_merge_keeps_best_similarity_per_chunk_and_top_k() -> None:
    merged = merge_results(
        [result(chunk("a", 0.4), chunk("b", 0.3)), result(chunk("b", 0.7), chunk("c", 0.2))], 2
    )

    assert [(c["chunk_id"], c["similarity"]) for c in merged.chunks] == [("b", 0.7), ("a", 0.4)]
    assert (merged.embed_ms, merged.retrieve_ms) == (20, 10)


@dataclass
class FakeExpander:
    queries: tuple[str, ...]

    def expand(self, query: str, *, request_id: str | None = None) -> ExpansionResult:
        status = ExpansionStatus.OK if len(self.queries) > 1 else ExpansionStatus.SKIPPED
        return ExpansionResult(self.queries, status, None)


class FakeBase:
    def __init__(self, by_query: dict[str, RetrievalResult]) -> None:
        self.by_query = by_query
        self.calls: list[tuple[str, ActiveIndex | None]] = []

    def search(
        self, query: str, source_key: str, top_k: int = 5, *, index: ActiveIndex | None = None
    ) -> RetrievalResult:
        self.calls.append((query, index))
        return self.by_query[query]


def test_expanding_searcher_merges_both_queries_on_the_first_run() -> None:
    base = FakeBase({"한글": result(chunk("a", 0.3)), "english": result(chunk("b", 0.6))})

    merged = ExpandingSearcher(base, FakeExpander(("한글", "english"))).search(
        "한글", "langchain_v03", 8
    )

    assert [c["chunk_id"] for c in merged.chunks] == ["b", "a"]
    assert base.calls[1] == ("english", INDEX)  # 두 번째 검색은 첫 검색의 run으로


def test_single_query_passes_through_and_en_only_uses_english() -> None:
    base = FakeBase({"q": result(chunk("a", 0.3)), "en": result(chunk("e", 0.5))})

    assert (
        ExpandingSearcher(base, FakeExpander(("q",))).retrieve("q", "langchain_v03")[0]["chunk_id"]
        == "a"
    )
    en_only = ExpandingSearcher(base, FakeExpander(("q", "en")), mode="en_only")
    assert en_only.retrieve("q", "langchain_v03")[0]["chunk_id"] == "e"
    with pytest.raises(ValueError):
        ExpandingSearcher(base, FakeExpander(("q",)), mode="rrf")


class FakeCompletions:
    def __init__(self, outcome: Any) -> None:
        self.outcome = outcome
        self.calls = 0

    def create(self, **_: Any) -> Any:
        self.calls += 1
        if isinstance(self.outcome, Exception):
            raise self.outcome
        message = SimpleNamespace(content=self.outcome)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])


def expander(outcome: Any) -> tuple[OpenAIQueryExpander, FakeCompletions]:
    completions = FakeCompletions(outcome)
    client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    return OpenAIQueryExpander("", MODEL, QueryExpansionConfig(), client=client), completions


def test_korean_query_gets_english_query_and_is_cached() -> None:
    subject, completions = expander('"how to create an agent"\nextra')

    first = subject.expand("에이전트 어떻게 만들어?")
    second = subject.expand("에이전트 어떻게 만들어?")

    assert first.queries == ("에이전트 어떻게 만들어?", "how to create an agent")
    assert first.status is ExpansionStatus.OK and second == first
    assert completions.calls == 1  # 비교 모드 두 번째 검색은 캐시


def test_english_query_is_skipped_without_llm_call() -> None:
    subject, completions = expander("unused")

    assert subject.expand("How to stream?").status is ExpansionStatus.SKIPPED
    assert completions.calls == 0


@pytest.mark.parametrize(
    "outcome",
    [
        openai.APITimeoutError(request=None),  # type: ignore[arg-type]
        "",
        "x" * 201,
    ],
)
def test_failures_fall_back_to_the_original_query(outcome: Any) -> None:
    subject, _ = expander(outcome)

    result = subject.expand("스트리밍 어떻게 해?")

    assert result.queries == ("스트리밍 어떻게 해?",)
    assert result.status is ExpansionStatus.FALLBACK


def test_file_cache_pins_queries(tmp_path: Path) -> None:
    path = tmp_path / "cache.json"
    inner = FakeExpander(("한글", "english"))
    FileCachedExpander(inner, path).expand("한글")

    pinned = FileCachedExpander(FakeExpander(("한글", "other")), path).expand("한글")

    assert pinned.queries == ("한글", "english")

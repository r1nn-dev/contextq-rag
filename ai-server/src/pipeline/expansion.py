"""검색용 영어 질의 병행 — 정책서 §5.2, ADR-009 개정(2026-11-30), rag-pipeline.md §3.1b.

- 검색 질의에 한글이 있으면 LLM으로 영어 검색 질의 1개를 만든다. 없으면 원 질의만 쓴다.
- 두 질의로 같은 컬렉션을 각각 Top-K 검색하고, chunk_id별 높은 유사도만 남겨 Top-K로 병합한다.
  NO_CONTEXT(τ)는 병합 결과의 최대 유사도로 판정되므로 파이프라인은 바뀌지 않는다.
- 제한 시간 초과·빈 출력·출력 상한 초과·호출 오류면 원 질의만 쓴다(답변 실패가 아니다).
- 영어 질의는 검색에만 쓰고 meta·DB에 남기지 않는다. 구조화 로그(`query_expansion`)에만 남긴다.
- 검색은 스레드에서 동기로 돈다(`asyncio.to_thread`)라서 확장 호출도 동기 클라이언트를 쓴다.
  비교 모드는 같은 질의로 두 버전을 검색하므로 짧은 캐시로 LLM 호출을 1회로 줄인다.
"""

import json
import logging
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import Any, Protocol

import openai

from src.config.rag_config import QueryExpansionConfig, RewriteModelConfig
from src.domain.retrieval import RetrievedChunk
from src.pipeline.prompts import PROMPTS_DIR, load_template
from src.pipeline.rewriter import is_korean, normalize
from src.retrieval.pointers import ActiveIndex
from src.retrieval.search import RetrievalResult

logger = logging.getLogger(__name__)

CACHE_SIZE = 64  # 최근 질의 — 비교 모드의 두 번째 버전 검색이 같은 확장 결과를 쓰게 한다


class ExpansionStatus(StrEnum):
    OK = "OK"
    FALLBACK = "FALLBACK"
    SKIPPED = "SKIPPED"


@dataclass(frozen=True)
class ExpansionResult:
    """`queries[0]`은 항상 원 질의다. 영어 질의가 있으면 두 번째에 온다."""

    queries: tuple[str, ...]
    status: ExpansionStatus
    elapsed_ms: int | None


class QueryExpander(Protocol):
    def expand(self, query: str, *, request_id: str | None = None) -> ExpansionResult: ...


class OpenAIQueryExpander:
    """gpt-4o-mini 비스트리밍 호출 한 번, 재시도 없이 제한 시간 안에 끝나지 않으면 폴백."""

    def __init__(
        self,
        api_key: str,
        model: RewriteModelConfig,
        rules: QueryExpansionConfig,
        *,
        client: Any = None,
        clock: Callable[[], float] = time.perf_counter,
        prompts_dir: Path = PROMPTS_DIR,
    ) -> None:
        self.model = model
        self.rules = rules
        self.clock = clock
        self.template = load_template(rules.prompt_version, prompts_dir)  # 없으면 기동 시 실패
        self.client: Any = client or openai.OpenAI(
            api_key=api_key, max_retries=model.max_retries, timeout=model.timeout_seconds
        )
        self._cache: OrderedDict[str, ExpansionResult] = OrderedDict()
        self._lock = threading.Lock()

    def expand(self, query: str, *, request_id: str | None = None) -> ExpansionResult:
        if not is_korean(query):
            return ExpansionResult((query,), ExpansionStatus.SKIPPED, None)
        with self._lock:
            cached = self._cache.get(query)
        if cached is not None:
            return cached
        result = self._call(query, request_id)
        if result.status is ExpansionStatus.OK:
            with self._lock:
                self._cache[query] = result
                while len(self._cache) > CACHE_SIZE:
                    self._cache.popitem(last=False)
        return result

    def _call(self, query: str, request_id: str | None) -> ExpansionResult:
        started = self.clock()
        reason: str | None = None
        text = ""
        try:
            response = self.client.chat.completions.create(
                model=self.model.model,
                messages=[
                    {
                        "role": "user",
                        "content": self.template.render(
                            query=query, max_chars=self.rules.max_output_chars
                        ),
                    }
                ],
                temperature=self.model.temperature,
                max_tokens=self.model.max_tokens,
            )
            text = normalize(response.choices[0].message.content if response.choices else None)
        except openai.APITimeoutError:
            reason = "TIMEOUT"
        except openai.OpenAIError as exc:
            reason = f"LLM_ERROR:{type(exc).__name__}"
        elapsed_ms = max(0, round((self.clock() - started) * 1000))
        if reason is None and not text:
            reason = "EMPTY"
        elif reason is None and len(text) > self.rules.max_output_chars:
            reason = "TOO_LONG"
        if reason is not None:
            logger.warning(
                "query_expansion_fallback",
                extra={"request_id": request_id, "reason": reason, "expansion_ms": elapsed_ms},
            )
            return ExpansionResult((query,), ExpansionStatus.FALLBACK, elapsed_ms)
        logger.info(
            "query_expansion",
            extra={"request_id": request_id, "expansion_ms": elapsed_ms, "query_en": text},
        )
        return ExpansionResult((query, text), ExpansionStatus.OK, elapsed_ms)


class BaseSearcher(Protocol):
    def search(
        self, query: str, source_key: str, top_k: int = 5, *, index: ActiveIndex | None = None
    ) -> RetrievalResult: ...


def merge_results(results: list[RetrievalResult], top_k: int) -> RetrievalResult:
    """chunk_id별 높은 유사도만 남기고 유사도 내림차순 Top-K. 지연·폐기 수는 합친다."""
    best: dict[str, RetrievedChunk] = {}
    for result in results:
        for chunk in result.chunks:
            kept = best.get(chunk["chunk_id"])
            if kept is None or chunk["similarity"] > kept["similarity"]:
                best[chunk["chunk_id"]] = chunk
    merged = sorted(best.values(), key=lambda c: c["similarity"], reverse=True)[:top_k]
    return RetrievalResult(
        index=results[0].index,
        chunks=merged,
        embed_ms=sum(r.embed_ms for r in results),
        retrieve_ms=sum(r.retrieve_ms for r in results),
        discarded=sum(r.discarded for r in results),
    )


class ExpandingSearcher:
    """검색기를 감싸 원 질의와 영어 질의로 검색하고 병합한다. `search`·`retrieve` 계약은 같다.

    `mode`: `max`(두 질의 병합, 정책서 §5.2) · `en_only`(영어 질의만 — 평가 후보 비교용).
    """

    def __init__(self, base: BaseSearcher, expander: QueryExpander, mode: str = "max") -> None:
        if mode not in ("max", "en_only"):
            raise ValueError(f"알 수 없는 병합 방식: {mode}")
        self.base = base
        self.expander = expander
        self.mode = mode

    def search(
        self, query: str, source_key: str, top_k: int = 5, *, index: ActiveIndex | None = None
    ) -> RetrievalResult:
        expansion = self.expander.expand(query)
        if len(expansion.queries) == 1:
            return self.base.search(query, source_key, top_k, index=index)
        if self.mode == "en_only":
            return self.base.search(expansion.queries[1], source_key, top_k, index=index)
        first = self.base.search(expansion.queries[0], source_key, top_k, index=index)
        # 두 번째 검색은 첫 검색이 확정한 run을 쓴다 — 사이에 포인터가 바뀌어도 한 run에서 병합
        second = self.base.search(expansion.queries[1], source_key, top_k, index=first.index)
        return merge_results([first, second], top_k)

    def retrieve(self, query: str, source_key: str, top_k: int = 5) -> list[RetrievedChunk]:
        return self.search(query, source_key, top_k).chunks


class FileCachedExpander:
    """평가용 — 확장 결과를 파일에 고정해 후보·τ 계산이 같은 영어 질의를 쓰게 한다.

    LLM 출력은 temperature 0이어도 실행마다 조금씩 달라, 고정하지 않으면 후보 비교가 흔들린다.
    """

    def __init__(self, inner: QueryExpander, path: Path) -> None:
        self.inner = inner
        self.path = path
        self.cache: dict[str, list[str]] = (
            json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        )

    def expand(self, query: str, *, request_id: str | None = None) -> ExpansionResult:
        if query in self.cache:
            queries = tuple(self.cache[query])
            status = ExpansionStatus.OK if len(queries) > 1 else ExpansionStatus.SKIPPED
            return ExpansionResult(queries, status, None)
        result = self.inner.expand(query, request_id=request_id)
        if result.status is not ExpansionStatus.FALLBACK:
            self.cache[query] = list(result.queries)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(
                json.dumps(self.cache, ensure_ascii=False, indent=1, sort_keys=True) + "\n",
                encoding="utf-8",
            )
        return result

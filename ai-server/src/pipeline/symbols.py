"""버전별 API 심볼 사전 — 기획서 RAG-12, 정책서 §5.5 답변 심볼 검증, rag-pipeline.md §3.7.

- 사전 = 소스의 ACTIVE run 컬렉션 청크에서 코드 블록·인라인 코드의 식별자를 모은 집합.
  답변 검사(`version_check.code_text`·`identifiers`)와 같은 추출 규칙을 써야 비교가 성립한다.
- 스냅샷 형식을 바꾸지 않도록 수집 때 파일로 남기지 않고, 처음 쓸 때 컬렉션에서 만든다.
  run id가 같으면 내용도 같으므로 (소스, run) 단위로 캐시하고, 활성 run이 바뀌면 새로 만든다.
- 사전을 만들 수 없으면(포인터·컬렉션 없음) None — 그 소스는 검사하지 않는다.
  실패는 캐시하지 않는다(컬렉션이 생기면 다음 요청에서 만든다).
"""

import logging
import threading
import time
from collections.abc import Iterable
from dataclasses import dataclass

from src.ingest.store import VectorStore
from src.pipeline.version_check import code_text, identifiers
from src.retrieval.errors import RetrievalError
from src.retrieval.pointers import ActiveIndex, PointerSource

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class SymbolDictionary:
    source_key: str
    run_id: int
    symbols: frozenset[str]

    def __contains__(self, name: object) -> bool:
        return name in self.symbols

    def __len__(self) -> int:
        return len(self.symbols)


def code_symbols(text: str) -> set[str]:
    """본문의 코드 블록·인라인 코드에 있는 식별자 (산문은 보지 않는다)."""
    code = code_text(text)
    return identifiers(code) if code.strip() else set()


def build_dictionary(documents: Iterable[str], source_key: str, run_id: int) -> SymbolDictionary:
    symbols: set[str] = set()
    for document in documents:
        symbols |= code_symbols(document)
    return SymbolDictionary(source_key, run_id, frozenset(symbols))


class SymbolDictionaries:
    """소스별 심볼 사전 캐시. 스트림 처리 스레드 여럿이 함께 쓴다."""

    def __init__(self, store: VectorStore, pointers: PointerSource) -> None:
        self._store = store
        self._pointers = pointers
        self._cache: dict[tuple[str, int], SymbolDictionary] = {}
        self._lock = threading.Lock()

    def get(self, source_key: str) -> SymbolDictionary | None:
        try:
            index = self._pointers.get(source_key)
        except RetrievalError as exc:
            logger.warning(
                "symbol_dictionary_unavailable",
                extra={"source_key": source_key, "reason": exc.code},
            )
            return None
        return self.for_index(index)

    def for_index(self, index: ActiveIndex) -> SymbolDictionary | None:
        """요청이 확정한 run의 사전 — 검색한 run과 같은 run으로 대조하기 위해 쓴다."""
        key = (index.source_key, index.run_id)
        with self._lock:
            cached = self._cache.get(key)
            if cached is not None:
                return cached
            # 같은 run을 여러 요청이 동시에 만들지 않도록 잠근 채로 만든다(소스당 1초 미만)
            built = self._build(index)
            if built is not None:
                # 지난 run의 사전은 버린다 — 소스마다 가장 최근 run 하나만 남긴다
                for old in [k for k in self._cache if k[0] == index.source_key]:
                    del self._cache[old]
                self._cache[key] = built
            return built

    def _build(self, index: ActiveIndex) -> SymbolDictionary | None:
        start = time.perf_counter()
        try:
            records = self._store.iter_records(index.collection)
            dictionary = build_dictionary(
                (str(r.get("document") or "") for r in records), index.source_key, index.run_id
            )
        except Exception:
            logger.warning(
                "symbol_dictionary_unavailable",
                extra={
                    "source_key": index.source_key,
                    "run_id": index.run_id,
                    "reason": "COLLECTION_READ_FAILED",
                },
                exc_info=True,
            )
            return None
        logger.info(
            "symbol_dictionary_built",
            extra={
                "source_key": index.source_key,
                "run_id": index.run_id,
                "symbols": len(dictionary),
                "build_ms": round((time.perf_counter() - start) * 1000),
            },
        )
        return dictionary

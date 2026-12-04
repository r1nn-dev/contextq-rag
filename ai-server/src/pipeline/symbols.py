"""버전별 API 심볼 사전 — 기획서 RAG-12, 정책서 §5.5 답변 심볼 검증, rag-pipeline.md §3.7.

- 사전 = 소스의 ACTIVE run 컬렉션 청크에서 코드 블록·인라인 코드의 식별자를 모은 집합.
  답변 검사(`version_check.code_text`·`identifiers`)와 같은 추출 규칙을 써야 비교가 성립한다.
- 스냅샷 형식을 바꾸지 않도록 수집 때 파일로 남기지 않고, 처음 쓸 때 컬렉션에서 만든다.
  run id가 같으면 내용도 같으므로 (소스, run) 단위로 캐시하고, 활성 run이 바뀌면 새로 만든다.
- 사전을 만들 수 없으면(포인터·컬렉션 없음) None — 그 소스는 검사하지 않는다.
  실패는 캐시하지 않는다(컬렉션이 생기면 다음 요청에서 만든다).
"""

import logging
import re
import threading
import time
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from typing import Any, Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from src.domain.tables import Source
from src.ingest.store import VectorStore
from src.pipeline.version_check import api_like, code_text, identifiers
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


# 답변 대조 ──────────────────────────────────────────────────────────────

MAX_SYMBOL_WARNINGS = 10  # API 명세 §3.1 `symbolWarnings` 최대 개수

_IDENT_IN_CODE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
# `from langchain… import a, b as c` (괄호로 여러 줄도 허용)
_FROM_IMPORT = re.compile(r"from\s+(langchain[\w.]*)\s+import\s+(\([^)]*\)|[^\n]+)", re.MULTILINE)
# 답변 코드가 직접 정의한 이름 — `x = …`, `x: T = …`, `def x(`, `class x`, `for x in`
_DEFINED = re.compile(
    r"^\s*(?:([A-Za-z_]\w*)\s*(?::[^=\n]*)?=(?!=)"
    r"|(?:def|class)\s+([A-Za-z_]\w*)"
    r"|for\s+([A-Za-z_]\w*)\s+in\b)",
    re.MULTILINE,
)


@dataclass(frozen=True)
class SymbolWarning:
    symbol: str
    found_in: tuple[str, ...]  # 이 심볼이 사전에 있는 다른 소스 키 (카탈로그 순서)

    def to_dict(self) -> dict[str, Any]:
        return {"symbol": self.symbol, "foundIn": list(self.found_in)}


def imported_names(code: str) -> set[str]:
    """langchain 패키지에서 import한 이름 (`as` 별칭이 아니라 원래 이름)."""
    names: set[str] = set()
    for _, imported in _FROM_IMPORT.findall(code):
        for part in imported.strip("()").replace("\\", " ").split(","):
            name = part.split(" as ")[0].strip()
            if name and name != "*" and _IDENT_IN_CODE.fullmatch(name):
                names.add(name)
    return names


def defined_names(code: str) -> set[str]:
    """답변 코드가 대입·def·class·for로 직접 정의한 이름 (변수는 API가 아니다)."""
    return {name for groups in _DEFINED.findall(code) for name in groups if name}


def find_symbol_warnings(
    answer: str, selected: SymbolDictionary, others: Sequence[SymbolDictionary]
) -> list[SymbolWarning]:
    """선택 버전 사전에 없는 답변 코드 심볼 (정책서 §5.5, 답변에 처음 나온 순서, 최대 10개).

    - langchain에서 import한 이름: 선택 버전 사전에 없으면 경고한다.
    - 그 밖의 API형 이름: 선택 버전에는 없고 다른 버전 사전에 있을 때만 경고한다.
      변수·표준 라이브러리 이름은 어느 사전에도 없거나 선택 버전에도 있어 걸리지 않는다.
      답변 코드가 직접 정의한 이름(변수·함수)은 문서 예제의 변수명과 겹쳐도 제외한다.
    """
    code = code_text(answer)
    if not code.strip():
        return []
    imported = imported_names(code)
    defined = defined_names(code) - imported
    warnings: list[SymbolWarning] = []
    seen: set[str] = set()
    for name in _IDENT_IN_CODE.findall(code):
        if name in seen:
            continue
        seen.add(name)
        if name in selected:
            continue
        found_in = tuple(d.source_key for d in others if name in d)
        if name in imported or (found_in and api_like(name) and name not in defined):
            warnings.append(SymbolWarning(name, found_in))
            if len(warnings) == MAX_SYMBOL_WARNINGS:
                break
    return warnings


class AnswerSymbolCheck(Protocol):
    def check(self, answer: str, index: ActiveIndex) -> list[SymbolWarning] | None: ...


class SymbolChecker:
    """요청이 확정한 run의 사전으로 답변을 대조한다. 다른 소스는 그 소스의 현재 ACTIVE run 사전."""

    def __init__(
        self, dictionaries: SymbolDictionaries, source_keys: Callable[[], Sequence[str]]
    ) -> None:
        self._dictionaries = dictionaries
        self._source_keys = source_keys

    def check(self, answer: str, index: ActiveIndex) -> list[SymbolWarning] | None:
        """경고 목록. 선택 소스의 사전이 없으면 None(검사하지 않음 — `symbolWarnings` 생략)."""
        selected = self._dictionaries.for_index(index)
        if selected is None:
            return None
        others = [
            d
            for key in self._source_keys()
            if key != index.source_key and (d := self._dictionaries.get(key)) is not None
        ]
        return find_symbol_warnings(answer, selected, others)


def enabled_source_keys(session_factory: Callable[[], Session]) -> list[str]:
    """카탈로그의 활성 소스 키 (`ai.sources` 순서)."""
    with session_factory() as session:
        return list(
            session.scalars(
                select(Source.source_key).where(Source.enabled.is_(True)).order_by(Source.id)
            )
        )

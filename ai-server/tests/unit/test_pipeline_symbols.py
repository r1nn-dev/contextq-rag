"""버전별 API 심볼 사전 (R-18-1, 정책서 §5.5)."""

import logging

import pytest

from src.ingest.store import collection_name
from src.pipeline.symbols import SymbolDictionaries, build_dictionary, code_symbols
from src.retrieval.errors import IndexNotActiveError
from src.retrieval.pointers import ActiveIndex
from tests.memory_store import MemoryVectorStore

V03_DOC = """## Agents

AgentExecutor는 에이전트를 실행한다. 산문에만 나오는 ProseOnlyName은 사전에 넣지 않는다.

```python
from langchain.agents import AgentExecutor, create_react_agent
executor = AgentExecutor(agent=agent, tools=tools)
```

인라인 `initialize_agent`도 코드로 본다.
"""


def index(run_id: int, source_key: str = "langchain_v03") -> ActiveIndex:
    return ActiveIndex(
        source_key=source_key,
        version="v0.3",
        run_id=run_id,
        commit_sha=None,
        ingested_at=None,
        chunk_count=None,
        embedding_model=None,
    )


def store_with(run_id: int, *documents: str) -> MemoryVectorStore:
    store = MemoryVectorStore()
    add(store, run_id, *documents)
    return store


def add(store: MemoryVectorStore, run_id: int, *documents: str) -> None:
    name = collection_name("langchain_v03", run_id)
    store.create_collection(name, {})
    store.add(
        name,
        [f"c{i}" for i in range(len(documents))],
        [[1.0, 0.0] for _ in documents],
        list(documents),
        [{} for _ in documents],
    )


class Pointers:
    def __init__(self, active: ActiveIndex | None) -> None:
        self.active = active

    def get(self, source_key: str) -> ActiveIndex:
        if self.active is None:
            raise IndexNotActiveError(f"{source_key}에 ACTIVE run이 없습니다")
        return self.active


def test_code_symbols_reads_code_blocks_and_inline_code_only() -> None:
    names = code_symbols(V03_DOC)

    assert {"AgentExecutor", "create_react_agent", "langchain.agents", "initialize_agent"} <= names
    assert "ProseOnlyName" not in names
    assert code_symbols("코드가 없는 문단") == set()


def test_build_dictionary_unions_all_chunks() -> None:
    dictionary = build_dictionary([V03_DOC, "`ChatOpenAI` 사용"], "langchain_v03", 6)

    assert "ChatOpenAI" in dictionary
    assert "AgentExecutor" in dictionary
    assert (dictionary.source_key, dictionary.run_id) == ("langchain_v03", 6)


def test_dictionary_is_cached_per_run(caplog: pytest.LogCaptureFixture) -> None:
    store = store_with(6, V03_DOC)
    pointers = Pointers(index(6))
    dictionaries = SymbolDictionaries(store, pointers)

    with caplog.at_level(logging.INFO):
        first = dictionaries.get("langchain_v03")
        second = dictionaries.get("langchain_v03")

    assert first is second
    assert [r.message for r in caplog.records].count("symbol_dictionary_built") == 1


def test_dictionary_is_rebuilt_when_active_run_changes() -> None:
    store = store_with(6, V03_DOC)
    add(store, 7, "```python\nfrom langchain.agents import create_agent\n```")
    pointers = Pointers(index(6))
    dictionaries = SymbolDictionaries(store, pointers)
    old = dictionaries.get("langchain_v03")

    pointers.active = index(7)
    new = dictionaries.get("langchain_v03")

    assert old is not None and new is not None
    assert "AgentExecutor" in old and "AgentExecutor" not in new
    assert "create_agent" in new
    assert new.run_id == 7


def test_no_dictionary_without_active_run_or_collection() -> None:
    assert SymbolDictionaries(MemoryVectorStore(), Pointers(None)).get("langchain_v03") is None
    # 포인터는 있지만 컬렉션이 없다 — 실패는 캐시하지 않아 나중에 생기면 만든다
    store = MemoryVectorStore()
    dictionaries = SymbolDictionaries(store, Pointers(index(6)))
    assert dictionaries.get("langchain_v03") is None
    add(store, 6, V03_DOC)
    assert dictionaries.get("langchain_v03") is not None

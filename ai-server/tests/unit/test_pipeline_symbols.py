"""버전별 API 심볼 사전과 답변 대조 (R-18-1·R-18-2, 정책서 §5.5)."""

import logging

import pytest

from src.ingest.store import collection_name
from src.pipeline.symbols import (
    MAX_SYMBOL_WARNINGS,
    SymbolChecker,
    SymbolDictionaries,
    SymbolWarning,
    build_dictionary,
    code_symbols,
    defined_names,
    find_symbol_warnings,
    imported_names,
)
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


# 답변 대조 (R-18-2) ─────────────────────────────────────────────────────

V03 = build_dictionary(
    ["```python\nfrom langchain.agents import AgentExecutor, initialize_agent\nChatOpenAI\n```"],
    "langchain_v03",
    6,
)
V1X = build_dictionary(
    [
        "```python\nfrom langchain.agents import create_agent\n"
        "ChatOpenAI\nHumanInTheLoopMiddleware\n```"
    ],
    "langchain_v1x",
    10,
)


def answer(code: str) -> str:
    return f"LangChain v1.x 기준\n\n```python\n{code}\n```\n"


def test_imported_names_handles_aliases_and_parentheses() -> None:
    code = "from langchain.agents import (\n    AgentExecutor,\n    create_agent as make,\n)\n"
    code += "from langchain_openai import ChatOpenAI\nfrom os import path\n"

    assert imported_names(code) == {"AgentExecutor", "create_agent", "ChatOpenAI"}


def test_imported_name_missing_from_selected_version_is_warned() -> None:
    text = answer("from langchain.agents import AgentExecutor, create_agent\nmy_tool = 1")

    warnings = find_symbol_warnings(text, V1X, [V03])

    assert [w.to_dict() for w in warnings] == [
        {"symbol": "AgentExecutor", "foundIn": ["langchain_v03"]}
    ]


def test_import_found_in_no_version_has_empty_found_in() -> None:
    text = answer("from langchain.chains import MadeUpChain")

    assert [w.to_dict() for w in find_symbol_warnings(text, V1X, [V03])] == [
        {"symbol": "MadeUpChain", "foundIn": []}
    ]


def test_other_version_api_without_import_is_warned_but_plain_names_are_not() -> None:
    # initialize_agent: v0.3에만 있음 → 경고 / my_agent·os: 어느 사전에도 없음 → 경고 안 함
    text = answer("import os\nmy_agent = initialize_agent(tools, llm)\nChatOpenAI()")

    warnings = find_symbol_warnings(text, V1X, [V03])

    assert [w.symbol for w in warnings] == ["initialize_agent"]


def test_no_code_means_no_warnings() -> None:
    assert find_symbol_warnings("코드 없이 설명만 `있음`", V1X, [V03]) == []


def test_warnings_keep_first_appearance_order_and_cap() -> None:
    names = [f"Missing{i}" for i in range(12)]
    text = answer("from langchain.x import " + ", ".join(names) + "\n" + "\n".join(names))

    warnings = find_symbol_warnings(text, V1X, [V03])

    assert [w.symbol for w in warnings] == names[:MAX_SYMBOL_WARNINGS]


def test_checker_returns_none_without_selected_dictionary() -> None:
    checker = SymbolChecker(
        SymbolDictionaries(MemoryVectorStore(), Pointers(None)), lambda: ["langchain_v03"]
    )

    assert checker.check(answer("from langchain.agents import X"), index(6)) is None


def test_checker_compares_against_other_sources_active_run() -> None:
    store = store_with(6, "```python\nfrom langchain.agents import AgentExecutor\n```")
    v1x = index(10, "langchain_v1x")
    name = collection_name("langchain_v1x", 10)
    store.create_collection(name, {})
    store.add(name, ["d"], [[1.0, 0.0]], ["```python\ncreate_agent\n```"], [{}])

    class ByKey:
        def get(self, source_key: str) -> ActiveIndex:
            return index(6) if source_key == "langchain_v03" else v1x

    checker = SymbolChecker(
        SymbolDictionaries(store, ByKey()), lambda: ["langchain_v03", "langchain_v1x"]
    )

    warnings = checker.check(answer("from langchain.agents import AgentExecutor"), v1x)

    assert warnings is not None
    assert [w.to_dict() for w in warnings] == [
        {"symbol": "AgentExecutor", "foundIn": ["langchain_v03"]}
    ]


def test_names_defined_by_the_answer_are_not_warned() -> None:
    v03 = build_dictionary(["`agent_executor` `run_agent` `AgentExecutor`"], "langchain_v03", 6)
    code = (
        "agent_executor = build()\ndef run_agent(x):\n    return x\nfor run_agent in []:\n    pass"
    )

    assert defined_names(code) == {"agent_executor", "run_agent"}
    assert find_symbol_warnings(answer(code + "\nAgentExecutor()"), V1X, [v03]) == [
        SymbolWarning("AgentExecutor", ("langchain_v03",))
    ]

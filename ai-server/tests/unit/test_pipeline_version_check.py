"""답변 코드 버전 검사 — 금지 식별자 근거 대조 (R-12-7)."""

from src.domain.retrieval import RetrievedChunk
from src.pipeline.version_check import check_answer, code_text, load_forbidden

RULES = {"langchain_v1x": ("initialize_agent", "LLMChain"), "langchain_v03": ("create_agent",)}


def ctx(content: str) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id="c",
        content=content,
        permalink="",
        source_key="",
        file_path="",
        heading_path="",
        token_count=1,
        site_url="",
        similarity=0.9,
    )


ANSWER = """LangChain v1.x 기준

```python
from langchain.agents import initialize_agent
agent = initialize_agent(tools, llm)
```
"""


def test_forbidden_identifier_without_context_is_flagged() -> None:
    result = check_answer(ANSWER, [ctx("create_agent(model, tools)")], "langchain_v1x", RULES)

    assert result.forbidden == ("initialize_agent",)
    assert result.flagged


def test_forbidden_identifier_in_context_is_not_flagged() -> None:
    migration = ctx("Replace initialize_agent with create_agent")

    assert check_answer(ANSWER, [migration], "langchain_v1x", RULES).forbidden == ()


def test_prose_is_ignored_and_inline_code_is_checked() -> None:
    prose = "LLMChain은 더 이상 쓰지 않습니다. 대신 `create_agent`를 쓰세요."

    assert code_text(prose) == "create_agent"
    assert check_answer(prose, [], "langchain_v1x", RULES).forbidden == ()
    assert check_answer(prose, [], "langchain_v03", RULES).forbidden == ("create_agent",)


def test_ungrounded_identifiers_are_reported() -> None:
    result = check_answer(ANSWER, [ctx("initialize_agent tools llm")], "langchain_v1x", RULES)

    assert "initialize_agent" not in result.ungrounded
    assert result.ungrounded == ()


def test_repository_rules_cover_both_versions() -> None:
    rules = load_forbidden()

    assert "initialize_agent" in rules["langchain_v1x"]
    assert "create_agent" in rules["langchain_v03"]

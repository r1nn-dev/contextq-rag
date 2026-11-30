"""질문 일반화 측정 — 검증 질문셋 로더와 지표 집계 (eval/generalization/decision_rules.md)."""

from src.domain.retrieval import RetrievedChunk
from src.eval.generalization import GenQuestion, load_gen_questions, measure
from src.eval.questions import GoldSection, QuestionSets


def chunk(file_path: str, heading_path: str, similarity: float) -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id="c",
        content="",
        permalink="",
        source_key="",
        file_path=file_path,
        heading_path=heading_path,
        token_count=1,
        site_url="",
        similarity=similarity,
    )


class FakeRetriever:
    """질의 → 고정 결과. 같은 질의는 버전과 무관하게 같은 청크를 돌려준다."""

    def __init__(self, results: dict[str, list[RetrievedChunk]]) -> None:
        self.results = results

    def retrieve(self, query: str, source_key: str, top_k: int = 5) -> list[RetrievedChunk]:
        return self.results.get(query, [])[:top_k]


def test_committed_question_set_shape() -> None:
    questions = load_gen_questions()

    assert len(questions) == 30
    in_scope = [q for q in questions if q.target_version]
    assert {v: sum(q.target_version == v for q in in_scope) for v in ("v0.3", "v1.x")} == {
        "v0.3": 12,
        "v1.x": 12,
    }
    assert all(q.golds for q in in_scope)
    assert all(not q.golds for q in questions if not q.target_version)


def test_measure_counts_hits_blocks_and_subsets() -> None:
    gold = GoldSection(file_path="a.md", heading_path="A")
    gen = [
        GenQuestion("GEN-001", "v0.3", "낮은 적중", (gold,)),
        GenQuestion("GEN-002", "v0.3", "높은 오답", (gold,)),
        GenQuestion("GEN-003", "v1.x", "Tool 쓰기", (gold,)),  # 영문 식별자 포함
        GenQuestion("GEN-004", None, "범위 밖", ()),
    ]
    retriever = FakeRetriever(
        {
            "낮은 적중": [chunk("a.md", "A > Sub", 0.20)],  # 하위 섹션 적중, τ 미만
            "높은 오답": [chunk("b.md", "B", 0.60)],
            "Tool 쓰기": [chunk("a.md", "A", 0.50)],
            "범위 밖": [chunk("z.md", "Z", 0.31)],  # v0.3 τ 0.29 통과, v1.x τ 0.35 차단
        }
    )
    taus = {"langchain_v03": 0.29, "langchain_v1x": 0.35}

    rows, summary = measure(retriever, gen, QuestionSets(), taus, k=8)

    assert summary["gen_hit5"] == "2/3"
    assert summary["gen_false_block"] == "1/3"
    assert summary["gen_oos_blocked"] == "1/2"
    assert summary["gen_hit5_by_version"] == {"langchain_v03": "1/2", "langchain_v1x": "1/1"}
    assert summary["gen_hit5_by_form"] == {"identifier": "1/1", "korean_only": "1/2"}
    assert len(rows) == 5  # 범위 안 3 + 범위 밖 1 × 2버전

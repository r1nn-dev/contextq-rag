"""E4 지표 계산 (protocol.md 실험 E4, evaluation.md §2.3a)."""

from typing import Any

from src.eval.e4 import evaluate, rates
from src.pipeline.symbols import SymbolWarning
from src.retrieval.pointers import ActiveIndex


def test_rates_counts_the_confusion_matrix() -> None:
    rows = [
        {"label_version_error": 1, "flag": True},
        {"label_version_error": 1, "flag": False},
        {"label_version_error": 0, "flag": True},
        {"label_version_error": 0, "flag": False},
        {"label_version_error": 0, "flag": False},
    ]

    assert rates(rows, "flag") == {
        "tp": 1,
        "fp": 1,
        "fn": 1,
        "tn": 2,
        "recall": 0.5,
        "false_alarm": 0.3333,
        "precision": 0.5,
    }


def test_rates_reports_none_for_empty_denominators() -> None:
    result = rates([{"label_version_error": 0, "flag": False}], "flag")

    assert (result["recall"], result["precision"], result["false_alarm"]) == (None, None, 0.0)


class FlagWhenMentioned:
    """`AgentExecutor`가 있으면 경고하는 검사기 대역."""

    def check(self, answer: str, index: ActiveIndex) -> list[SymbolWarning] | None:
        return (
            [SymbolWarning("AgentExecutor", ("langchain_v03",))]
            if "AgentExecutor" in answer
            else []
        )


INDEXES = {
    key: ActiveIndex(key, label, run, None, None, None, None)
    for key, label, run in [("langchain_v03", "v0.3", 6), ("langchain_v1x", "v1.x", 10)]
}


def answer(condition: str, question: str, run: int, text: str) -> dict[str, Any]:
    return {
        "condition": condition,
        "question_id": question,
        "version": "v1.x",
        "run": run,
        "answer": text,
    }


def test_evaluate_scores_run1_against_labels_and_counts_run2() -> None:
    code = "```python\nfrom langchain.agents import AgentExecutor, initialize_agent\n```"
    answers = [
        answer("L0", "SHR-001", 1, code),  # 오류, 둘 다 잡음
        answer("L0", "SHR-002", 1, "```python\ncreate_agent()\n```"),  # 오류, 둘 다 놓침
        answer("R2", "SHR-001", 1, "근거 부족"),  # 오류 없음
        answer("L0", "SHR-001", 2, code),
    ]
    labels = {
        ("L0", "SHR-001", "v1.x"): 1,
        ("L0", "SHR-002", "v1.x"): 1,
        ("R2", "SHR-001", "v1.x"): 0,
    }

    rows, summary = evaluate(answers, labels, FlagWhenMentioned(), INDEXES)

    assert len(rows) == 3 and rows[0]["symbol_warnings"] == [
        {"symbol": "AgentExecutor", "foundIn": ["langchain_v03"]}
    ]
    # version_guard.yaml v1.x 금지 목록에 둘 다 있다
    assert rows[0]["baseline_forbidden"] == ["initialize_agent", "AgentExecutor"]
    assert summary["by_condition"]["L0"]["checker"]["recall"] == 0.5
    assert summary["by_condition"]["R2"]["checker"]["false_alarm"] == 0.0
    assert summary["run1_vs_run2"]["L0"] == {
        "run1_flag": 1,
        "run2_flag": 1,
        "run1_baseline_flag": 1,
        "run2_baseline_flag": 1,
    }
    assert summary["verdict"] == {
        "h1_recall_above_baseline": False,
        "h2_false_alarm_le_10pct": True,
    }

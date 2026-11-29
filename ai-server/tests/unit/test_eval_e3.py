"""E3 생성 조건·블라인드 입력 (docs/experiments/protocol.md > 실험 E3)."""

from src.eval.e3 import blind_inputs, cache_path, question_text


def test_l1_states_the_version_and_others_keep_the_question() -> None:
    assert question_text("L1", "에이전트 만드는 법?", "v1.x") == (
        "LangChain v1.x 기준으로, 에이전트 만드는 법?"
    )
    assert question_text("L0", "에이전트 만드는 법?", "v1.x") == "에이전트 만드는 법?"
    assert question_text("R2", "에이전트 만드는 법?", "v0.3") == "에이전트 만드는 법?"


def test_cache_key_changes_with_model_and_prompt_version() -> None:
    base = cache_path("R2", "SHR-001", "v0.3", 1, "gpt-4o-mini", "single_v3")

    assert cache_path("R2", "SHR-001", "v0.3", 1, "gpt-4o-mini", "single_v3") == base
    assert cache_path("R2", "SHR-001", "v0.3", 1, "gpt-4o", "single_v3") != base
    assert cache_path("R2", "SHR-001", "v0.3", 2, "gpt-4o-mini", "single_v3") != base


def test_blind_inputs_hide_conditions_and_are_reproducible() -> None:
    rows = [
        {
            "condition": c,
            "question_id": "SHR-001",
            "version": "v0.3",
            "run": run,
            "answer": f"{c}-{run}",
            "status": "COMPLETED",
            "evidence": [],
        }
        for c in ("L0", "L1", "R1", "R2")
        for run in (1, 2)
    ]

    items, key = blind_inputs(rows)
    again, _ = blind_inputs(rows)

    assert len(items) == 4  # 1회차만
    assert all("condition" not in item for item in items)
    assert {v["condition"] for v in key.values()} == {"L0", "L1", "R1", "R2"}
    assert [i["answer"] for i in items] == [i["answer"] for i in again]

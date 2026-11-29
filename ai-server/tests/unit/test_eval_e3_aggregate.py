"""E3 집계 — Cohen's κ (docs/experiments/evaluation.md §2.3)."""


def test_cohen_kappa_matches_hand_calculation() -> None:
    from src.eval.e3_aggregate import cohen_kappa

    # 관찰 일치 0.8, 기대 일치 0.5 → κ 0.6
    a = [1, 1, 1, 1, 1, 0, 0, 0, 0, 0]
    b = [1, 1, 1, 1, 0, 0, 0, 0, 0, 1]

    assert cohen_kappa(a, b) == 0.6
    assert cohen_kappa([0, 0], [0, 0]) is None  # 한 값만 쓰면 정의되지 않는다

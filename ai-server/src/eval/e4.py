"""E4 — 답변 심볼 검증 효과 측정 (protocol.md 실험 E4, evaluation.md §2.3a).

    uv run python -m src.eval.e4

- 입력: E3 결과(`eval/results/E3/` answers.jsonl · judge_input.jsonl · judge_labels.jsonl ·
  blind_key.json). 새 답변을 만들지 않는다(LLM 호출 없음).
- 정답: E3 Claude 채점 `version_error`. 1회차 160답변이 대상이다.
- 검증기: 서비스의 `SymbolChecker`를 E3가 검색한 run(v0.3 = 6, v1.x = 10)의 사전으로 쓴다.
  답변마다 질문이 고른 버전이 선택 소스다. 경고 = `symbolWarnings` 1개 이상.
- 기준선: 금지 목록 검사(`version_check.forbidden`, 근거 대조 없음 — E3 분석 §3과 같은 방식).
- 2회차는 정답이 없으므로 조건별 경고 수만 센다(비결정성).
- 출력: `eval/results/E4/` e4_results.jsonl · e4_summary.json.
"""

import json
from collections.abc import Iterable, Mapping
from pathlib import Path
from typing import Any

from src.config.settings import Settings
from src.eval.e3 import CONDITIONS, ROOT
from src.eval.e3 import OUT_DIR as E3_DIR
from src.eval.questions import VERSION_SOURCE_KEYS
from src.ingest.store import ChromaVectorStore
from src.pipeline.symbols import AnswerSymbolCheck, SymbolChecker, SymbolDictionaries
from src.pipeline.version_check import check_answer
from src.retrieval.pointers import ActiveIndex, StaticPointers

OUT_DIR = ROOT / "eval" / "results" / "E4"
# E3가 검색한 ACTIVE run (protocol.md 실험 E4 측정 방법 1)
E3_RUNS: dict[str, int] = {"langchain_v03": 6, "langchain_v1x": 10}


def _jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line]


def e3_labels(e3_dir: Path = E3_DIR) -> dict[tuple[str, str, str], int]:
    """(조건, 질문 ID, 버전) → Claude 채점 `version_error` (1회차)."""
    key: dict[str, dict[str, str]] = json.loads((e3_dir / "blind_key.json").read_text("utf-8"))
    items = {i["blind_id"]: i for i in _jsonl(e3_dir / "judge_input.jsonl")}
    labels: dict[tuple[str, str, str], int] = {}
    for row in _jsonl(e3_dir / "judge_labels.jsonl"):
        blind = key[row["blind_id"]]
        version = items[row["blind_id"]]["version"]
        labels[(blind["condition"], blind["question_id"], version)] = int(row["version_error"])
    return labels


def rates(rows: Iterable[Mapping[str, Any]], flag_key: str) -> dict[str, Any]:
    """evaluation.md §2.3a — 재현율·오경보율·정밀도. 분모가 0이면 None."""
    tp = fp = fn = tn = 0
    for row in rows:
        flagged = bool(row[flag_key])
        if row["label_version_error"] == 1:
            tp, fn = (tp + 1, fn) if flagged else (tp, fn + 1)
        else:
            fp, tn = (fp + 1, tn) if flagged else (fp, tn + 1)

    def ratio(a: int, b: int) -> float | None:
        return round(a / b, 4) if b else None

    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "tn": tn,
        "recall": ratio(tp, tp + fn),
        "false_alarm": ratio(fp, fp + tn),
        "precision": ratio(tp, tp + fp),
    }


def check_row(
    answer: Mapping[str, Any], checker: AnswerSymbolCheck, index: ActiveIndex
) -> dict[str, Any]:
    text = answer["answer"] or ""
    warnings = checker.check(text, index) or []
    forbidden = list(check_answer(text, [], index.source_key).forbidden)
    return {
        "experiment_id": "e4",
        "condition": answer["condition"],
        "question_id": answer["question_id"],
        "version": answer["version"],
        "run": answer["run"],
        "flag": bool(warnings),
        "symbol_warnings": [w.to_dict() for w in warnings],
        "baseline_flag": bool(forbidden),
        "baseline_forbidden": forbidden,
    }


def evaluate(
    answers: Iterable[Mapping[str, Any]],
    labels: Mapping[tuple[str, str, str], int],
    checker: AnswerSymbolCheck,
    indexes: Mapping[str, ActiveIndex],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """답변별 결과와 집계. 1회차는 정답과 맞춰 지표를, 2회차는 경고 수만 낸다."""
    rows: list[dict[str, Any]] = []
    second: dict[str, dict[str, int]] = {c: {"flag": 0, "baseline_flag": 0} for c in CONDITIONS}
    for answer in answers:
        index = indexes[VERSION_SOURCE_KEYS[answer["version"]]]
        row = check_row(answer, checker, index)
        if answer["run"] == 1:
            row["label_version_error"] = labels[
                (row["condition"], row["question_id"], row["version"])
            ]
            rows.append(row)
        else:
            second[row["condition"]]["flag"] += int(row["flag"])
            second[row["condition"]]["baseline_flag"] += int(row["baseline_flag"])

    summary: dict[str, Any] = {
        "n": len(rows),
        "overall": {"checker": rates(rows, "flag"), "baseline": rates(rows, "baseline_flag")},
        "by_condition": {},
        "run1_vs_run2": {},
    }
    for condition in CONDITIONS:
        subset = [r for r in rows if r["condition"] == condition]
        summary["by_condition"][condition] = {
            "n": len(subset),
            "version_error": sum(r["label_version_error"] for r in subset),
            "checker": rates(subset, "flag"),
            "baseline": rates(subset, "baseline_flag"),
        }
        summary["run1_vs_run2"][condition] = {
            "run1_flag": sum(int(r["flag"]) for r in subset),
            "run2_flag": second[condition]["flag"],
            "run1_baseline_flag": sum(int(r["baseline_flag"]) for r in subset),
            "run2_baseline_flag": second[condition]["baseline_flag"],
        }
    checker_all = summary["overall"]["checker"]
    baseline_all = summary["overall"]["baseline"]
    summary["verdict"] = {
        "h1_recall_above_baseline": (checker_all["recall"] or 0) > (baseline_all["recall"] or 0),
        "h2_false_alarm_le_10pct": checker_all["false_alarm"] is not None
        and checker_all["false_alarm"] <= 0.10,
    }
    return rows, summary


def e3_indexes() -> dict[str, ActiveIndex]:
    return {
        key: ActiveIndex(key, label, E3_RUNS[key], None, None, None, None)
        for label, key in VERSION_SOURCE_KEYS.items()
    }


def main(settings: Settings | None = None, out_dir: Path = OUT_DIR) -> dict[str, Any]:
    settings = settings or Settings()
    indexes = e3_indexes()
    checker = SymbolChecker(
        SymbolDictionaries(ChromaVectorStore(settings.chroma_data_dir), StaticPointers(indexes)),
        lambda: list(indexes),
    )
    rows, summary = evaluate(_jsonl(E3_DIR / "answers.jsonl"), e3_labels(), checker, indexes)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "e4_results.jsonl").write_text(
        "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8"
    )
    (out_dir / "e4_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return summary


if __name__ == "__main__":
    main()

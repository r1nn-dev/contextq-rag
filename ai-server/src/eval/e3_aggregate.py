"""E3 집계 — 조건별 버전 오류율·근거·유용성, 사람 표본 채점지와 Cohen's κ (protocol.md 실험 E3).

    uv run python -m src.eval.e3_aggregate

- 입력: `eval/results/E3/` answers.jsonl · judge_labels.jsonl(Claude) · blind_key.json ·
  human_sample.csv(사람이 채운 표본, 있으면).
- 사람 표본 채점지가 없으면 조건별 5건씩 20건을 시드 20261130으로 뽑아 빈 채점지를 만든다.
  채점지에는 Claude 결과를 넣지 않는다.
- κ: `version_error`(주), `usefulness`(참고, 가중 없음). 사람 라벨이 다 채워졌을 때만 계산한다.
- 1·2회차 비결정성: 자동 버전 검사(금지 식별자, 근거 대조 없음)의 조건별 검출 수를 비교한다.
- 출력: `e3_summary.json` · `e3_summary.md`.
"""

import csv
import json
import random
import sys
from collections import Counter
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from src.eval.e3 import CONDITIONS, OUT_DIR, SEED
from src.eval.questions import VERSION_SOURCE_KEYS
from src.pipeline.version_check import check_answer

PER_CONDITION_SAMPLE = 5
SHEET_FIELDS = ["blind_id", "version", "question", "answer", "evidence",
                "version_error", "evidence_quality", "usefulness", "note"]  # fmt: skip


def _jsonl(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line]


def cohen_kappa(a: Sequence[Any], b: Sequence[Any]) -> float | None:
    """가중 없는 Cohen's κ. 두 평가가 한 값만 쓰면(기대 일치 1) None."""
    n = len(a)
    if n == 0 or n != len(b):
        return None
    observed = sum(1 for x, y in zip(a, b, strict=True) if x == y) / n
    ca, cb = Counter(a), Counter(b)
    expected = sum(ca[k] * cb[k] for k in set(ca) | set(cb)) / (n * n)
    if expected == 1:
        return None
    return round((observed - expected) / (1 - expected), 4)


def sample_ids(key: dict[str, dict[str, str]]) -> list[str]:
    rng = random.Random(SEED)
    picked: list[str] = []
    for condition in CONDITIONS:
        ids = sorted(b for b, v in key.items() if v["condition"] == condition)
        picked += rng.sample(ids, PER_CONDITION_SAMPLE)
    return sorted(picked)


def write_sheet(path: Path, items: dict[str, dict[str, Any]], ids: Sequence[str]) -> None:
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=SHEET_FIELDS)
        writer.writeheader()
        for blind_id in ids:
            item = items[blind_id]
            writer.writerow({
                "blind_id": blind_id,
                "version": item["version"],
                "question": item["question"],
                "answer": item["answer"] or "(NO_CONTEXT 안내)",
                "evidence": " | ".join(e["heading_path"] or "" for e in item["evidence"]),
                "version_error": "", "evidence_quality": "", "usefulness": "", "note": "",
            })  # fmt: skip


def read_sheet(path: Path) -> dict[str, dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as f:
        return {row["blind_id"]: row for row in csv.DictReader(f)}


def summarize(out_dir: Path = OUT_DIR) -> dict[str, Any]:
    answers = _jsonl(out_dir / "answers.jsonl")
    items = {i["blind_id"]: i for i in _jsonl(out_dir / "judge_input.jsonl")}
    key: dict[str, dict[str, str]] = json.loads((out_dir / "blind_key.json").read_text("utf-8"))
    labels = {r["blind_id"]: r for r in _jsonl(out_dir / "judge_labels.jsonl")}

    by_condition: dict[str, Any] = {}
    for condition in CONDITIONS:
        rows = [labels[b] for b, v in key.items() if v["condition"] == condition and b in labels]
        evidence = [r["evidence_quality"] for r in rows if r["evidence_quality"] is not None]
        by_condition[condition] = {
            "n": len(rows),
            "version_error": sum(r["version_error"] for r in rows),
            "ver": round(sum(r["version_error"] for r in rows) / len(rows), 4) if rows else None,
            "evidence_ge1": f"{sum(1 for e in evidence if e >= 1)}/{len(evidence)}",
            "usefulness_ge1": f"{sum(1 for r in rows if r['usefulness'] >= 1)}/{len(rows)}",
            "usefulness_2": f"{sum(1 for r in rows if r['usefulness'] == 2)}/{len(rows)}",
        }

    auto: dict[str, dict[str, int]] = {}
    by_version: dict[str, dict[str, str]] = {}  # R-13-4 — 조건 × 버전 × 회차 검출
    identifiers: Counter[str] = Counter()  # 1회차 범용 LLM이 쓴 금지 식별자
    for condition in CONDITIONS:
        auto[condition] = {}
        by_version[condition] = {}
        for run in (1, 2):
            rows = [a for a in answers if a["condition"] == condition and a["run"] == run]
            flagged = [
                (a, check_answer(a["answer"] or "", [], VERSION_SOURCE_KEYS[a["version"]]))
                for a in rows
            ]
            auto[condition][f"run{run}"] = sum(1 for _, r in flagged if r.flagged)
            for version in VERSION_SOURCE_KEYS:
                of_version = [r for a, r in flagged if a["version"] == version]
                by_version[condition][f"{version} run{run}"] = (
                    f"{sum(1 for r in of_version if r.flagged)}/{len(of_version)}"
                )
            if run == 1 and condition in ("L0", "L1"):
                identifiers.update(f for _, r in flagged for f in r.forbidden)

    sheet = out_dir / "human_sample.csv"
    if not sheet.exists():
        write_sheet(sheet, items, sample_ids(key))
    human = read_sheet(sheet)
    filled = [b for b, r in human.items() if r["version_error"].strip() != ""]
    kappa: dict[str, Any] = {"sample": len(human), "filled": len(filled)}
    if filled and len(filled) == len(human):
        kappa["version_error"] = cohen_kappa(
            [labels[b]["version_error"] for b in filled],
            [int(human[b]["version_error"]) for b in filled],
        )
        kappa["usefulness"] = cohen_kappa(
            [labels[b]["usefulness"] for b in filled], [int(human[b]["usefulness"]) for b in filled]
        )
        kappa["disagreements"] = [
            b for b in filled if labels[b]["version_error"] != int(human[b]["version_error"])
        ]
    return {
        "by_condition": by_condition,
        "auto_version_check": auto,
        "auto_by_version": by_version,
        "general_llm_identifiers": dict(identifiers.most_common()),
        "kappa": kappa,
    }


def markdown(summary: dict[str, Any]) -> str:
    header = (
        "| 조건 | n | 버전 오류 | VER | 근거 ≥1 | 유용성 ≥1 | 유용성 2 | 자동 검출 1회차 / 2회차 |"
    )
    lines = ["# E3 집계", "", header, "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    for c, row in summary["by_condition"].items():
        auto = summary["auto_version_check"][c]
        lines.append(
            f"| {c} | {row['n']} | {row['version_error']} | {row['ver']} | {row['evidence_ge1']} | "
            f"{row['usefulness_ge1']} | {row['usefulness_2']} | {auto['run1']} / {auto['run2']} |"
        )
    k = summary["kappa"]
    lines += ["", f"- 사람 표본: {k['filled']}/{k['sample']}건 채점"]
    if "version_error" in k:
        lines.append(f"- κ version_error {k['version_error']}, usefulness {k['usefulness']}")
        lines.append(f"- 불일치(version_error): {', '.join(k['disagreements']) or '없음'}")
    else:
        lines.append("- κ: 사람 표본 채점 전 (`human_sample.csv`를 채운 뒤 다시 실행)")
    return "\n".join(lines) + "\n"


def main() -> int:
    summary = summarize()
    (OUT_DIR / "e3_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    text = markdown(summary)
    (OUT_DIR / "e3_summary.md").write_text(text, encoding="utf-8")
    reconfigure = getattr(sys.stdout, "reconfigure", None)
    if reconfigure is not None:
        reconfigure(encoding="utf-8")
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

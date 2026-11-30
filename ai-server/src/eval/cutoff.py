"""상대 컷오프 δ 측정 — R-12-6 (eval/generalization/decision_rules.md §5.2).

    uv run python -m src.eval.cutoff --set v1                 # δ 후보를 eval-v1로 비교
    uv run python -m src.eval.cutoff --set gen --delta 0.10   # 고른 δ로 Q-gen 한 번

- 서비스 검색기로 Top-K(운영 K)를 받고, 서비스와 같은 `select_context`로 근거를 고른다.
- gold 유지: τ를 통과한 질문 중, 컷오프 없이 근거 Top-5에 있던 gold가 컷오프 뒤에도 남는가.
- 평균 출처 수: τ를 통과한 질문의 근거 청크 수 평균.
- 규칙 §5.2: gold 유지가 컷오프 없음과 같고 평균 출처 수가 가장 적은 δ를 eval-v1로 고른다.
"""

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from src.config.rag_config import load_rag_config
from src.config.settings import Settings
from src.domain.retrieval import RetrievedChunk, Retriever
from src.eval.generalization import RESULTS_DIR, load_gen_questions, service_retriever
from src.eval.metrics import gold_flags
from src.eval.questions import VERSION_SOURCE_KEYS, GoldSection, load_question_sets
from src.retrieval.context import select_context

CANDIDATES = (None, 0.05, 0.08, 0.10, 0.12, 0.15, 0.20)


def _items(which: str) -> list[tuple[str, str, str, tuple[GoldSection, ...]]]:
    if which == "v1":
        return [
            (q.question_id, q.query, q.source_key, tuple(q.gold.sections))
            for q in load_question_sets().ret
        ]
    return [
        (q.question_id, q.query, VERSION_SOURCE_KEYS[q.target_version], q.golds)  # type: ignore[index]
        for q in load_gen_questions()
        if q.target_version
    ]


def evaluate(
    results: dict[str, tuple[list[RetrievedChunk], tuple[GoldSection, ...], float]],
    deltas: Sequence[float | None],
    budget: int,
) -> list[dict[str, Any]]:
    rows = []
    for delta in deltas:
        kept, sources, passed = 0, [], 0
        for chunks, golds, tau in results.values():
            if not chunks or chunks[0]["similarity"] < tau:
                continue  # NO_CONTEXT — 근거가 없다
            passed += 1
            base = select_context(chunks, tau, budget).chunks[:5]
            cut = select_context(chunks, tau, budget, delta).chunks
            sources.append(len(cut))
            if any(gold_flags(base, golds)) and any(gold_flags(cut[:5], golds)):
                kept += 1
        rows.append(
            {
                "delta": delta,
                "passed": passed,
                "gold_kept": kept,
                "avg_sources": round(sum(sources) / len(sources), 2) if sources else None,
            }
        )
    return rows


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m src.eval.cutoff")
    parser.add_argument("--set", choices=["v1", "gen"], required=True)
    parser.add_argument("--delta", type=float, help="--set gen에서 잴 δ (eval-v1로 고른 값)")
    parser.add_argument("--out-dir", type=Path, default=RESULTS_DIR / "cutoff")
    args = parser.parse_args(argv)
    if args.set == "gen" and args.delta is None:
        parser.error("--set gen에는 --delta가 필요합니다 (eval-v1로 고른 값만 잰다)")

    settings = Settings()
    config = load_rag_config()
    retriever: Retriever
    retriever, _runs = service_retriever(settings)
    taus = settings.tau_overrides()
    results = {
        qid: (
            retriever.retrieve(query, key, config.retrieval.top_k),
            golds,
            config.retrieval.tau(key, taus),
        )
        for qid, query, key, golds in _items(args.set)
    }
    deltas = CANDIDATES if args.set == "v1" else (None, args.delta)
    rows = evaluate(results, deltas, config.retrieval.context_budget_tokens)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    out = args.out_dir / f"{args.set}.json"
    out.write_text(json.dumps(rows, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for row in rows:
        print(row)
    print(f"-> {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""질문 일반화 측정 — 검증 질문셋(Q-gen)과 eval-v1을 같은 검색기로 함께 잰다.

    uv run python -m src.eval.generalization --label baseline [--tau langchain_v1x=0.34] [--expand]

- 규칙: `eval/generalization/decision_rules.md`. Q-gen은 판정, eval-v1은 회귀 확인에 쓴다.
- 검색기는 서비스와 같은 `ChromaRetriever`(ACTIVE run, 질문 대상 버전 컬렉션만, 운영 K).
  R-12 개선 항목은 `measure()`에 자기 검색기를 넘겨 같은 지표로 Before/After를 잰다.
- NO_CONTEXT 판정은 서비스와 같다: 최대 유사도 < τ (경계값은 통과).
- `--expand`: 검색용 영어 질의 병행(R-12-4, `pipeline/expansion.py`)으로 감싼 검색기로 잰다.
- `tau_rule`: 같은 결과의 eval-v1 점수로 `eval/decision_rules.md` §3 τ를 다시 계산한 값(참고).
  검색 방식이 바뀌면 유사도 분포가 바뀌므로 τ를 이 값으로 다시 정한다(정책서 §5.2).
- 출력: `eval/results/R12/{label}/results.jsonl`(질문 × 소스 한 행) · `summary.json` · `summary.md`.
- DB(ACTIVE 포인터)·Chroma 인덱스·OpenAI 키(질의 임베딩)가 필요하다. 생성 LLM은 부르지 않는다.
"""

import argparse
import json
import re
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from src.config.ingest_config import load_embedding_config
from src.config.rag_config import load_query_expansion_model_config, load_rag_config
from src.config.settings import Settings
from src.domain.retrieval import RetrievedChunk, Retriever
from src.eval.metrics import gold_flags, hit_at_k
from src.eval.questions import (
    VERSION_SOURCE_KEYS,
    GoldSection,
    QuestionSets,
    load_question_sets,
    tau_calibration_oos,
)
from src.eval.run import active_indexes
from src.eval.tau import decide_tau
from src.ingest.store import ChromaVectorStore
from src.pipeline.expansion import ExpandingSearcher, FileCachedExpander, OpenAIQueryExpander
from src.retrieval.embedding import OpenAIQueryEmbedder
from src.retrieval.pointers import StaticPointers
from src.retrieval.search import ChromaRetriever

ROOT = Path(__file__).resolve().parents[3]
GEN_DIR = ROOT / "eval" / "generalization" / "questions"
RESULTS_DIR = ROOT / "eval" / "results" / "R12"
HIT_K = 5  # 주 지표 (decision_rules §2)
_LATIN = re.compile(r"[A-Za-z]")


@dataclass(frozen=True)
class GenQuestion:
    question_id: str
    target_version: str | None  # None = 범위 밖
    query: str
    golds: tuple[GoldSection, ...]

    @property
    def has_identifier(self) -> bool:
        """범위 축소 부분 집합 — 영문 식별자가 있는 질문 (decision_rules §6)."""
        return bool(_LATIN.search(self.query))


def load_gen_questions(root: Path = GEN_DIR) -> list[GenQuestion]:
    questions = []
    for path in sorted(root.glob("GEN-*.yaml")):
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        golds = tuple(GoldSection(**s) for s in (data.get("gold") or {}).get("sections", []))
        if data["target_version"] is not None and not golds:
            raise ValueError(f"{path.name}: 범위 안 질문에 gold가 없습니다")
        questions.append(
            GenQuestion(data["question_id"], data["target_version"], data["query"], golds)
        )
    return questions


def _probe(
    retriever: Retriever,
    query: str,
    source_key: str,
    k: int,
    golds: Sequence[GoldSection],
    tau: float,
) -> dict[str, Any]:
    chunks: list[RetrievedChunk] = retriever.retrieve(query, source_key, top_k=k)
    flags = gold_flags(chunks, golds) if golds else [False] * len(chunks)
    top1 = chunks[0]["similarity"] if chunks else None
    return {
        "source_key": source_key,
        "max_score": top1,
        "blocked": top1 is None or top1 < tau,
        "hit5": hit_at_k(flags, HIT_K) if golds else None,
        f"hit{k}": hit_at_k(flags, k) if golds else None,
        "top": [
            {
                "file_path": c["file_path"],
                "heading_path": c["heading_path"],
                "similarity": round(c["similarity"], 4),
                "is_gold": f,
            }
            for c, f in zip(chunks[:HIT_K], flags[:HIT_K], strict=False)
        ],
    }


def measure(
    retriever: Retriever,
    gen: Sequence[GenQuestion],
    sets: QuestionSets,
    taus: Mapping[str, float],
    k: int,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Q-gen 범위 안·범위 밖과 eval-v1 Q-ret·Q-oos τ 표본을 잰다."""
    rows: list[dict[str, Any]] = []
    for q in gen:
        keys = (
            [VERSION_SOURCE_KEYS[q.target_version]]  # type: ignore[index]
            if q.target_version
            else list(VERSION_SOURCE_KEYS.values())
        )
        for key in keys:
            row = _probe(retriever, q.query, key, k, q.golds, taus[key])
            rows.append(
                {
                    "set": "Q-gen",
                    "question_id": q.question_id,
                    "in_scope": q.target_version is not None,
                    "has_identifier": q.has_identifier,
                    **row,
                }
            )
    for r in sets.ret:
        row = _probe(retriever, r.query, r.source_key, k, r.gold.sections, taus[r.source_key])
        rows.append({"set": "Q-ret", "question_id": r.question_id, "in_scope": True, **row})
    for o in tau_calibration_oos(sets):
        for key in VERSION_SOURCE_KEYS.values():
            row = _probe(retriever, o.query, key, k, [], taus[key])
            rows.append({"set": "Q-oos", "question_id": o.question_id, "in_scope": False, **row})
    return rows, summarize(rows, taus, k)


def _count(rows: Sequence[Mapping[str, Any]], field: str) -> str:
    return f"{sum(1 for r in rows if r[field])}/{len(rows)}"


def summarize(
    rows: Sequence[Mapping[str, Any]], taus: Mapping[str, float], k: int
) -> dict[str, Any]:
    gen_in = [r for r in rows if r["set"] == "Q-gen" and r["in_scope"]]
    gen_out = [r for r in rows if r["set"] == "Q-gen" and not r["in_scope"]]
    ret = [r for r in rows if r["set"] == "Q-ret"]
    oos = [r for r in rows if r["set"] == "Q-oos"]
    by_source = sorted(taus)
    rule = {}
    for s in by_source:
        ret_scores = [r["max_score"] or 0.0 for r in ret if r["source_key"] == s]
        oos_scores = [r["max_score"] or 0.0 for r in oos if r["source_key"] == s]
        if not ret_scores or not oos_scores:  # eval-v1 없이 잰 경우(테스트)
            rule[s] = "-"
            continue
        decision = decide_tau(ret_scores, oos_scores)
        rule[s] = (
            f"{decision.tau} (FPR {decision.blocked_ret}/{decision.n_ret}, "
            f"Recall {decision.blocked_oos}/{decision.n_oos})"
        )
    return {
        "tau": dict(taus),
        "top_k": k,
        "gen_hit5": _count(gen_in, "hit5"),
        f"gen_hit{k}": _count(gen_in, f"hit{k}"),
        "gen_false_block": _count(gen_in, "blocked"),
        "gen_oos_blocked": _count(gen_out, "blocked"),
        "gen_hit5_by_version": {
            s: _count([r for r in gen_in if r["source_key"] == s], "hit5") for s in by_source
        },
        "gen_hit5_by_form": {
            "identifier": _count([r for r in gen_in if r["has_identifier"]], "hit5"),
            "korean_only": _count([r for r in gen_in if not r["has_identifier"]], "hit5"),
        },
        "v1_hit5": _count(ret, "hit5"),
        "v1_fpr_nc": {
            s: _count([r for r in ret if r["source_key"] == s], "blocked") for s in by_source
        },
        "v1_recall_nc": {
            s: _count([r for r in oos if r["source_key"] == s], "blocked") for s in by_source
        },
        "tau_rule": rule,
    }


def summary_markdown(label: str, summary: Mapping[str, Any]) -> str:
    lines = [f"# 질문 일반화 측정 — {label}", "", "| 지표 | 값 |", "| --- | --- |"]
    for key, value in summary.items():
        shown = (
            ", ".join(f"{a} {b}" for a, b in value.items()) if isinstance(value, dict) else value
        )
        lines.append(f"| `{key}` | {shown} |")
    return "\n".join(lines) + "\n"


def service_retriever(settings: Settings) -> tuple[ChromaRetriever, dict[str, Any]]:
    engine = create_engine(settings.database_url)
    try:
        with Session(engine) as session:
            indexes = active_indexes(session)
    finally:
        engine.dispose()
    retriever = ChromaRetriever(
        ChromaVectorStore(settings.chroma_data_dir),
        StaticPointers(indexes),
        OpenAIQueryEmbedder(settings.openai_api_key, load_embedding_config()),
    )
    runs = {key: index.run_id for key, index in sorted(indexes.items())}
    return retriever, runs


def _parse_taus(values: Sequence[str]) -> dict[str, float]:
    parsed = {}
    for value in values:
        key, _, number = value.partition("=")
        parsed[key] = float(number)
    return parsed


def write(out_dir: Path, label: str, rows: list[dict[str, Any]], summary: dict[str, Any]) -> Path:
    target = out_dir / label
    target.mkdir(parents=True, exist_ok=True)
    with (target / "results.jsonl").open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    (target / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (target / "summary.md").write_text(summary_markdown(label, summary), encoding="utf-8")
    return target


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--label", required=True, help="결과 폴더 이름 (예: baseline)")
    parser.add_argument("--tau", nargs="*", default=[], help="source_key=값 (설정 덮어쓰기)")
    parser.add_argument("--out-dir", type=Path, default=RESULTS_DIR)
    parser.add_argument("--expand", action="store_true", help="검색용 영어 질의 병행으로 잰다")
    parser.add_argument("--merge", choices=["max", "en_only"], default="max")
    parser.add_argument(
        "--expansion-cache",
        type=Path,
        default=RESULTS_DIR / "expansion_cache.json",
        help="영어 질의 고정 파일 — 있으면 그대로 쓰고, 없는 질의만 새로 만든다",
    )
    args = parser.parse_args(argv)

    settings = Settings()
    config = load_rag_config()
    base, runs = service_retriever(settings)
    retriever: Retriever = base
    if args.expand:
        expander = OpenAIQueryExpander(
            settings.openai_api_key, load_query_expansion_model_config(), config.query_expansion
        )
        retriever = ExpandingSearcher(
            base, FileCachedExpander(expander, args.expansion_cache), mode=args.merge
        )
    overrides = {**settings.tau_overrides(), **_parse_taus(args.tau)}
    taus = {key: config.retrieval.tau(key, overrides) for key in runs}
    rows, summary = measure(
        retriever, load_gen_questions(), load_question_sets(), taus, config.retrieval.top_k
    )
    summary["active_runs"] = runs
    summary["query_expansion"] = (
        f"{args.merge} (cache {args.expansion_cache.name})" if args.expand else False
    )
    target = write(args.out_dir, args.label, rows, summary)
    print(summary_markdown(args.label, summary))
    print(f"-> {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

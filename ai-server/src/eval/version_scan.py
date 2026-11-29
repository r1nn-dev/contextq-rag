"""답변 버전 검사 집계 — 저장된 답변 JSONL에 `check_answer`를 적용한다 (R-12-7, R-13-4).

    uv run python -m src.eval.version_scan <answers.jsonl> [--out <결과.json>]

- 입력 행: `question_id`·`version`(v0.3 | v1.x)·`answer`, 선택 `context`(근거 본문 목록).
  근거가 없는 답변(범용 LLM 등)은 근거 대조 없이 금지 식별자만 센다.
- 출력: 검출 행 목록과 버전별 요약(답변 수 · 버전 오류 답변 수).
"""

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from src.domain.retrieval import RetrievedChunk
from src.eval.questions import VERSION_SOURCE_KEYS
from src.pipeline.citations import uncited_paragraphs
from src.pipeline.version_check import check_answer


def _chunks(texts: Sequence[str]) -> list[RetrievedChunk]:
    return [
        RetrievedChunk(
            chunk_id=str(i),
            content=t,
            permalink="",
            source_key="",
            file_path="",
            heading_path="",
            token_count=1,
            site_url="",
            similarity=1.0,
        )
        for i, t in enumerate(texts)
    ]


def attach_context(rows: list[dict[str, Any]]) -> None:
    """서비스와 같은 검색·컨텍스트 선택으로 근거 본문을 붙인다(질문 원문은 eval-v1에서 찾는다)."""
    from src.config.rag_config import load_rag_config
    from src.config.settings import Settings
    from src.eval.generalization import service_retriever
    from src.eval.questions import load_question_sets
    from src.retrieval.context import select_context

    settings = Settings()
    config = load_rag_config().retrieval
    retriever, _ = service_retriever(settings)
    queries = {q.question_id: q.query for q in load_question_sets().ret}
    for row in rows:
        query = queries.get(row.get("question_id") or "")
        version = row.get("version")
        if row.get("context") or not query or version not in VERSION_SOURCE_KEYS:
            continue
        key = VERSION_SOURCE_KEYS[version]
        chunks = retriever.retrieve(query, key, config.top_k)
        tau = config.tau(key, settings.tau_overrides())
        selected = select_context(chunks, tau, config.context_budget_tokens, config.relative_cutoff)
        row["context"] = [c["content"] for c in selected.chunks]


def scan(rows: Sequence[dict[str, Any]]) -> dict[str, Any]:
    flagged, totals = [], {v: [0, 0] for v in VERSION_SOURCE_KEYS}
    uncited = {v: [0, 0] for v in VERSION_SOURCE_KEYS}  # (인용 없는 단락이 있는 답변, 그 단락 수)
    for row in rows:
        answer = row.get("answer") or ""
        version = row.get("version")
        if not answer or version not in VERSION_SOURCE_KEYS:
            continue
        result = check_answer(
            answer, _chunks(row.get("context") or []), VERSION_SOURCE_KEYS[version]
        )
        totals[version][0] += 1
        paragraphs = uncited_paragraphs(answer)
        if paragraphs:
            uncited[version][0] += 1
            uncited[version][1] += len(paragraphs)
        if result.flagged:
            totals[version][1] += 1
            flagged.append(
                {
                    "question_id": row.get("question_id"),
                    "version": version,
                    "forbidden": list(result.forbidden),
                }
            )
    return {
        "summary": {
            v: {
                "answers": n,
                "flagged": f,
                "with_uncited": uncited[v][0],
                "uncited_paragraphs": uncited[v][1],
            }
            for v, (n, f) in totals.items()
        },
        "flagged": flagged,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m src.eval.version_scan")
    parser.add_argument("answers", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument(
        "--retrieve",
        action="store_true",
        help="근거가 없는 행은 서비스 검색기·컨텍스트 선택으로 근거를 다시 만든다 (eval-v1 질문)",
    )
    args = parser.parse_args(argv)
    rows = [
        json.loads(line) for line in args.answers.read_text(encoding="utf-8").splitlines() if line
    ]
    if args.retrieve:
        attach_context(rows)
    result = scan(rows)
    text = json.dumps(result, ensure_ascii=False, indent=1)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text + "\n", encoding="utf-8")
    reconfigure = getattr(sys.stdout, "reconfigure", None)
    if reconfigure is not None:
        reconfigure(encoding="utf-8")
    print(json.dumps(result["summary"], ensure_ascii=False))
    for f in result["flagged"]:
        print(f)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

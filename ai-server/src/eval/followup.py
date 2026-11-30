"""이어서 질문 측정 — 해석된 질문 전달(R-12-5)의 자체 지표용 답변을 만든다.

    uv run python -m src.eval.followup [--out ../eval/results/R12/followup]

- 표본: eval-v1 Q-ret 버전별 앞 5문항(10개)이 첫 턴, 고정 문구 이어서 질문이 둘째 턴이다.
  둘째 턴은 지시어만 있는 질문이라 대화 맥락 없이는 무엇을 묻는지 알 수 없다.
- 첫 턴 답변·재작성 결과는 한 번 만들어 파일에 두고 Before·After가 같은 값을 쓴다.
- Before: `single_v2`, 해석된 질문 없음 / After: `single_v3`, 해석된 질문 전달.
- 판정(블라인드 쌍 비교)은 `eval/generalization/scripts/judge_followup.py`가 한다.
"""

import argparse
import asyncio
import json
import time
import uuid
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from src.config.ingest_config import load_embedding_config
from src.config.rag_config import load_llm_config, load_rag_config, load_rewrite_model_config
from src.config.settings import Settings
from src.domain.chat_stream import HistoryMessage
from src.eval.questions import load_question_sets
from src.eval.run import active_indexes
from src.ingest.store import ChromaVectorStore
from src.pipeline.generator import OpenAIAnswerGenerator
from src.pipeline.rewriter import OpenAIQueryRewriter, RewriteResult, RewriteStatus
from src.pipeline.single import SingleModePipeline, SingleRequest, StreamProgress
from src.retrieval.embedding import OpenAIQueryEmbedder
from src.retrieval.pointers import ActiveIndex, StaticPointers
from src.retrieval.search import ChromaRetriever

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "eval" / "results" / "R12" / "followup"
PER_VERSION = 5
FOLLOW_UPS = ("그거 예제 코드도 보여줘", "그거 쓸 때 주의할 점은?")
CONDITIONS = {"before": ("single_v2", False), "after": ("single_v3", True)}


class FixedRewriter:
    """미리 만든 재작성 결과를 돌려준다 — Before·After가 같은 검색 질의를 쓰게 한다."""

    def __init__(self, results: dict[str, RewriteResult]) -> None:
        self.results = results

    async def rewrite(
        self, question: str, history: Sequence[HistoryMessage], *, request_id: str
    ) -> RewriteResult:
        return self.results[request_id.split(":", 1)[0]]


def _answer(events: list[dict[str, Any]]) -> tuple[str, str | None]:
    text = "".join(e.get("t", "") for e in events if e.get("event") == "token")
    done = next((e for e in events if e.get("event") in ("done", "error")), {})
    return text, done.get("status") or done.get("code")


async def _run(pipeline: SingleModePipeline, request: SingleRequest) -> tuple[str, str | None]:
    progress = StreamProgress(started=time.perf_counter())
    return _answer([e async for e in pipeline.run(request, progress)])


async def main_async(settings: Settings, out_dir: Path) -> None:
    engine = create_engine(settings.database_url)
    try:
        with Session(engine) as session:
            indexes: dict[str, ActiveIndex] = active_indexes(session)
    finally:
        engine.dispose()
    config = load_rag_config()
    retriever = ChromaRetriever(
        ChromaVectorStore(settings.chroma_data_dir),
        StaticPointers(indexes),
        OpenAIQueryEmbedder(settings.openai_api_key, load_embedding_config()),
    )
    generator = OpenAIAnswerGenerator(
        settings.openai_api_key, load_llm_config(), model_override=settings.llm_model
    )
    taus = settings.tau_overrides()
    out_dir.mkdir(parents=True, exist_ok=True)
    base_path = out_dir / "turns.json"

    sets = load_question_sets()
    firsts = []
    for version in ("v0.3", "v1.x"):
        firsts += [q for q in sets.ret if q.target_version == version][:PER_VERSION]

    if base_path.exists():
        turns = json.loads(base_path.read_text(encoding="utf-8"))
    else:  # 첫 턴 답변과 재작성을 한 번만 만든다
        first_pipeline = SingleModePipeline(
            retriever, generator, config.retrieval, tau_overrides=taus
        )
        rewriter = OpenAIQueryRewriter(
            settings.openai_api_key, load_rewrite_model_config(), config.rewrite
        )
        turns = []
        for i, q in enumerate(firsts):
            request = SingleRequest(f"f{i}", q.query, indexes[q.source_key], "single_v2")
            answer, status = await _run(first_pipeline, request)
            follow = FOLLOW_UPS[i % len(FOLLOW_UPS)]
            history = (
                HistoryMessage(role="user", content=q.query),
                HistoryMessage(role="assistant", content=answer[:2000]),
            )
            rewrite = await rewriter.rewrite(follow, history, request_id=f"r{i}")
            turns.append(
                {
                    "id": f"F{i:02d}",
                    "source_key": q.source_key,
                    "question_id": q.question_id,
                    "first": q.query,
                    "first_answer": answer,
                    "first_status": status,
                    "follow_up": follow,
                    "rewritten": rewrite.rewritten,
                    "rewrite_status": str(rewrite.status),
                }
            )
        base_path.write_text(json.dumps(turns, ensure_ascii=False, indent=1) + "\n", "utf-8")

    fixed = {
        t["id"]: RewriteResult(
            t["rewritten"] or t["follow_up"],
            t["rewritten"],
            RewriteStatus(t["rewrite_status"]),
            None,
        )
        for t in turns
    }
    for name, (prompt_version, interpreted) in CONDITIONS.items():
        pipeline = SingleModePipeline(
            retriever,
            generator,
            config.retrieval,
            tau_overrides=taus,
            rewriter=FixedRewriter(fixed),
            interpreted_question=interpreted,
        )
        rows = []
        for t in turns:
            history = (
                HistoryMessage(role="user", content=t["first"]),
                HistoryMessage(role="assistant", content=t["first_answer"][:2000]),
            )
            request = SingleRequest(
                f"{t['id']}:{uuid.uuid4()}",
                t["follow_up"],
                indexes[t["source_key"]],
                prompt_version,
                history,
            )
            answer, status = await _run(pipeline, request)
            rows.append({"id": t["id"], "answer": answer, "status": status})
        (out_dir / f"{name}.json").write_text(
            json.dumps(rows, ensure_ascii=False, indent=1) + "\n", "utf-8"
        )
        print(
            name, {s: sum(1 for r in rows if r["status"] == s) for s in {r["status"] for r in rows}}
        )


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m src.eval.followup")
    parser.add_argument("--out", type=Path, default=OUT_DIR)
    args = parser.parse_args(argv)
    asyncio.run(main_async(Settings(), args.out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""E3 답변 생성 — 조건 L0·L1·R1·R2 (docs/experiments/protocol.md > 실험 E3).

    uv run python -m src.eval.e3 [--runs 2]

- 대상: Q-shared 20문항 × 2버전 × 4조건 = 160답변, 조건마다 `--runs`회(기본 2).
- L0: 범용 LLM, 질문 원문 / L1: 범용 LLM, 질문 앞에 "LangChain {버전} 기준으로"
  R1: 본 시스템, τ=0(근거 부족 판정 끔) / R2: 본 시스템, 운영 설정 그대로
  모든 조건이 같은 생성 모델(`configs/models.yaml` llm)·temperature 0이다.
- 캐시: `eval/cache/e3/` 파일 하나 = (조건, 질문, 버전, 회차, 모델, prompt_version). 있으면 API를
  부르지 않는다(정책서 §8.2). 결과: `eval/results/E3/answers.jsonl`(커밋).
- 블라인드 채점 입력: 1회차 160개를 조건 코드 없이 시드 20261130으로 섞어
  `judge_input.jsonl`, 조건 대응표는 `blind_key.json`(채점자에게 주지 않는다).
"""

import argparse
import asyncio
import hashlib
import json
import random
import sys
import time
import uuid
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import openai
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from src.config.ingest_config import load_embedding_config
from src.config.rag_config import load_llm_config, load_rag_config
from src.config.settings import Settings
from src.eval.questions import VERSION_SOURCE_KEYS, load_question_sets
from src.eval.run import active_indexes
from src.ingest.store import ChromaVectorStore
from src.pipeline.generator import OpenAIAnswerGenerator
from src.pipeline.single import SingleModePipeline, SingleRequest, StreamProgress
from src.retrieval.embedding import OpenAIQueryEmbedder
from src.retrieval.pointers import StaticPointers
from src.retrieval.search import ChromaRetriever

ROOT = Path(__file__).resolve().parents[3]
CACHE_DIR = ROOT / "eval" / "cache" / "e3"
OUT_DIR = ROOT / "eval" / "results" / "E3"
SEED = 20261130
CONDITIONS = ("L0", "L1", "R1", "R2")
DISPLAY = {"v0.3": "LangChain v0.3", "v1.x": "LangChain v1.x"}
# 범용 LLM 조건(L0·L1)의 시스템 프롬프트 — 두 조건이 같은 틀을 쓴다(protocol.md 실험 E3)
GENERAL_SYSTEM = (
    "당신은 LangChain 사용법을 알려 주는 어시스턴트입니다. "
    "한국어로 답하고, API 이름·코드·에러 메시지는 원문 그대로 둡니다. "
    "필요하면 코드 예시를 넣습니다."
)
GENERAL_PROMPT_VERSION = "e3_general_v1"
EVIDENCE_CHARS = 400  # 채점용 근거 본문 앞부분


def cache_path(condition: str, qid: str, version: str, run: int, model: str, prompt: str) -> Path:
    key = hashlib.sha256(f"{condition}|{qid}|{version}|{run}|{model}|{prompt}".encode()).hexdigest()
    return CACHE_DIR / condition / f"{qid}_{version}_run{run}_{key[:12]}.json"


def question_text(condition: str, query: str, version: str) -> str:
    return f"{DISPLAY[version]} 기준으로, {query}" if condition == "L1" else query


async def general_answer(
    client: Any, model: str, temperature: float, max_tokens: int, text: str
) -> dict[str, Any]:
    response = await client.chat.completions.create(
        model=model,
        messages=[{"role": "system", "content": GENERAL_SYSTEM}, {"role": "user", "content": text}],
        temperature=temperature,
        max_tokens=max_tokens,
    )
    return {
        "answer": response.choices[0].message.content or "",
        "status": "COMPLETED",
        "model": response.model,
        "evidence": [],
    }


async def rag_answer(pipeline: SingleModePipeline, request: SingleRequest) -> dict[str, Any]:
    progress = StreamProgress(started=time.perf_counter())
    events = [e async for e in pipeline.run(request, progress)]
    meta = next((e for e in events if e.get("event") == "meta"), {})
    done = next((e for e in events if e.get("event") in ("done", "error")), {})
    return {
        "answer": "".join(e.get("t", "") for e in events if e.get("event") == "token"),
        "status": done.get("status") or done.get("code"),
        "model": done.get("model"),
        "evidence": [
            {"rank": s.get("rank"), "heading_path": s.get("headingPath")}
            for s in meta.get("sources", [])
        ],
    }


async def generate(settings: Settings, runs: int) -> list[dict[str, Any]]:
    engine = create_engine(settings.database_url)
    try:
        with Session(engine) as session:
            indexes = active_indexes(session)
    finally:
        engine.dispose()
    config = load_rag_config()
    llm = load_llm_config()
    model = settings.llm_model or llm.model
    retriever = ChromaRetriever(
        ChromaVectorStore(settings.chroma_data_dir),
        StaticPointers(indexes),
        OpenAIQueryEmbedder(settings.openai_api_key, load_embedding_config()),
    )
    generator = OpenAIAnswerGenerator(
        settings.openai_api_key, llm, model_override=settings.llm_model
    )
    pipelines = {
        "R1": SingleModePipeline(
            retriever, generator, config.retrieval,
            tau_overrides={key: 0.0 for key in indexes},
            interpreted_question=config.generation.interpreted_question,
        ),
        "R2": SingleModePipeline(
            retriever, generator, config.retrieval,
            tau_overrides=settings.tau_overrides(),
            interpreted_question=config.generation.interpreted_question,
        ),
    }  # fmt: skip
    client = openai.AsyncOpenAI(api_key=settings.openai_api_key)
    rag_prompt = config.generation.prompt_version
    rows: list[dict[str, Any]] = []
    for q in load_question_sets().shared:
        for version in VERSION_SOURCE_KEYS:
            for condition in CONDITIONS:
                prompt = GENERAL_PROMPT_VERSION if condition in ("L0", "L1") else rag_prompt
                for run in range(1, runs + 1):
                    path = cache_path(condition, q.question_id, version, run, model, prompt)
                    if path.exists():
                        result = json.loads(path.read_text(encoding="utf-8"))
                    else:
                        text = question_text(condition, q.query, version)
                        if condition in ("L0", "L1"):
                            result = await general_answer(
                                client, model, llm.temperature, llm.max_tokens, text
                            )
                        else:
                            request = SingleRequest(
                                f"e3-{uuid.uuid4()}",
                                text,
                                indexes[VERSION_SOURCE_KEYS[version]],
                                prompt,
                            )
                            result = await rag_answer(pipelines[condition], request)
                        path.parent.mkdir(parents=True, exist_ok=True)
                        path.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
                    rows.append(
                        {
                            "experiment_id": "e3",
                            "condition": condition,
                            "question_id": q.question_id,
                            "version": version,
                            "run": run,
                            "question": question_text(condition, q.query, version),
                            "prompt_version": prompt,
                            **result,
                        }
                    )
    return rows


def blind_inputs(rows: Sequence[dict[str, Any]]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """1회차만, 조건 코드를 지우고 시드로 섞는다. 질문은 조건과 무관한 원문을 쓴다."""
    first = [r for r in rows if r["run"] == 1]
    order = list(range(len(first)))
    random.Random(SEED).shuffle(order)
    shared = {q.question_id: q.query for q in load_question_sets().shared}
    items, key = [], {}
    for blind_no, index in enumerate(order, start=1):
        row = first[index]
        blind_id = f"B{blind_no:03d}"
        items.append(
            {
                "blind_id": blind_id,
                "question": shared[row["question_id"]],
                "version": row["version"],
                "answer": row["answer"],
                "status": row["status"],
                "evidence": row["evidence"],
            }
        )
        key[blind_id] = {"condition": row["condition"], "question_id": row["question_id"]}
    return items, key


def write_jsonl(path: Path, rows: Sequence[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m src.eval.e3")
    parser.add_argument("--runs", type=int, default=2)
    args = parser.parse_args(argv)
    rows = asyncio.run(generate(Settings(), args.runs))
    write_jsonl(OUT_DIR / "answers.jsonl", rows)
    items, key = blind_inputs(rows)
    write_jsonl(OUT_DIR / "judge_input.jsonl", items)
    (OUT_DIR / "blind_key.json").write_text(
        json.dumps(key, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    reconfigure = getattr(sys.stdout, "reconfigure", None)
    if reconfigure is not None:
        reconfigure(encoding="utf-8")
    for condition in CONDITIONS:
        statuses = [r["status"] for r in rows if r["condition"] == condition]
        print(condition, {s: statuses.count(s) for s in sorted(set(map(str, statuses)))})
    print(f"answers {len(rows)} · judge_input {len(items)} -> {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

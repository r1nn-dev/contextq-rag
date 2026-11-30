# ruff: noqa: E501 — 프롬프트·실행 명령 문자열은 실제로 쓴 그대로 둔다(줄을 바꾸면 기록과 달라진다)
"""정답 후보 섹션 목록 내보내기 — ACTIVE run 컬렉션의 청크 메타데이터에서 섹션을 모은다.

    cd ai-server && uv run --env-file <루트 환경 파일> python ../eval/generalization/scripts/export_sections.py

- 섹션 = (file_path, heading_path 앞 2단계). 질문셋 규칙(eval/README.md)과 같은 깊이다.
- `integrations/**`·`langgraph` 문서는 정답으로 쓰지 않으므로 뺀다(정책서 §3.2).
- 출력: eval/cache/generalization/sections-{source_key}.json (커밋하지 않음 — run에서 다시 만든다).
"""

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.getcwd())  # ai-server/에서 실행해 src 패키지를 쓴다

from src.ingest.store import ChromaVectorStore, collection_name  # noqa: E402

# 측정 기준 인덱스 — 2026-11-30 ACTIVE run (전략 C)
RUNS = {"langchain_v03": 6, "langchain_v1x": 10}
OUT = Path(__file__).resolve().parents[2] / "cache" / "generalization"


def excluded(file_path: str) -> bool:
    lowered = file_path.lower()
    return "integrations/" in lowered or "langgraph" in lowered


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    store = ChromaVectorStore(Path(os.environ.get("CHROMA_DATA_DIR", "data/chroma")))
    for source_key, run_id in RUNS.items():
        sections: set[tuple[str, str]] = set()
        for record in store.iter_records(collection_name(source_key, run_id)):
            meta = record["metadata"]
            file_path = str(meta.get("file_path", ""))
            if excluded(file_path):
                continue
            parts = [p.strip() for p in str(meta.get("heading_path", "")).split(">")]
            sections.add((file_path, " > ".join(parts[:2])))
        rows = [{"file_path": f, "heading_path": h} for f, h in sorted(sections)]
        path = OUT / f"sections-{source_key}.json"
        path.write_text(json.dumps(rows, ensure_ascii=False, indent=0), encoding="utf-8")
        print(f"{source_key} run {run_id}: {len(rows)} sections -> {path}")


if __name__ == "__main__":
    main()

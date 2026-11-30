# ruff: noqa: E501 — 프롬프트·실행 명령 문자열은 실제로 쓴 그대로 둔다(줄을 바꾸면 기록과 달라진다)
"""검증 질문 정답 표시와 질문셋 작성 — Claude가 버전별 섹션 목록 전체를 보고 정답 섹션을 고른다.

    uv run --no-project --with anthropic --with pyyaml --env-file <루트 환경 파일> \
        python eval/generalization/scripts/label.py           # 표시 → 선정 → YAML 작성

- 후보마다 두 버전(v0.3·v1.x)을 각각 묻는다. 검색기 결과를 후보로 주지 않아 검색기 쪽으로 치우치지 않는다.
- 섹션 목록은 export_sections.py 출력이다. 목록에 없는 섹션을 고르면 버린다.
- 표시 결과는 eval/generalization/log/labels.jsonl에 쌓고, 이미 있는 (후보, 버전)은 다시 부르지 않는다.
- 선정: 범위 안 버전별 12문항(주제당 버전별 1문항 우선), 범위 밖 6문항(두 버전 모두 정답 없음).
"""

import json
from pathlib import Path
from typing import Any

import anthropic
import yaml

MODEL = "claude-opus-5-5"
EFFORT = "medium"
PER_VERSION = 12
VERSIONS = {"v0.3": "langchain_v03", "v1.x": "langchain_v1x"}
DISPLAY = {"v0.3": "LangChain v0.3", "v1.x": "LangChain v1.x"}

ROOT = Path(__file__).resolve().parents[1]  # eval/generalization
CACHE = ROOT.parent / "cache" / "generalization"
CANDIDATES = ROOT / "log" / "candidates.jsonl"
LABELS = ROOT / "log" / "labels.jsonl"
QUESTIONS = ROOT / "questions"

INSTRUCTIONS = """You label gold evidence for a retrieval evaluation of a documentation Q&A service.
The service answers questions only from the official {display} documentation. Below is the complete list
of documentation sections (file_path | heading_path) in that version's index.

Given a short Korean question written by a student, decide which sections a correct answer must be
grounded in. Rules:
- Pick 1 to 3 sections whose content directly answers the question. Prefer the most specific section.
  Copy file_path and heading_path exactly from the list.
- If no section in the list can answer the question (other framework, pricing, release dates, general
  Python tooling, or a feature this version does not document), return has_gold=false and no sections.
- Judge by what the section titles and file paths say the section covers; do not assume content that the
  titles do not indicate.
- reason: one short English sentence.

Sections:
{sections}"""

SCHEMA = {
    "type": "object",
    "properties": {
        "has_gold": {"type": "boolean"},
        "sections": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "file_path": {"type": "string"},
                    "heading_path": {"type": "string"},
                },
                "required": ["file_path", "heading_path"],
                "additionalProperties": False,
            },
        },
        "reason": {"type": "string"},
    },
    "required": ["has_gold", "sections", "reason"],
    "additionalProperties": False,
}


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line]


def system_blocks(version: str) -> list[dict[str, Any]]:
    rows = json.loads((CACHE / f"sections-{VERSIONS[version]}.json").read_text(encoding="utf-8"))
    listing = "\n".join(f"{r['file_path']} | {r['heading_path']}" for r in rows)
    text = INSTRUCTIONS.format(display=DISPLAY[version], sections=listing)
    # 섹션 목록이 매 호출 같으므로 캐시한다 — 질문만 바뀐다
    return [{"type": "text", "text": text, "cache_control": {"type": "ephemeral"}}]


def label_all() -> None:
    client = anthropic.Anthropic()
    done = {(r["candidate_id"], r["version"]) for r in load_jsonl(LABELS)}
    candidates = load_jsonl(CANDIDATES)
    systems = {v: system_blocks(v) for v in VERSIONS}
    valid = {
        v: {
            (r["file_path"], r["heading_path"])
            for r in json.loads(
                (CACHE / f"sections-{VERSIONS[v]}.json").read_text(encoding="utf-8")
            )
        }
        for v in VERSIONS
    }
    usage = {"input": 0, "cache_write": 0, "cache_read": 0, "output": 0}
    with LABELS.open("a", encoding="utf-8") as out:
        for cand in candidates:
            for version in VERSIONS:
                if (cand["candidate_id"], version) in done:
                    continue
                response = client.messages.create(
                    model=MODEL,
                    max_tokens=4000,
                    system=systems[version],
                    output_config={
                        "effort": EFFORT,
                        "format": {"type": "json_schema", "schema": SCHEMA},
                    },
                    messages=[{"role": "user", "content": f"Question: {cand['query']}"}],
                )
                if response.stop_reason == "refusal":
                    raise RuntimeError(f"refusal on {cand['candidate_id']} {version}")
                text = next(b.text for b in response.content if b.type == "text")
                data = json.loads(text)
                kept = [
                    s
                    for s in data["sections"]
                    if (s["file_path"], s["heading_path"]) in valid[version]
                ]
                row = {
                    "candidate_id": cand["candidate_id"],
                    "version": version,
                    "has_gold": bool(data["has_gold"] and kept),
                    "sections": kept,
                    "dropped_sections": len(data["sections"]) - len(kept),
                    "reason": data["reason"],
                    "model": response.model,
                    "effort": EFFORT,
                }
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
                out.flush()
                u = response.usage
                usage["input"] += u.input_tokens
                usage["cache_write"] += u.cache_creation_input_tokens or 0
                usage["cache_read"] += u.cache_read_input_tokens or 0
                usage["output"] += u.output_tokens
    # Opus 5.5 단가($/1M): 입력 4, 캐시 쓰기 5, 캐시 읽기 0.20, 출력 20
    cost = (
        usage["input"] * 4
        + usage["cache_write"] * 5
        + usage["cache_read"] * 0.2
        + usage["output"] * 20
    ) / 1_000_000
    print(f"usage {usage} ≈ ${cost:.2f}")


def select_and_write() -> None:
    candidates = {c["candidate_id"]: c for c in load_jsonl(CANDIDATES)}
    labels: dict[tuple[str, str], dict[str, Any]] = {
        (r["candidate_id"], r["version"]): r for r in load_jsonl(LABELS)
    }
    chosen: list[tuple[dict[str, Any], str | None]] = []
    used: set[str] = set()
    for version in VERSIONS:
        picked = 0
        for pass_no in (0, 1):  # 1차: 주제당 1문항, 2차: 모자라면 같은 주제 추가
            topics_hit: set[str] = {c["topic"] for c, v in chosen if v == version}
            for cid, cand in candidates.items():
                if picked >= PER_VERSION:
                    break
                label = labels.get((cid, version))
                if not cand["in_scope"] or cid in used or not label or not label["has_gold"]:
                    continue
                if pass_no == 0 and cand["topic"] in topics_hit:
                    continue
                chosen.append((cand, version))
                used.add(cid)
                topics_hit.add(cand["topic"])
                picked += 1
    oos = [
        c
        for cid, c in candidates.items()
        if not c["in_scope"] and all(not labels[(cid, v)]["has_gold"] for v in VERSIONS)
    ]
    oos_by_topic: dict[str, dict[str, Any]] = {}
    for c in oos:
        oos_by_topic.setdefault(c["topic"], c)
    chosen += [(c, None) for c in list(oos_by_topic.values())[:6]]

    QUESTIONS.mkdir(parents=True, exist_ok=True)
    for path in QUESTIONS.glob("GEN-*.yaml"):
        path.unlink()
    for number, (cand, version) in enumerate(chosen, start=1):
        qid = f"GEN-{number:03d}"
        meta = {
            "created_by": f"{cand['model']} (generate.py, {cand['candidate_id']})",
            "labeled_by": f"{MODEL} (label.py, effort {EFFORT})",
            "created_at": "2026-11-30T00:00:00Z",
        }
        if version is None:
            doc: dict[str, Any] = {
                "question_id": qid,
                "question_set": "Q-gen",
                "title": cand["topic"],
                "type": "OUT_OF_SCOPE",
                "target_version": None,
                "query": cand["query"],
                "expected_behavior": {
                    "no_context": True,
                    "reason": "; ".join(
                        f"{v}: {labels[(cand['candidate_id'], v)]['reason']}" for v in VERSIONS
                    ),
                },
                "metadata": meta,
            }
        else:
            label = labels[(cand["candidate_id"], version)]
            doc = {
                "question_id": qid,
                "question_set": "Q-gen",
                "title": cand["topic"],
                "type": "GENERALIZATION",
                "target_version": version,
                "query": cand["query"],
                "gold": {"sections": label["sections"], "note": label["reason"]},
                "metadata": meta,
            }
        (QUESTIONS / f"{qid}.yaml").write_text(
            yaml.safe_dump(doc, allow_unicode=True, sort_keys=False), encoding="utf-8"
        )
    counts = {v: sum(1 for _, x in chosen if x == v) for v in [*VERSIONS, None]}
    print(f"written {len(chosen)} questions: {counts}")


if __name__ == "__main__":
    label_all()
    select_and_write()

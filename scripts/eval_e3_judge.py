# ruff: noqa: E501 — 프롬프트 문자열은 실제로 쓴 그대로 둔다
"""E3 Claude 블라인드 채점 — docs/experiments/protocol.md > 실험 E3, eval/rubric.md.

    uv run --no-project --with anthropic --env-file <루트 환경 파일> python scripts/eval_e3_judge.py

- 입력: eval/results/E3/judge_input.jsonl (조건 코드 없음, 시드로 섞인 1회차 160개)
- 채점: claude-opus-5-5, effort medium, JSON 스키마. 루브릭 §2(레이블 항목·판정 예시·경계 규칙)를
  시스템 프롬프트에 넣고 캐시한다.
- 출력: eval/results/E3/judge_labels.jsonl — 이미 채점한 blind_id는 다시 부르지 않는다(재실행 비용 0).
"""

import json
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import anthropic

MODEL = "claude-opus-5-5"
EFFORT = "medium"
CONCURRENCY = 6  # 동시 채점 수 — 항목마다 독립 호출이라 결과에 영향 없다
ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "eval" / "results" / "E3" / "judge_input.jsonl"
OUTPUT = ROOT / "eval" / "results" / "E3" / "judge_labels.jsonl"
RUBRIC = ROOT / "eval" / "rubric.md"

SYSTEM = """You are a blind rater for an experiment that compares answers about the LangChain library. Apply the rubric below exactly. You do not know which system produced an answer. Some answers come with retrieved evidence (section titles only); some do not.

Rules for the output:
- version_error: 0 or 1, per rubric section 2.1 (selected version is given). Be conservative: if unsure, 0, and explain in note.
- evidence_quality: 0, 1 or 2 when evidence is listed, otherwise null. If the answer is a NO_CONTEXT notice, null.
- usefulness: 0, 1 or 2 per rubric section 2.3. If version_error is 1, at most 1. A NO_CONTEXT notice is 0.
- note: one short English sentence with the deciding reason.

Rubric (Korean):

{rubric}"""

SCHEMA = {
    "type": "object",
    "properties": {
        "version_error": {"type": "integer", "enum": [0, 1]},
        "evidence_quality": {"anyOf": [{"type": "integer", "enum": [0, 1, 2]}, {"type": "null"}]},
        "usefulness": {"type": "integer", "enum": [0, 1, 2]},
        "note": {"type": "string"},
    },
    "required": ["version_error", "evidence_quality", "usefulness", "note"],
    "additionalProperties": False,
}


def rubric_text() -> str:
    """루브릭 §2(레이블 항목)만 넣는다 — 절차·변경 이력은 채점에 필요 없다."""
    text = RUBRIC.read_text(encoding="utf-8")
    match = re.search(r"## 2\. 레이블 항목.*?(?=\n## 3\.)", text, re.DOTALL)
    return match.group(0) if match else text


def user_message(item: dict) -> str:
    answer = (
        item["answer"].strip()
        or "(NO_CONTEXT notice: 선택한 버전 문서에서 근거를 찾을 수 없습니다.)"
    )
    evidence = (
        "\n".join(f"[{e['rank']}] {e['heading_path']}" for e in item["evidence"])
        if item["evidence"]
        else "(none)"
    )
    return (
        f"Selected version: {item['version']}\n\nQuestion:\n{item['question']}\n\n"
        f"Evidence attached to the answer:\n{evidence}\n\nAnswer:\n{answer}"
    )


def main() -> None:
    items = [json.loads(line) for line in INPUT.read_text(encoding="utf-8").splitlines() if line]
    done = set()
    if OUTPUT.exists():
        done = {
            json.loads(line)["blind_id"]
            for line in OUTPUT.read_text(encoding="utf-8").splitlines()
            if line
        }
    client = anthropic.Anthropic()
    system = [
        {
            "type": "text",
            "text": SYSTEM.format(rubric=rubric_text()),
            "cache_control": {"type": "ephemeral"},
        }
    ]
    usage = {"input": 0, "cache_write": 0, "cache_read": 0, "output": 0}
    lock = threading.Lock()
    todo = [item for item in items if item["blind_id"] not in done]

    def judge(item: dict) -> None:
        response = client.messages.create(
            model=MODEL,
            max_tokens=4000,
            system=system,
            output_config={"effort": EFFORT, "format": {"type": "json_schema", "schema": SCHEMA}},
            messages=[{"role": "user", "content": user_message(item)}],
        )
        if response.stop_reason == "refusal":
            raise RuntimeError(f"refusal on {item['blind_id']}")
        data = json.loads(next(b.text for b in response.content if b.type == "text"))
        u = response.usage
        with lock:  # 여러 스레드가 같은 파일에 한 줄씩 붙인다
            with OUTPUT.open("a", encoding="utf-8", newline="\n") as out:
                out.write(
                    json.dumps(
                        {"blind_id": item["blind_id"], **data, "labeler": MODEL}, ensure_ascii=False
                    )
                    + "\n"
                )
            usage["input"] += u.input_tokens
            usage["cache_write"] += u.cache_creation_input_tokens or 0
            usage["cache_read"] += u.cache_read_input_tokens or 0
            usage["output"] += u.output_tokens

    with ThreadPoolExecutor(max_workers=CONCURRENCY) as pool:
        list(pool.map(judge, todo))
    cost = (
        usage["input"] * 4
        + usage["cache_write"] * 5
        + usage["cache_read"] * 0.2
        + usage["output"] * 20
    ) / 1_000_000
    print(f"usage {usage} ≈ ${cost:.2f}")


if __name__ == "__main__":
    main()

# ruff: noqa: E501 — 프롬프트 문자열은 실제로 쓴 그대로 둔다
"""이어서 질문 블라인드 쌍 비교 — R-12-5 자체 지표 (eval/generalization/decision_rules.md §5.3-1).

    uv run --no-project --with anthropic --env-file <루트 환경 파일> \
        python eval/generalization/scripts/judge_followup.py

- 입력: eval/results/R12/followup/{turns,before,after}.json (`python -m src.eval.followup` 출력)
- 순서: 짝수 번째는 X=before, 홀수 번째는 X=after. 채점 모델에는 조건 이름을 보이지 않는다.
- 출력: judgments.json(쌍마다 승자·사유), 요약 출력(after 승 · before 승 · 동률).
- 이미 판정한 쌍은 다시 부르지 않는다.
"""

import json
from pathlib import Path

import anthropic

MODEL = "claude-opus-5-5"
EFFORT = "medium"
DIR = Path(__file__).resolve().parents[2] / "results" / "R12" / "followup"

PROMPT = """You compare two answers from a documentation Q&A assistant for LangChain. The user asked a first question, got an answer, then asked a short follow-up that only makes sense in context.

Judge which answer better serves the follow-up:
1. It answers what the follow-up actually refers to in the conversation (correct referent).
2. It does not invent APIs or code that the first answer and the topic do not support.
3. It is useful and on topic. Length alone is not a reason to prefer an answer.
If both are equally good or equally bad, answer "tie".

[First question]
{first}

[First answer, truncated]
{first_answer}

[Follow-up]
{follow_up}

[Answer X]
{x}

[Answer Y]
{y}"""

SCHEMA = {
    "type": "object",
    "properties": {
        "winner": {"type": "string", "enum": ["X", "Y", "tie"]},
        "reason": {"type": "string"},
    },
    "required": ["winner", "reason"],
    "additionalProperties": False,
}


def main() -> None:
    turns = json.loads((DIR / "turns.json").read_text(encoding="utf-8"))
    before = {r["id"]: r for r in json.loads((DIR / "before.json").read_text(encoding="utf-8"))}
    after = {r["id"]: r for r in json.loads((DIR / "after.json").read_text(encoding="utf-8"))}
    out_path = DIR / "judgments.json"
    done = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {}
    client = anthropic.Anthropic()
    for i, t in enumerate(turns):
        if t["id"] in done:
            continue
        x_is_after = i % 2 == 1
        x, y = (after, before) if x_is_after else (before, after)
        response = client.messages.create(
            model=MODEL,
            max_tokens=4000,
            output_config={"effort": EFFORT, "format": {"type": "json_schema", "schema": SCHEMA}},
            messages=[
                {
                    "role": "user",
                    "content": PROMPT.format(
                        first=t["first"],
                        first_answer=t["first_answer"][:1500],
                        follow_up=t["follow_up"],
                        x=x[t["id"]]["answer"] or "(no answer)",
                        y=y[t["id"]]["answer"] or "(no answer)",
                    ),
                }
            ],
        )
        if response.stop_reason == "refusal":
            raise RuntimeError(f"refusal on {t['id']}")
        data = json.loads(next(b.text for b in response.content if b.type == "text"))
        winner = data["winner"]
        if winner != "tie":
            winner = "after" if (winner == "X") == x_is_after else "before"
        done[t["id"]] = {"winner": winner, "x_is_after": x_is_after, "reason": data["reason"]}
        out_path.write_text(json.dumps(done, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    counts = {k: sum(1 for d in done.values() if d["winner"] == k) for k in ("after", "before", "tie")}
    print(counts)


if __name__ == "__main__":
    main()

# ruff: noqa: E501 — 프롬프트·실행 명령 문자열은 실제로 쓴 그대로 둔다(줄을 바꾸면 기록과 달라진다)
"""검증 질문 후보 생성 — OpenAI 모델이 주제 목록만 보고 학생 말투의 짧은 한국어 질문을 만든다.

    cd ai-server && uv run --env-file <루트 환경 파일> python ../eval/generalization/scripts/generate.py

- 문서 원문·섹션 제목은 주지 않는다. 문서 표현이 질문에 섞이면 검색이 쉬워져 일반화 판정이 무의미해진다.
- 주제마다 후보 3개. 생성 결과 전체를 eval/generalization/log/candidates.jsonl에 남긴다(커밋).
- 이미 파일이 있으면 다시 부르지 않는다(비용 0으로 재실행, 후보 고정).
"""

import json
from pathlib import Path

from openai import OpenAI

MODEL = "gpt-4o-mini"
TEMPERATURE = 1.0  # 말투 다양성 — 후보는 파일로 고정하므로 재현성은 로그가 보장한다
SEED = 20261130
PER_TOPIC = 3

# 범위 안 주제 — LangChain 공식 문서가 다루는 기능 단위. 질문 생성 모델에는 이 이름만 준다.
IN_SCOPE_TOPICS = [
    "에이전트 만들기",
    "에이전트에 내가 만든 함수를 도구로 붙이기",
    "모델 답변을 정해진 형식(객체·JSON)으로 받기",
    "답변을 글자 단위로 흘려보내기(스트리밍)",
    "대화 기록을 기억하게 하기",
    "프롬프트 템플릿 만들기",
    "PDF·웹페이지 같은 문서 불러오기",
    "긴 문서를 작은 조각으로 나누기",
    "임베딩 만들고 벡터 저장소에 넣기",
    "질문과 관련된 문서 찾아오기(리트리버)",
    "채팅 모델 호출할 때 설정 바꾸기(온도 등)",
    "도구 실행 전에 사람 승인 받기",
    "에이전트가 중간에 뭘 하는지 보기·디버깅",
    "같은 요청의 모델 응답 캐시하기",
    "여러 단계를 이어서 실행하기(체인)",
    "시스템·사용자 메시지 같은 메시지 형식 다루기",
]

# 범위 밖 주제 — 다른 프레임워크, LangChain 주변이지만 문서에 없는 정보
OUT_OF_SCOPE_TOPICS = [
    "Django 모델끼리 관계 맺기",
    "React 컴포넌트 상태 관리",
    "파이썬 가상환경 만들기",
    "LangChain 다음 버전 출시 날짜",
    "OpenAI API 요금",
    "쿠버네티스에 앱 배포하기",
]

PROMPT = """너는 LangChain을 처음 배우는 한국 대학생이다. 아래 주제에 대해 수업 과제 중에 챗봇에 물어볼 질문을 {n}개 만들어라.

주제: {topic}

조건:
- 실제 학생이 타이핑하듯 짧게(8~30자). 반말·줄임말·띄어쓰기 생략도 섞어라.
- 버전 이름(v0.3, v1 등)은 쓰지 마라.
- 영어 함수·클래스 이름은 꼭 필요할 때만, 질문당 최대 1개.
- 질문끼리 표현이 겹치지 않게.

JSON으로만 답하라: {{"questions": ["...", "..."]}}"""

ROOT = Path(__file__).resolve().parents[1]
LOG = ROOT / "log" / "candidates.jsonl"


def main() -> None:
    if LOG.exists():
        print(f"이미 있음: {LOG} — 다시 생성하지 않는다")
        return
    client = OpenAI()
    LOG.parent.mkdir(parents=True, exist_ok=True)
    rows = []
    topics = [(t, True) for t in IN_SCOPE_TOPICS] + [(t, False) for t in OUT_OF_SCOPE_TOPICS]
    for index, (topic, in_scope) in enumerate(topics):
        response = client.chat.completions.create(
            model=MODEL,
            temperature=TEMPERATURE,
            seed=SEED,
            response_format={"type": "json_object"},
            messages=[{"role": "user", "content": PROMPT.format(n=PER_TOPIC, topic=topic)}],
        )
        questions = json.loads(response.choices[0].message.content or "{}").get("questions", [])
        for q_index, question in enumerate(questions[:PER_TOPIC]):
            rows.append(
                {
                    "candidate_id": f"C{index:02d}-{q_index}",
                    "topic": topic,
                    "in_scope": in_scope,
                    "query": str(question).strip(),
                    "model": response.model,
                    "temperature": TEMPERATURE,
                    "seed": SEED,
                }
            )
    with LOG.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"{len(rows)} candidates -> {LOG}")


if __name__ == "__main__":
    main()

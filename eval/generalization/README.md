# 질문 일반화 검증 질문셋 (Q-gen)

> eval-v1 밖의 질문, 특히 학생 말투의 짧은 한국어 질문에서도 근거를 찾는지 판정하는 질문셋이다. 개선 조정에는 쓰지 않고 판정에만 쓴다. 규칙은 `decision_rules.md`.

## 구성

| 구분 | 문항 | 파일 |
| --- | --- | --- |
| 범위 안 v0.3 | 12 | `questions/GEN-001` ~ `GEN-012` |
| 범위 안 v1.x | 12 | `questions/GEN-013` ~ `GEN-024` |
| 범위 밖 | 6 | `questions/GEN-025` ~ `GEN-030` (`target_version: null`, 두 버전 모두 정답 없음) |

- 형식은 eval-v1 질문 YAML과 같다(`question_set: Q-gen`, 범위 안은 `type: GENERALIZATION`). gold 판정 규칙도 같다(`evaluation.md` §2.1).
- 질문에 버전 이름이 없다. 화면에서 버전을 고르고 묻는 실제 사용 방식과 같다.

## 작성 절차 (2026-11-30)

사람 레이블러를 섭외하지 못해 생성과 정답 표시를 서로 다른 모델이 나눠 했다(사용자 결정). 질문을 만든 모델이 정답을 고르지 않는다.

| 단계 | 방법 | 기록 |
| --- | --- | --- |
| 1. 정답 후보 섹션 | ACTIVE run 6·10 청크 메타데이터에서 (file_path, heading_path 앞 2단계)를 모은다. `integrations/**`·`langgraph` 제외. v0.3 963개 · v1.x 360개 | `scripts/export_sections.py` (출력은 `eval/cache/`, 커밋 안 함) |
| 2. 질문 후보 생성 | `gpt-4o-mini`, temperature 1.0, seed 20261130. 범위 안 16주제 · 범위 밖 6주제의 **이름만** 주고 주제당 3개 → 66개. 문서 원문·섹션 제목은 주지 않는다 | `scripts/generate.py` → `log/candidates.jsonl` |
| 3. 정답 표시 | `claude-opus-5-5`, effort medium, JSON 스키마 출력. 후보마다 두 버전을 각각 묻는다(132회). 해당 버전 섹션 목록 전체를 주고 1~3개를 고르게 한다. 검색기 결과는 주지 않는다. 목록에 없는 섹션은 버린다(1건) | `scripts/label.py` → `log/labels.jsonl` |
| 4. 선정 | 범위 안: 버전별로 후보 순서대로 정답이 있는 질문을 주제당 1개씩 12개(모자라면 같은 주제 추가). 한 질문은 한 버전에만. 범위 밖: 두 버전 모두 정답 없음인 후보를 주제당 1개 | `scripts/label.py` |

- 정답 표시 결과: 정답 있음 v0.3 46/66 · v1.x 41/66. 범위 안 후보 중 "어떻게 만들어야 해?"처럼 주제 없이는 뜻이 없는 질문은 정답 없음으로 걸러졌다.
- 비용: Claude 약 1.5달러(섹션 목록 캐시 사용), OpenAI 22회 호출.

```bash
cd ai-server && uv run --env-file ../.env python ../eval/generalization/scripts/export_sections.py
cd ai-server && uv run --env-file ../.env python ../eval/generalization/scripts/generate.py
uv run --no-project --with anthropic --with pyyaml --env-file .env python eval/generalization/scripts/label.py
```

- `log/`가 있으면 생성·표시를 다시 부르지 않고 선정만 다시 한다(재실행 비용 0, 결과 동일).

## 한계

- 정답 섹션은 섹션 제목과 파일 경로만 보고 골랐다. 본문을 확인한 사람 검수가 아니다.
- 정답이 있는 질문만 남겼으므로, 문서와 동떨어진 질문은 범위 밖 6문항 외에는 포함되지 않는다.
- 범위 안 24문항이라 한 문항이 4.2%p다.
- 질문셋과 결정 규칙은 첫 측정(R-12-2) 전 커밋에 고정한다. 이후 바꾸면 결과는 `contaminated`다.

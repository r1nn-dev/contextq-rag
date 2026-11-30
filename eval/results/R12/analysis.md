# R-12-2 — 서비스 인덱스(전략 C) 기준 τ 재보정과 기준선 (2026-11-30)

> 규칙: `eval/decision_rules.md` §3(τ), `eval/generalization/decision_rules.md` §4(기준선). 질문셋·규칙 커밋(#201) 뒤 첫 측정이다.

## 1. 조건

| 항목 | 값 |
| --- | --- |
| 인덱스 | ACTIVE run 6(`langchain_v03`)·run 10(`langchain_v1x`), 전략 C |
| E1-C | `python -m src.eval.run --exp E1 --conditions C --out-dir ../eval/results/R12` → `E1/` |
| τ 결정 | `python -m src.eval.tau --results ../eval/results/R12/E1/e1_results.jsonl` |
| 일반화 측정 | `python -m src.eval.generalization --label {tau-before,baseline}` (서비스 검색기, K=8) |
| 2단계 근거 부족 | `python -m src.eval.abstain --out ../eval/results/R12/baseline/abstain.jsonl` (`single_v2`, gpt-4o-mini) |

## 2. τ 재보정

| source_key | τ (E1, 전략 B) | τ (재보정, 전략 C) | 동점 구간 | FPR_NC | Recall_NC |
| --- | --- | --- | --- | --- | --- |
| `langchain_v03` | 0.29 | **0.29** | (0.2829, 0.2927] | 0/20 | 4/9 |
| `langchain_v1x` | 0.34 | **0.3687** | (0.3685, 0.3688] | 1/20 | 5/9 (0.34면 4/9) |

- `langchain_v1x`: OOS-002의 최대 유사도가 0.3685라 τ 0.34에서는 통과하고 0.3687에서는 차단된다. FPR_NC는 둘 다 1/20이다.
- 정정: 2026-11-18 기록(`eval/decision_rules.md` §5 E2 미달 기록)은 전략 C에서 0.34와 0.3687의 지표가 같다고 보고 0.34를 유지했다. 이번 E1-C 결과로는 0.34가 Recall_NC 4/9라 같지 않다. 유지 사유가 성립하지 않아 규칙(§3) 값 0.3687을 채택한다.
- 동점 구간 폭이 0.0003으로 좁다. 질의 임베딩의 작은 변동(이번 두 측정 사이 최대 0.0002)에도 OOS-002 판정이 바뀔 수 있다.
- 두 소스 모두 Recall_NC 합격선(8/9)에 여전히 미달이다. 통과하는 범위 밖 질문은 LangChain 용어가 섞인 근접 사례(OOS-006·007·009·010, 0.42~0.47)로, τ로는 구분할 수 없다(E1 분석과 같은 결론).

## 3. 기준선 (새 τ)

| 지표 | tau-before (0.29 / 0.34) | baseline (0.29 / 0.3687) | 목표 |
| --- | --- | --- | --- |
| Q-gen Hit@5 | 12/24 | **12/24 (0.50)** | ≥ 17/24 |
| Q-gen Hit@8 | 12/24 | 12/24 | 참고 |
| Q-gen 범위 안 NO_CONTEXT 오차단 | 18/24 | **18/24** | 줄인다 |
| Q-gen 범위 밖 거르기 | 9/12 | 9/12 | ≥ 10/12 |
| Q-gen Hit@5 v0.3 / v1.x | 6/12 · 6/12 | 6/12 · 6/12 | — |
| Q-gen Hit@5 영문 식별자 / 한국어만 | 3/3 · 9/21 | 3/3 · 9/21 | — |
| eval-v1 Q-ret Hit@5 | 26/40 | 26/40 (0.65) | ≥ 0.70 |
| eval-v1 FPR_NC v0.3 / v1.x | 0/20 · 1/20 | 0/20 · 1/20 | ≤ 1/20 |
| eval-v1 Recall_NC v0.3 / v1.x | 4/9 · 4/9 | 4/9 · **5/9** | ≥ 8/9 |

- **가장 큰 문제는 짧은 한국어 질문의 유사도다.** Q-gen 범위 안 24문항 중 18문항이 τ 미만으로 NO_CONTEXT가 된다. Top-5에 gold가 있어도(Hit@5 12) 그중 다수가 차단된다. 시연에서 관찰한 현상(R-12-0 #1)과 같다 → R-12-4(영어 검색 질의 병행)의 대상.
- 영문 식별자가 있는 질문은 3/3 적중, 한국어만 있는 질문은 9/21이다.

## 4. 2단계 근거 부족 기준선 (새 τ, 60건)

| 셋 | LOW_SIMILARITY | LLM_ABSTAIN | COMPLETED | sentinel 노출 |
| --- | --- | --- | --- | --- |
| Q-oos (20) | 11 | 6 | 3 | 0 |
| Q-ret (40) | 1 | 2 | 37 | 0 |

- R-11-5 After(τ 0.34)와 비교: Q-oos LOW_SIMILARITY 10 → 11(OOS-002), COMPLETED 2 → 3, LLM_ABSTAIN 8 → 6. 생성은 temperature 0이어도 결정적이지 않아 근접 사례 1~2건의 판정이 실행마다 바뀐다.

## 5. 결정

- τ: `langchain_v03` 0.29(유지), `langchain_v1x` 0.3687(변경). `ai-server/configs/rag.yaml`·정책서 §5.3·ADR-008 반영.
- 위 §3 baseline을 R-12-3 이후 항목의 Before로 쓴다(`eval/generalization/decision_rules.md` §4).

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

## 6. R-12-4 — 검색용 영어 질의 병행 (2026-11-30, #207)

### 6.1 절차

1. 영어 질의 고정: `--expansion-cache eval/results/R12/expansion_cache.json`(79개 질의). LLM 출력은 temperature 0이어도 실행마다 달라, 고정 전 두 측정(`expand-tau-old`·`expand-tau-new`)에서 규칙 τ가 0.6247 → 0.5938로 흔들렸다. 판정에는 고정한 질의만 쓴다.
2. 후보 선택(eval-v1만): 두 질의 최대 유사도 병합(`cand-max`) vs 영어 질의만(`cand-en_only`). eval-v1 Hit@5 32/40, 규칙 τ 0.5938 / 0.5341로 같다 → 정책서대로 병합(`max`) 유지.
3. τ: 같은 결과의 eval-v1 점수로 `eval/decision_rules.md` §3 재계산 → `langchain_v03` 0.5938(FPR 1/20, Recall 7/9), `langchain_v1x` 0.5341(1/20, 5/9).
4. Q-gen 판정 측정 1회(`expand-after`, 병합 + 새 τ).

### 6.2 결과 (Before = §3 baseline)

| 지표 | Before | After | 규칙 §5.1 |
| --- | --- | --- | --- |
| Q-gen Hit@5 | 12/24 | 11/24 | ① +1문항 이상 — **미달** |
| eval-v1 Q-ret Hit@5 | 26/40 | 32/40 (0.80) | ② −1문항 이내 — 통과 |
| eval-v1 FPR_NC v0.3 / v1.x | 0/20 · 1/20 | 1/20 · 1/20 | ③ ≤ 1/20 — 통과 |
| eval-v1 Recall_NC v0.3 / v1.x | 4/9 · 5/9 | 7/9 · 5/9 | ③ 낮아지지 않음 — 통과 |
| Q-gen 범위 안 오차단 | 18/24 | 7/24 | ④ 늘지 않음 — 통과 |
| Q-gen 범위 밖 거르기 | 9/12 | 8/12 | 참고 |
| Q-gen Hit@5 v0.3 / v1.x | 6/12 · 6/12 | 7/12 · 4/12 | 참고 |

### 6.3 판정

- **채택하지 않는다.** 규칙 ①(Q-gen Hit@5 +1문항)을 넘지 못했다. 기능은 구현해 두고 `configs/rag.yaml` `query_expansion.enabled: false`로 끈다. 켤 때는 τ도 위 병합 기준값으로 함께 바꿔야 한다.
- 규칙 밖 관찰(판정에 쓰지 않음): eval-v1 검색 품질은 크게 좋아졌고(Hit@5 0.65 → 0.80, E2 합격선 0.70 통과), Q-gen 오차단도 18 → 7로 줄었다. Q-gen Hit@5는 6문항을 얻고 7문항을 잃어 한 문항 줄었다.

### 6.4 판정 뒤 분석 (조정에 쓰지 않음)

- Hit@5가 바뀐 Q-gen 13문항의 영어 질의에 검색 엔진식 군더더기가 있었다: `site:langchain.readthedocs.io`(4건), "LangChain documentation"(2건), 한글이 남은 질의 1건("vector store 사용법"). 프롬프트(`search_query_en_v1`)가 검색 엔진 질의처럼 쓰게 만든 것으로 본다.
- 같은 군더더기가 eval-v1 질의에도 있는지는 확인하지 않았다. 프롬프트를 고쳐 다시 판정하면 같은 항목에서 Q-gen을 세 번째로 재게 되어 규칙(§1, 항목마다 Before/After 두 번)에 어긋난다. 개선이 필요하면 별도 항목으로 계획하고 사용자 결정을 받는다.

## 7. R-12-5 — 해석된 질문을 생성 프롬프트에 전달 (2026-11-30, #209)

| 항목 | 내용 |
| --- | --- |
| 표본 | eval-v1 Q-ret 버전별 앞 5문항이 첫 턴, 고정 이어서 질문("그거 예제 코드도 보여줘" / "그거 쓸 때 주의할 점은?")이 둘째 턴 — 10쌍 |
| 고정 | 첫 턴 답변과 재작성 결과를 한 번 만들어(`followup/turns.json`, 재작성 10/10 `OK`) Before·After가 같은 검색 질의를 쓴다 |
| Before / After | `single_v2`·해석된 질문 없음 / `single_v3`·해석된 질문 전달 |
| 판정 | `claude-opus-5-5` 블라인드 쌍 비교(X·Y 순서 교대, 조건 이름 비공개) — `followup/judgments.json` |

| 지표 (규칙 §5.3) | Before | After | 판정 |
| --- | --- | --- | --- |
| ① 이어서 질문 쌍 비교 | before 승 2 | after 승 6 (동률 2) | 통과 |
| ② Q-ret COMPLETED (2단계 60건) | 37 | 37 | 통과 |
| ② sentinel 노출 | 0 | 0 | 통과 |
| ③ Q-oos 2단계 처리 (LOW_SIMILARITY + LLM_ABSTAIN) | 11 + 6 | 11 + 6 | 통과 |

- **채택한다.** `configs/rag.yaml` `generation.prompt_version: single_v3`, `interpreted_question: true`.
- 판정 사유 요약: after가 이긴 6쌍은 "그거"를 첫 답변의 대상(PromptTemplate, 커스텀 미들웨어 등)으로 풀어 답했다. before가 이긴 2쌍(F04·F08)은 재작성 질의가 첫 답변의 일부(retriever만)를 대상으로 좁혀, 해석된 질문이 오히려 범위를 줄였다.
- 표본 10쌍이라 한 쌍이 10%p다. 2단계 측정은 단일 턴이라 해석된 질문이 들어가지 않으며, 새 규칙 ⑥이 단일 턴 답변을 바꾸지 않음을 확인하는 회귀 지표다.

## 8. R-12-6 — 저관련 출처 상대 컷오프 (2026-11-30, #211)

- 측정: `python -m src.eval.cutoff --set v1`(δ 후보 비교) → `--set gen --delta 0.15`(Q-gen 1회). 결과 `cutoff/{v1,gen}.json`.
- gold 유지 = τ를 통과한 질문 중 컷오프 없이 근거 Top-5에 있던 gold가 컷오프 뒤에도 남는 수.

| δ (eval-v1, τ 통과 39문항) | 없음 | 0.05 | 0.08 | 0.10 | 0.12 | **0.15** | 0.20 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| gold 유지 | 25 | 21 | 22 | 24 | 24 | **25** | 25 |
| 평균 출처 수 | 7.28 | 4.05 | 5.54 | 6.36 | 6.64 | **7.13** | 7.23 |

| 규칙 §5.2 | 결과 | 판정 |
| --- | --- | --- |
| ① gold 유지가 컷오프 없음과 같음 | eval-v1 25 → 25, Q-gen(τ 통과 6문항) 3 → 3 | 통과 |
| ② 평균 출처 수 감소 | eval-v1 7.28 → 7.13, Q-gen 3.5 → 3.5 | 통과(eval-v1) |
| ③ δ는 eval-v1로 결정 | gold를 잃지 않는 δ 중 출처가 가장 적은 0.15 | 통과 |

- **채택한다(효과는 작다).** `configs/rag.yaml` `retrieval.relative_cutoff: 0.15`. 질문당 출처가 평균 0.15개 줄어드는 정도다.
- gold를 잃지 않으려면 δ를 크게 잡아야 해서 효과가 작다. δ 0.05~0.10이면 출처가 4~6개로 크게 줄지만 gold 1~4문항을 잃는다.
- 시연에서 본 사례(출처 8개가 모두 τ 근처 0.32~0.33)는 최상위와 차이가 작아 상대 컷오프로 걸러지지 않는다. τ 근처 저관련 출처 문제는 남는다(R-12-0 #2).
- 인용된 출처와 참고 출처의 구분은 답변 본문의 `[n]`으로 화면이 계산할 수 있어 서버 데이터는 추가하지 않았다(정책서 §5.3, F-2-7).

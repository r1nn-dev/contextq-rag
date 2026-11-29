# ADR-008: 유사도 임계값 미만 NO_CONTEXT 반환

## Status
Accepted

## Date
2026-11-14 (2026-11-17 개정: τ 값을 개발용 0.30으로 정정 — E1 미실행 / 2026-11-18 개정: E1 결과로 source_key별 τ 확정)

## Context

RAG 시스템에서 LLM 할루시네이션 억제 요건:

- 질의와 무관한 문서가 검색되어도 LLM은 답변을 생성함
- 코사인 유사도가 낮은 결과로 답변 생성 시 오히려 신뢰성 저하
- LLM 호출 비용(latency + API cost) 불필요하게 소모

대안:
- **옵션 A**: 임계값 미만 시 LLM에게 "컨텍스트 없음"을 명시 → prompt injection 위험, 여전히 LLM 호출
- **옵션 B**: 임계값 미만 시 LLM 호출 없이 고정 응답 반환 ✅
- **옵션 C**: 임계값 없이 항상 LLM 호출 → 할루시네이션 위험 높음

## Decision

**코사인 유사도 < τ(source_key) 시 LLM 호출 없이 `NO_CONTEXT` 응답을 반환**한다.

τ는 단일 전역값이 아닌 **source_key별 개별값**으로 관리한다.
source_key마다 문서 도메인·임베딩 분포가 달라 동일 임계값 적용 시 편향이 발생하기 때문이다.

```python
class RAGPipeline:
    def query(self, q: str, source_key: str) -> RAGResponse:
        threshold = self._get_threshold(source_key)
        results = self.retriever.retrieve(q, source_key, top_k=self.config.retrieval.top_k)

        if not results or results[0].score < threshold:
            return RAGResponse(
                answer=None,
                sources=[],
                status="NO_CONTEXT",
                message="관련 문서를 찾을 수 없습니다. 질문을 구체화하거나 다른 버전을 선택해 주세요."
            )
        return self._generate(q, results)

    def _get_threshold(self, source_key: str) -> float:
        # 환경 변수 TAU_{SOURCE_KEY_UPPER}가 설정된 경우 yaml 값을 덮어쓴다 (Settings 필드로 읽음)
        override = self.settings.tau_overrides().get(source_key)
        # 소스를 추가하면 yaml thresholds에도 함께 등록한다 (기본값 없음 — 누락은 설정 오류)
        return override if override is not None else self.config.retrieval.thresholds[source_key]
```

Spring Boot는 `status == "NO_CONTEXT"` 수신 시 SSE `error` 이벤트 없이
UI 전용 메시지를 `done` 이벤트와 함께 전달한다.

τ 기본값은 `configs/rag.yaml`에서 source_key별로 선언한다:

```yaml
retrieval:
  top_k: 8  # E2 확정 (2026-11-18, eval/results/E2/decision.md)
  thresholds:
    langchain_v03: 0.29    # E1 확정 (2026-11-18), 전략 C 재보정에서도 같음 (2026-11-30)
    langchain_v1x: 0.3687  # 전략 C 인덱스로 재보정 (2026-11-30, E1 0.34)
```

운영 환경 오버라이드 (.env, 선택 — 설정하지 않으면 yaml 값):

```dotenv
# TAU_LANGCHAIN_V03=<value>
# TAU_LANGCHAIN_V1X=<value>
```

## Consequences

**장점**
- LLM 호출 없이 빠른 응답 (< 50ms)
- 할루시네이션 구조적 차단 — 근거 없는 답변 생성 불가
- 운영 비용 절감 (LLM API 호출 감소)

**단점 / 트레이드오프**
- τ 값이 너무 높으면 정상 질의도 NO_CONTEXT → 사용자 경험 저하
- τ 값이 너무 낮으면 무관한 문서로 답변 생성 → 초기 조정 필요
- 임계값은 임베딩 모델 교체 시 재교정 필요

**τ 선정 근거**
- E1(2026-11-18, `eval/results/E1/analysis.md`): `langchain_v03` **0.29**, `langchain_v1x` **0.34**. `eval/decision_rules.md` §3(`eval-v1` 고정): FPR_NC ≤ 0.05를 만족하는 τ 중 F1_NC 최대 구간의 중간값.
- 정상 질문 오차단(FPR_NC)은 0/20 · 1/20으로 기준을 지켰다. 범위 밖 질문 처리율(Recall_NC)은 4/9 · 5/9로 합격선(8/9)에 미달했다.
  - LangChain과 무관한 질문은 모두 차단됐다. 통과한 것은 LangChain 용어가 섞인 근접 사례이고, 유사도가 정상 질문 하위권과 겹쳐 τ 하나로는 구분할 수 없다.
  - 8/9를 맞추려고 τ를 올리면 정상 질문 오차단이 20~25%가 된다. 사전 규칙과 성능 우선 원칙에 따라 올리지 않는다.
  - 근접 사례는 생성 단계 근거 부족 판정(`LLM_ABSTAIN`, 정책서 §5.4)이 두 번째로 거른다. 2단계 방어 측정은 E1 분석 §4.
- 재보정(2026-11-30, `eval/results/R12/analysis.md`): E1은 전략 B 인덱스로 쟀고 서비스는 E2 이후 전략 C를 쓴다. 같은 규칙으로 서비스 인덱스에서 다시 정해 `langchain_v03` 0.29(변화 없음), `langchain_v1x` **0.3687**(Recall_NC 4/9 → 5/9, FPR_NC 1/20 유지). 범위 밖 처리율은 여전히 미달이다.
- 이전의 0.5("E1 확정값")와 0.30(개발용)은 측정 근거가 없던 값이다.
- source_key 추가 시 E1 동일 프로토콜로 개별 교정 필요

**관련 ADR**
- ADR-003: SSE 중계 (`NO_CONTEXT` 이벤트 흐름)
- ADR-004: 컬렉션 격리 (어느 컬렉션의 유사도인지 명확)

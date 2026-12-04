# 테스트 계획서

> **최종 수정일:** 2026-12-05

---

## 1. 테스트 원칙

| 원칙 | 내용 |
| --- | --- |
| 단위 테스트 우선 | DocumentChunker 전처리 규칙·버전 격리 검색·인용 검증·NO_CONTEXT 임계값 판정은 **단위 테스트를 먼저 작성**한다 |
| 설명 가능성 | AI가 생성한 코드도 테스트가 통과해야 한다. PR마다 바뀐 동작의 테스트를 함께 둔다 |
| 격리 | 외부 API(OpenAI) 호출은 `ai-server/tests/`의 테스트 대역(`FakeEmbedder`·`FakeGenerator`·`FakeCompletions` 등)으로 격리한다. 실제 API를 부르는 테스트는 `llm`·`eval` 표시로 CI에서 뺀다. backend 테스트는 ai-server를 `AiServerStub`(`support/AiServerStub.java`, reactor-netty 로컬 서버)으로, PostgreSQL을 Testcontainers로 대체한다 |
| 재현성 | 확률적 동작이 있는 테스트는 시드를 고정하거나 결정적 경로만 검증한다 |
| 실패 기록 | 실패한 테스트도 PR에서 `skip` 처리하지 않고 해결한 뒤 병합한다. 실행 환경이 없어 건너뛰는 테스트(`llm`·`eval` 표시, `TEST_DATABASE_URL`이 없을 때의 `ai-server/tests/integration/`)만 예외다 |

---

## 2. 단위 테스트 (8.1-x, 단위 테스트 우선 대상)

> 인터페이스 계약 테스트(`docs/specs/interfaces.md`)와 겹치지 않도록 비즈니스 로직에 집중한다.
> 적용 범위: FastAPI ai-server (Python pytest, `ai-server/tests/unit/`), Spring Boot backend (JUnit 5, `backend/contextq/src/test/java/com/r1nn/contextq/`)

### 8.1-1: `DocumentChunker` 전처리 규칙 검증

| 항목 | 내용 |
| --- | --- |
| **목적** | 세 전략(A/B/C)이 각각의 계약 불변식을 만족하는지 검증 |
| **관련** | `interfaces.md` > DocumentChunker·§6.4, `docs/experiments/protocol.md` > 실험 E2 |
| **테스트** | `ai-server/tests/unit/test_chunking.py` |

**검증 케이스**

| 케이스 | 조건 | 기대 결과 |
| --- | --- | --- |
| 빈 문서 | `document.sections = ()` | `ChunkingError` 발생, 빈 리스트 반환 금지 |
| 작은 섹션 (전략 A·B) | 섹션 본문이 `chunk_size` 미만 | 청크 1개, 본문·`heading_path`·`line_start`·`line_end`가 섹션과 같음 |
| 섹션 경계 (전략 A·B) | 섹션 2개 | 청크가 섹션을 넘지 않음, 한 청크의 `heading_path`는 하나 |
| 라인 범위 전파 (전략 A·B) | 섹션 원문 라인 120부터 | 그 섹션의 모든 청크가 `120 ≤ line_start ≤ line_end ≤ 섹션 끝 줄` |
| 코드 블록 보존 (전략 C) | 청크 상한보다 긴 코드 펜스 포함 | 코드 펜스가 한 청크에 완전히 포함됨 (`splits_code_fence` 거짓) |
| 헤더 묶음 (전략 C) | `##` 아래 `###` 하위 섹션 | `###` 섹션이 상위 `##` 청크로 묶임 |
| 최소 크기 | 모든 전략 | 보이는 글자 50자 미만 청크 없음, 작은 조각은 앞·뒤 청크에 병합 |

**불변식 검증** (`interfaces.md` §6.4에서 발췌)

```python
chunks = chunker.chunk(document)

# 빈 결과 대신 ChunkingError를 던지므로 청크는 1개 이상이다.
assert len(chunks) >= 1
# 라인 범위는 원문 파일 기준이고 뒤집히지 않는다.
assert all(c["line_start"] <= c["line_end"] for c in chunks)
```

### 8.1-2: `Retriever` source_key 격리 검증

| 항목 | 내용 |
| --- | --- |
| **목적** | 요청 `source_key`의 ACTIVE run 컬렉션만 조회하는지, 카탈로그·포인터 오류를 계약된 예외로 바꾸는지 검증 |
| **관련** | `interfaces.md` > Retriever·§5·§6, ADR-004 (run 컬렉션·활성 포인터), `docs/experiments/protocol.md` > 실험 E1 |
| **테스트** | `ai-server/tests/unit/test_retrieval_search.py`, `test_retrieval_pointers.py` |

**검증 케이스**

| 케이스 | 조건 | 기대 결과 |
| --- | --- | --- |
| 올바른 source_key | `retrieve(query, "langchain_v03", top_k=8)` | 그 소스 ACTIVE run 컬렉션(`{source_key}_run{id}`)만 조회, 반환 청크 전부 `source_key = "langchain_v03"` |
| 다른 run 청크 혼입 | 결과 청크의 `source_key`·`version`·`ingest_run_id`가 요청 run과 다름 | 그 청크를 폐기하고 ERROR 로그 (INV-02) |
| 카탈로그에 없는 source_key | `source_key="langchain_v2x"` | `SourceNotFoundError` (→ 404 `SOURCE_NOT_FOUND`) |
| 비활성 소스 | `enabled = false` | `SourceUnavailableError` (→ 409 `SOURCE_UNAVAILABLE`) |
| 포인터·컬렉션 없음 | ACTIVE 포인터 없음 또는 그 컬렉션 없음 | `IndexNotActiveError` (→ 503 `INDEX_NOT_ACTIVE`) |
| 임베딩 모델 불일치 | 컬렉션·청크 모델 ≠ 질의 모델 | `EmbeddingModelMismatchError` (→ 500 `EMBEDDING_MODEL_MISMATCH`, INV-03) |
| 입력 경계 | 빈 질의, `top_k=0`·`top_k=21` | `ValueError` (`interfaces.md` §6.1 `1 ≤ top_k ≤ 20`) |

**불변식 검증**

```python
chunks = retriever.retrieve(query, source_key, top_k)

# 반환 순서: 유사도 내림차순
assert all(chunks[i]["similarity"] >= chunks[i + 1]["similarity"]
           for i in range(len(chunks) - 1))
# source_key 오염 없음
assert all(c["source_key"] == source_key for c in chunks)
# top_k 초과 없음 (2차 검증 폐기로 더 적을 수 있음)
assert len(chunks) <= top_k
```

### 8.1-3: NO_CONTEXT 임계값 판정

| 항목 | 내용 |
| --- | --- |
| **목적** | top-1 similarity < τ이면 생성 LLM을 부르지 않고 `NO_CONTEXT`로 끝나는지 검증 (INV-07) |
| **관련** | ADR-008 (τ 결정), `policy.md` §5.3·§5.4, `docs/experiments/protocol.md` > 실험 E1 |
| **테스트** | `ai-server/tests/unit/test_retrieval_threshold.py`, `test_pipeline_single.py` |

**검증 케이스**

| 케이스 | top-1 similarity | τ | 기대 결과 |
| --- | --- | --- | --- |
| 범위 내 질문 | 0.31 | 0.30 | 통과, 생성 LLM 호출 |
| 경계값 (동치) | 0.30 | 0.30 | 통과 (`≥ τ`), 생성 LLM 호출 |
| 범위 외 질문 | 0.2999 | 0.30 | `LOW_SIMILARITY`, 생성 LLM 미호출 |
| 검색 결과 없음 | — | 0.30 | `LOW_SIMILARITY`, 생성 LLM 미호출 |

- 운영 τ는 source_key별 값이다: `langchain_v03` 0.29 · `langchain_v1x` 0.3687 (`ai-server/configs/rag.yaml`, `policy.md` §5.3).

**검증 방법**: 테스트 대역 `FakeGenerator`의 호출 기록으로 생성 LLM 호출 여부를 단언.

```python
generator = FakeGenerator(FakeStream(["x"]))
meta, done = await run(FakeSearcher(low_score_chunks), generator)

assert generator.calls == []  # INV-07: 생성 LLM 호출 0회
assert meta["noContext"] is True and meta["sources"] == []
assert (done["status"], done["statusReason"]) == ("NO_CONTEXT", "LOW_SIMILARITY")
```

### 8.1-4: 인용 검증 — 출처 순번과 범위 밖 인용

| 항목 | 내용 |
| --- | --- |
| **목적** | 답변의 인용 번호가 `meta.sources`의 순번 범위 안에 있는지, 범위 밖 번호가 기록되는지 검증 (INV-08) |
| **관련** | `api-spec.md` 부록 B(`meta.sources[].rank`, `done.invalidCitations`, `done.compareResult`), `policy.md` §5.5·§5.6, `rag-pipeline.md` §5.3 |
| **테스트** | `ai-server/tests/unit/test_pipeline_single.py`(출처 rank), `test_pipeline_answer_checks.py`(범위 밖 인용·코드 안 괄호), `test_pipeline_compare.py`(비교 모드 후처리) |

**검증 케이스**

| 케이스 | 조건 | 기대 결과 |
| --- | --- | --- |
| 출처 순번 | 단일 모드, 컨텍스트 청크 n개 | `meta.sources[].rank`가 컨텍스트 순서대로 1..n |
| 범위 밖 인용 | 단일 모드 본문에 `[n+1]` | `done.invalidCitations`에 n+1 기록, 코드 펜스 안 `arr[0]`은 인용 아님 |
| 비교 모드 번호 | A측 k개·B측 m개 | `meta.sources[].rank`가 `A1..Ak`·`B1..Bm`, 근거 없는 측 출처는 없음 |
| 비교 모드 후처리 | 없는 번호·반대 측 번호·한쪽 인용만 있는 변경점 | 인용 배열·본문에서 제거하고 `done.invalidCitations`에 기록, 그 변경점은 폐기 |
| `meta` SSE 이벤트 | 스트리밍 모드 | `meta.sources`의 `headingPath` 형식이 계층 경로 패턴 준수 |

### 8.1-5: Spring Boot JWT 발급·회전·재사용 탐지

| 항목 | 내용 |
| --- | --- |
| **목적** | 발급·만료·회전·재사용 탐지 로직이 정책대로 동작하는지 검증 |
| **관련** | `policy.md` §1.2 로그인·토큰, `api-spec.md` §1.2·§1.3·부록 C.2·부록 D.1 |
| **테스트** | `auth/service/JwtProviderTest`, `auth/service/RefreshTokenServiceTest`, `auth/controller/RefreshControllerTest`, `global/config/SecurityConfigTest` |

**검증 케이스**

| 케이스 | 조건 | 기대 결과 |
| --- | --- | --- |
| 정상 발급 | 로그인 성공 | Access(JWT HS256, 30분, `expiresIn` 1800)는 응답 바디, Refresh는 `devdocs_rt` 쿠키(패밀리 7일 절대 만료) |
| Refresh 회전 | `POST /api/v1/auth/refresh` | 새 Access + 새 `devdocs_rt`, 직전 Refresh는 `USED`. 이미 발급된 Access는 만료까지 유효(무상태 검증) |
| 유예 내 재제출 | 회전 후 5초 안에 직전 Refresh 재제출 | `AUTH_REFRESH_CONFLICT` 409, 상태 변경 없음 |
| Refresh 재사용 | 5초 유예 이후 직전 Refresh 재제출 | `AUTH_REFRESH_REUSED` 401, 그 패밀리 전체 `REVOKED`, 쿠키 삭제 |
| 만료 Access | TTL + 시계 오차 30초 경과 후 보호된 API 호출 | `AUTH_TOKEN_EXPIRED` 401 |
| 위조 서명 | 다른 키로 서명했거나 형식이 깨진 JWT | `AUTH_TOKEN_INVALID` 401 |

### 8.1-6: 비로그인 세션 카운터 — 5회 제한

| 항목 | 내용 |
| --- | --- |
| **목적** | 쿠키 기반 게스트 세션이 5회 초과 시 올바르게 차단되는지 검증 |
| **관련** | `policy.md` §1.3 비로그인(게스트) 이용, `api-spec.md` §0.7·부록 D.3 |
| **테스트** | `chat/service/GuestSessionServiceTest`, `chat/controller/GuestChatStreamTest` |

**검증 케이스**

| 케이스 | 조건 | 기대 결과 |
| --- | --- | --- |
| 5회 이내 | 1~5회 질문 | 정상 응답 |
| 6번째 요청 | 동일 세션 쿠키로 6번째 | `429 GUEST_QUOTA_EXCEEDED`, 한도 초기화 없음 |
| 세션 없음 | 쿠키 없이 첫 질문 | `devdocs_sid` 쿠키 발급 + 사용 1회 |
| 만료·모르는 쿠키 | 만료됐거나 DB에 없는 쿠키로 질문 | 새 세션 발급, 정상 응답 |
| 환불 | `meta` 전에 서버 측 원인으로 실패 | 1회 환불. NO_CONTEXT·`meta` 뒤 실패는 환불 없음 |
| IP당 신규 세션 | 한 IP에서 1시간 안에 31번째 신규 세션 | `429 GUEST_SESSION_LIMIT` |

---

## 3. 통합 테스트 (8.2-x)

> 자동 테스트는 서비스 경계를 대역으로 검증한다: backend는 Testcontainers PostgreSQL + `AiServerStub`, ai-server는 FastAPI 테스트 클라이언트 + 테스트 대역(Chroma는 임시 디렉터리). 두 서버 사이 SSE는 양쪽 계약 테스트가 같은 `contracts/sse-events.schema.json`을 읽어 맞춘다.
> 세 서비스를 함께 띄운 흐름(nginx·backend·ai-server·PostgreSQL, 실제 OpenAI)은 자동화하지 않았다. 로컬 전체 스택(`make up`)에서 QA 회차로 확인했고, 결과는 `eval/qa/round1.md`~`round5.md`(체크리스트 `eval/qa/checklist.md`)에 있다. 각 항목의 **QA**는 그 확인 항목이다.

### 8.2-1: Spring Boot → FastAPI 타임아웃 처리

| 항목 | 내용 |
| --- | --- |
| **목적** | ai-server 연결·응답이 늦을 때 backend가 정해진 오류 코드로 끝내는지 확인 |
| **관련** | `api-spec.md` §3.1(스트림 전 에러·스트림 후 `error` 이벤트 표)·부록 A, `policy.md` §2.1 |
| **자동 테스트** | `infra/aiserver/AiServerChatClientTest`(`slowHeadersTimeOut`·`refusedConnectionIsUnavailable`), `chat/controller/ChatStreamControllerTest`(`firstEventTimeoutFailsWithUpstreamTimeout`·`idleTimeoutAfterTokensIsPartial`), `chat/controller/CompareStreamControllerTest`(`silentUpstreamAfterMetaEndsAsUpstreamTimeout`) |
| **QA** | QA-SV-09 (ai-server 중지 상태 질문 → 503 `AI_UNAVAILABLE`, 게스트 환불). 시간 초과 경로는 자동 테스트로만 확인 |

**합격 조건**

| 상황 | 기대 결과 |
| --- | --- |
| 연결 3초 실패 | 일반 JSON `503 AI_UNAVAILABLE`, 메시지 `FAILED`, 게스트 1회 환불 |
| 응답 헤더 15초 초과 | 일반 JSON `504 UPSTREAM_TIMEOUT` |
| 200 뒤 첫 이벤트 15초 초과 | `error` `UPSTREAM_TIMEOUT`(`partial=false`), 메시지 `FAILED(UPSTREAM_TIMEOUT)` |
| 이벤트 간격 30초 초과 | `error` `UPSTREAM_TIMEOUT`, 토큰 ≥ 1이면 `PARTIAL(UPSTREAM_IDLE_TIMEOUT)` |

### 8.2-2: ai-server 오류 응답 전달

| 항목 | 내용 |
| --- | --- |
| **목적** | ai-server가 스트림 전 오류를 줄 때 backend가 계약된 코드만 전달하고 내부 정보를 숨기는지 확인 |
| **관련** | `api-spec.md` §0.4(`INTERNAL_ERROR`·`INTERNAL_UNAUTHORIZED`)·§3.1 스트림 전 에러 |
| **자동 테스트** | `infra/aiserver/AiServerChatClientTest`(`preStreamErrorKeepsAiServerCode`·`nonJsonErrorHasNoCode`), `chat/controller/ChatStreamControllerTest`(`preStreamRejectionIsJsonAndStoredAsFailed`·`internalErrorBeforeMetaBecomesAiUnavailable`), `common/error/GlobalExceptionHandlerTest`(`unexpectedErrorHidesInternals`) |
| **QA** | — (자동 테스트로 확인) |

**합격 조건**

| ai-server 응답 | 브라우저 응답 |
| --- | --- |
| 스트림 전 `SOURCE_NOT_FOUND`·`SOURCE_UNAVAILABLE`·`INDEX_NOT_ACTIVE`·`AI_BUSY`·`EMBEDDING_MODEL_MISMATCH` | 같은 코드·HTTP 상태 그대로 (일반 JSON) |
| 그 밖의 스트림 전 오류(`INTERNAL_ERROR`·`INTERNAL_UNAUTHORIZED`·`INVALID_REQUEST`·JSON 아님) | `503 AI_UNAVAILABLE` |
| 스트림 중 `error` `INTERNAL_ERROR`·`INTERNAL_UNAUTHORIZED` | `error` `AI_UNAVAILABLE` |

- 응답에 스택 트레이스·ai-server 경로가 포함되지 않는다. 메시지는 `FAILED`로 저장하고 `status_reason`에 ai-server 코드를 남긴다.

### 8.2-3: 스트림 도중 클라이언트 연결 해제

| 항목 | 내용 |
| --- | --- |
| **목적** | 단일 모드 SSE 스트리밍 도중 클라이언트가 연결을 끊을 때 취소가 LLM 스트림까지 전파되는지 확인 |
| **관련** | `api-spec.md` §3.1, ADR-003 (SSE), `policy.md` §2.3, `rag-pipeline.md` §3.6 |
| **자동 테스트** | backend `chat/service/RelayCancelTest`, `chat/service/CompareDetachTest`; ai-server `test_api_stream_cancel.py`, `test_pipeline_single.py`(`test_closing_the_event_stream_closes_the_llm_stream`) |
| **QA** | QA-CHAT-11 (첫 token 뒤 연결 끊기 → `PARTIAL(CLIENT_ABORTED)`), QA-SV-12 |

**시나리오**

1. 단일 모드 스트리밍 시작 후 `token` 이벤트 수신 직후 클라이언트 연결 강제 종료
2. backend 저장 상태와 ai-server LLM 스트림 종료 여부 확인

**합격 조건**

- backend가 ai-server 구독을 해제하고 메시지를 `PARTIAL(CLIENT_ABORTED)`(토큰 ≥ 1) 또는 `FAILED(CLIENT_ABORTED)`(토큰 0)로 저장한다.
- ai-server가 응답 작업 취소(Python `GeneratorExit`) 시 OpenAI 스트림을 닫는다. 프로세스가 계속 LLM 토큰을 소비하지 않는다.
- 비교 모드는 취소를 전파하지 않고 끝까지 처리해 저장한다 (`api-spec.md` §3.1 비교 모드 규칙).

### 8.2-4: FastAPI ↔ Chroma 연결 — 컬렉션 없음 처리

| 항목 | 내용 |
| --- | --- |
| **목적** | 요청한 source_key의 ACTIVE 컬렉션이 Chroma에 없을 때 적절한 에러가 반환되는지 확인 |
| **관련** | `interfaces.md` `IndexNotActiveError`, `api-spec.md` §3.1·§6.1 |
| **자동 테스트** | ai-server `test_retrieval_search.py`(`test_missing_collection_is_index_not_active`), `test_retrieval_pointers.py`; backend `infra/aiserver/AiServerChatClientTest`(`preStreamErrorKeepsAiServerCode`) |
| **QA** | — (자동 테스트로 확인) |

**시나리오**: `langchain_v03` ACTIVE 포인터가 가리키는 컬렉션 없이 `sourceKey=langchain_v03` 요청

**합격 조건**: `503 INDEX_NOT_ACTIVE` 반환 (ai-server 스트림 전 오류를 backend가 그대로 전달).

### 8.2-5: 인덱스 교체 중 조회 무중단

| 항목 | 내용 |
| --- | --- |
| **목적** | 운영 중 활성 run 교체 시 진행 중인 쿼리가 에러 없이 완료되는지 확인 |
| **관련** | ADR-004 (run 컬렉션·활성 포인터), ADR-005 (오프라인 빌드·스냅샷), `policy.md` §2.1·§4.5·§11 |
| **자동 테스트** | ai-server `test_retrieval_search.py`(`test_request_keeps_the_run_resolved_at_start`), `test_retrieval_pointers.py`(포인터 캐시 30초·`invalidate` 즉시 반영), `test_activation.py` |
| **QA** | 실행 기록 없음 — EC2 1차 배포 뒤 스냅샷 복원·활성화 때 확인 |

**시나리오**

1. 질문 요청 10개를 비동기로 전송
2. 2번째 요청 직후 `make activate-index RUN=<id>` 실행 (포인터 교체 + `POST /internal/v1/index/reload`)
3. 모든 응답 결과 수집

**합격 조건**: 10개 요청 모두 정상 종결. 각 요청은 시작 시 확정한 run으로 끝까지 조회하고, reload 뒤 새 요청은 새 run(`meta.ingestRunId`)으로 응답한다. 교체 전후 60초 구간 요청 실패 0건(`policy.md` §11).

### 8.2-6: SSE 이벤트 순서 및 스키마 검증

| 항목 | 내용 |
| --- | --- |
| **목적** | `meta → token* → done` 순서와 각 이벤트의 JSON 스키마가 명세와 일치하는지 확인 |
| **관련** | `api-spec.md` 부록 B, 계약 파일 `contracts/sse-events.schema.json` |
| **자동 테스트** | ai-server `tests/contract/test_sse_contract.py`, `test_api_chat_stream.py`(`test_streams_contract_valid_events`); backend `contract/SseContractTest`, `contract/ChatRelayContractTest` |
| **QA** | QA-CHAT-01·QA-CHAT-04·QA-CMP-01 |

**합격 조건**

| 조건 | 검증 항목 |
| --- | --- |
| 이벤트 순서 | 첫 이벤트 = `meta`, 마지막 이벤트 = `done` 또는 `error`, 중간 이벤트 모두 `token` |
| `meta` 스키마 | `requestId`, `sourceKey`, `noContext`, `sources[].rank`·`headingPath`·`permalink`·`siteUrl`·`similarity`. 브라우저 쪽은 `conversationId`·`messageId` 필수 |
| `token` 스키마 | `t: string` 필드 존재 |
| `done` 스키마 | `status`, `latency` 객체(`rewriteMs`·`embedMs`·`retrieveMs`·`ttftMs`·`totalMs`) |
| 필드 표기 | camelCase만 허용 (snake_case 필드는 계약 위반) |
| NO_CONTEXT 경로 | `meta(noContext=true, sources=[]) → done(status: "NO_CONTEXT", statusReason: "LOW_SIMILARITY")` 순서로 2개 이벤트 반환 |

### 8.2-7: 비로그인 5회 제한 — E2E 흐름

| 항목 | 내용 |
| --- | --- |
| **목적** | Spring Boot 세션 카운터와 429 차단이 실제 HTTP 흐름에서 동작하는지 확인 |
| **관련** | `policy.md` §1.3, `api-spec.md` §3.1, 8.1-6 단위 테스트와 연동 |
| **자동 테스트** | `chat/controller/GuestChatStreamTest`(`sixthQuestionIsRejected`) |
| **QA** | QA-USE-02, QA-SV-02 |

**시나리오**: 비로그인 쿠키로 `POST /api/v1/chat/stream` 6회 연속 호출

**합격 조건**: 1~5회 `200 OK`(SSE), 6회 `429 GUEST_QUOTA_EXCEEDED`.

### 8.2-8: 로그인·로그아웃 전체 흐름

| 항목 | 내용 |
| --- | --- |
| **목적** | 회원가입 → 로그인 → 질문 → 로그아웃 → 토큰 갱신 차단 흐름 E2E |
| **관련** | `api-spec.md` §1.1~§1.4, `policy.md` §1.2 로그아웃 |
| **자동 테스트** | `auth/controller/SignupControllerTest`, `auth/controller/LoginControllerTest`, `auth/controller/RefreshControllerTest`(`logoutIsIdempotentAndClearsCookie`) |
| **QA** | QA-AUTH-17, QA-SEC-02 |

**합격 조건**: 로그아웃 200(쿠키 `Max-Age=0`) 후 `POST /api/v1/auth/refresh` 호출 시 `401 AUTH_REFRESH_INVALID` 반환. 로그아웃 전에 받은 Access 토큰은 만료(최대 30분)까지 유효하다 — 무상태 검증의 트레이드오프(`api-spec.md` §1.4).

### 8.2-9: 비교 모드 — 버전 양쪽 동시 질문

| 항목 | 내용 |
| --- | --- |
| **목적** | 비교 모드 `POST /api/v1/chat/stream`(`mode=COMPARE`)이 sourceKeyA·sourceKeyB 각각 검색하고 Structured Outputs로 결과를 반환하는지 확인 |
| **관련** | `api-spec.md` §3.1 비교 모드 규칙·§6.1·부록 B.2·B.4, ADR-010, `planning.md` 비교 모드 |
| **자동 테스트** | backend `chat/controller/CompareStreamControllerTest`, `contract/ChatRelayContractTest`(`relayedCompareStreamSatisfiesClientContract`); ai-server `test_pipeline_compare.py`, `test_api_chat_stream_compare.py` |
| **QA** | QA-CMP-01~05 |

**합격 조건**

- `done.compareResult`에 `version_a`·`version_b`·`changes`가 존재하고 계약 스키마(`contracts/sse-events.schema.json`)를 통과
- 출처 rank는 A측 `A1…`, B측 `B1…`이고 각 측 답변은 해당 sourceKey 컬렉션의 청크에 기반함
- 한쪽 top-1 < τ이면 그 측은 `no_evidence=true`·`changes=[]`, 나머지 측 응답은 정상 반환(`done` COMPLETED). 양쪽 모두 미달이면 `done` NO_CONTEXT
- 비교 모드는 token 이벤트 없이 `meta → done` 이벤트로 완료

### 8.2-10: NO_CONTEXT 경로 E2E

| 항목 | 내용 |
| --- | --- |
| **목적** | 범위 밖 질문(Q-oos 유형)에서 LLM 미호출 및 안내 메시지 반환 흐름 E2E |
| **관련** | `docs/experiments/protocol.md` > 실험 E1, `docs/experiments/eval-scenarios.md` > OOS-001, 8.1-3 단위 테스트와 연동 |
| **자동 테스트** | ai-server `test_api_chat_stream.py`(`test_low_similarity_stream_over_http`); backend `chat/controller/ChatStreamControllerTest`(`noContextEndsPendingAsNoContext`) |
| **QA** | QA-CHAT-04 |

**시나리오**: OOS-001 (Django ORM 관련 질문) 전송, τ를 운영값(`ai-server/configs/rag.yaml`)으로 설정

**합격 조건**

- 생성 LLM 호출 0회 (INV-07)
- SSE 이벤트 순서: `meta(noContext=true, sources=[]) → done(status: "NO_CONTEXT")`
- HTTP 상태: `200 OK` (에러가 아님)

### 8.2-11: ai-server 장애 시 backend 응답

| 항목 | 내용 |
| --- | --- |
| **목적** | ai-server가 멈췄을 때 backend가 계약된 코드로 응답하고 메시지를 종결 상태로 남기는지 확인. Chroma는 ai-server에 내장(ADR-002)이라 별도 Chroma 프로세스 장애 경로는 없다 |
| **관련** | `api-spec.md` §3.1·§6.2·부록 A, `policy.md` §1.3 환불 규칙·§10.2 |
| **자동 테스트** | backend `chat/controller/ChatStreamControllerTest`(`upstreamCloseWithoutTerminalIsAiUnavailable`), `chat/controller/GuestChatStreamTest`(`aiServerRejectionRefundsAndStillSetsTheCookie`); ai-server `test_health.py` |
| **QA** | QA-SV-08·QA-SV-09 |

**합격 조건**

| 상황 | 기대 결과 |
| --- | --- |
| ai-server 중지 상태에서 질문 | `503 AI_UNAVAILABLE`, 회원 메시지 `FAILED`, 게스트 1회 환불 |
| 스트리밍 중 ai-server 종료 | `error` `AI_UNAVAILABLE`(`partial=true`) 1회, 메시지 `PARTIAL(AI_UNAVAILABLE)` |
| ACTIVE 컬렉션 없음·DB 장애 | `GET /internal/v1/health` 503 `status: "degraded"` |

---

## 4. 성능 테스트 (8.3-x)

> 모든 성능 측정은 EC2 t3.small 배포 환경에서 운영 인덱스(스냅샷 복원 완료) 상태에서 수행한다.

### 8.3-1: Retriever 응답 시간 (p95 ≤ 500ms)

| 항목 | 내용 |
| --- | --- |
| **목적** | Chroma 검색이 SLA를 만족하는지 확인 |
| **관련** | `interfaces.md` §6.3 성능 제약, `policy.md` §11, `docs/experiments/protocol.md` > 실험 E5 |

**측정 방법**: Q-ret에서 MEDIUM 난이도 10문항으로 각 50회 호출. `done` 이벤트의 `latency.retrieveMs`(검색)와 `latency.embedMs`(질의 임베딩)로 측정 — `interfaces.md` §6.3의 500ms는 임베딩 포함 값이다.

**합격 조건**:

| 지표 | 목표 |
| --- | --- |
| 평균 | ≤ 200ms |
| p95 | ≤ 500ms |

### 8.3-2: EmbeddingClient 단일 텍스트 응답 시간 (p95 ≤ 200ms)

| 항목 | 내용 |
| --- | --- |
| **목적** | OpenAI embedding 호출 지연이 TTFT 병목이 되지 않는지 확인 |
| **관련** | `interfaces.md` §6.3 성능 제약 |

**측정 방법**: 100~500 토큰 텍스트 20개로 각 20회 단독 호출. `latency.embedMs`로 측정.

**합격 조건**:

| 지표 | 목표 |
| --- | --- |
| p95 | ≤ 200ms |

> 이 목표치는 OpenAI 네트워크 조건에 따라 변동이 크다. 측정값을 보고하고 이상치는 한계로 명시한다.

### 8.3-3: TTFT (첫 토큰 응답 시간)

> `docs/experiments/protocol.md` > 실험 E5와 동일 절차. 20회 측정, EC2 t3.small.

**합격 조건** (`policy.md` §11):

| 지표 | 목표 |
| --- | --- |
| p50 | ≤ 3초 |
| p95 | ≤ 5초 |

---

## 5. 보안 테스트 (8.4-x)

### 8.4-1: 비인증 접근 차단

**시나리오**: JWT 없이 보호된 모든 엔드포인트 호출.

**합격 조건**: `401 AUTH_TOKEN_MISSING` 반환. 예외는 `GET /actuator/health`(nginx 밖에서는 `/healthz`), API 문서(`/v3/api-docs/**`·`/swagger-ui/**`, `policy.md` §9.1), `POST /api/v1/auth/signup`·`login`·`refresh`·`logout`, `GET /api/v1/sources`, `POST /api/v1/chat/stream`(게스트 쿠키)뿐이다 (`api-spec.md` §0.6).

**자동 테스트**: `global/config/SecurityConfigTest`(`missingTokenIsAuthTokenMissing`·`healthIsPublicAndUp`)

### 8.4-2: JWT 서명 위조 차단

**시나리오**: 서명 부분(`signature`)을 임의 문자열로 변경한 JWT, `alg: none`, 같은 서명에 `role`만 바꾼 JWT로 API 호출.

**합격 조건**: `401 AUTH_TOKEN_INVALID` 반환. 응답에 스택 트레이스가 포함되지 않는다.

**자동 테스트**: `auth/service/JwtProviderTest`(`tokenSignedWithAnotherKeyIsInvalid`·`malformedTokenIsInvalid`), `global/config/SecurityConfigTest`(`forgedTokenOnMeIsAuthTokenInvalid`)

### 8.4-3: 에러 응답에 내부 정보 미포함

**시나리오**: 존재하지 않는 엔드포인트·잘못된 파라미터·의도적인 500 오류로 여러 에러 유도.

**합격 조건**: 응답 바디는 공통 오류 형식(`api-spec.md` §0.3)이고 스택 트레이스, SQL 쿼리, 서버 내부 경로, Chroma 컬렉션명, OpenAI API 키 패턴이 포함되지 않는다.

**자동 테스트**: `common/error/GlobalExceptionHandlerTest`(`unexpectedErrorHidesInternals`·`unsupportedMethodIsInvalidRequestWith405`)

### 8.4-4: 비밀번호 해시 형식 검증

**시나리오**: 회원가입 후 PostgreSQL에서 `app.users.password_hash` 직접 확인.

**합격 조건**: BCrypt cost 10 형식(`$2a$10$...`)이다 (`policy.md` §1.1). 평문이나 MD5/SHA 형식이 아니다.

**자동 테스트**: `auth/service/SignupServiceTest`(`storesNormalizedEmailAndBcryptHash`)

### 8.4-5: 비로그인 연속 요청 — 한도 429 반환

**시나리오**: 비로그인 세션으로 6번째 요청.

**합격 조건**: `429 GUEST_QUOTA_EXCEEDED` 반환 (`api-spec.md` §0.4·§0.7). `Retry-After`는 `AUTH_LOCKED`·`RATE_LIMITED`에만 붙는다.

---

## 6. 인수 기준 체크리스트 (8.5-x)

`docs/specs/sdd.md` 각 기능의 인수 기준을 릴리즈 전에 점검하는 목록이다. 상태는 ✅(근거 파일·절) 또는 ⬜(남은 작업)로 적는다. QA 항목 결과는 `eval/qa/round5.md`(릴리즈 전 회귀 점검, 로컬 전체 스택) > 항목별 결과에 있다.

### 릴리즈 심사 인수 기준

| ID | 항목 | 확인 방법 | 상태 |
| --- | --- | --- | --- |
| 8.5-01 | 단일 모드 RAG 질문 응답 E2E 동작 | nginx 경유 `POST /api/v1/chat/stream`으로 LangChain v0.3 질문 → SSE `meta` → `token` → `done` 수신, `meta.sources` 존재 확인 | ✅ `eval/qa/round5.md` QA-CHAT-01 (`COMPLETED`, 출처 permalink 40자 SHA) |
| 8.5-02 | NO_CONTEXT 경로 동작 | 범위 밖 질문(Q-oos 유형) 전송 → `meta(noContext=true) → done(status: NO_CONTEXT)` 수신 | ✅ `eval/qa/round5.md` QA-CHAT-04, OOS-001은 두 소스 모두 τ 미만으로 차단(`eval/results/E1/analysis.md` §3.1) |
| 8.5-03 | v0.3·v1.x 컬렉션 분리 인덱스 EC2에 복원 | `make restore-index SNAPSHOT=…`로 두 소스 스냅샷 복원 → 복원 검증(청크 수·checksum·스모크, `policy.md` §4.4) 통과, `GET /internal/v1/health` 두 소스 `activeRun: true` | ⬜ EC2 1차 배포 뒤 스냅샷 복원 |
| 8.5-04 | 로그인·질문·히스토리 화면 EC2 배포 | EC2에서 접근 가능, 비로그인 5회 제한 동작 | ⬜ EC2 1차 배포 (로컬 전체 스택은 `eval/qa/round5.md` QA-USE-02·QA-HIST-01 통과) |
| 8.5-05 | E1 혼입률 측정 결과 (E1-N vs E1-C) 보고 | `eval/results/E1/` 결과 파일 존재, 혼입률 표 작성 | ✅ `eval/results/E1/analysis.md` §2 (Top-5 혼입률 E1-N 35.0% · E1-C 0%) |
| 8.5-06 | E2 청킹 전략 비교 결과 및 채택 전략 결정 | `eval/results/E2/decision.md` 커밋, Hit@5 비교표 존재 | ✅ `eval/results/E2/decision.md` 결정·전략 × K 비교 (전략 C, Top-K 8) |

### v1.0.0 릴리즈 인수 기준

| ID | 항목 | 확인 방법 | 상태 |
| --- | --- | --- | --- |
| 8.5-10 | 비교 모드 — sourceKeyA·B 동시 응답 | 비교 모드 API 호출 → `compareResult.version_a`·`version_b` 수신 | ✅ `eval/qa/round5.md` QA-CMP-01 (`meta` A·B 스냅샷, `done` `compareResult`, token 0) |
| 8.5-11 | E3 버전 오류율 비교 결과 (L0/L1/R1/R2) | `eval/results/E3/` 버전 오류율 비교표, κ 보고 | ⬜ E3 사람 표본 κ 기록 (비교표는 `eval/results/E3/analysis.md` §2, κ는 §4 사람 채점 전) |
| 8.5-12 | R2 버전 오류율 ≤ 20% (E3 목표) | `eval/results/E3/analysis.md` §2 조건별 VER | ✅ `eval/results/E3/analysis.md` §2 R2 5.0% (2/40, Claude 채점 기준) |
| 8.5-13 | TTFT p50 ≤ 3s, p95 ≤ 5s (E5) | `eval/results/E5/` 20회 측정 결과 | ⬜ EC2 1차 배포 뒤 E5 측정 |
| 8.5-14 | k6 부하 테스트 10 VU 오류율 < 1% (E6 S1) | `eval/results/E6/` k6 리포트 | ⬜ E6 k6 측정 |
| 8.5-15 | 동일 Q-shared 질문으로 R2 재실행 시 동일 버전 오류 판정 | `uv run python -m src.eval.e3 --runs 2`로 조건마다 2회 생성 → 1·2회차 자동 버전 검사 결과 비교 | ✅ `eval/results/E3/analysis.md` §3 (R2 자동 검출 1회차 0 · 2회차 0) |
| 8.5-16 | 비로그인 → 로그인 → 단일 질문 → 비교 모드 흐름 1회 무중단 완주 | 같은 흐름을 브라우저에서 끝까지 실행 | ✅ `eval/qa/round5.md` QA-CHAT-16 (질문 12회 기대 상태대로 종결, 화면 흐름 확인 — 로컬 전체 스택) |

---

## 7. CI/CD 검증 (8.6-x)

> 워크플로 파일은 `.github/workflows/`에 있다. PR 병합 조건은 `ci-gate.yml`의 `ci-gate` 잡이다.

| ID | 항목 | 트리거 | 합격 조건 |
| --- | --- | --- | --- |
| 8.6-01 | ai-server 정적 검사·테스트 (`ci-gate.yml` `rag` 잡) | PR → develop·main | `uv sync --locked`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy src`, `uv run pytest -q -m "not llm and not eval"` 통과. `tests/integration/`은 `TEST_DATABASE_URL`이 없어 건너뛴다 |
| 8.6-02 | backend 포맷·빌드·테스트 (`ci-gate.yml` `backend` 잡) | PR → develop·main | `./gradlew spotlessCheck`, `./gradlew build`(JUnit 단위·통합 테스트, Testcontainers PostgreSQL에 Flyway 마이그레이션 적용) 통과 |
| 8.6-03 | frontend 검사·테스트·빌드 (`ci-gate.yml` `frontend` 잡) | PR → develop·main | `npm ci`, `npm run lint`, `npm test`(Vitest), `npm run build` 통과 |
| 8.6-04 | 비밀값 커밋 방지 (`ci-gate.yml` `secret-scan` 잡) | PR → develop·main | gitleaks(`.gitleaks.toml`)가 커밋 이력 전체에서 비밀값을 찾지 못함 |
| 8.6-05 | 병합 게이트 (`ci-gate.yml` `ci-gate` 잡) | PR → develop·main | 8.6-01~04 잡 중 `failure`·`cancelled` 없음 (디렉터리가 없어 건너뛴 잡은 통과) |
| 8.6-06 | PR 형식 (`pr-lint.yml`) | PR 열기·수정·push | 제목 `<type>(<scope>): <subject>`, 브랜치명 `<type>/<issue>-<scope>-<summary>`, 본문 `Closes #N`·`Related to #N` 등 연결 이슈 (릴리즈·역병합 PR은 브랜치명·이슈 검사 생략) |
| 8.6-07 | 평가 로직 (`eval.yml`) | `eval` 라벨이 붙은 PR | `uv run python -m src.eval.run --check`(질문셋 검증), 평가 로직 테스트(`test_eval_questions.py`·`test_eval_metrics.py`·`test_eval_conditions.py`·`test_eval_run.py`) 통과 |
| 8.6-08 | 릴리즈 이미지 (`release.yml`) | main push, 수동 실행 | nginx(프론트 빌드 포함)·backend·ai-server 이미지를 40자 git SHA 태그로 GHCR에 푸시 |
| 8.6-09 | 운영 배포 (자동 아님) | 운영 서버에서 `infra/scripts/deploy.sh <git-sha>` | 이미지 pull 후 네 컨테이너 헬스체크 통과, 실패 시 롤백 명령 출력 (`docs/ops/deployment.md` §5.4) |

- PR 전 로컬 확인 명령은 `AGENTS.md` §7과 `docs/ai/prompts/40-review.md`를 따른다: ai-server `uv run ruff check --fix .`·`uv run mypy src`·`uv run pytest -q`, backend `./gradlew spotlessApply`·`compileJava`·`compileTestJava`, PR 전 `./gradlew spotlessCheck`·`./gradlew clean test`.
- 커버리지 임계값은 CI 게이트로 두지 않는다.

---

## 8. 테스트 환경

| 환경 | 용도 | 구성 |
| --- | --- | --- |
| 로컬 단위·통합 테스트 | 8.1-x·8.2-x 자동 테스트 | ai-server `uv run pytest -q` — OpenAI는 테스트 대역, Chroma는 임시 디렉터리, PostgreSQL 통합 테스트(`tests/integration/`, Alembic 마이그레이션 포함)는 `TEST_DATABASE_URL`을 줄 때만. `-m llm`·`-m eval`은 실제 API를 부르는 로컬 전용. backend `./gradlew clean test` — Testcontainers PostgreSQL(Docker 필요), ai-server는 `AiServerStub` |
| 로컬 전체 스택 | 통합 흐름·QA 회차(`eval/qa/`) | `make up`으로 nginx·backend·ai-server·PostgreSQL을 띄우고 `http://localhost`로 접근. ACTIVE run 6(`langchain_v03`)·run 10(`langchain_v1x`), 전략 C, 실제 OpenAI 호출. 긴 스트림이 필요한 항목은 `LLM_MOCK=true`(local 전용) |
| CI (GitHub Actions) | PR 자동 검사 | `ubuntu-latest`. 8.6-01~07 표의 명령. ai-server PostgreSQL 통합 테스트와 `llm`·`eval` 표시 테스트는 실행하지 않음 |
| EC2 t3.small | 성능·부하·배포 인수 테스트 | 운영 스냅샷 인덱스 복원 완료 상태. E5·E6 측정 시에만 실제 OpenAI 호출 |

---

## 미결정 사항

| # | 항목 | 상태 |
| --- | --- | --- |
| TP-1 | 8.3-2 EmbeddingClient p95 목표치 — EC2 환경에서 1차 측정 후 조정 가능 | 열림 — EC2 1차 배포 뒤 E5 측정에서 확인 |
| TP-2 | 8.1-2 `top_k=0` 처리 방식 — `ValueError` vs 빈 리스트 | 닫힘 — `ValueError` (`interfaces.md` §6.1 `1 ≤ top_k ≤ 20`, `ChromaRetriever.retrieve`, `test_retrieval_search.py` `test_rejects_invalid_input`) |
| TP-3 | 8.2-5 인덱스 교체 중단 없는 전환 전략 | 닫힘 — run 단위 컬렉션 + 활성 포인터 트랜잭션 교체(ADR-004, `policy.md` §4.5), 요청 시작 시 확정한 run으로 끝까지 조회(`interfaces.md` > Retriever 구현 노트) |
| TP-4 | 8.6-01 Python 커버리지 임계값 (80%) | 닫힘 — 커버리지 게이트를 두지 않는다. CI 합격 조건은 §7 테스트 통과다 (#337) |

---

## 변경 이력

| 버전 | 변경 내용 |
| --- | --- |
| v0.3 | §8.1-5 Access Token TTL 15분 → 30분 수정 |
| v0.4 | §8.1-4 인용 검증을 실제 계약(`meta.sources` rank, `done.invalidCitations`, 비교 모드 후처리) 기준으로 재작성 — 없는 `AnswerResult.cited_chunks` 참조 제거 (R-8-5) |
| v0.5 | 경로·오류 코드·SSE 필드·클래스 이름을 API 명세·인터페이스 명세·코드에 맞춤(`/auth/register` → `/auth/signup`, `POST /api/v1/chat` → `POST /api/v1/chat/stream`, 옛 오류 코드 → §0.4 코드, `latency_breakdown`·`heading_path`·token `content` → `latency`·`headingPath`·`t`), 타임아웃·장애·로그아웃·해시 형식 기대 결과를 명세대로 정정, 단위·통합 항목에 실제 테스트 파일 연결, TP-2·TP-3 정리. 없는 `docker-compose.test.yml`·WireMock·커버리지 80% 게이트를 지우고 §7 CI·§8 테스트 환경을 실제 워크플로·명령으로 다시 작성, 통합 항목에 QA 회차 확인 항목 연결, TP-4 정리. §6 인수 기준을 QA·평가 결과로 채우고 두 묶음 이름을 릴리즈 기준으로 변경 (#337) |

---

*end.*

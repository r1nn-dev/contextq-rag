# QA 3차 결과 — 서버 심층 점검

> 체크리스트: `eval/qa/checklist.md` §10 `QA-SV-01~23`. 요청을 하나씩 보내는 1~9장으로는 드러나지 않는 경합·장애·통신·비정상 입력을 점검했다. 결함·개선의 처리 위치는 이 결과를 근거로 정한다.

## 실행 환경

| 항목 | 값 |
| --- | --- |
| 스택 | 로컬 전체 스택(nginx·backend·ai-server·postgres), develop `20778f1` 기준 이미지 |
| 인덱스 | ACTIVE run 6(`langchain_v03`)·run 10(`langchain_v1x`) |
| 경로 | 모든 요청 nginx `http://localhost` 경유. 장애는 컨테이너 중지·재시작으로 만들었다 |
| 도구 | HTTP·SSE 호출 스크립트(동시 요청은 스레드를 같은 시점에 출발), `psql`, 컨테이너 로그. 도구는 저장소에 넣지 않았다 |
| 코드 리뷰 | backend와 ai-server·서버 간 통신을 나눠 독립적으로 읽고 의심 지점을 만들었다. 재현된 것만 결함으로 적고, 코드로만 확인한 것은 관찰로 적었다 |
| 조정 | 긴 스트림이 필요한 항목은 ai-server를 `LLM_MOCK=true`로, 일일 한도 항목은 backend를 `DAILY_QUOTA=3`으로 띄워 실행했고, 끝난 뒤 `false`·`100`으로 되돌린 것을 컨테이너 환경에서 확인했다 |

## 요약

| 판정 | 건수 |
| --- | --- |
| 통과 | 14 |
| 결함 | 6 (7건 — QA-SV-20에 2건) |
| 개선 | 1 |
| 미확인 | 2 |

- 경합(동시 질문·한도·스트림 자리·회원가입)과 장애(재시작·ai-server 중지)는 모두 통과했다.
- 결함 7건은 모두 입력 경계와 오류 처리에서 나왔다. 사용자에게 400이어야 할 요청이 500·503이 되거나, 문자 경계에서 데이터가 깨진다.

## 결함

| ID | 현상 | 재현 | 원인 (확인한 곳) | 처리 |
| --- | --- | --- | --- | --- |
| QA-SV-20 | 이어서 질문의 이력 2,000자 경계에 이모지가 걸리면 질문이 503 `AI_UNAVAILABLE`로 실패하고, 회원은 그 메시지가 이력 창에서 빠질 때까지 같은 대화의 이어서 질문이 모두 실패한다 | 게스트 `history`의 assistant `content`를 `"a"×1999 + 이모지`로 보내면 503. `"a"×1998 + 이모지`는 200 | backend가 이력을 UTF-16 단위 `substring(0, 2000)`으로 잘라 짝 없는 서로게이트가 남고, ai-server가 이를 400으로 거절한다. backend는 이를 `AI_UNAVAILABLE`로 바꾼다(`ChatStreamRequest.guestHistory`, `ChatMessageService.recentHistory`) | R-14-5 |
| QA-SV-20 | 대화 제목 40자 경계에 이모지가 걸리면 제목이 `?`로 끝난다 | 회원이 `"a"×39 + 😀abc`로 새 대화 → 목록·DB 제목 `aaa…a?` | 제목을 UTF-16 단위 `substring(0, 40)`으로 자른다(`Conversation.titleOf`). `rewrittenQuery` 200자 자르기도 같은 방식 | R-14-5 (위와 같은 원인) |
| QA-SV-18 | 회원 질문에 NUL 문자가 있으면 500 `INTERNAL_ERROR` | `"LangChain\u0000 체인 실행 방법?"` → 500. 게스트는 저장하지 않아 200 | PostgreSQL이 `0x00`을 거절(`invalid byte sequence for encoding "UTF8": 0x00`)하고 `DataIntegrityViolationException`이 공통 처리기에서 500이 된다. 질문 검증이 NUL을 거르지 않는다 | R-14-6 |
| QA-SV-19 | NBSP 등 공백 문자만 있는 질문이 400이 아니라 503 `AI_UNAVAILABLE` | 질문 `"   "`·`" …"` → 503. 일반 공백만 있는 질문은 400 | backend 검증(`QuestionText`, Java `strip`)은 NBSP를 공백으로 보지 않아 통과시키고, ai-server(유니코드 공백 기준)가 400으로 거절한다. backend가 이를 `AI_UNAVAILABLE`로 바꾼다 | R-14-6 |
| QA-SV-17 | `question`·`history.content`에 숫자·불리언을 보내도 400이 아니라 문자열로 바꿔 처리한다 | `"question": 123` → 200, 질문 `123` 저장. 게스트 `history.content: 123` → 200 | Jackson 기본 설정이 스칼라를 문자열로 바꾼다. API 명세 §3.1은 `content`가 문자열이 아니면 400이라고 적는다 | R-14-6 |
| QA-SV-21 | JSON API에 `Accept: application/xml`·`text/event-stream`을 보내면 500 `INTERNAL_ERROR`와 ERROR 로그 | `GET /api/v1/sources` + `Accept: application/xml` → 500 | `HttpMediaTypeNotAcceptableException` 처리기가 없어 예기치 않은 오류로 처리된다(`GlobalExceptionHandler`). 누구나 ERROR 로그를 쌓을 수 있다 | R-14-7 |
| QA-SV-22 | 프레임워크가 거절하는 경로의 응답이 계약과 다르다 | `/api/v1/sources;x=1` → 401 `AUTH_TOKEN_MISSING`, `/api/v1/sources%2Fx` → Tomcat HTML 400, 비로그인 상태의 없는 경로 → 401 | 오류 전달 경로(`/error`)가 인증 대상이라 방화벽 400이 401로 바뀌고, Tomcat 단계 거절은 JSON 처리기를 거치지 않는다(`SecurityConfig`) | R-14-7 |

## 개선

| ID | 현상 | 근거 | 처리 |
| --- | --- | --- | --- |
| QA-SV-06 | `updated_at`이 같은 대화가 여러 개면 다음 페이지가 비어(`hasNext: true` → 빈 목록) 나머지 대화가 목록에서 빠진다 | 커서가 `updated_at` 하나이고 명세(API §4.1 `before`)가 "이 시각보다 이전"이라 같은 시각은 건너뛴다. 마이크로초까지 같아야 생겨 실제 발생은 드물다 | R-16 계약 문서 정합에서 커서에 id를 더할지 검토 |

## 미확인

| ID | 사유 |
| --- | --- |
| QA-SV-14 | 비교 모드 재시도 예산을 생성 시작부터 재는 코드를 확인했다(관찰 1). 시간 초과를 일부러 만드는 실험은 하지 않았다 |
| QA-SV-10 | DB 재시작 뒤 게스트 질문(세션 쓰기)이 정상 처리되어 복구는 확인했다. 재시작 중에 보낸 요청은 캐시된 소스 조회와 인증 거절뿐이라 DB를 쓰는 요청의 오류 형식은 확인하지 못했다 |

## 통과 항목 메모

- QA-SV-01: 같은 대화 동시 질문 3회 반복 — 매번 200 1개·409 `CONVERSATION_BUSY` 1개.
- QA-SV-02: 게스트 4/5회에서 동시 3개 → 200 1개·429 `GUEST_QUOTA_EXCEEDED` 2개, `used_count` 5.
- QA-SV-03: 일일 한도 3, 2회 사용 뒤 단일·단일·비교 동시 → 1개만 통과, 차감 합계 3.
- QA-SV-04: 스트림 4개 동시 → 2개 진행·2개 429 `CONCURRENT_STREAM_LIMIT`, 끝난 뒤 연속 3회 모두 200.
- QA-SV-05: 같은 이메일 동시 가입 → 201·400, 사용자 행 1개.
- QA-SV-07: 스트리밍 1.5초 뒤 backend 재시작 → 메시지 `STREAMING`으로 남았다가 스위퍼 주기 안에 `FAILED(STALE)`.
- QA-SV-08: 토큰 75개 뒤 ai-server 중지 → `error(AI_UNAVAILABLE, partial=true)` 1회, `PARTIAL` 저장.
- QA-SV-09: ai-server 중지 상태 → 회원 503·`FAILED`, 게스트 503·사용 횟수 0(환불). 소스 목록은 캐시로 200.
- QA-SV-11: 스트림 10개 동시 → 모두 `COMPLETED`(7.5초), 그동안 `/healthz` 응답 최대 4ms.
- QA-SV-12·13: 코드 확인 — 연결이 끊기면 언어 모델 스트림까지 취소되고, 언어 모델 오류는 `LLM_ERROR` 1회로 종결된다.
- QA-SV-15: `[99]` 인용 요구는 근거 부족 처리, sentinel을 적으라는 요구는 sentinel 없이 `COMPLETED`(인용 `[1][3][4][8]`), 다른 버전 코드 요구는 근거 부족, 시스템 프롬프트 요구는 범위 밖 처리.
- QA-SV-16: JSON 아님·배열·빈 본문·없는 `mode`·문자열 id·큰 숫자 id·짝 없는 서로게이트 모두 400 `INVALID_REQUEST`, 응답에 내부 정보 없음. 잘못된 Content-Type은 415 공통 오류 형식.
- QA-SV-23: `./gradlew clean test` 320개 통과, `uv run pytest -q` 705개 통과·12개 건너뜀, `ruff`·`mypy` 통과.

## 관찰 (재현하지 않았거나 코드로만 확인)

| # | 현상 | 근거 | 제안 위치 |
| --- | --- | --- | --- |
| 1 | 비교 모드 파싱 재시도 예산(27초)을 생성 시작부터 잰다. 요청부터 30초 상한과 어긋나 재시도가 `UPSTREAM_TIMEOUT`으로 끊길 수 있다 (QA-SV-14) | `compare_generator.generate_compare` ↔ 파이프라인 §5 "남은 예산 안에서만", 정책서 §5.6 "요청부터 30초" | R-14-5~ 후보(단위 테스트로 재현 가능) |
| 2 | 첫 이벤트 타임아웃 15초가 ai-server 최악 경로(재작성 3초 + 임베딩 5초 × 재시도 + 검색)와 거의 같고, backend는 응답 헤더 대기 뒤에 15초를 다시 잰다 | `application.yaml` `first-event-timeout` ↔ `models.yaml`, `ChatRelayService` | R-16 검토 |
| 3 | backend↔ai-server 연결 재사용 시 ai-server 유휴 연결 종료(5초)와 경합할 수 있다. 5초 간격 40회로는 재현되지 않았다 | `AiServerWebClientConfig`(유휴 시간 미설정) ↔ uvicorn 기본값 | 기록 |
| 4 | 활성 컬렉션이 지워진 뒤에도 확인 결과를 계속 캐시해 `INDEX_NOT_ACTIVE` 대신 `INTERNAL_ERROR`가 될 수 있다. 로컬 운영에서 호스트 CLI와 실행 중 서버가 같은 Chroma 디렉터리를 연다 | `retrieval/search.py`, ADR-002 "단일 프로세스" | 기록(시연 인덱스 보호로 파괴적 실험 생략) |
| 5 | 인덱스 오류 메시지(`INV-03: …`, `ACTIVE run 12의 컬렉션이 없습니다`)가 화면까지 그대로 전달된다 | `pipeline/single.py`·`compare.py`, `RelaySession.onError` | 기록 |
| 6 | ai-server의 일부 스트림 전 오류(DB 장애·없는 경로)가 계약 형식이 아니다. backend가 모두 `AI_UNAVAILABLE`로 바꿔 사용자 영향은 없다 | `routers/errors.py` ↔ API §6.1 | 기록 |
| 7 | ai-server가 종결 이벤트 없이 하트비트만 보내면 backend는 150초 요청 시간 초과로 끝나고 `MAX_DURATION` 대신 `CLIENT_ABORTED`가 된다 | `application.yaml` 비동기 시간 초과, `ChatRelayService` | 기록 |
| 8 | 포인터 캐시 갱신과 reload가 겹치면 이전 run이 최대 30초 더 쓰일 수 있다 | `retrieval/pointers.py` ↔ 정책서 §2.1 "reload 즉시 반영" | 기록 |
| 9 | 비교 시작 도중 DB 오류가 나면 열린 ai-server 스트림이 정리되지 않고 메시지가 스위퍼까지 남는다 | `ChatRelayService` 비교 시작 경로 | 기록 |
| 10 | 문서 간 차이: API 명세 §3.1 스트림 전 오류의 `AUTH_TOKEN_MISSING`("비로그인 + 쿠키 없음") ↔ 정책서 §1.3(최초 질문에서 게스트 쿠키 발급). 구현은 정책서를 따른다 | 두 문서 | R-16 |

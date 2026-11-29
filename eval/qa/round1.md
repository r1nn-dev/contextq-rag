# QA 1차 결과 (2026-11-30)

> 체크리스트: `eval/qa/checklist.md` 73개 항목. 결함·개선의 처리 위치는 이 결과를 근거로 정한다.

## 실행 환경

| 항목 | 값 |
| --- | --- |
| 스택 | 로컬 전체 스택(nginx·backend·ai-server·postgres), develop `f83167a` 이미지 |
| 인덱스 | ACTIVE run 6(`langchain_v03`, 전략 C)·run 10(`langchain_v1x`, 전략 C) |
| 경로 | 모든 요청 nginx `http://localhost` 경유 |
| 도구 | HTTP·SSE 호출 스크립트, `psql`, 헤드리스 Chromium(1366×900·1920×900). 도구는 저장소에 넣지 않았다 |
| 점검 계정 | 실행마다 `qa-*@example.com`을 새로 만들었다. 관리자 항목은 점검 계정 하나를 잠시 `ROLE_ADMIN`으로 올려 확인하고 되돌렸다 |
| 경계값 조정 | Access 만료·일일 한도는 backend를 `JWT_ACCESS_TOKEN_EXPIRY_MINUTES=1`·`DAILY_QUOTA=3`로 다시 띄워 확인했고, 끝난 뒤 30분·100회로 되돌린 것을 컨테이너 환경에서 확인했다 |

## 요약

| 판정 | 건수 |
| --- | --- |
| 통과 | 64 |
| 결함 | 8 |
| 개선 | 1 |
| 미확인 | 0 |

- 결함 8건은 모두 이미 알려진 결함 6건의 재현이다. 새 결함은 없다.
- 체크리스트 밖에서 관찰한 항목 5건은 아래 "관찰"에 적었다.

## 결함

| ID | 현상 | 재현 | 원인 (확인한 곳) | 처리 |
| --- | --- | --- | --- | --- |
| QA-AUTH-10 | 서명이 틀린 토큰으로 `/auth/me`를 부르면 `AUTH_TOKEN_INVALID`가 아니라 `AUTH_TOKEN_MISSING` | 로그인 토큰의 서명 부분을 바꿔 `GET /api/v1/auth/me` → 401 `AUTH_TOKEN_MISSING`. 같은 토큰으로 `/conversations`는 `AUTH_TOKEN_INVALID` | `JwtAuthenticationFilter`가 `/api/v1/auth/` 아래에서는 토큰 오류를 무시하고 익명으로 넘긴다 | R-11-2 (만료와 같은 원인이라 함께 고친다) |
| QA-AUTH-11 | 만료 토큰으로 `/auth/me`를 부르면 `AUTH_TOKEN_EXPIRED`가 아니라 `AUTH_TOKEN_MISSING` | Access 1분으로 띄우고 로그인 → 100초 뒤(시계 오차 허용 30초 포함) `GET /api/v1/auth/me` → 401 `AUTH_TOKEN_MISSING`. 같은 토큰으로 `/conversations`는 `AUTH_TOKEN_EXPIRED` | 위와 같음 | R-11-2 |
| QA-CHAT-13 | ai-server `done` 이벤트를 해석하지 못하면 브라우저에 종결 이벤트가 가지 않는다 | 코드 확인 | `RelaySession.onDone`이 `ended = true`를 먼저 설정한 뒤 `status`를 해석한다. 해석 예외가 나면 이어지는 `fail()`이 `ended`를 보고 아무것도 보내지 않아 메시지가 150초 스위퍼까지 STREAMING으로 남는다 | R-11-4 |
| QA-CHAT-14 | 거절 문장 뒤에 붙은 근거 부족 sentinel이 답변에 남는다 | 코드 확인. 로컬 DB에는 sentinel이 남은 메시지가 없다(2026-11-30 조회) | `SentinelGate`는 응답 앞부분(머리말 + 16자)만 판정한다. 일반 문장이 먼저 나오면 통과 상태가 되어 뒤의 `[[NO_ANSWER]]`를 그대로 내보낸다 | R-11-5 |
| QA-HIST-05 | 대화 이력 조회 트랜잭션 안에서 ai-server를 호출할 수 있다 | 코드 확인 | `ConversationQueryService`의 `readOnly` 트랜잭션 메서드가 `SourceCatalog.currentOrNull()`을 부른다. 캐시가 만료되면 전역 잠금을 잡은 채 ai-server를 호출한다 | R-11-3 |
| QA-UI-04 | 서버가 허용하는 인용·코드 블록 형식을 화면이 렌더링하지 못한다 | 코드 확인 | 화면의 인용 정규식은 `[n]`·`[A1]` 하나만 인식한다. 서버 인용 검증은 `[1, 2]`도 허용한다. 코드 펜스는 백틱 3개만 인식하고 `~~~`는 인식하지 않는다 | F-2-3 |
| QA-UI-05 | 페이지를 연속으로 새로 고치면 로그인 세션이 풀린다 | 로그인 후 1분 쉬고 6번 연속 이동 → 로그인 화면으로 이동. 콘솔에 429 3건 | 전체 페이지 로드마다 `refresh`·`me` 두 요청이 인증 구역(분당 10·burst 5)으로 간다. 429를 받은 프론트가 세션을 끊는다 | R-11-6·R-11-7(구역 분리) · F-2-2(429 처리) |
| QA-UI-06 | 토큰 갱신이 429·네트워크 오류에도 세션을 끊는다 | 코드 확인 | `runRefresh`가 충돌 재시도 외 모든 오류에서 토큰을 지우고 세션 상실을 알린다 | F-2-2 |

## 개선

| ID | 현상 | 근거 | 처리 |
| --- | --- | --- | --- |
| QA-IDX-02 | 호스트에서 인덱스 CLI(`snapshot-index`)를 그냥 실행하면 DB 접속에 실패한다. 루트 환경 파일을 불러온 셸에서는 run 6 스냅샷(`tar.gz` 18.5MB·`sha256`)이 만들어졌다 | ai-server 설정은 실행 위치의 환경 파일만 읽는다. 배포 문서 §4.2의 우회 절차로는 동작한다 | R-11-8 |

## 통과 항목 메모

- QA-AUTH-07: 5번째 실패 요청부터 429 `AUTH_LOCKED`(`Retry-After: 894`)를 받았다. 올바른 비밀번호도 잠금 중에는 429다.
- QA-AUTH-21: 빠른 `/auth/me` 12회 중 7번째부터 429. nginx가 보내는 429는 HTML이고 `Retry-After`가 없다(관찰 1).
- QA-CHAT-11: 토큰 5개를 받고 연결을 끊으면 `PARTIAL`(`CLIENT_ABORTED`)로 저장되고 15초 뒤에도 바뀌지 않는다.
- QA-USE-05: 연속 질문 11번째에 429 `RATE_LIMITED`(`Retry-After: 4`). 질문 간격을 2초로 두면 토큰 버킷이 다시 차서 11회 모두 통과한다.
- QA-USE-06: 일일 한도 3에서 4번째 질문이 429 `DAILY_QUOTA_EXCEEDED`.
- QA-CMP-01·04·05: 비교 1회가 `quota_cost` 2로 저장되고, 출처는 A1~A8·B1~B8, 결과에 없는 인용은 없었다.
- QA-ADM-06: 재수집 트리거는 404 `INVALID_REQUEST`(P2 미구현).
- QA-UI-01~03·07·08: 1366px·1920px 두 폭에서 첫 화면, 단일 답변(출처 패널·스냅샷 표시), 비교 결과, 이력, 관리자 화면이 겹치거나 잘리지 않았다.

## 관찰 (체크리스트 밖)

| # | 현상 | 근거 | 제안 위치 |
| --- | --- | --- | --- |
| 1 | nginx 429 응답이 인증 구역뿐 아니라 채팅 구역에서도 HTML이고 `Retry-After`가 없다 | QA-AUTH-21, 채팅 연속 요청 | R-11-7 범위에 채팅·일반 구역 포함 |
| 2 | `X-Request-Id`가 UUID 형식이지만 v4가 아니다(버전 자리가 난수) | API 명세 §0.1 "UUID v4" ↔ `infra/nginx/nginx.conf`가 `$request_id` 32자 hex를 UUID 모양으로 바꾼다 | 문서를 "UUID 형식(128비트 난수)"으로 정정 — R-20, 시연 영향 없음 |
| 3 | 관리자 인덱스 화면에 재수집 버튼이 보이지만 API는 미구현(404)이다 | `/admin/index` 화면, QA-ADM-06 | F-2-5 문구 정비에서 버튼 숨김 또는 안내 |
| 4 | 비교 답변 요약이 "버전 A에서는", "버전 B에서는"으로 시작한다 | 비교 결과 화면 | R-12-0 기록(답변 품질) |
| 5 | 이어서 질문 "with_structured_output에서 include_raw 옵션은 무엇인가요?"가 근거 부족(`LLM_ABSTAIN`)으로 끝났다 | QA-CHAT-11 첫 시도 | R-12-0 기록, 검증 질문셋 측정에서 다시 확인 |
| 6 | `snapshot` 명령이 실행될 때 24시간 지난 FAILED run 정리도 함께 한다 | CLI 출력 "24시간 지난 FAILED run 정리: [2]" | 조치 없음(정책서 FAILED → 24시간 → PURGED) |

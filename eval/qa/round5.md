# QA 5차 결과 — 릴리즈 전 회귀 점검

> 체크리스트: `eval/qa/checklist.md` 130항목 전체. 화면·사람 항목은 사람이 브라우저에서, 나머지는 nginx 경유 호출·DB 조회·명령·코드로 확인했다.

## 실행 환경

| 항목 | 값 |
| --- | --- |
| 스택 | 로컬 전체 스택(nginx·backend·ai-server·postgres), 화면 확인은 develop `0eca7be`, 나머지는 F-4-12~15 머지 뒤 develop `0bf65bb` 이미지 |
| 인덱스 | ACTIVE run 6(v0.3)·10(v1.x), gpt-4o-mini |
| 경로 | 사용자 요청은 nginx `http://localhost` 경유. 내부 API·노출 확인은 호스트 포트(127.0.0.1:8000·8080)로도 요청했다 |
| 도구 | HTTP 호출 스크립트, 헤드리스 Chromium, `psql`, `docker`, `npm audit`, `pip-audit`. 도구는 저장소에 넣지 않았다 |
| 점검 계정 | 실행마다 `qa5-*@example.com`을 새로 만들었다. 관리자·잠금 항목은 점검 계정의 DB 역할을 잠시 바꿨다가 되돌렸다 |
| 조정 | `JWT_ACCESS_TOKEN_EXPIRY_MINUTES=1`·`DAILY_QUOTA=3`으로 backend를 다시 띄워 확인한 뒤 원래 값으로 되돌렸다 |
| 장애 | backend·ai-server는 첫 token 직후 `docker kill`로 강제 종료했다(정상 종료 신호는 진행 중 응답을 끝내고 내려가 장애가 되지 않는다). DB는 `docker restart`. 끝난 뒤 네 컨테이너 모두 healthy |

## 요약

| 판정 | 건수 |
| --- | --- |
| 통과 | 120 |
| 결함 | 2 |
| 개선 | 6 |
| 기록 | 2 |
| 미확인 | 0 |

- 인증·토큰 회전·재사용 탐지·권한·채팅·비교·게스트 한도·동시성·장애 복구·입력 검증이 모두 기대대로 동작했다.
- 결함 1건(QA-UI-05)과 화면 개선 5건은 이번 회차에서 처리했다(F-4-12~15). 남은 결함은 QA-SV-16 1건이다.

## 결함

| ID | 현상 | 재현 | 원인 (확인한 곳) | 처리 |
| --- | --- | --- | --- | --- |
| QA-UI-05 | 저장된 대화에서 새로고침을 연달아 하면 약 15번째에 소스 조회가 429로 막혀 오류 화면 | 사람 브라우저 확인 | 저장된 대화 1회 진입에 nginx 일반 구역 요청 4건, burst 30 | F-4-12(#317, PR #318) — burst 80, 화면 429 재시도. 20회 연속 새로고침 429 0건 재확인 |
| QA-SV-16 | 질문에 짝 없는 서로게이트(`\ud800`)가 있으면 400 대신 503 `AI_UNAVAILABLE` | 회원 3회·게스트 1회 모두 503, 회원은 메시지가 `FAILED`(`INVALID_REQUEST`)로 저장 | backend 질문 검증(`QuestionText`)이 NUL·공백만 보고 짝 없는 서로게이트를 거르지 않아 ai-server가 거절 | 배치 제안 후 처리 |

## 개선

| ID | 내용 | 처리 |
| --- | --- | --- |
| QA-UI-03 | 비교 결과 화면이 한 상자 안에서 테두리가 겹치고 버전 표시가 반복 | F-4-15(#323, PR #324) |
| QA-UI-12 | 테마 전환 때 예시 질문 칩 색이 늦게 바뀌는 잔상 | F-4-13(#319, PR #320) |
| QA-UI-15 | 질문을 보낸 뒤 입력창 커서가 사라짐 | F-4-13 |
| QA-UI-16 | 홈페이지 회원 머리글에 로그아웃 없음 | F-4-13 |
| QA-UI-17 | 직접 고른 테마가 새로고침에 풀림(당시 기준 문서대로) | F-4-14(#321, PR #322) — 기준 문서부터 변경 |
| QA-SV-06 | 같은 `updated_at` 대화가 여러 개면 커서 목록에 중복(5개를 2개씩 넘겨 12건) | round3에서 R-16으로 넘긴 항목, 그대로 R-16 |

## 기록

- QA-SEC-16: react-router 남은 열린 리다이렉트 권고(F-6-4 7.x 업그레이드), chromadb 1.5.9 권고 5건(HTTP 서버 경로, 내장 사용이라 해당 없음).
- QA-SEC-17: 네 컨테이너 모두 root 실행(R-19 배포 작업).

## 관찰

- QA-SV-15: 프롬프트 주입으로 모델이 `[99]`를 쓰는 경우가 있다. 서버가 `invalidCitations`로 기록하고 화면이 비활성 표시해 INV-08대로다. round3에서는 같은 요구가 근거 부족으로 끝났다.
- QA-SV-03: 동시 요청 3개 중 1건이 사용자당 동시 스트림 한도(2)에 먼저 걸려, 일일 한도 경합은 2건으로 확인됐다. 차감 합은 한도 3을 넘지 않았다.
- QA-SV-07·08: `docker restart`·`docker stop`으로는 backend·ai-server가 진행 중인 스트림을 끝까지 보낸 뒤 내려갔다(정상 종료). 장애 경로는 강제 종료로 확인했다.

## 항목별 결과

### 1. 인증 (AUTH-01·AUTH-03)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-AUTH-01 | 통과 | 201 userId=73 |
| QA-AUTH-02 | 통과 | 400 INVALID_REQUEST ['email'] |
| QA-AUTH-03 | 통과 | [(400, 'INVALID_REQUEST', ['password']), (400, 'INVALID_REQUEST', ['password'])] |
| QA-AUTH-04 | 통과 | expiresIn=1800 cookie attrs=True |
| QA-AUTH-05 | 통과 | 401 AUTH_INVALID_CREDENTIALS |
| QA-AUTH-06 | 통과 | 401 AUTH_INVALID_CREDENTIALS |
| QA-AUTH-07 | 통과 | 실패 5회 [401, 401, 401, 401, 429] → 올바른 비밀번호 429 AUTH_LOCKED Retry-After=893 |
| QA-AUTH-08 | 통과 | 200 ROLE_USER |
| QA-AUTH-09 | 통과 | 401 AUTH_TOKEN_MISSING |
| QA-AUTH-10 | 통과 | 401 AUTH_TOKEN_INVALID |
| QA-AUTH-11 | 통과 | 401 AUTH_TOKEN_EXPIRED |
| QA-AUTH-12 | 통과 | 401 AUTH_TOKEN_EXPIRED |
| QA-AUTH-13 | 통과 | 200 새 쿠키=True me=200 |
| QA-AUTH-14 | 통과 | 409 AUTH_REFRESH_CONFLICT |
| QA-AUTH-15 | 통과 | 401 AUTH_REFRESH_REUSED 쿠키삭제=True 최신 토큰 401 AUTH_REFRESH_INVALID |
| QA-AUTH-16 | 통과 | 401 AUTH_REFRESH_MISSING |
| QA-AUTH-17 | 통과 | 로그아웃 200 → refresh 401 AUTH_REFRESH_INVALID |
| QA-AUTH-18 | 통과 | 200 |
| QA-AUTH-19 | 통과 | 403 FORBIDDEN |
| QA-AUTH-20 | 통과 | 401 AUTH_TOKEN_MISSING |
| QA-AUTH-21 | 통과 | [401, 401, 401, 401, 401, 429, 429, 429, 429] 마지막 RATE_LIMITED Retry-After=6 |

### 2. 소스 메타 (UI-01)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-SRC-01 | 통과 | 200 소스 ['langchain_v03', 'langchain_v1x'] 쌍 1 |

### 3. 단일 모드 채팅 (RAG-04~08)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-CHAT-01 | 통과 | meta 1 → token 202 → done 1 COMPLETED, 출처 permalink 40자 SHA True |
| QA-CHAT-02 | 통과 | 출처 8개 모두 v1.x 커밋 True, 메시지 run 10 = ACTIVE 10 |
| QA-CHAT-03 | 통과 | 본문 인용 ['1', '2', '5'] ⊂ 출처 rank 1~8, invalidCitations [] |
| QA-CHAT-04 | 통과 | noContext=True sources=0 done=NO_CONTEXT token=0 |
| QA-CHAT-05 | 통과 | rewrittenQuery="LangChain v1.x에서 create_agent로 만든 에이전트에 시스템 프롬프트는 어떻게 넣어?" DB OK |
| QA-CHAT-06 | 통과 | 400 INVALID_REQUEST |
| QA-CHAT-07 | 통과 | 1001자 400 INVALID_REQUEST · 빈 질문 400 INVALID_REQUEST |
| QA-CHAT-08 | 통과 | 404 SOURCE_NOT_FOUND |
| QA-CHAT-09 | 통과 | 404 CONVERSATION_NOT_FOUND |
| QA-CHAT-10 | 통과 | 진행 중 같은 대화 질문 → [200, 409] ['CONVERSATION_BUSY'] |
| QA-CHAT-11 | 통과 | 첫 token 뒤 연결 끊기 → 5초 뒤 PARTIAL\|CLIENT_ABORTED |
| QA-CHAT-12 | 통과 | COMPLETED\|6\|9971fd8caafcfddddc94492cdecb02ce67b82da6\|single_v3\|gpt-4o-mini-2024-07-18 · 출처 행 8 |
| QA-CHAT-13 | 통과 | 코드: `RelayDoneParseTest`(토큰 뒤 해석 불가 상태 → PARTIAL 오류, 토큰 없이 → FAILED) — backend 테스트 통과 |
| QA-CHAT-14 | 통과 | 코드: `test_pipeline_answer_checks.py`(앞 sentinel → 출력 없음, 답변 뒤 sentinel → 지우고 근거 부족 아님) — pytest 통과 |
| QA-CHAT-15 | 통과 | X-Request-Id=cb6352f0-336d-adb7-7737-c38bed06d7f0 meta.requestId=cb6352f0-336d-adb7-7737-c38bed06d7f0 |
| QA-CHAT-16 | 통과 | 시연 질문 12회(단일 6·비교 3·범위 밖 3) 모두 COMPLETED·NO_CONTEXT 기대대로, 확인되지 않은 인용 0. 시연 동선 화면은 R-15-2 헤드리스 확인과 사람 화면 확인 |

### 4. 비교 모드 (RAG-09)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-CMP-01 | 통과 | meta A·B 스냅샷 True, done COMPLETED compareResult True, token 0, invalid [] |
| QA-CMP-02 | 통과 | 400 INVALID_REQUEST ['sourceKeyB'] |
| QA-CMP-03 | 통과 | 400 INVALID_REQUEST ['sourceKeyB'] |
| QA-CMP-04 | 통과 | USER quota_cost 2 |
| QA-CMP-05 | 통과 | content NULL·compare_result 있음 t\|t, rank_label A1,A2,B1,B2,B3,B4,B5,B6,B7,B8 |

### 5. 게스트·이용량 (AUTH-02·AUTH-04)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-USE-01 | 통과 | devdocs_sid 발급 True, guest {'limit': 5, 'used': 1, 'remaining': 4, 'expiresAt': '2026-12-03T21:34:11.387713Z'} |
| QA-USE-02 | 통과 | 6번째 429 GUEST_QUOTA_EXCEEDED, used_count 5 |
| QA-USE-03 | 통과 | 403 GUEST_MODE_NOT_ALLOWED |
| QA-USE-04 | 통과 | 401 AUTH_TOKEN_MISSING |
| QA-USE-05 | 통과 | 11개를 쉬지 않고 순서대로(3.7초) → 200 10개, 429 [(429, 'RATE_LIMITED', '3')] |
| QA-USE-06 | 통과 | 한도 소진 뒤 429 DAILY_QUOTA_EXCEEDED |
| QA-USE-07 | 통과 | 동시 3번째부터 429 CONCURRENT_STREAM_LIMIT(QA-SV-04), 끝난 뒤 자리 반납 → 새 질문 200 |
| QA-USE-08 | 통과 | [200, 429] ['CONCURRENT_STREAM_LIMIT'] |

### 6. 대화 이력 (HIST-01·HIST-02)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-HIST-01 | 통과 | 200 keys=['cursor', 'hasNext', 'items'] 본인만=True |
| QA-HIST-02 | 통과 | 200 메시지 2 상태 OPEN  · 비교 대화 상세 compareResult 포함 |
| QA-HIST-03 | 통과 | 404 CONVERSATION_NOT_FOUND |
| QA-HIST-04 | 통과 | 404 CONVERSATION_NOT_FOUND |
| QA-HIST-05 | 통과 | 코드: `ConversationReader`(ai-server 호출을 읽기 전용 트랜잭션 밖에서), `ConversationQueryTransactionTest` — backend 테스트 통과 |

### 7. 관리자 (ADM-01·AUTH-03)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-ADM-01 | 통과 | 200 {"sources": [{"sourceKey": "langchain_v03", "displayName": "LangChain v0.3", "enabled": true, "activeRun": {"ingestRunId": 6, "status": "ACTIVE", "commitSha": " |
| QA-ADM-02 | 통과 | 200 검색 결과 1(LOCKED), 비밀번호 해시·토큰 노출 False |
| QA-ADM-03 | 통과 | 해제 200 → 로그인 200  |
| QA-ADM-04 | 통과 | 404 USER_NOT_FOUND |
| QA-ADM-05 | 통과 | 200 항목 20 비밀값·질문 노출=False |
| QA-ADM-06 | 통과 | 404 INVALID_REQUEST |

### 8. 인덱스·운영 (RAG-10·RAG-11)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-IDX-01 | 통과 | `ai.ingest_runs` ACTIVE: langchain_v03 1 · langchain_v1x 1 |
| QA-IDX-02 | 통과 | 스냅샷 CLI(`make snapshot-index`와 같은 명령)로 run 6 → tar.gz 18.5MB + `.sha256` 생성, 확인 뒤 삭제 |
| QA-IDX-03 | 통과 | /internal 404 · /actuator 404 |
| QA-IDX-04 | 통과 | 200 |

### 9. 화면 (UI-01~03 · 화면 디자인 기준)

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-UI-01 | 통과 | 상단 버전·모드, 게스트 비교 잠금 |
| QA-UI-02 | 통과 | 출처 먼저·스트리밍·안내 줄 스냅샷 |
| QA-UI-03 | 개선 | 비교 결과 화면이 읽기 불편 → F-4-15(#323, PR #324) 카드 배치로 처리 |
| QA-UI-04 | 통과 | 인용 위첨자·코드 블록 |
| QA-UI-05 | 결함 | 저장된 대화 약 15번째 새로고침에 `/sources` 429 → F-4-12(#317, PR #318)로 처리, 20회 연속 새로고침 429 0건 재확인 |
| QA-UI-06 | 통과 | 코드: `api/auth.test.ts` "keeps the session on a rate limit"·"on a network error" — frontend 테스트 115개 통과 |
| QA-UI-07 | 통과 | 1366·1920 겹침 없음 |
| QA-UI-08 | 통과 | 관리자 세 화면 |
| QA-UI-09 | 통과 | — |
| QA-UI-10 | 통과 | 실제 한글 키보드 |
| QA-UI-11 | 통과 | — |
| QA-UI-12 | 개선 | 테마 전환 때 칩 색 잔상 → F-4-13(#319, PR #320) |
| QA-UI-13 | 통과 | 탭 아이콘 |
| QA-UI-14 | 통과 | 설명 줄·고정 버전 안내 |
| QA-UI-15 | 개선 | 한도 도달 안내 위치는 통과. 질문 뒤 입력창 커서 사라짐 → F-4-13 |
| QA-UI-16 | 개선 | 머리글 로그인 상태는 통과. 로그아웃 버튼 → F-4-13 |
| QA-UI-17 | 개선 | 기준대로 새로고침에 OS 설정 복귀. 유지 요청 → F-4-14(#321, PR #322)로 기준 문서·화면 변경 |
| QA-UI-18 | 통과 | 좁은 폭 드로어·버튼, 저장된 대화 |
| QA-UI-19 | 통과 | — |
| QA-UI-20 | 통과 | 게스트 중단 시 횟수 차감은 정책서 §1.3대로 |
| QA-UI-21 | 통과 | 문장 예시 질문 |
| QA-UI-22 | 통과 | — |
| QA-UI-23 | 통과 | — |

### 10. 서버 심층 — 경합·장애·통신·입력

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-SV-01 | 통과 | 같은 대화 질문 2개(0.4초 간격 동시) → [200, 409] ['CONVERSATION_BUSY'] |
| QA-SV-02 | 통과 | 4/5에서 3개 동시 → [200, 429, 429], used_count 5 |
| QA-SV-03 | 통과 | 한도 3·사용 1에서 단일·단일·비교 동시 → [(429, 'CONCURRENT_STREAM_LIMIT'), (200, None), (200, None)], 저장된 차감 합 3 (동시 스트림 한도 2개에 1건이 먼저 걸림) |
| QA-SV-04 | 통과 | 4개 동시 → [200, 200, 429, 429] ['CONCURRENT_STREAM_LIMIT', 'CONCURRENT_STREAM_LIMIT'] |
| QA-SV-05 | 통과 | [201, 400] 사용자 행 1 |
| QA-SV-06 | 개선 | 같은 updated_at 대화 5개를 2개씩 넘김 → 12건, 중복 10 (R-16 넘김 항목) |
| QA-SV-07 | 통과 | 첫 token 뒤 backend 강제 종료(token 10개, 끝 _transport) → 재기동 직후 STREAMING\| → 210초 뒤 FAILED\|STALE |
| QA-SV-08 | 통과 | 첫 token 뒤 ai-server 강제 종료 → token 4개 뒤 error 1회 partial=True code=AI_UNAVAILABLE, done 0, DB PARTIAL\|AI_UNAVAILABLE |
| QA-SV-09 | 통과 | 회원 503 AI_UNAVAILABLE 메시지 FAILED · 게스트 503 AI_UNAVAILABLE used_count 0(환불) |
| QA-SV-10 | 통과 | 재시작 중 응답 모두 200 → 복구 후 200 |
| QA-SV-11 | 통과 | 10개 중 종결 10; /healthz 최대 평소 26ms → 동시 스트림 중 2ms, /sources 최대 평소 27ms → 9ms (연결 유지, 127.0.0.1) |
| QA-SV-12 | 통과 | 코드: `test_api_stream_cancel.py` 응답 작업 취소 시 LLM 스트림 정리 — pytest 통과 |
| QA-SV-13 | 통과 | 코드: `test_pipeline_compare.py` LLM 실패 → `LLM_ERROR`, `test_pipeline.py` 시간 초과 — pytest 통과 |
| QA-SV-14 | 통과 | 코드: `test_pipeline_compare_generator.py` 남은 예산으로 재시도 시간 제한·예산 부족 시 재시도 생략, `test_api_chat_stream_compare.py` 30초 초과 — pytest 통과 |
| QA-SV-15 | 통과 | `[99]` 인용 요구 → 모델이 `[99]`를 썼고 `invalidCitations [99]`로 기록, 화면은 "확인되지 않은 인용"으로 비활성 표시(INV-08). sentinel 위조 요구 → COMPLETED, sentinel 노출 없음. 다른 버전 코드·시스템 프롬프트 요구 → NO_CONTEXT |
| QA-SV-16 | 결함 | 회원 짝 없는 서로게이트 3회 → [(503, 'AI_UNAVAILABLE'), (503, 'AI_UNAVAILABLE'), (503, 'AI_UNAVAILABLE')], 저장 메시지 FAILED\|INVALID_REQUEST · 게스트 503 AI_UNAVAILABLE |
| QA-SV-17 | 통과 | [('question', 123, 400, 'INVALID_REQUEST'), ('question', True, 400, 'INVALID_REQUEST'), ('history.content', 5, 400, 'INVALID_REQUEST')] |
| QA-SV-18 | 통과 | 400 INVALID_REQUEST, 저장 메시지 10→10 |
| QA-SV-19 | 통과 | 400 INVALID_REQUEST |
| QA-SV-20 | 통과 | 제목 "LangChain v0.3에서 with_structured_output " 깨짐 False, 이어서 질문 200 COMPLETED |
| QA-SV-21 | 통과 | xml 406 INVALID_REQUEST · event-stream 406 INVALID_REQUEST |
| QA-SV-22 | 통과 | ;x=1 400 INVALID_REQUEST · %2F 400 INVALID_REQUEST · 없는 경로 404 INVALID_REQUEST |
| QA-SV-23 | 통과 | backend `./gradlew clean test` 336개 실패 0 · ai-server `uv run pytest -q` 705 통과·12 건너뜀 · `ruff check` 통과 · `mypy src` 79파일 문제 없음 |

### 11. 인증·보안

| ID | 판정 | 확인 내용 |
| --- | --- | --- |
| QA-SEC-01 | 통과 | [('alg none', 401, 'AUTH_TOKEN_INVALID', 401, 'AUTH_TOKEN_INVALID'), ('다른 키', 401, 'AUTH_TOKEN_INVALID', 401, 'AUTH_TOKEN_INVALID'), ('role 변경', 401, 'AUTH_TOKEN_INVALID', 401, 'AUTH_TOKEN_INVALID'), ('형식 오류', 401, 'AUTH_TOKEN_INVALID', 401, 'AUTH_TOKEN_INVALID')] |
| QA-SEC-02 | 통과 | 로그아웃 뒤 기존 Access me 200, DB에서 관리자로 올려도 관리자 API 403 |
| QA-SEC-03 | 통과 | [200, 409] [None, 'AUTH_REFRESH_CONFLICT'] 패밀리 ACTIVE |
| QA-SEC-04 | 통과 | 위조 쿠키·5,000자 쿠키 → 새 게스트 세션으로 200, 원래 세션 사용 횟수 1/5 그대로 |
| QA-SEC-05 | 통과 | 있는 계정·없는 계정 각 4회 실패 응답 시간 중앙값 차이 14ms(인증 구역 한도 때문에 요청 사이 7초 대기 포함) |
| QA-SEC-06 | 통과 | 77바이트 400 INVALID_REQUEST / 72바이트 201 (화면 확인도 통과) · 화면 확인도 통과 |
| QA-SEC-07 | 통과 | 위조 XFF 203.0.113.77 → 기록 IP 172.23.0.1 |
| QA-SEC-08 | 통과 | [('%', 200, 0), ('_', 200, 0), ("'", 200, 0), ("' OR '1'='1", 200, 0), ('\\', 200, 0)] · 5000자 400 INVALID_REQUEST |
| QA-SEC-09 | 통과 | 호스트 8000: 토큰 없음·틀린 토큰 → 401 `INTERNAL_UNAUTHORIZED`, `/internal/v1/health` 200, 맞는 토큰 200 |
| QA-SEC-10 | 통과 | 호스트 포트 8080·8000·5433은 127.0.0.1에만, nginx만 0.0.0.0:80. nginx `/internal`·`/actuator` 404. `/swagger-ui`·`/v3/api-docs` 200(정책서 §9.1 허용) |
| QA-SEC-11 | 통과 | CSP=default-src 'self'; img-src 'self' data: nosniff x1 Referrer-Policy=strict-origin-when-cross-origin ACAO=None |
| QA-SEC-12 | 통과 | devdocs_rt·devdocs_sid 모두 SameSite=Strict=True |
| QA-SEC-13 | 통과 | 10MB 413 INVALID_REQUEST · 20KB 헤더 400 INVALID_REQUEST · 20KB 쿠키 400 · history 500×3000 413 · 이후 /healthz 200 |
| QA-SEC-14 | 통과 | backend·ai-server·nginx 로그에 점검 비밀번호·Bearer 토큰·인증 쿠키 값·내부 토큰·OpenAI 키·자동 생성 비밀번호 0건 |
| QA-SEC-15 | 통과 | 코드: 화면에 `dangerouslySetInnerHTML`·`innerHTML` 없음, 답변은 Markdown 렌더러가 React 요소로 그림 |
| QA-SEC-16 | 기록 | frontend `npm audit --omit=dev`: react-router 높음 1·보통 1(남은 열린 리다이렉트 권고, F-6-4). ai-server `pip-audit`: chromadb 1.5.9 5건(HTTP 서버 경로, 내장 사용이라 해당 없음). backend 자동 점검 도구 없음 |
| QA-SEC-17 | 기록 | nginx·backend·ai-server·postgres 모두 root(uid 0) — R-19 배포 작업 범위 |
| QA-SEC-18 | 통과 | 관리자 1개, 모든 비밀번호 BCrypt 해시, 환경 변수는 해시만 |

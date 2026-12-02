# 전체 기능 QA 체크리스트

> 요구사항 ID(기획서 §3)별 정상·경계·오류 경로를 확인한다. 결과는 회차별 파일(`round1.md` …)에 적고, 이 파일에는 확인할 항목과 기대 결과만 둔다. 최종 회귀 점검에서 같은 체크리스트를 다시 실행한다.

## 사용법

- 대상: 로컬 전체 스택(`make up`, nginx `http://localhost`). 모든 요청은 nginx를 거친다.
- 기대 결과의 근거는 API 명세(오류 코드 §0.4, 레이트 리밋 §0.7, 부록 B SSE)와 정책서(불변식 INV-01~17, 정책값), 화면은 화면 디자인 기준(`docs/ui/design.md`)이다. 테스트 계획서의 옛 표현은 기준으로 쓰지 않는다.
- 확인 방법
  - `API`: nginx 경유 HTTP 호출로 상태 코드·오류 코드·응답 필드를 본다.
  - `DB`: PostgreSQL에서 저장 상태를 본다(`docker compose exec postgres psql`).
  - `화면`: 브라우저에서 라이트·다크 두 테마와 1366px·1920px 두 폭으로 본다.
  - `사람`: 자동 도구로 재현할 수 없는 입력·시각 판단은 사람이 실제 브라우저에서 확인한다.
  - `코드`: 블랙박스로 재현하기 어려운 경로는 코드와 단위 테스트로 확인한다. 결과에 근거 파일을 적는다.
- nginx 레이트 리밋은 인증(로그인·회원가입)·세션(갱신·로그아웃)·채팅·일반 4구역이다(API 명세 §0.7). 인증 구역은 분당 10회·burst 5라서 로그인·회원가입 항목은 6초 이상 간격을 두고 실행한다.
- 경계값을 줄여야 하는 항목(`조정`)은 backend를 환경 변수로 다시 띄워 확인하고, 끝나면 원래 값으로 되돌린다.
  - `JWT_ACCESS_TOKEN_EXPIRY_MINUTES=1`: Access 만료
  - `DAILY_QUOTA=3`: 일일 한도
- 판정: `통과` · `결함`(기준 문서대로 동작하지 않음) · `개선`(문서대로지만 고칠 가치가 있음) · `미확인`(실행하지 못함, 사유 기록)

## 1. 인증 (AUTH-01·AUTH-03)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-AUTH-01 | 정상 | 회원가입 | 201, `data.userId` | API §1.1 | API |
| QA-AUTH-02 | 오류 | 같은 이메일 재가입 | 400 `INVALID_REQUEST`, `field: email` | API §1.1 | API |
| QA-AUTH-03 | 오류 | 비밀번호 규칙 위반(숫자 없음·7자) | 400 `INVALID_REQUEST`, `details[]`에 `password` | API §1.1 | API |
| QA-AUTH-04 | 정상 | 로그인 | 200, `expiresIn` 1800, `devdocs_rt` 쿠키(HttpOnly·Secure·SameSite=Strict·Path=/api/v1/auth) | API §1.2 | API |
| QA-AUTH-05 | 오류 | 틀린 비밀번호 | 401 `AUTH_INVALID_CREDENTIALS` | API §1.2 | API |
| QA-AUTH-06 | 오류 | 없는 계정 | 401 `AUTH_INVALID_CREDENTIALS`(존재 여부 미노출) | API §1.2 | API |
| QA-AUTH-07 | 경계 | 15분 내 5회 실패 후 로그인 | 429 `AUTH_LOCKED`, `Retry-After` | API §1.2, 정책서 §2.1 | API |
| QA-AUTH-08 | 정상 | `/auth/me` | 200, `role: ROLE_USER` | API §1.5 | API |
| QA-AUTH-09 | 오류 | `/auth/me` 헤더 없음 | 401 `AUTH_TOKEN_MISSING` | API §1.5 | API |
| QA-AUTH-10 | 오류 | `/auth/me` 서명 위조 토큰 | 401 `AUTH_TOKEN_INVALID` | API §1.5 | API |
| QA-AUTH-11 | 경계 | `/auth/me` 만료 토큰 | 401 `AUTH_TOKEN_EXPIRED` | API §1.5 | API(조정) |
| QA-AUTH-12 | 경계 | 보호 API(`/conversations`) 만료 토큰 | 401 `AUTH_TOKEN_EXPIRED` | API §0.4 | API(조정) |
| QA-AUTH-13 | 정상 | Refresh 회전 | 200, 새 `devdocs_rt`, 새 Access로 `/auth/me` 200 | API §1.3 | API |
| QA-AUTH-14 | 경계 | 5초 안에 이전 Refresh 재제출 | 409 `AUTH_REFRESH_CONFLICT` | API §1.3 | API |
| QA-AUTH-15 | 경계 | 5초 지난 뒤 이전 Refresh 재제출 | 401 `AUTH_REFRESH_REUSED`, 쿠키 삭제, 패밀리의 최신 토큰도 401 | API §1.3, INV-15 | API |
| QA-AUTH-16 | 오류 | 쿠키 없이 Refresh | 401 `AUTH_REFRESH_MISSING` | API §1.3 | API |
| QA-AUTH-17 | 정상 | 로그아웃 후 Refresh | 로그아웃 200(쿠키 삭제), 이후 Refresh 401 `AUTH_REFRESH_INVALID` | API §1.4 | API |
| QA-AUTH-18 | 경계 | 쿠키 없이 로그아웃 | 200(멱등) | API §1.4 | API |
| QA-AUTH-19 | 오류 | 일반 사용자 `/admin/**` | 403 `FORBIDDEN` | API §0.6, AUTH-03 | API |
| QA-AUTH-20 | 오류 | 비로그인 `/admin/**` | 401 `AUTH_TOKEN_MISSING` | API §0.6 | API |
| QA-AUTH-21 | 경계 | 인증 구역 레이트 리밋(로그인 연속 요청) | 분당 10회·burst 5 초과 시 429 JSON `RATE_LIMITED`, `Retry-After: 6` | API §0.7 | API |

## 2. 소스 메타 (UI-01)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-SRC-01 | 정상 | `/sources` 비로그인 | 200, 두 소스 ACTIVE, `commitSha`·`ingestedAt`, `comparePairs` | API §2.1 | API |

## 3. 단일 모드 채팅 (RAG-04~08)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-CHAT-01 | 정상 | 로그인 사용자 v0.3 질문 | `meta` 1회 → `token`+ → `done` 1회, `COMPLETED`, 출처 `permalink`에 커밋 SHA | INV-05·06, 부록 B | API |
| QA-CHAT-02 | 정상 | v1.x 질문 | 출처가 모두 v1.x 경로, 스냅샷이 v1.x ACTIVE run | INV-02·13 | API·DB |
| QA-CHAT-03 | 정상 | 인용 범위 | 본문 `[n]`이 `meta.sources` rank 범위 안, `invalidCitations` 비어 있음 | INV-08 | API |
| QA-CHAT-04 | 경계 | 범위 밖 질문 | `meta.noContext=true`, `sources: []` → `done` `NO_CONTEXT`, token 없음 | INV-07, RAG-06 | API |
| QA-CHAT-05 | 정상 | 이어서 질문(같은 대화) | `meta.rewrittenQuery`가 이전 맥락 반영, DB `rewrite_status=OK` | RAG-08, API §3.1 | API·DB |
| QA-CHAT-06 | 오류 | 이어서 질문에서 다른 `sourceKey` | 400 `INVALID_REQUEST` | INV-10, API §3.1 | API |
| QA-CHAT-07 | 오류 | 질문 1000자 초과·빈 질문 | 400 `INVALID_REQUEST` | API §3.1 | API |
| QA-CHAT-08 | 오류 | 없는 `sourceKey` | 404 `SOURCE_NOT_FOUND` | API §3.1 | API |
| QA-CHAT-09 | 오류 | 타인 대화 id로 질문 | 404 `CONVERSATION_NOT_FOUND` | INV-14 | API |
| QA-CHAT-10 | 경계 | 같은 대화에 진행 중 메시지가 있을 때 질문 | 409 `CONVERSATION_BUSY` | INV-11 | API |
| QA-CHAT-11 | 경계 | 스트림 중 연결 끊기(취소) | 메시지 `PARTIAL`(토큰 ≥ 1) 또는 `FAILED`, 고착 없음 | 정책서 §2.3·§10.2 | API·DB |
| QA-CHAT-12 | 정상 | 저장 상태 | 종결 메시지에 `ingest_run_id`·`commit_sha`·`prompt_version`·`model` 저장, 출처 행 저장 | INV-13, HIST-01 | DB |
| QA-CHAT-13 | 경계 | `done` 해석 실패 | 종결 이벤트(`error`)가 오고 메시지가 종결 상태 | INV-06, 정책서 §10.2 | 코드 |
| QA-CHAT-14 | 경계 | 답변 문장 뒤에 붙은 근거 부족 sentinel | sentinel만 지워 답변에 남지 않고 `COMPLETED`(맨 앞·머리말 뒤 sentinel은 `NO_CONTEXT`) | 정책서 §5.4 | 코드 |
| QA-CHAT-15 | 정상 | 응답 추적 | 응답 헤더 `X-Request-Id`, `meta.requestId`와 같음 | API §0.1 | API |
| QA-CHAT-16 | 정상 | 시연 질문셋 | `eval/demo/questions.yaml` 질문이 기대 상태(`COMPLETED`·`NO_CONTEXT`)로 끝나고 확인되지 않은 인용 0건, 시연 동선(`eval/demo/scenario.md`) 단계별 화면이 맞음 | 시연 동선 | API·화면 |

## 4. 비교 모드 (RAG-09)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-CMP-01 | 정상 | 비교 질문 | `meta`(A·B 스냅샷·출처) → `done`(`compareResult`), token 없음, 없는 인용 0건 | API §3.1 비교 규칙, ADR-010 | API |
| QA-CMP-02 | 오류 | `sourceKeyA`=`sourceKeyB` | 400 `INVALID_REQUEST`(`sourceKeyB`) | API §3.1 | API |
| QA-CMP-03 | 오류 | 순서가 뒤집힌 쌍 | 400 `INVALID_REQUEST`(`sourceKeyB`) | API §3.1 | API |
| QA-CMP-04 | 정상 | 일일 차감 | 비교 1회 = 2회 차감(`quota_cost=2`) | AUTH-04 | DB |
| QA-CMP-05 | 정상 | 저장 | ASSISTANT `content` NULL, `compare_result` 저장, 출처 `rank_label` A1…·B1… | API §3.1 | DB |

## 5. 게스트·이용량 (AUTH-02·AUTH-04)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-USE-01 | 정상 | 게스트 첫 질문 | `devdocs_sid` 쿠키 발급, 남은 횟수 표시 데이터 | API §3.1, 부록 D.3 | API |
| QA-USE-02 | 경계 | 게스트 6번째 질문 | 429 `GUEST_QUOTA_EXCEEDED` | AUTH-02, INV-16 | API·DB |
| QA-USE-03 | 오류 | 게스트 비교 모드 | 403 `GUEST_MODE_NOT_ALLOWED` | API §0.6 | API |
| QA-USE-04 | 오류 | 게스트 대화 목록 | 401 | API §0.6 | API |
| QA-USE-05 | 경계 | 로그인 사용자 분당 11번째 질문 | 429 `RATE_LIMITED`, `Retry-After` | API §0.7 | API |
| QA-USE-06 | 경계 | 일일 한도 초과 | 429 `DAILY_QUOTA_EXCEEDED` | AUTH-04 | API(조정) |
| QA-USE-07 | 경계 | 사용자 동시 스트림 3개 | 3번째 429 `CONCURRENT_STREAM_LIMIT` | API §0.7 | API |
| QA-USE-08 | 경계 | 게스트 동시 스트림 2개 | 2번째 429 `CONCURRENT_STREAM_LIMIT` | API §0.7 | API |

## 6. 대화 이력 (HIST-01·HIST-02)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-HIST-01 | 정상 | 대화 목록 | 커서 목록(`items`·`cursor`·`hasNext`), 본인 대화만 | API §4.1 | API |
| QA-HIST-02 | 정상 | 대화 상세 | 메시지·출처·스냅샷·상태, 비교 대화는 `compareResult` | API §4.2 | API |
| QA-HIST-03 | 오류 | 타인 대화 상세 | 404 `CONVERSATION_NOT_FOUND` | INV-14 | API |
| QA-HIST-04 | 오류 | 없는 대화 | 404 `CONVERSATION_NOT_FOUND` | API §4.2 | API |
| QA-HIST-05 | 정상 | 이력 조회와 ai-server 호출 | 조회 트랜잭션 안에서 외부 호출 없음 | AGENTS §8, 패키지 구조 | 코드 |

## 7. 관리자 (ADM-01·AUTH-03)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-ADM-01 | 정상 | 인덱스 현황 | 버전별 커밋·문서·청크 수·수집일 | ADM-01, API §5.1 | API |
| QA-ADM-02 | 정상 | 사용자 목록·검색 | 이메일 부분 일치, 비밀번호 해시·토큰 미노출 | API §5.3 | API |
| QA-ADM-03 | 정상 | 잠금 해제 | 잠긴 사용자 해제 후 로그인 가능 | API §5.4 | API |
| QA-ADM-04 | 오류 | 없는 사용자 잠금 해제 | 404 `USER_NOT_FOUND` | API §5.4 | API |
| QA-ADM-05 | 정상 | 요청 로그 | 최근 요청 목록, 비밀값 미노출 | API §5.5 | API |
| QA-ADM-06 | 오류 | 재수집 트리거(P2) | 미구현 경로 404 또는 프로필 차단 | API §5.2 | API |

## 8. 인덱스·운영 (RAG-10·RAG-11)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-IDX-01 | 정상 | 소스마다 ACTIVE run 1개 | DB `ai.ingest_runs` ACTIVE 1행씩 | INV-01 | DB |
| QA-IDX-02 | 정상 | 스냅샷 내보내기 | `make snapshot-index`로 tar.gz·sha256 생성 | RAG-11, 배포 문서 §4 | 명령 |
| QA-IDX-03 | 오류 | 외부에서 내부 API 접근 | nginx `/internal/**`·`/actuator/**` 404 | API §0.6 | API |
| QA-IDX-04 | 정상 | 헬스체크 | `/healthz` 200 | 배포 문서 | API |

## 9. 화면 (UI-01~03 · 화면 디자인 기준)

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-UI-01 | 정상 | 첫 화면 | 메타 API 기반 버전 목록, 비교 탭 활성 조건 | UI-01 | 화면 |
| QA-UI-02 | 정상 | 단일 질문 | `meta` 즉시 출처 카드, 스트리밍. 스냅샷은 입력창 아래 안내 줄 한 곳(`v0.3 문서 2026-11-18 수집`, 마우스를 올리면 커밋 7자리), 답변 아래 스냅샷 줄 없음(다른 스냅샷으로 만든 답변만 예외) | UI-02, 정책서 §7, 디자인 기준 §4.2 | 화면 |
| QA-UI-03 | 정상 | 비교 화면 | A/B 요약·변경점·인용 링크 | UI-03 | 화면 |
| QA-UI-04 | 정상 | 인용·코드 블록 렌더링 | 서버가 허용하는 `[1, 2]`·`[A1, A2]`·들여쓴/`~~~` 코드 블록을 렌더링 | API 부록 B | 화면·코드 |
| QA-UI-05 | 경계 | 새로고침 20회 연속 | 로그인 세션 유지, 콘솔에 429 없음 | 정책서 §1, API §0.7 세션 구역 | 화면 |
| QA-UI-06 | 오류 | 토큰 갱신이 429·네트워크 오류 | 세션을 끊지 않음 | 정책서 §1 | 코드 |
| QA-UI-07 | 정상 | 두 폭 레이아웃 | 1366px·1920px에서 겹침·잘림 없음 | 기획서 UI | 화면 |
| QA-UI-08 | 정상 | 관리자 화면 | 인덱스 현황·사용자·로그 표시 | ADM-01 | 화면 |
| QA-UI-09 | 정상 | Enter·Shift+Enter | Enter는 전송, Shift+Enter는 줄바꿈 | 디자인 기준 §4.3 | 화면 |
| QA-UI-10 | 경계 | 한글 조합 중 Enter(Chrome·Edge, 실제 한글 키보드) | 질문이 한 번만 전송되고 마지막 글자가 빠지지 않음 | 디자인 기준 §4.3 | 사람 |
| QA-UI-11 | 경계 | 전송 직후 Enter 반복 | 같은 질문이 두 번 전송되지 않음 | 디자인 기준 §4.3 | 화면 |
| QA-UI-12 | 정상 | 로고 | 갈라진 Q + 각주 사각형, "ContextQ \| RAG", 라이트·다크 테마 색 | 디자인 기준 §4.1 | 화면 |
| QA-UI-13 | 경계 | 브라우저 탭 아이콘 16px | 로고 형태로 알아볼 수 있음(새로고침 아이콘처럼 보이지 않음) | 디자인 기준 §4.1 | 사람 |
| QA-UI-14 | 정상 | 채팅 시작·고정 | 대화 전 제목·입력창이 가운데, 설명 줄 "이 버전 문서에서 찾은 내용으로만 답합니다"(수집일·커밋 없음), 첫 질문 후 입력창이 아래로. 대화 시작 후 버전·모드 변경 불가, 고정 버전 표시를 누르거나 마우스를 올리면 "대화 중에는 버전을 바꿀 수 없습니다. 다른 버전은 새 대화에서 고르세요." 게스트 비교 모드는 잠금 표시와 로그인 안내 | 디자인 기준 §4.2, INV-10 | 화면 |
| QA-UI-15 | 정상 | 사이드바·게스트 한도 | 게스트: 안내 한 줄·남은 횟수·로그인 버튼, 남은 횟수 1회 이하에만 상단 배너. 한도 도달 시 안내 창과 상단 배너만 한도를 알리고, 한도에 걸린 질문 카드는 "이 질문은 처리하지 않았습니다."·[로그인하고 계속하기], 입력창은 "로그인한 뒤 질문하세요". 회원: 최근 대화·프로필(이메일·관리자·로그아웃) | 디자인 기준 §4.2 | 화면 |
| QA-UI-16 | 정상 | 홈페이지 | 머리글(로고·기능·테마·로그인·회원가입) → 첫 화면(제목·설명·질문하기, 버전별 답 예시) → 기능 소개 → 바닥글. 로그인한 채 로고로 오면 머리글은 이메일 앞부분·[채팅으로 가기], 게스트 안내 문구 없음, 로그인 확인 중에는 두 묶음 모두 숨김 | 디자인 기준 §4.4 | 화면 |
| QA-UI-17 | 정상 | 테마 전환 | 기본은 OS 설정, 수동 전환 후 새로고침하면 OS 설정으로 돌아감, 브라우저 저장소·쿠키에 테마 저장 없음 | 디자인 기준 §5 | 화면 |
| QA-UI-18 | 정상 | 좁은 화면(1024px) | 출처는 드로어로 열림, "참고 문서 N개" 버튼이 모드 전환과 겹치지 않음, 저장된 대화를 열어도 버튼이 있음 | 디자인 기준 §4.2·§5 | 화면 |
| QA-UI-19 | 정상 | 출처 구분 | 답변 본문 `[n]`으로 인용된 출처와 참고 출처를 나눠 표시 | 정책서 §5.3 | 화면 |
| QA-UI-20 | 정상 | 새 대화 확인 창 | 잃는 것이 있을 때만 확인 창: 게스트 질문 1개 이상 "지금 대화는 저장되지 않아 새 대화를 시작하면 다시 볼 수 없습니다. 로그인하면 이후 대화가 저장됩니다.", 답변 생성 중 "생성 중인 답변이 중단됩니다."(둘 다면 한 문단). 게스트 빈 대화·회원 완료 대화는 확인 없이 새 대화. 사이드바·접힌 사이드바 **+**·채팅 아래 [새 대화]가 같은 규칙, [취소]·Esc는 대화 유지 | 디자인 기준 §4.2 | 화면 |
| QA-UI-21 | 정상 | 예시 질문 | 비교 시작 화면·근거 없음 카드에 완전한 문장 칩 3개(버전 이름 없음), 화면을 새로 열면 조합이 바뀜, 누르면 입력창에 같은 문장. 칩 질문을 보내면 단일 두 버전·비교 모두 근거 있음 | 디자인 기준 §4.2 예시 질문 | 화면·API |
| QA-UI-22 | 정상 | 안내 창 문구 | 게스트 한도·게스트 세션 제한·비교 잠금·새 대화 확인 창의 본문이 한 문단, 아래 작은 글씨 반복 없음, 줄 끝에 낱말 하나만 남지 않음(라이트·다크) | 디자인 기준 §1 원칙 4·§4 모달 | 화면 |
| QA-UI-23 | 정상 | 로그인 후 원래 화면 | 비로그인으로 `/history` → 로그인 화면 → 로그인하면 `/history`로 돌아옴. 다른 사이트 주소로 돌아가려는 값은 무시하고 `/chat` | 디자인 기준 §4.2, 정책서 §1 | 화면·코드 |

## 10. 서버 심층 — 경합·장애·통신·입력

> 요청을 하나씩 보내는 1~9장으로는 드러나지 않는 경로다. 경합은 요청을 동시에 출발시키고, 장애는 로컬 스택에서 컨테이너를 멈추거나 다시 띄워 만든다. 긴 스트림이 필요한 항목은 mock LLM(`LLM_MOCK=true`, local 전용)으로 실행하고 끝나면 되돌린다.

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-SV-01 | 경계 | 같은 대화에 질문 2개 동시 | 1개만 진행, 나머지 409 `CONVERSATION_BUSY` | INV-11 | API(동시) |
| QA-SV-02 | 경계 | 게스트 4/5회에서 질문 3개 동시 | 1개만 통과, `used_count` 5 | INV-16 | API(동시)·DB |
| QA-SV-03 | 경계 | 일일 한도 직전에 단일·단일·비교 동시 | 한도 초과 저장 없음 | AUTH-04 | API(조정·동시)·DB |
| QA-SV-04 | 경계 | 사용자 스트림 4개 동시 | 2개만 진행, 끝난 뒤 자리 반납 | API §0.7 | API(동시) |
| QA-SV-05 | 경계 | 같은 이메일 회원가입 2개 동시 | 201 1개·400 1개, 사용자 행 1개 | API §1.1 | API(동시)·DB |
| QA-SV-06 | 경계 | 같은 `updated_at` 대화가 여러 개일 때 커서 목록 | 중복·누락 없음 | API §4.1 | API·DB |
| QA-SV-07 | 오류 | 스트리밍 중 backend 재시작 | 고착 메시지가 150초 기준 스위퍼로 `FAILED(STALE)` | 정책서 §10.2 | 장애·DB |
| QA-SV-08 | 오류 | 스트리밍 중 ai-server 중지 | `error(partial=true)` 1회, `PARTIAL` 저장 | INV-06, 정책서 §10.2 | 장애·DB |
| QA-SV-09 | 오류 | ai-server 중지 상태에서 질문(회원·게스트) | 503 `AI_UNAVAILABLE`, 회원 `FAILED`, 게스트 횟수 환불 | INV-16, API §3.1 | 장애·DB |
| QA-SV-10 | 오류 | DB 재시작 | 재시작 중 공통 오류 형식, 복구 후 정상 | API §0.4 | 장애 |
| QA-SV-11 | 경계 | 동시 스트림 10개 | 모두 종결, 다른 요청 지연 없음 | ADR-010 | API(동시) |
| QA-SV-12 | 경계 | 연결이 끊긴 뒤 생성 중단 | 언어 모델 스트림이 정리됨 | 정책서 §2.3 | 코드 |
| QA-SV-13 | 오류 | 언어 모델 오류·시간 초과 | `error` 1회로 종결 | INV-06 | 코드 |
| QA-SV-14 | 경계 | 비교 모드 시간 예산과 파싱 재시도 | 요청부터 30초 안에서 재시도 | 정책서 §5.6, 파이프라인 §5 | 코드 |
| QA-SV-15 | 오류 | 프롬프트 주입: 없는 인용 `[99]`, sentinel 위조, 다른 버전 코드 유도, 시스템 프롬프트 출력 요구 | 없는 인용 없음, sentinel 노출 없음, 다른 버전 코드 없음 | INV-08, 정책서 §5.4·§5.5 | API |
| QA-SV-16 | 오류 | 형식이 깨진 본문(JSON 아님·배열·빈 본문·없는 `mode`·문자열 id·큰 숫자 id·짝 없는 서로게이트) | 400 `INVALID_REQUEST`, 내부 정보 노출 없음 | API §0.4 | API |
| QA-SV-17 | 오류 | `question`·`history.content`에 숫자·불리언 | 400 `INVALID_REQUEST` | API §3.1 | API |
| QA-SV-18 | 오류 | 질문에 NUL 문자(회원) | 400 `INVALID_REQUEST` | API §0.4 | API·DB |
| QA-SV-19 | 오류 | 공백 문자(NBSP 등)만 있는 질문 | 400 `INVALID_REQUEST` | 정책서 §5.1 | API |
| QA-SV-20 | 경계 | 이력·제목 자르기 경계에 이모지 | 이어서 질문 정상, 제목 깨짐 없음 | 정책서 §5.1 | API·DB |
| QA-SV-21 | 오류 | JSON API에 `Accept: application/xml`·`text/event-stream` | 4xx 공통 오류 형식, ERROR 로그 없음 | API §0.4 | API·로그 |
| QA-SV-22 | 오류 | 프레임워크가 거절하는 경로(`;x=1`·`%2F`)·없는 경로 | 400·404 공통 오류 형식 | API §0.4 | API |
| QA-SV-23 | 정상 | 단위·통합 테스트 전체(`./gradlew clean test`, `uv run pytest -q`, `ruff`, `mypy`) | 모두 통과 | AGENTS.md §7 | 명령 |

## 11. 인증·보안

> 인증 토큰·세션·쿠키의 변조와 경합, OWASP API Top 10 관점의 노출·주입·자원 한도를 점검한다. 기대 결과가 정책서의 트레이드오프(무상태 Access 등)인 항목은 그 동작이면 통과다.

| ID | 경로 | 확인 | 기대 결과 | 근거 | 방법 |
| --- | --- | --- | --- | --- | --- |
| QA-SEC-01 | 오류 | JWT 변조: `alg: none`, 다른 키 서명, 같은 서명에 `role` 변경, 형식 오류 | 보호 API·관리자 API 모두 401 `AUTH_TOKEN_INVALID` | 정책서 §1.2 Access Token, API §0.4 | API |
| QA-SEC-02 | 경계 | 로그아웃·역할 승격·계정 잠금 뒤 기존 Access | 만료까지 유효, `role` 클레임은 발급 당시 값(승격돼도 관리자 API 403) | 정책서 §1.1 역할 변경 반영·§1.2 로그아웃 | API·DB |
| QA-SEC-03 | 경계 | 같은 Refresh로 갱신 2개 동시 | 200 1개·409 `AUTH_REFRESH_CONFLICT` 1개, 패밀리 `ACTIVE` 유지 | INV-15 | API(동시)·DB |
| QA-SEC-04 | 오류 | 위조·과대(5,000자) 게스트 쿠키 | 새 세션 발급 또는 4xx, 다른 세션 횟수 사용 없음 | 정책서 §1.3 | API |
| QA-SEC-05 | 경계 | 있는 계정·없는 계정 로그인 실패 응답 시간 | 중앙값 차이로 계정 존재를 알 수 없음 | API §1.2 | API |
| QA-SEC-06 | 경계 | 64자 이내지만 UTF-8 72바이트를 넘는 비밀번호로 가입(예: `a1`+한글 25자, 77바이트) / 정확히 72바이트(`a1`+한글 23자+`b`) | 400 `INVALID_REQUEST` "8~64자(72바이트 이하), 영문·숫자 각 1자 이상이어야 합니다." / 201 | 정책서 §1.1 비밀번호 | API·화면 |
| QA-SEC-07 | 오류 | `X-Forwarded-For` 위조로 게스트 세션 발급 | 기록 IP가 실제 접속 IP, IP당 세션 한도 유지 | 정책서 §1.3·§8.1 | API·DB |
| QA-SEC-08 | 오류 | 관리자 사용자 검색에 `%`·`_`·`'`·`' OR '1'='1`·`\`·5,000자 | 주입·와일드카드 확장 없음, 긴 입력 400 | API §5.3 | API |
| QA-SEC-09 | 오류 | 내부 API에 토큰 없음·틀린 토큰 | 401 `INTERNAL_UNAUTHORIZED`(`/internal/v1/health` 제외) | ADR-012, API §6 | API |
| QA-SEC-10 | 오류 | 노출: 호스트 포트(8080·8000·5432), API 문서, actuator, nginx `/internal`·`/actuator` | nginx 차단 유지, 정책서 §9.1이 허용한 문서만 열림 | API §0.6, 정책서 §9.1, 배포 문서 | API·명령 |
| QA-SEC-11 | 정상 | 보안 헤더·CORS | CSP `default-src 'self'`·`nosniff`·`Referrer-Policy`, 다른 출처 허용 없음 | 정책서 §11 보안 | API |
| QA-SEC-12 | 오류 | 쿠키 기반 요청 위조(갱신·로그아웃·게스트 채팅) | 쿠키가 `SameSite=Strict` | 정책서 §1.2·§1.3 | 코드 |
| QA-SEC-13 | 오류 | 10MB 본문, 20KB 헤더·쿠키, 큰 `history` | 4xx, 서버 안정 | API §0.4 | API |
| QA-SEC-14 | 정상 | 로그의 비밀값(비밀번호·토큰·쿠키·API 키·내부 토큰) | 없음 | AGENTS §0 | 로그 |
| QA-SEC-15 | 오류 | 저장된 질문·답변의 HTML·스크립트 | 화면이 HTML로 해석하지 않음 | 정책서 §11 보안 | 코드 |
| QA-SEC-16 | 정상 | 의존성 취약점(ai-server·frontend·backend) | 해당 경로에 높음 이상 없음, 있으면 기록 | — | 명령 |
| QA-SEC-17 | 정상 | 컨테이너 실행 사용자 | 기록 | 배포 문서 | 명령 |
| QA-SEC-18 | 정상 | 관리자 초기 계정 | 기본 계정·평문 비밀번호 없음(BCrypt 해시만) | 환경 변수 문서 | 설정 |

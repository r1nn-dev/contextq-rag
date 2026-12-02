# QA 4차 결과 — 인증·보안 점검

> 체크리스트: `eval/qa/checklist.md` §11 `QA-SEC-01~18`. 결함·개선의 처리 위치는 이 결과를 근거로 정한다.

## 실행 환경

| 항목 | 값 |
| --- | --- |
| 스택 | 로컬 전체 스택(nginx·backend·ai-server·postgres), develop `27b6f81` 기준 이미지 |
| 경로 | 사용자 요청은 nginx `http://localhost` 경유. 노출 확인은 호스트 포트(8080·8000·5433)로도 요청했다 |
| 도구 | HTTP 호출 스크립트, `psql`, 컨테이너 로그·`id`, `pip-audit`, `npm audit`. 도구는 저장소에 넣지 않았다 |
| 점검 계정 | 실행마다 `qa-*@example.com`을 새로 만들었다. 역할·잠금 항목은 점검 계정의 DB 값을 잠시 바꿨다가 되돌렸다 |
| 비밀값 | 내부 토큰·JWT 서명 키·로그의 자동 생성 비밀번호 값은 출력하지 않았다 |

## 요약

| 판정 | 건수 |
| --- | --- |
| 통과 | 11 |
| 결함 | 2 |
| 개선 | 5 |
| 미확인 | 0 |

- 토큰 변조·동시 갱신·쿠키 위조·검색 주입·내부 토큰은 모두 막혔다.
- 결함 2건은 비밀번호 바이트 제한과 전달 IP 헤더 처리다.

## 결함

| ID | 현상 | 재현 | 원인 (확인한 곳) | 처리 |
| --- | --- | --- | --- | --- |
| QA-SEC-06 | 64자 이내지만 UTF-8 72바이트를 넘는 비밀번호로 가입하면 500 `INTERNAL_ERROR`, 계정은 생기지 않는다 | 비밀번호 `a1` + 한글 25자(77바이트)로 `POST /api/v1/auth/signup` → 500 | 비밀번호 규칙은 글자 수(8~64자)로 검사하지만 BCrypt는 72바이트까지만 받아 `IllegalArgumentException`을 던진다. 가입 서비스는 이 예외를 처리하지 않는다(`SignupService`) | 정책서 §1.1 비밀번호 규칙(바이트 상한 또는 사전 해시) 결정 후 수정 |
| QA-SEC-07 | 게스트가 `X-Forwarded-For`를 위조하면 그 값이 세션 IP로 저장되어 IP당 신규 세션 한도(시간당 30개)를 우회할 수 있다 | 게스트 질문에 `X-Forwarded-For: 203.0.113.10~12` → `app.guest_sessions.ip_address`에 위조값 3개 저장 | nginx가 받은 헤더 뒤에 접속 IP를 덧붙이고(`$proxy_add_x_forwarded_for`), backend(`forward-headers-strategy: native`)는 사설 대역을 신뢰해 맨 앞 값을 쓴다. 로컬처럼 접속 IP가 사설 대역이면 위조값이 채택된다. nginx 요청 한도는 접속 IP 기준이라 영향 없음 | nginx가 `X-Forwarded-For`를 접속 IP로 덮어쓰도록 수정 |

## 개선

| ID | 현상 | 근거 | 처리 |
| --- | --- | --- | --- |
| QA-SEC-10 | 로컬 오버레이가 backend 8080·ai-server 8000·postgres 5433을 모든 인터페이스(`0.0.0.0`)에 연다. 같은 네트워크의 다른 기기에서 nginx 한도·차단을 거치지 않고 backend·ai-server 문서(`/docs`, `/openapi.json`)·DB에 닿을 수 있다 | 배포 문서 > 로컬 오버레이는 포트를 연다고만 적고 바인딩 주소는 정하지 않는다. `127.0.0.1`로 묶어도 개발 용도는 유지된다 | infra 수정 |
| QA-SEC-13 | 10MB 본문(413)·20KB 헤더·쿠키(400)에 nginx가 HTML로 응답한다 | API 명세 §0.3 공통 오류 형식. 429는 이미 JSON(§0.7) | infra 수정(413·400 JSON) |
| QA-SEC-14 | backend 기동 로그에 Spring Security 기본 사용자의 자동 생성 비밀번호가 찍힌다. Basic·폼 로그인이 꺼져 있어 이 계정으로는 접근되지 않는다(8080 actuator·보호 API 모두 401) | `UserDetailsServiceAutoConfiguration` 기본 동작 | backend 설정에서 기본 사용자 자동 구성 제외 |
| QA-SEC-16 | frontend `react-router-dom` 6.x에 높음 등급 취약점 3건(열린 리다이렉트 경유 XSS 등). `npm audit fix`로 6.x 안에서 해결된다 | `npm audit --omit=dev` | frontend 의존성 갱신 |
| QA-SEC-17 | backend·ai-server·nginx·postgres 컨테이너가 모두 root로 실행된다 | 각 컨테이너 `id -u` = 0, `Dockerfile`에 `USER` 없음 | 배포 작업에서 비루트 실행 검토 |

## 통과 항목 메모

- QA-SEC-01: `alg: none`(서명 있음·없음), 다른 키 HS256, 같은 서명에 `role: ROLE_ADMIN`, 형식 오류 → 보호 API·관리자 API 모두 401 `AUTH_TOKEN_INVALID`. 발급 토큰 헤더 `alg` HS256, 클레임 `sub`·`role`·`iat`·`exp`·`jti`.
- QA-SEC-02: 로그아웃 뒤 기존 Access 200, 역할을 관리자로 바꾼 뒤 기존 Access로 관리자 API 403, 잠금 뒤 기존 Access 200 — 정책서 §1.1·§1.2의 무상태 Access 트레이드오프대로.
- QA-SEC-03: 같은 Refresh 동시 2회 → 200·409 `AUTH_REFRESH_CONFLICT`, 패밀리 `ACTIVE`.
- QA-SEC-04: 위조 게스트 쿠키 → 새 세션 쿠키 발급, 5,000자 쿠키 → 정상 처리(새 세션).
- QA-SEC-05: 로그인 실패 응답 시간 중앙값 — 있는 계정 81ms, 없는 계정 76ms(각 4회).
- QA-SEC-08: `%`·`_`·`'`·`' OR '1'='1`·`\` 검색 결과 0건(와일드카드 확장 없음), 5,000자 400.
- QA-SEC-09: ai-server 스트림·reload·소스 조회에 토큰 없음·틀린 토큰 → 401 `INTERNAL_UNAUTHORIZED`.
- QA-SEC-10(nginx 경로): `/internal/**`·`/actuator/**` 404. `/swagger-ui`·`/v3/api-docs`는 열려 있고 정책서 §9.1이 모든 프로필에서 허용한다.
- QA-SEC-11: 화면·API 응답에 CSP `default-src 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. 다른 출처의 사전 요청·GET에 `Access-Control-Allow-Origin` 없음.
- QA-SEC-12: Refresh·게스트 쿠키가 `SameSite=Strict`(`RefreshCookies`, `GuestCookies`).
- QA-SEC-13: 큰 본문·헤더·쿠키·`history`(500개 × 3,000자) 모두 4xx, 서버 정상.
- QA-SEC-14(비밀값): 컨테이너 로그에서 비밀번호·Bearer 토큰·쿠키 값·API 키·내부 토큰이 나오지 않았다(자동 생성 비밀번호 1건은 개선에 기록).
- QA-SEC-15: 화면 코드에 `dangerouslySetInnerHTML`·`innerHTML`이 없고 답변 Markdown을 React 요소로 그린다.
- QA-SEC-18: 관리자 초기 계정은 `ADMIN_EMAIL`·`ADMIN_PASSWORD_BCRYPT`(해시)로만 만들고 기본값이 비어 있다.

## 관찰 (체크리스트 밖·조치 불필요)

| # | 현상 | 근거 | 제안 위치 |
| --- | --- | --- | --- |
| 1 | `chromadb` 1.5.9에 알려진 취약점 5건(인증 없는 원격 코드 실행 등, 수정 버전 없음). 모두 Chroma HTTP 서버 경로라 내장 방식으로 쓰는 이 서비스에는 해당하지 않는다 | `pip-audit`, ADR-002 내장 Chroma | 기록 |
| 2 | backend Java 의존성은 자동 점검 도구가 없고 저장소의 Dependabot 알림이 꺼져 있다 | GitHub API 403 "Dependabot alerts are disabled" | 저장소 설정에서 Dependabot 알림 켜기 검토 |
| 3 | 누구나 다른 사용자 이메일로 틀린 비밀번호 5회를 보내 15분 잠금을 걸 수 있다 | 정책서 §1.1 계정 잠금(계정 기준) — 정책대로 | 기록 |
| 4 | API 응답에 `X-Content-Type-Options`가 두 번 붙는다(nginx·backend) | 응답 헤더 | QA-SEC-13 infra 수정 때 함께 정리 |
| 5 | 로컬 HTTP 응답에도 HSTS가 붙는다. 브라우저는 HTTP 응답의 HSTS를 무시한다 | 응답 헤더 | 기록 |

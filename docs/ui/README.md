# docs/ui — UI 목업 및 화면 스크린샷

> `landing.html`·`app.html`은 실제 프론트엔드 구현체가 아닌 **설계 의도를 시각화한 목업**이다. `screenshots/`는 실제 화면을 캡처한 이미지다.
> 색·글꼴·컴포넌트 형식과 라이트·다크 테마 기준은 `design.md`가 기준이다.

---

## 디렉토리 구조

```
docs/ui/
├── README.md               ← 이 파일
├── design.md               ← 화면 디자인 기준 (라이트·다크 테마 토큰, 컴포넌트 형식, 화면에서 피할 요소)
├── landing.html            ← 랜딩 페이지 (서비스 소개 + 로그인 진입)
├── app.html                ← 앱 와이어프레임 (인터랙티브, JS 상태 기반)
└── screenshots/            ← 실제 화면 캡처 — 라이트 17장
    ├── 01-home-hero.png
    ├── ...
    ├── 17-admin-users.png
    └── dark/               ← 같은 17개 화면의 다크 테마 캡처
        ├── 01-home-hero.png
        └── ...
```

---

## landing.html — 랜딩 페이지

**역할**: 서비스의 첫 화면. 소개 섹션 + 로그인·회원가입 CTA.

**포함 섹션**

| 섹션 | 내용 |
|---|---|
| Hero | 서비스 한 줄 설명, 주요 메시지, 시작 버튼 |
| 기능 소개 | SINGLE 모드 / COMPARE 모드 / 출처 기반 답변 3가지 핵심 기능 카드 |
| 로그인 / 회원가입 CTA | 계정 없이도 게스트로 체험 가능함을 안내 |

**열기**

```bash
# 브라우저에서 직접 열기
open docs/ui/landing.html          # macOS
xdg-open docs/ui/landing.html     # Linux
```

**스크린샷 대응**

| 화면 | 파일 |
|---|---|
| 히어로 섹션 | `screenshots/01-home-hero.png` |
| 기능 소개 섹션 | `screenshots/02-home-features.png` |

---

## app.html — 앱 와이어프레임

**역할**: 로그인 이후 전체 사용자 흐름을 인터랙티브하게 탐색하는 와이어프레임.

**작동 방식**: JS 상태(state) 기반 화면 전환. 버튼 클릭 → 상태 변경 → 해당 뷰 렌더링.

> **주의**: 한 번에 하나의 화면만 렌더링되므로 브라우저에서 열었을 때 모든 화면이 동시에 보이지 않는다.  
> 전체 화면 목록은 아래 `screenshots/` 섹션을 참고.

**탐색 가능한 주요 흐름**

| 흐름 | 진입 방법 |
|---|---|
| 게스트 질문 | 초기 화면에서 질문 입력 |
| 회원가입 / 로그인 | 헤더 버튼 클릭 |
| 새 대화 시작 | 로그인 후 사이드바 "새 대화" |
| SSE 스트리밍 답변 | 질문 제출 후 로딩 → 완료 순서로 전환 |
| COMPARE 모드 | 모드 선택 후 두 버전 선택 |
| 대화 이력 | 사이드바 이력 항목 클릭 |
| 관리자 패널 | admin 계정 로그인 후 접근 |

**열기**

```bash
open docs/ui/app.html
```

---

## screenshots/ — 실제 화면 캡처

**역할**: app.html이 JS 상태 기반이라 단독으로 문서 역할이 불충분한 한계를 보완한다.
보고서·발표 슬라이드에 직접 삽입할 수 있도록 각 화면을 정적 이미지로 고정한다.

**캡처 조건**: develop `2fd6e0c` 로컬 스택을 nginx로 열어 Chromium 1440×900으로 캡처했다. 라이트는 `screenshots/`, 다크는 `screenshots/dark/`에 같은 파일 이름으로 둔다(브라우저 테마 설정으로 전환, 디자인 기준 §5). 회원 화면은 시연용 계정 `demo@example.com`, 관리자 화면은 시연용 관리자 계정이다.

**파일명 규칙**: `{번호}-{화면-이름}.png` — 번호 prefix로 순서 보장, 슬라이드 삽입 시 파일 탐색 편의.

### 화면 목록

| 번호 | 파일명 | 화면 설명 | 비고 |
|---|---|---|---|
| 01 | `01-home-hero.png` | 홈 첫 화면 | 게스트 머리글, "같은 질문, 버전별 답" 예시 |
| 02 | `02-home-features.png` | 홈 기능 소개 | 기능 카드 4개 |
| 03 | `03-chat-guest.png` | 게스트 질문 화면 | 로그인 없이 단일 질문 답변, 사이드바 게스트 질문 1/5 |
| 04 | `04-auth-register.png` | 회원가입 | 이메일·비밀번호·비밀번호 확인 |
| 05 | `05-auth-login.png` | 로그인 | — |
| 06 | `06-chat-new.png` | 새 대화 시작 | 로그인 후 시작 화면, 버전·모드 선택과 입력창 안내 줄 |
| 07 | `07-chat-typing.png` | 질문 입력 중 | 보내기 전 |
| 08 | `08-chat-sse-meta.png` | 출처 수신 직후 | SSE `meta` 수신, 참고 문서가 답변보다 먼저 표시되고 답변 생성 중 |
| 09 | `09-chat-done.png` | 답변 완료 | SSE `done`, 인용 번호와 "답변에 인용된 문서"·"함께 검색된 문서" 구분 |
| 10 | `10-chat-no-context.png` | NO_CONTEXT | 문서에 없는 내용 질문 시 근거 없음 카드와 예시 질문 |
| 11 | `11-modal-session-limit.png` | 게스트 한도 안내 창 | 게스트 6번째 질문 (`GUEST_QUOTA_EXCEEDED`) |
| 12 | `12-compare-input.png` | 비교 모드 입력 | 두 버전 안내 줄과 예시 질문 |
| 13 | `13-compare-done.png` | 비교 모드 결과 | v0.3 ↔ v1.x 나란히, 달라진 점 표 |
| 14 | `14-history-list.png` | 대화 이력 목록 | 이력 페이지 |
| 15 | `15-history-detail.png` | 저장된 대화 | 과거 대화 재열람, [이어서 질문하기]·[새 대화] |
| 16 | `16-admin-index.png` | 관리자 인덱스 현황 | `source_key`별 활성 인덱스와 최근 수집 이력 |
| 17 | `17-admin-users.png` | 관리자 사용자 관리 | 가입 계정 조회, 오늘 이용량, 잠금 해제 |

---

## 화면 업데이트 방법

UI가 변경되면 해당 번호 파일을 라이트·다크 두 장 모두 교체해 커밋한다.

```bash
# 예시: 09번 화면 교체
cp new-light.png docs/ui/screenshots/09-chat-done.png
cp new-dark.png docs/ui/screenshots/dark/09-chat-done.png
git add docs/ui/screenshots/09-chat-done.png docs/ui/screenshots/dark/09-chat-done.png
git commit -m "docs(docs): 09-chat-done 화면 갱신"
```

HTML 목업 변경 시:

```bash
git add docs/ui/landing.html docs/ui/app.html
git commit -m "docs(docs): 목업 HTML 갱신 — <변경 내용 한 줄>"
```

---

end.
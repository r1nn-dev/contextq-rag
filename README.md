# ContextQ-RAG

> **공식 기술 문서 연계 LLM 기반 개발 학습 질의응답 플랫폼**

LangChain 공식 문서를 버전별(v0.3 · v1.x)로 따로 색인하고, 사용자가 고른 버전의 문서에서만 검색해 출처와 함께 답하는 RAG 기반 Q&A 서비스입니다. 근거가 부족하면 답변을 만들지 않습니다.

---

## 실제 화면

| 단일 질문 — 출처를 먼저 보이고 답변 스트리밍 | 버전 비교 — 두 버전 답과 달라진 점 |
| --- | --- |
| ![답변 완료](docs/ui/screenshots/09-chat-done.png) | ![비교 결과 (다크)](docs/ui/screenshots/dark/13-compare-done.png) |
| **근거가 없으면 답하지 않음** | **관리자 — 버전별 활성 인덱스** |
| ![근거 없음](docs/ui/screenshots/10-chat-no-context.png) | ![인덱스 현황](docs/ui/screenshots/16-admin-index.png) |

전체 17개 화면(라이트·다크)은 [`docs/ui/README.md`](docs/ui/README.md)에 있습니다.

---

## 문제와 해결

범용 LLM은 LangChain v1.x 질문의 **65~75%**에 이전 버전(v0.3) API를 섞어 답하고, 질문에 버전을 적어 줘도 줄지 않습니다. 두 버전 문서를 한 곳에 넣은 일반 RAG도 v1.x 질문 검색 결과의 **59%**가 다른 버전 문서입니다([`eval/results/E3/prevalence.md`](eval/results/E3/prevalence.md)). 이 프로젝트는 버전 혼입을 세 층위로 나눠 각각 막고, 실험으로 효과를 잽니다.

| 층위 | 문제 | 해결 (기능) | 측정 | 결과 |
| --- | --- | --- | --- | --- |
| L1 소스 | 버전마다 저장소·포맷·URL이 달라 수집 단계에서 섞인다 | 버전별 Source Adapter, 수집 커밋 SHA 고정, 커밋 고정 permalink 출처 | — | 출처 링크가 수집 커밋에 고정 |
| L2 검색 | 버전 구분 없이 검색하면 다른 버전 청크가 섞인다 | 버전별 컬렉션 분리 검색, 유사도 임계값 τ 미만이면 LLM 미호출(NO_CONTEXT) | E1 | 다른 버전 혼입 **35% → 0%** |
| L2 검색 | 청크 단위가 검색 품질을 좌우한다 | 구조 인식 청킹(전략 C) · Top-K 8 | E2 | 사전 결정 규칙으로 C·K=8 채택 |
| L3 생성 | 검색이 깨끗해도 LLM이 사전 지식으로 다른 버전 코드를 쓴다 | 근거 제한 프롬프트, 인용 검증, 생성 단계 근거 부족 판정 | E3 | 답변 버전 오류 **32.5% → 5.0%** |

이 밖에 대화 이력 기반 질의 재작성(이어서 질문), 두 버전 비교 모드, 회원·게스트 이용량 제한, 관리자 인덱스 현황 화면이 있습니다.

---

## 실험 결과

측정 전에 결정 규칙을 커밋하고(`eval/decision_rules.md`) 질문셋 `eval-v1`(Q-ret 40 · Q-oos 10)으로 측정했습니다. 합격선은 [`docs/experiments/evaluation.md`](docs/experiments/evaluation.md) §5.1입니다.

### E1 — 버전 격리 효과 (L2)

| 조건 | 다른 버전 혼입률 (Top-5) | v1.x 질문 혼입률 | Hit@5 | MRR@5 |
| --- | --- | --- | --- | --- |
| E1-N 두 버전 한 컬렉션, 필터 없음 | 35.0% | 59.0% | 0.550 | 0.308 |
| E1-C 버전별 컬렉션 분리 (본 시스템) | **0%** | **0%** | 0.625 | 0.403 |

- NO_CONTEXT 임계값 τ: v0.3 0.29 · v1.x 0.3687. 범위 밖 질문 거르기(Recall_NC)는 4/9 · 5/9로 합격선(8/9)에 미달하고, 생성 단계 근거 부족 판정까지 합쳐 범위 밖 질문 20개 중 17개를 처리합니다. 오차단(FPR_NC)은 0/20 · 1/20로 합격입니다.
- 출처: [`eval/results/E1/analysis.md`](eval/results/E1/analysis.md), τ 재보정 [`eval/results/R12/report.md`](eval/results/R12/report.md) §1

### E2 — 청킹 전략과 Top-K (L2)

| 전략 | Hit@3 | Hit@5 | Hit@8 | MRR@5 | 코드 블록 보존율 |
| --- | --- | --- | --- | --- | --- |
| A 고정 길이 분할 | 0.500 | 0.625 | 0.700 | 0.404 | 0.855 |
| B 재귀 분할 | 0.500 | 0.625 | 0.700 | 0.403 | 0.834 |
| **C 구조 인식(H2 섹션·코드 펜스 보존)** | **0.550** | **0.650** | **0.775** | **0.445** | **1.000** |

- 결정 규칙으로 전략 C, 운영 Top-K 8을 채택했습니다. C도 Hit@5·MRR@5 합격선(0.70·0.60)에는 미달합니다.
- 출처: [`eval/results/E2/decision.md`](eval/results/E2/decision.md)

### E3 — 답변 버전 오류 (L3)

같은 40문항을 네 조건으로 답하게 하고 Claude 채점기로 버전 오류를 판정했습니다.

| 조건 | 버전 오류 | 근거 충실 | 유용성 ≥1 |
| --- | --- | --- | --- |
| L0 범용 LLM | 13/40 (32.5%) | — | 26/40 |
| L1 범용 LLM + 버전 명시 | 17/40 (42.5%) | — | 21/40 |
| R1 본 시스템 RAG (τ=0) | 1/40 (2.5%) | 35/39 | 33/40 |
| **R2 본 시스템 RAG (운영)** | **2/40 (5.0%)** | 31/36 | 31/40 |

- 목표(R2 < L0·L1, 20% 이하)를 충족했습니다. R2의 근거 충실·유용성이 R1보다 낮은 것은 NO_CONTEXT 8건(답하지 않음)이 포함되기 때문입니다.
- 사람 표본 20건과 채점기의 일치도(κ): 채점 전
- 출처: [`eval/results/E3/analysis.md`](eval/results/E3/analysis.md)

### 질문 일반화 검증 (Q-gen)

결정 규칙을 정한 뒤 새로 만든 검증 질문셋 24문항(범위 밖 12문항 별도)으로 다시 쟀습니다.

| 지표 | 결과 | 목표 |
| --- | --- | --- |
| Hit@5 | 12/24 (0.50) | ≥ 0.70 — 미달 |
| 영문 식별자가 있는 질문 Hit@5 | 3/3 (1.00) | — |
| 한국어만 있는 질문 Hit@5 | 9/21 (0.43) | — |
| 범위 밖 질문 거르기 | 9/12 (0.75) | ≥ 10/12 — 미달 |

- 한국어만으로 된 질문은 영어 문서와 유사도가 낮게 나옵니다. 출처: [`eval/results/R12/report.md`](eval/results/R12/report.md) §3

---

## 아키텍처

```mermaid
graph LR
    B[브라우저<br/>React SPA] -->|HTTP| N[nginx<br/>화면·/api·레이트 리밋]
    N -->|REST / SSE| BE[Spring Boot<br/>인증·이력·이용량·SSE 중계]
    BE -->|"내부 API (X-Internal-Token)"| AI[FastAPI<br/>RAG 파이프라인]
    BE --> PG[(PostgreSQL<br/>app 스키마)]
    AI --> PG2[(PostgreSQL<br/>ai 스키마)]
    AI --> CH[(Chroma 내장<br/>버전별 컬렉션)]
    AI -->|임베딩·생성| OAI[OpenAI API]
```

- 컨테이너 4개(nginx · backend · ai-server · postgres)를 Docker Compose로 띄웁니다. Chroma는 ai-server 안에 내장됩니다(ADR-002).
- 답변은 `meta`(출처) → `token`… → `done` 순서의 SSE로 오고, 화면은 `fetch` + `ReadableStream`으로 받습니다(ADR-003).
- 인덱스는 로컬에서 미리 만들고 스냅샷으로 복원합니다(ADR-005). 상세 그림은 [`docs/architecture/diagrams.md`](docs/architecture/diagrams.md).

---

## 기술 스택

| 계층 | 기술 |
| --- | --- |
| AI 서버 | Python 3.12, FastAPI, LangChain, Chroma(내장), OpenAI `text-embedding-3-small` · `gpt-4o-mini` |
| 백엔드 | Java 21, Spring Boot 4.1.2, PostgreSQL |
| 프론트엔드 | React, TypeScript, Vite |
| 인프라 | Docker Compose, nginx (로컬 실행. EC2 배포는 v1.1.0) |
| 패키지 관리 | uv (Python), Gradle (Java), npm (Node.js) |
| 로컬 훅 | lefthook (`pre-commit`, `commit-msg`, `pre-push`) |

---

## 로컬 실행

### 사전 준비

- Docker Desktop
- 저장소 루트에서 `.env.example`을 복사해 `.env`를 만들고 `OPENAI_API_KEY` 등 필수 값을 채웁니다. 변수 설명은 [`docs/ops/env-reference.md`](docs/ops/env-reference.md).

```bash
cp .env.example .env
```

### 인덱스 준비 (최초 1회)

처음에는 인덱스가 없어 ai-server 헬스체크가 503입니다. 둘 중 하나를 한 번 합니다.

```bash
# A. 스냅샷 복원 (임베딩 비용 없음) — 경로는 ai-server/ 기준
make restore-index SNAPSHOT=data/snapshots/snapshot-langchain_v03-run6.tar.gz
make restore-index SNAPSHOT=data/snapshots/snapshot-langchain_v1x-run10.tar.gz

# B. 직접 빌드 (OpenAI 임베딩 비용 발생)
make ingest SOURCE=langchain_v03     # 수집 → 청킹 → 임베딩 → 검증
make ingest SOURCE=langchain_v1x
make activate-index RUN=<id>         # 소스마다 READY run 활성화
```

### 전체 스택 기동

```bash
make up          # 이미지 빌드 + 기동 → http://localhost
make demo-check  # 컨테이너·헬스·소스 확인과 게스트 질문 1회
make down        # 종료 (볼륨 보존)
```

Git Bash처럼 `make`가 없으면 같은 명령을 직접 씁니다.

```bash
docker compose --env-file .env -f infra/docker-compose.yml -f infra/docker-compose.local.yml up -d --build
```

| 서비스 | 주소 |
| --- | --- |
| 웹 (nginx — 화면 + `/api`) | `http://localhost` |
| 백엔드 직접 (로컬 오버레이, 127.0.0.1만) | `http://localhost:8080` |
| AI 서버 직접 (로컬 오버레이, 127.0.0.1만) | `http://localhost:8000` |
| 프론트엔드 개발 서버 (`npm run dev`) | `http://localhost:5173` |

서비스별 개발 환경 설정은 [`docs/ops/local-setup.md`](docs/ops/local-setup.md)를 따릅니다.

---

## 테스트

```bash
cd ai-server && uv run pytest -q              # AI 서버 단위 테스트 (LLM 호출 제외)
cd backend/contextq && ./gradlew clean test   # 백엔드
cd frontend && npm test                       # 프론트엔드 단위 테스트
make eval                                     # 검색 실험 E1·E2 재실행 (임베딩 비용 발생)
```

---

## 프로젝트 구조

```
contextq-rag/
├── ai-server/          # FastAPI — RAG 파이프라인, 검색, 인덱스 빌드, 평가 러너
│   └── configs/        # 프롬프트·모델·검색 설정 (YAML)
├── backend/contextq/   # Spring Boot — 인증, 대화 이력, 이용량, SSE 중계
├── frontend/           # React — 채팅·비교·이력·관리자 화면
├── infra/              # Docker Compose, nginx
├── eval/               # 평가 질문셋·결정 규칙·실험 결과·시연 질문
├── scripts/            # 운영 보조 스크립트
├── contracts/          # SSE 이벤트 계약 스키마
├── docs/               # 기획·정책·명세·ADR·운영·화면 문서
├── AGENTS.md           # AI 에이전트 작업 규칙 (CLAUDE.md는 진입점)
├── CONTRIBUTING.md     # 브랜치·커밋·PR 규칙
├── Makefile            # 단축 명령
└── .env.example        # 환경 변수 키 목록
```

---

## 문서

| 문서 | 내용 |
| --- | --- |
| [`docs/planning/planning.md`](docs/planning/planning.md) | 기획서 — 문제 정의(L1·L2·L3), 기능 범위 |
| [`docs/planning/policy.md`](docs/planning/policy.md) | 정책서 — 인증·이용량·상태 전이·오류 처리 |
| [`docs/specs/api-spec.md`](docs/specs/api-spec.md) | REST·SSE API 명세 |
| [`docs/specs/rag-pipeline.md`](docs/specs/rag-pipeline.md) | RAG 파이프라인 설계 |
| [`docs/architecture/db-design.md`](docs/architecture/db-design.md) | DB 설계 |
| [`docs/adr/`](docs/adr/) | 아키텍처 결정 기록 |
| [`docs/experiments/evaluation.md`](docs/experiments/evaluation.md) | 평가 지표·합격선·보고 기준 |
| [`docs/ops/deployment.md`](docs/ops/deployment.md) | 배포·운영 절차 |
| [`docs/ui/design.md`](docs/ui/design.md) | 화면 디자인 기준 |
| [`eval/demo/scenario.md`](eval/demo/scenario.md) | 시연 동선 |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | 브랜치·커밋·PR 규칙 |
| [`AGENTS.md`](AGENTS.md) | AI 에이전트 작업 규칙 |

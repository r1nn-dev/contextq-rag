"""수집 실행에 쓰는 설정·외부 자원 조립 — CLI(`make ingest`)와 관리자 재수집 API가 같이 쓴다.

같은 설정으로 만든 run이어야 CLI와 API 수집 결과가 같은 청킹·임베딩·검증 기준을 갖는다
(API 명세 §6.4 "수집 파라미터는 CLI와 같은 설정 파일 값").
"""

from src.config.ingest_config import Strategy, load_embedding_config, load_smoke_config
from src.config.rag_config import load_rag_config
from src.config.settings import Settings
from src.ingest.embedder import OpenAIEmbeddingClient
from src.ingest.permalinks import PermalinkChecker
from src.ingest.pipeline import IngestDependencies, IngestOptions
from src.ingest.store import VectorStore

# 관리자 재수집 API를 여는 프로필 (정책서 §9.1 "관리자 재수집 트리거(P2)" — local·staging만)
INGEST_API_PROFILES = frozenset({"local", "staging"})


def ingest_api_allowed(settings: Settings) -> bool:
    """내부 수집 실행 API 등록 여부 — local·staging이면서 `INGEST_ENABLED=true`(API 명세 §6.4)."""
    return settings.app_profile in INGEST_API_PROFILES and settings.ingest_enabled


def service_tau(settings: Settings, source_key: str) -> float:
    """서비스와 같은 τ — `configs/rag.yaml` + `TAU_{SOURCE_KEY}` 덮어쓰기."""
    return load_rag_config().retrieval.tau(source_key, settings.tau_overrides())


def ingest_options(
    settings: Settings,
    *,
    accept_drift: bool = False,
    strategy: Strategy | None = None,
    commit: str | None = None,
) -> IngestOptions:
    return IngestOptions(
        data_dir=settings.ingest_data_dir,
        accept_drift=accept_drift,
        strategy=strategy,
        commit=commit,
    )


def ingest_dependencies(settings: Settings, store: VectorStore) -> IngestDependencies:
    embedding = load_embedding_config()
    return IngestDependencies(
        embedder_factory=lambda: OpenAIEmbeddingClient(settings.openai_api_key, embedding),
        store=store,
        price_per_1m_tokens_usd=embedding.price_per_1m_tokens_usd,
        permalink_checker=PermalinkChecker.create(settings.github_token),
        smoke=load_smoke_config(),
        smoke_tau=lambda key: service_tau(settings, key),
    )

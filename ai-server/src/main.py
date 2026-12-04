import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from src.config.settings import Settings, settings
from src.ingest.factory import ingest_api_allowed
from src.routers import chat_stream, health, index_meta, ingest_pipeline
from src.routers.errors import install_error_handlers
from src.routers.services import build_index_services


def create_app(app_settings: Settings) -> FastAPI:
    """FastAPI 앱을 생성한다.

    prod 프로필에서는 /docs·/redoc·/openapi.json을 노출하지 않는다 (정책서 §9.1).
    관리자 재수집 내부 API는 local·staging + `INGEST_ENABLED=true`일 때만 등록하고, 그때만 기동 시
    중단된 재수집 run을 정리한다 (API 명세 §6.4).
    """
    docs_enabled = app_settings.docs_enabled
    ingest_api = ingest_api_allowed(app_settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if ingest_api:
            index = getattr(app.state, "index_services", None) or build_index_services(app_settings)
            app.state.index_services = index
            await asyncio.to_thread(ingest_pipeline.sweep_interrupted_runs, index.session_factory)
        yield

    app = FastAPI(
        title="ContextQ RAG Server",
        description="공식 기술 문서 연계 RAG Q&A API",
        version="0.1.0",
        docs_url="/docs" if docs_enabled else None,
        redoc_url="/redoc" if docs_enabled else None,
        openapi_url="/openapi.json" if docs_enabled else None,
        lifespan=lifespan,
    )
    app.state.settings = app_settings
    install_error_handlers(app)
    app.include_router(health.router)
    app.include_router(chat_stream.router)
    app.include_router(index_meta.router)
    if ingest_api:
        app.include_router(ingest_pipeline.router)
    return app


# uvicorn 엔트리포인트 (src.main:app) — 워커 수는 Dockerfile에서 1로 고정
app = create_app(settings)

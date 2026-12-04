"""관리자 재수집 내부 API — api-spec.md §6.4, 정책서 §4.5·§9.1, ADR-005 개정, ADR-012.

`create_app`이 local·staging 프로필이면서 `INGEST_ENABLED=true`일 때만 이 라우터를 등록한다.
그 밖의 프로필에서는 경로가 없다(404). prod는 `INGEST_ENABLED=true`면 기동하지 않는다(INV-17).
"""

import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from pydantic.alias_generators import to_camel
from sqlalchemy.orm import Session, sessionmaker

from src.config.settings import Settings
from src.ingest.background import IngestInProgressError, IngestRunner, interrupt_api_runs
from src.ingest.factory import ingest_dependencies, ingest_options
from src.ingest.runs import SourceNotFoundError
from src.routers.auth import verify_internal_token
from src.routers.errors import ApiError
from src.routers.services import get_index_services

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/internal/v1", tags=["internal"], dependencies=[Depends(verify_internal_token)]
)


class _Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class IngestRequest(_Camel):
    source_key: str = Field(min_length=1, max_length=50)
    accept_drift: StrictBool = False


class IngestStarted(_Camel):
    run_id: int
    status: Literal["PENDING"] = "PENDING"


def get_ingest_runner(request: Request) -> IngestRunner:
    runner: IngestRunner | None = getattr(request.app.state, "ingest_runner", None)
    if runner is None:
        settings: Settings = request.app.state.settings
        index = get_index_services(request)
        runner = IngestRunner(
            index.session_factory,
            lambda accept_drift: ingest_options(settings, accept_drift=accept_drift),
            lambda: ingest_dependencies(settings, index.store),
        )
        request.app.state.ingest_runner = runner
    return runner


@router.post("/pipeline/ingest", status_code=202, response_model_by_alias=True)
def start_ingest(
    body: IngestRequest, runner: Annotated[IngestRunner, Depends(get_ingest_runner)]
) -> IngestStarted:
    try:
        run_id = runner.start(body.source_key, accept_drift=body.accept_drift)
    except SourceNotFoundError:
        raise ApiError(
            404, "SOURCE_NOT_FOUND", f"등록되지 않은 소스입니다: {body.source_key}"
        ) from None
    except IngestInProgressError as exc:
        raise ApiError(409, "INGEST_IN_PROGRESS", str(exc)) from None
    return IngestStarted(run_id=run_id)


def sweep_interrupted_runs(session_factory: sessionmaker[Session]) -> None:
    """기동 시 중단된 관리자 재수집 run 정리. DB가 아직 없으면 경고만 남기고 기동은 계속한다."""
    try:
        interrupted = interrupt_api_runs(session_factory)
    except Exception:
        logger.warning("ingest_interrupted_sweep_failed", exc_info=True)
        return
    if interrupted:
        logger.warning("ingest_api_runs_interrupted", extra={"run_ids": interrupted})

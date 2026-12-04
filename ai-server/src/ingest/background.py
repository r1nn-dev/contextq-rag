"""관리자 재수집 백그라운드 실행 — API 명세 §6.4, 정책서 §4.5 재수집 실행, ADR-005 개정.

- run은 ai-server가 만든다(`triggered_by = API`). id를 바로 응답하고 나머지 단계는
  전용 스레드에서 CLI와 같은 `continue_ingest`로 진행한다 → 검증을 통과하면 READY에서 멈춘다.
- 프로세스 안에서 동시에 1건만 실행한다. 같은 소스에 진행 중 run이 있으면
  CLI·복원 run이어도 거절한다.
- 백그라운드 작업은 프로세스와 함께 끝나므로, 기동 시 진행 중으로 남은 `API` run은
  중단으로 기록한다.
  호스트에서 도는 CLI run은 건드리지 않는다(로컬은 CLI 수집과 컨테이너 ai-server가 동시에 뜬다).
"""

import logging
import threading
from collections.abc import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from src.domain.ingest_status import IngestStatus
from src.domain.tables import TRIGGER_API, IngestRun
from src.ingest.pipeline import (
    IngestDependencies,
    IngestFailedError,
    IngestOptions,
    continue_ingest,
    start_ingest_run,
)
from src.ingest.runs import get_source, transition

logger = logging.getLogger(__name__)

INTERRUPTED = "INTERRUPTED"  # 정책서 §10.1 재시작으로 중단된 관리자 재수집의 failure_reason

# 수집이 진행 중인 상태 — 이 상태의 run이 있으면 같은 소스 재수집을 거절한다 (API 명세 §6.4)
COLLECTING_STATES = (
    IngestStatus.PENDING,
    IngestStatus.COLLECTING,
    IngestStatus.PROCESSING,
    IngestStatus.EMBEDDING,
    IngestStatus.VALIDATING,
)
IN_PROGRESS_STATES = (*COLLECTING_STATES, IngestStatus.RESTORING)


class IngestInProgressError(RuntimeError):
    """다른 재수집이 실행 중이거나 같은 소스에 진행 중 run이 있다 — `INGEST_IN_PROGRESS`(409)."""


def _start_thread(target: Callable[[], None]) -> None:
    threading.Thread(target=target, name="ingest-api", daemon=True).start()


class IngestRunner:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        options: Callable[[bool], IngestOptions],
        dependencies: Callable[[], IngestDependencies],
        *,
        spawn: Callable[[Callable[[], None]], None] = _start_thread,
    ) -> None:
        self._session_factory = session_factory
        self._options = options
        self._dependencies = dependencies
        self._spawn = spawn
        self._busy = threading.Lock()

    @property
    def busy(self) -> bool:
        return self._busy.locked()

    def start(self, source_key: str, *, accept_drift: bool = False) -> int:
        """PENDING run을 만들고 수집을 백그라운드로 넘긴다. 반환값은 run id.

        카탈로그에 없으면 `SourceNotFoundError`, 진행 중이면 `IngestInProgressError`.
        """
        if not self._busy.acquire(blocking=False):
            raise IngestInProgressError("다른 재수집이 실행 중입니다")
        try:
            with self._session_factory() as session:
                get_source(session, source_key)
                running = session.scalar(
                    select(IngestRun.id).where(
                        IngestRun.source_key == source_key,
                        IngestRun.status.in_([s.value for s in IN_PROGRESS_STATES]),
                    )
                )
            if running is not None:
                raise IngestInProgressError(f"{source_key}의 run {running}이 진행 중입니다")
            options = self._options(accept_drift)
            deps = self._dependencies()  # 외부 자원 설정 오류는 run을 만들기 전에 드러낸다
            run_id = start_ingest_run(
                self._session_factory, source_key, options, triggered_by=TRIGGER_API
            )
        except BaseException:
            self._busy.release()
            raise
        logger.info("ingest_api_started", extra={"source_key": source_key, "run_id": run_id})
        self._spawn(lambda: self._run(run_id, options, deps))
        return run_id

    def _run(self, run_id: int, options: IngestOptions, deps: IngestDependencies) -> None:
        try:
            summary = continue_ingest(self._session_factory, run_id, options, deps)
            logger.info(
                "ingest_api_finished",
                extra={"run_id": run_id, "status": summary.status, "chunks": summary.chunks},
            )
        except IngestFailedError as exc:
            logger.warning(
                "ingest_api_failed", extra={"run_id": run_id, "stage": exc.stage, "error": str(exc)}
            )
        except Exception:
            logger.exception("ingest_api_crashed", extra={"run_id": run_id})
        finally:
            self._busy.release()


def interrupt_api_runs(session_factory: sessionmaker[Session]) -> list[int]:
    """기동 시 진행 중으로 남은 `API` run을 FAILED(`INTERRUPTED`)로 바꾼다 (정책서 §10.1)."""
    with session_factory() as session:
        runs = session.scalars(
            select(IngestRun).where(
                IngestRun.triggered_by == TRIGGER_API,
                IngestRun.status.in_([s.value for s in COLLECTING_STATES]),
            )
        ).all()
        for run in runs:
            transition(
                session,
                run,
                IngestStatus.FAILED,
                failure_stage=run.status,
                failure_reason=INTERRUPTED,
            )
        session.commit()
        return [run.id for run in runs]

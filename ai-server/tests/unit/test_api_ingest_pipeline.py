"""관리자 재수집 내부 API — api-spec.md §6.4, 정책서 §4.5·§10.1 (R-17-1)."""

from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from src.config.settings import Settings
from src.domain.ingest_status import IngestStatus
from src.domain.tables import TRIGGER_API, TRIGGER_CLI, IngestRun
from src.ingest import background
from src.ingest.background import INTERRUPTED, IngestRunner, interrupt_api_runs
from src.ingest.pipeline import IngestOptions, IngestSummary
from src.ingest.store import ChromaVectorStore
from src.main import create_app
from src.retrieval.pointers import PointerCache
from src.routers.services import IndexServices

HEADERS = {"X-Internal-Token": "tok"}
PATH = "/internal/v1/pipeline/ingest"


def settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "internal_token": "tok",
        "app_profile": "local",
        "ingest_enabled": True,
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)  # type: ignore[call-arg]


class Spawned:
    """백그라운드 스레드 대역 — 넘겨받은 작업을 바로 실행하지 않고 쥐고 있다."""

    def __init__(self) -> None:
        self.targets: list[Callable[[], None]] = []

    def __call__(self, target: Callable[[], None]) -> None:
        self.targets.append(target)


@pytest.fixture()
def spawned() -> Spawned:
    return Spawned()


@pytest.fixture()
def runner(
    session_factory: sessionmaker[Session], tmp_path: Path, spawned: Spawned
) -> IngestRunner:
    return IngestRunner(
        session_factory,
        lambda accept_drift: IngestOptions(data_dir=tmp_path, accept_drift=accept_drift),
        lambda: object(),  # type: ignore[arg-type,return-value]
        spawn=spawned,
    )


def client(runner: IngestRunner, session_factory: sessionmaker[Session], tmp: Path) -> TestClient:
    app = create_app(settings())
    app.state.index_services = IndexServices(
        session_factory, ChromaVectorStore(tmp / "chroma"), PointerCache(session_factory)
    )
    app.state.ingest_runner = runner
    return TestClient(app)


def add_run(
    db: Session, status: IngestStatus, triggered_by: str, key: str = "langchain_v03"
) -> int:
    run = IngestRun(source_key=key, status=status, accept_drift=False, triggered_by=triggered_by)
    db.add(run)
    db.commit()
    return run.id


def test_start_creates_pending_api_run_and_hands_off(
    runner: IngestRunner, session_factory: sessionmaker[Session], tmp_path: Path, spawned: Spawned
) -> None:
    response = client(runner, session_factory, tmp_path).post(
        PATH, json={"sourceKey": "langchain_v1x", "acceptDrift": True}, headers=HEADERS
    )

    assert response.status_code == 202
    body = response.json()
    assert body["status"] == "PENDING"
    with session_factory() as db:
        run = db.get(IngestRun, body["runId"])
        assert run is not None
        assert (run.source_key, run.status) == ("langchain_v1x", IngestStatus.PENDING)
        assert (run.triggered_by, run.accept_drift) == (TRIGGER_API, True)
    assert len(spawned.targets) == 1 and runner.busy


def test_second_request_while_running_is_rejected(
    runner: IngestRunner, session_factory: sessionmaker[Session], tmp_path: Path
) -> None:
    api = client(runner, session_factory, tmp_path)
    assert api.post(PATH, json={"sourceKey": "langchain_v03"}, headers=HEADERS).status_code == 202

    response = api.post(PATH, json={"sourceKey": "langchain_v1x"}, headers=HEADERS)

    assert response.status_code == 409 and response.json()["code"] == "INGEST_IN_PROGRESS"


@pytest.mark.parametrize("status", [IngestStatus.EMBEDDING, IngestStatus.RESTORING])
def test_source_with_run_in_progress_is_rejected(
    runner: IngestRunner,
    session_factory: sessionmaker[Session],
    tmp_path: Path,
    status: IngestStatus,
) -> None:
    with session_factory() as db:
        add_run(db, status, TRIGGER_CLI)  # CLI·복원 run이어도 같은 소스면 거절

    response = client(runner, session_factory, tmp_path).post(
        PATH, json={"sourceKey": "langchain_v03"}, headers=HEADERS
    )

    assert response.status_code == 409 and response.json()["code"] == "INGEST_IN_PROGRESS"
    assert not runner.busy  # 거절하면 잠금을 돌려준다
    with session_factory() as db:
        assert len(db.scalars(select(IngestRun)).all()) == 1


def test_unknown_source_and_invalid_body(
    runner: IngestRunner, session_factory: sessionmaker[Session], tmp_path: Path
) -> None:
    api = client(runner, session_factory, tmp_path)

    missing = api.post(PATH, json={"sourceKey": "langchain_v9"}, headers=HEADERS)
    not_bool = api.post(
        PATH, json={"sourceKey": "langchain_v03", "acceptDrift": "yes"}, headers=HEADERS
    )
    no_token = api.post(PATH, json={"sourceKey": "langchain_v03"})

    assert (missing.status_code, missing.json()["code"]) == (404, "SOURCE_NOT_FOUND")
    assert (not_bool.status_code, not_bool.json()["code"]) == (400, "INVALID_REQUEST")
    assert (no_token.status_code, no_token.json()["code"]) == (401, "INTERNAL_UNAUTHORIZED")
    assert not runner.busy


def test_background_run_releases_the_lock_even_on_failure(
    runner: IngestRunner,
    session_factory: sessionmaker[Session],
    spawned: Spawned,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[int] = []

    def fake_continue(_: Any, run_id: int, *__: Any) -> IngestSummary:
        calls.append(run_id)
        if len(calls) == 2:
            raise RuntimeError("boom")
        return IngestSummary(run_id=run_id, status="READY")

    monkeypatch.setattr(background, "continue_ingest", fake_continue)

    first = runner.start("langchain_v03")
    spawned.targets.pop()()
    assert not runner.busy
    with session_factory() as db:
        db.get(IngestRun, first).status = IngestStatus.READY  # type: ignore[union-attr]
        db.commit()
    second = runner.start("langchain_v03")
    spawned.targets.pop()()

    assert calls == [first, second] and not runner.busy


@pytest.mark.parametrize(
    ("overrides", "registered"),
    [
        ({}, True),
        ({"app_profile": "staging"}, True),
        ({"ingest_enabled": False}, False),
        ({"app_profile": "loadtest"}, False),
        ({"app_profile": "prod", "ingest_enabled": False}, False),
    ],
)
def test_router_registered_only_in_local_staging_with_ingest_enabled(
    overrides: dict[str, Any], registered: bool
) -> None:
    response = TestClient(create_app(settings(**overrides))).post(PATH, json={})

    # 등록돼 있으면 토큰 검사(401)까지 가고, 없으면 경로가 없다(404)
    assert response.status_code == (401 if registered else 404)


def test_interrupt_marks_only_api_runs_in_progress(session_factory: sessionmaker[Session]) -> None:
    with session_factory() as db:
        api_embedding = add_run(db, IngestStatus.EMBEDDING, TRIGGER_API)
        api_ready = add_run(db, IngestStatus.READY, TRIGGER_API)
        cli_collecting = add_run(db, IngestStatus.COLLECTING, TRIGGER_CLI, "langchain_v1x")

    assert interrupt_api_runs(session_factory) == [api_embedding]
    with session_factory() as db:
        run = db.get(IngestRun, api_embedding)
        assert run is not None
        assert (run.status, run.failure_stage, run.failure_reason) == (
            IngestStatus.FAILED,
            IngestStatus.EMBEDDING,
            INTERRUPTED,
        )
        assert db.get(IngestRun, api_ready).status == IngestStatus.READY  # type: ignore[union-attr]
        cli = db.get(IngestRun, cli_collecting)
        assert cli is not None and cli.status == IngestStatus.COLLECTING


def test_startup_sweeps_interrupted_runs(
    session_factory: sessionmaker[Session], tmp_path: Path, runner: IngestRunner
) -> None:
    with session_factory() as db:
        run_id = add_run(db, IngestStatus.PENDING, TRIGGER_API)

    with client(runner, session_factory, tmp_path):  # lifespan 실행
        pass

    with session_factory() as db:
        assert db.get(IngestRun, run_id).status == IngestStatus.FAILED  # type: ignore[union-attr]

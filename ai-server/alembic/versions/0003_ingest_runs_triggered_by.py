"""ingest_runs.triggered_by — run을 만든 경로(CLI·API)

db-design §3.11. 관리자 재수집(API 명세 §6.4)이 만든 run만 ai-server 재시작 시 중단 처리하기 위해
경로를 남긴다. DB DEFAULT를 쓰지 않으므로(§4) 기존 행을 CLI로 채운 뒤 NOT NULL로 바꾼다.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-05
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai"


def upgrade() -> None:
    op.add_column(
        "ingest_runs", sa.Column("triggered_by", sa.String(10), nullable=True), schema=SCHEMA
    )
    op.execute(f"UPDATE {SCHEMA}.ingest_runs SET triggered_by = 'CLI'")
    op.alter_column("ingest_runs", "triggered_by", nullable=False, schema=SCHEMA)


def downgrade() -> None:
    op.drop_column("ingest_runs", "triggered_by", schema=SCHEMA)

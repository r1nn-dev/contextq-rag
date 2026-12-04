"""답변 코드 버전 검사 — 금지 식별자 근거 대조와 근거 없는 식별자 (R-12-7, 기획서 RAG-12 축소판).

- 코드 블록(```)과 인라인 코드(`...`)에서 식별자를 뽑는다. 본문 산문은 보지 않는다.
- 금지 식별자(`configs/version_guard.yaml`)가 답변 코드에 있고 근거 문서에 없으면 버전 오류다.
  근거가 레거시 API를 직접 다루는 마이그레이션 문서면 오검출하지 않는다.
- 근거 없는 식별자: 답변 코드의 API 이름(대문자·밑줄 포함, 3자 이상) 중 근거에 없는 것.
  표준 라이브러리 이름도 섞이므로 참고 지표다.
- 결과는 서비스 로그(`answer_version_check`)와 평가에 쓴다. 이벤트 계약은 바꾸지 않는다.
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml

from src.config.ingest_config import CONFIG_DIR
from src.domain.retrieval import RetrievedChunk

_FENCE = re.compile(r"```[^\n]*\n(.*?)(?:```|$)", re.DOTALL)
_INLINE = re.compile(r"`([^`\n]+)`")
_IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*")


@dataclass(frozen=True)
class VersionCheck:
    forbidden: tuple[str, ...]  # 근거 없이 쓴 다른 버전 API — 버전 오류
    ungrounded: tuple[str, ...]  # 근거 문서에 없는 코드 식별자 — 참고

    @property
    def flagged(self) -> bool:
        return bool(self.forbidden)


@lru_cache
def load_forbidden(config_dir: Path = CONFIG_DIR) -> dict[str, tuple[str, ...]]:
    data = yaml.safe_load((config_dir / "version_guard.yaml").read_text(encoding="utf-8"))
    return {key: tuple(values) for key, values in (data.get("forbidden") or {}).items()}


def code_text(answer: str) -> str:
    """코드 블록과 인라인 코드만 이어 붙인다."""
    blocks = _FENCE.findall(answer)
    prose = _FENCE.sub(" ", answer)
    return "\n".join([*blocks, *_INLINE.findall(prose)])


def identifiers(code: str) -> set[str]:
    """식별자와 점으로 이은 이름의 각 부분 (`a.b.c` → `a.b.c`·`a`·`b`·`c`)."""
    names: set[str] = set()
    for match in _IDENT.findall(code):
        for part in [match, *match.split(".")]:
            names.add(part)
    return names


def _api_like(name: str) -> bool:
    return len(name) >= 3 and ("_" in name.strip("_") or any(c.isupper() for c in name))


def check_answer(
    answer: str,
    chunks: Sequence[RetrievedChunk],
    source_key: str,
    forbidden: Mapping[str, Sequence[str]] | None = None,
) -> VersionCheck:
    rules = load_forbidden() if forbidden is None else forbidden
    code = code_text(answer)
    if not code.strip():
        return VersionCheck((), ())
    context = "\n".join(c["content"] for c in chunks)
    names = identifiers(code)
    found = [f for f in rules.get(source_key, ()) if (f in names or f in code) and f not in context]
    ungrounded = sorted(n for n in names if "." not in n and _api_like(n) and n not in context)
    return VersionCheck(tuple(found), tuple(ungrounded))

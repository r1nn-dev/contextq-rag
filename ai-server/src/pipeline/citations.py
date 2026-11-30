"""인용 번호 검증 — 정책서 §5.5 "인용 검증"·§7 인용 규칙, INV-08.

- 본문의 `[n]`·`[n, m]`을 파싱해 meta.sources rank 범위(1..source_count) 밖 번호를 찾는다.
- 코드 펜스·인라인 코드 안의 대괄호(`arr[0]` 등)는 인용으로 보지 않는다.
- `max_tokens`로 잘려 닫히지 않은 펜스는 끝까지 코드로 본다.
"""

import re

_CLOSED_FENCE = re.compile(r"(```|~~~).*?\1", re.DOTALL)
_OPEN_FENCE = re.compile(r"(```|~~~).*\Z", re.DOTALL)
_INLINE_CODE = re.compile(r"`[^`\n]*`")
_CITATION = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")


def _prose(answer: str) -> str:
    text = _CLOSED_FENCE.sub(" ", answer)
    text = _OPEN_FENCE.sub(" ", text)
    return _INLINE_CODE.sub(" ", text)


def cited_numbers(answer: str) -> list[int]:
    """본문에 나온 인용 번호 (오름차순, 중복 없음)."""
    numbers = {
        int(part) for match in _CITATION.finditer(_prose(answer)) for part in match[1].split(",")
    }
    return sorted(numbers)


def invalid_citations(answer: str, source_count: int) -> list[int]:
    """meta.sources 범위 밖 인용 번호 → done.invalidCitations (INV-08)."""
    return [n for n in cited_numbers(answer) if not 1 <= n <= source_count]


MIN_PARAGRAPH_CHARS = 20  # 이보다 짧은 줄(머리말·목록 머리 등)은 주장으로 보지 않는다


def uncited_paragraphs(answer: str) -> list[str]:
    """인용 번호가 하나도 없는 산문 단락 (R-12-8, 정책서 §5.5 규칙 ② "주장마다 [n]").

    코드 블록과 첫 줄 기준 버전 머리말은 제외한다. 단락은 빈 줄로 나눈다.
    """
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", _prose(answer)) if p.strip()]
    if paragraphs and paragraphs[0].endswith("기준"):  # "LangChain v1.x 기준" 머리말
        paragraphs = paragraphs[1:]
    return [
        p
        for p in paragraphs
        if len(p) >= MIN_PARAGRAPH_CHARS and not _CITATION.search(p) and not p.endswith(":")
    ]

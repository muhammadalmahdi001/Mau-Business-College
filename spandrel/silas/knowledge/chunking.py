"""KNO013 Document Chunking Engine - structure-aware, token-budgeted chunks with overlap and heading context."""
from __future__ import annotations
import re
from dataclasses import dataclass
from ..core.util import estimate_tokens
from .extract import Extracted, Section

_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])|\n+")


def split_sentences(text: str) -> list[str]:
    parts = [p.strip() for p in _SENT.split(text) if p and p.strip()]
    return parts or ([text.strip()] if text.strip() else [])


@dataclass
class Chunk:
    ordinal: int
    text: str
    heading: str | None
    token_count: int
    char_start: int
    char_end: int
    page: int | None = None
    kind: str = "text"

    def embed_text(self) -> str:
        """Text sent to the embedder: heading context improves retrieval of short sections."""
        return f"{self.heading}\n{self.text}" if self.heading and not self.text.startswith(self.heading) else self.text


class Chunker:
    def __init__(self, target_tokens: int = 320, max_tokens: int = 480, overlap_tokens: int = 48, min_tokens: int = 24):
        if not (0 < overlap_tokens < target_tokens <= max_tokens):
            raise ValueError("require 0 < overlap < target <= max")
        self.target, self.max, self.overlap, self.min = target_tokens, max_tokens, overlap_tokens, min_tokens

    def chunk(self, doc: Extracted) -> list[Chunk]:
        """Strategy:
        1. Headings start a new chunk group and are attached as context to everything beneath them.
        2. Tables are kept whole when they fit (else split by rows with the header row repeated).
        3. Paragraphs are packed up to `target` tokens; oversize paragraphs are split at sentence boundaries with overlap.
        4. Slides / sheets are chunked per slide / sheet.
        5. Tiny trailing fragments merge into the previous chunk of the same heading.
        """
        chunks: list[Chunk] = []
        pos = 0
        buf: list[str] = []
        buf_tok = 0
        buf_heading: str | None = None
        buf_page: int | None = None
        buf_start = 0

        def flush():
            nonlocal buf, buf_tok, buf_start
            if not buf:
                return
            text = "\n\n".join(buf).strip()
            if text:
                self._emit(chunks, text, buf_heading, buf_page, buf_start, buf_start + len(text))
            buf, buf_tok = [], 0

        for sec in doc.sections:
            text = sec.text.strip()
            if not text:
                continue
            start = pos
            pos += len(text) + 2
            heading = sec.heading if sec.kind != "heading" else sec.text
            if sec.kind == "heading":
                flush()
                buf_heading, buf_page, buf_start = sec.text, sec.page, start
                buf.append(sec.text)
                buf_tok = estimate_tokens(sec.text)
                continue
            if heading != buf_heading or (sec.page and buf_page and sec.page != buf_page and sec.kind in ("slide", "notes")):
                flush()
                buf_heading, buf_page, buf_start = heading, sec.page, start
            if not buf:
                buf_start, buf_page = start, sec.page or buf_page
            tok = estimate_tokens(text)
            if sec.kind in ("table", "sheet"):
                flush()
                for piece in self._split_table(text):
                    self._emit(chunks, piece, heading, sec.page, start, start + len(text), kind="table")
                continue
            if sec.kind == "slide":
                flush()
                for piece in (self._split_text(text) if tok > self.max else [text]):
                    self._emit(chunks, piece, heading, sec.page, start, start + len(text), kind="slide")
                continue
            if tok > self.max:
                flush()
                for piece in self._split_text(text):
                    self._emit(chunks, piece, heading, sec.page, start, start + len(text))
                buf_start = pos
                continue
            if buf_tok + tok > self.target and buf_tok >= self.min:
                flush()
                buf_start = start
                buf_heading = heading
            buf.append(text)
            buf_tok += tok
        flush()
        return self._merge_tiny(chunks)

    def _emit(self, out: list[Chunk], text: str, heading, page, start, end, kind="text"):
        out.append(Chunk(len(out), text, heading, estimate_tokens(text), start, end, page, kind))

    def _split_text(self, text: str) -> list[str]:
        sents = split_sentences(text)
        pieces, cur, cur_tok = [], [], 0
        for s in sents:
            st = estimate_tokens(s)
            if st > self.max:   # a single monster sentence: hard split on words
                words = s.split()
                step = max(1, int(self.target * 0.75))
                for i in range(0, len(words), step):
                    w = " ".join(words[i:i + step])
                    if cur:
                        pieces.append(" ".join(cur)); cur, cur_tok = [], 0
                    pieces.append(w)
                continue
            if cur_tok + st > self.target and cur:
                pieces.append(" ".join(cur))
                tail, tail_tok = [], 0
                for prev in reversed(cur):   # overlap: carry trailing sentences
                    pt = estimate_tokens(prev)
                    if tail_tok + pt > self.overlap:
                        break
                    tail.insert(0, prev); tail_tok += pt
                cur, cur_tok = tail, tail_tok
            cur.append(s)
            cur_tok += st
        if cur:
            pieces.append(" ".join(cur))
        return pieces

    def _split_table(self, text: str) -> list[str]:
        if estimate_tokens(text) <= self.max:
            return [text]
        lines = text.splitlines()
        title = []
        while lines and not lines[0].startswith("|"):
            title.append(lines.pop(0))
        head = lines[:2]
        body = lines[2:]
        pieces, cur = [], []
        base = "\n".join(title + head)
        for row in body:
            if cur and estimate_tokens(base + "\n" + "\n".join(cur + [row])) > self.target:
                pieces.append(base + "\n" + "\n".join(cur))
                cur = []
            cur.append(row)
        if cur:
            pieces.append(base + "\n" + "\n".join(cur))
        return pieces or [text]

    def _merge_tiny(self, chunks: list[Chunk]) -> list[Chunk]:
        out: list[Chunk] = []
        for i, c in enumerate(chunks):
            nxt = chunks[i + 1] if i + 1 < len(chunks) else None
            if nxt is not None and c.heading and c.text.strip() == c.heading.strip() and nxt.heading == c.heading:
                continue   # heading-only fragment: the heading is re-attached to the next chunk at embedding time
            if out and c.token_count < self.min and out[-1].heading == c.heading and out[-1].kind == c.kind == "text" \
                    and out[-1].token_count + c.token_count <= self.max:
                p = out[-1]
                p.text += "\n\n" + c.text
                p.token_count = estimate_tokens(p.text)
                p.char_end = c.char_end
            else:
                out.append(c)
        for i, c in enumerate(out):
            c.ordinal = i
        return out

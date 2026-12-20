"""MOD023 Model Streaming Response Handler - normalises provider streams into typed events, enforces stop sequences,
tracks time-to-first-token, supports cancellation and SSE framing."""
from __future__ import annotations
import json
import threading
import time
from typing import Iterable, Iterator
from ..core.util import estimate_tokens
from .base import StreamChunk, Usage


class StreamCancelled(Exception):
    pass


class StreamHandle:
    def __init__(self):
        self._cancel = threading.Event()

    def cancel(self):
        self._cancel.set()

    @property
    def cancelled(self) -> bool:
        return self._cancel.is_set()


class StreamResult:
    def __init__(self):
        self.text = ""
        self.usage = Usage()
        self.finish_reason = "stop"
        self.ttft_ms: float | None = None
        self.latency_ms = 0.0
        self.error: str | None = None
        self.cancelled = False
        self.chunks = 0


def run_stream(chunks: Iterable[StreamChunk], *, stop: list[str] | None = None, handle: StreamHandle | None = None, prompt_tokens_hint: int = 0,
               result: StreamResult | None = None) -> Iterator[dict]:
    """Yields events: {'type': 'start'} | {'type':'delta','text'} | {'type':'usage',...} | {'type':'done',...} | {'type':'error',...}.
    Stop sequences are matched across chunk boundaries (a held-back tail never leaks part of a stop string)."""
    res = result or StreamResult()
    stops = [s for s in (stop or []) if s]
    hold = max((len(s) for s in stops), default=0) - 1
    t0 = time.perf_counter()
    buf, sent_total = "", ""
    yield {"type": "start"}
    try:
        for ch in chunks:
            if handle and handle.cancelled:
                res.cancelled = True
                res.finish_reason = "cancelled"
                break
            res.chunks += 1
            if ch.usage:
                res.usage = ch.usage
            if ch.finish_reason:
                res.finish_reason = ch.finish_reason
            if not ch.delta:
                continue
            if res.ttft_ms is None:
                res.ttft_ms = (time.perf_counter() - t0) * 1000
            buf += ch.delta
            hit = min((buf.find(s) for s in stops if s in buf), default=-1)
            if hit != -1:
                out = buf[:hit]
                if out:
                    sent_total += out
                    yield {"type": "delta", "text": out}
                buf = ""
                res.finish_reason = "stop"
                break
            safe = buf[:max(0, len(buf) - hold)] if hold > 0 else buf
            if safe:
                sent_total += safe
                buf = buf[len(safe):]
                yield {"type": "delta", "text": safe}
        else:
            if buf:
                sent_total += buf
                yield {"type": "delta", "text": buf}
                buf = ""
    except Exception as exc:
        res.error = f"{type(exc).__name__}: {exc}"
        res.finish_reason = "error"
        res.text = sent_total
        res.latency_ms = (time.perf_counter() - t0) * 1000
        yield {"type": "error", "message": res.error, "partial": True}
        return
    res.text = sent_total
    res.latency_ms = (time.perf_counter() - t0) * 1000
    if not res.usage.total:   # provider gave no usage: estimate and label as such
        res.usage = Usage(prompt_tokens_hint, estimate_tokens(res.text))
        yield {"type": "usage", "tokens_in": res.usage.tokens_in, "tokens_out": res.usage.tokens_out, "estimated": True}
    else:
        yield {"type": "usage", "tokens_in": res.usage.tokens_in, "tokens_out": res.usage.tokens_out, "estimated": False}
    yield {"type": "done", "finish_reason": res.finish_reason, "ttft_ms": res.ttft_ms, "latency_ms": res.latency_ms}


def to_sse(event: dict) -> bytes:
    return f"event: {event['type']}\ndata: {json.dumps(event, separators=(',', ':'))}\n\n".encode()


def sse_keepalive() -> bytes:
    return b": keep-alive\n\n"

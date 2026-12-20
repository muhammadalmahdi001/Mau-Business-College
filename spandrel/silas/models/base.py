"""MOD001 Universal LLM Adapter - provider-neutral types, the adapter contract and HTTP transport.

Every provider (cloud API, local Ollama, Hugging Face, institutional gateway) sits behind `ProviderAdapter`, so the
college can swap providers without touching conversation, RAG or agent code.
"""
from __future__ import annotations
import json
import socket
import time
import urllib.error
import urllib.request
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Iterator

from ..core.gateway import redact_secrets
from ..errors import ProviderError

CAPABILITIES = ("chat", "stream", "embeddings", "rerank", "vision", "json_mode", "tools", "ocr", "speech_to_text", "text_to_speech", "classification")


@dataclass
class ChatMessage:
    role: str          # system | user | assistant
    content: str
    images: list[str] = field(default_factory=list)   # base64 payloads for vision models

    def to_dict(self) -> dict:
        return {"role": self.role, "content": self.content}


@dataclass
class ChatRequest:
    messages: list[ChatMessage]
    model: str = ""
    temperature: float = 0.2
    max_tokens: int = 1024
    top_p: float | None = None
    stop: list[str] = field(default_factory=list)
    json_mode: bool = False
    timeout_s: float = 120.0
    extra: dict = field(default_factory=dict)


@dataclass
class Usage:
    tokens_in: int = 0
    tokens_out: int = 0

    @property
    def total(self) -> int:
        return self.tokens_in + self.tokens_out


@dataclass
class ChatResponse:
    text: str
    model: str
    provider: str
    usage: Usage = field(default_factory=Usage)
    finish_reason: str = "stop"
    latency_ms: float = 0.0
    ttft_ms: float | None = None
    raw: Any = None


@dataclass
class StreamChunk:
    delta: str = ""
    finish_reason: str | None = None
    usage: Usage | None = None


@dataclass
class EmbeddingResponse:
    vectors: list[list[float]]
    model: str
    provider: str
    usage: Usage = field(default_factory=Usage)

    @property
    def dim(self) -> int:
        return len(self.vectors[0]) if self.vectors else 0


@dataclass
class ProviderConfig:
    id: str
    kind: str
    base_url: str = ""
    api_key: str = ""
    options: dict = field(default_factory=dict)
    headers: dict = field(default_factory=dict)
    timeout_s: float = 120.0


RETRYABLE_HTTP = {408, 409, 425, 429, 500, 502, 503, 504}


def _open(req: urllib.request.Request, timeout: float, provider: str):
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = redact_secrets(e.read().decode("utf-8", "replace")[:600])
        except Exception:
            pass
        raise ProviderError(f"{provider} HTTP {e.code}: {body}", provider=provider, retryable=e.code in RETRYABLE_HTTP,
                            detail={"status": e.code}) from e
    except (urllib.error.URLError, socket.timeout, ConnectionError, TimeoutError) as e:
        raise ProviderError(f"{provider} unreachable: {getattr(e, 'reason', e)}", provider=provider, retryable=True) from e


def http_json(method: str, url: str, payload: dict | None = None, headers: dict | None = None, timeout: float = 60, provider: str = "") -> dict:
    data = json.dumps(payload).encode() if payload is not None else None
    h = {"Content-Type": "application/json", "Accept": "application/json", **(headers or {})}
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    with _open(req, timeout, provider) as r:
        raw = r.read()
    try:
        return json.loads(raw or b"{}")
    except ValueError as e:
        raise ProviderError(f"{provider} returned non-JSON response", provider=provider, retryable=False) from e


def http_lines(url: str, payload: dict, headers: dict | None, timeout: float, provider: str) -> Iterator[str]:
    h = {"Content-Type": "application/json", "Accept": "text/event-stream, application/x-ndjson", **(headers or {})}
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=h, method="POST")
    with _open(req, timeout, provider) as r:
        for line in r:
            line = line.decode("utf-8", "replace").rstrip("\r\n")
            if line:
                yield line


def sse_data(lines: Iterator[str]) -> Iterator[str]:
    for line in lines:
        if line.startswith("data:"):
            yield line[5:].strip()


class ProviderAdapter(ABC):
    kind = "abstract"
    capabilities: tuple[str, ...] = ("chat",)

    def __init__(self, cfg: ProviderConfig):
        self.cfg = cfg

    @property
    def id(self) -> str:
        return self.cfg.id

    def _url(self, path: str) -> str:
        return self.cfg.base_url.rstrip("/") + "/" + path.lstrip("/")

    @abstractmethod
    def chat(self, req: ChatRequest) -> ChatResponse: ...

    def stream(self, req: ChatRequest) -> Iterator[StreamChunk]:
        """Default: providers without native streaming yield the whole answer as one chunk."""
        resp = self.chat(req)
        yield StreamChunk(delta=resp.text, finish_reason=resp.finish_reason, usage=resp.usage)

    def embed(self, texts: list[str], model: str = "") -> EmbeddingResponse:
        from ..errors import ValidationError
        raise ValidationError(f"provider {self.kind} does not support embeddings")

    def rerank(self, query: str, docs: list[str], model: str = "") -> list[float]:
        from ..errors import ValidationError
        raise ValidationError(f"provider {self.kind} does not support reranking")

    def list_models(self) -> list[dict]:
        return []

    def health(self) -> dict:
        t0 = time.perf_counter()
        try:
            models = self.list_models()
            return {"status": "healthy", "models": len(models), "latency_ms": round((time.perf_counter() - t0) * 1000, 1)}
        except ProviderError as e:
            return {"status": "unhealthy", "error": str(e), "latency_ms": round((time.perf_counter() - t0) * 1000, 1)}

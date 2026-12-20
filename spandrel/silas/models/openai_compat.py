"""MOD002 OpenAI-Compatible API Adapter (+ MOD005 DeepSeek).  Also serves vLLM, TGI (messages API), LM Studio, llama.cpp
server and Hugging Face Inference Endpoints, all of which expose /v1/chat/completions."""
from __future__ import annotations
import json
import time
from typing import Iterator
from .base import (ChatRequest, ChatResponse, EmbeddingResponse, ProviderAdapter, ProviderConfig, StreamChunk, Usage,
                   http_json, http_lines, sse_data)
from ..errors import ProviderError


def _openai_messages(req: ChatRequest) -> list[dict]:
    out = []
    for m in req.messages:
        if m.images:
            parts = [{"type": "text", "text": m.content}] + [{"type": "image_url", "image_url": {"url": f"data:image/png;base64,{i}"}} for i in m.images]
            out.append({"role": m.role, "content": parts})
        else:
            out.append(m.to_dict())
    return out


class OpenAICompatAdapter(ProviderAdapter):
    kind = "openai_compatible"
    capabilities = ("chat", "stream", "embeddings", "json_mode", "tools", "vision")
    default_base = "https://api.openai.com/v1"

    def __init__(self, cfg: ProviderConfig):
        super().__init__(cfg)
        if not cfg.base_url:
            cfg.base_url = self.default_base

    def _headers(self) -> dict:
        h = dict(self.cfg.headers)
        if self.cfg.api_key:
            h["Authorization"] = f"Bearer {self.cfg.api_key}"
        return h

    def _payload(self, req: ChatRequest, stream: bool) -> dict:
        p = {"model": req.model, "messages": _openai_messages(req), "temperature": req.temperature, "max_tokens": req.max_tokens, "stream": stream}
        if req.top_p is not None:
            p["top_p"] = req.top_p
        if req.stop:
            p["stop"] = req.stop
        if req.json_mode:
            p["response_format"] = {"type": "json_object"}
        if stream:
            p["stream_options"] = {"include_usage": True}
        p.update(req.extra)
        return p

    def chat(self, req: ChatRequest) -> ChatResponse:
        t0 = time.perf_counter()
        d = http_json("POST", self._url("chat/completions"), self._payload(req, False), self._headers(), req.timeout_s, self.kind)
        try:
            ch = d["choices"][0]
            text = ch["message"].get("content") or ""
            fin = ch.get("finish_reason") or "stop"
        except (KeyError, IndexError, TypeError) as e:
            raise ProviderError(f"{self.kind}: malformed completion payload", provider=self.kind, retryable=False) from e
        u = d.get("usage") or {}
        return ChatResponse(text=text, model=d.get("model", req.model), provider=self.cfg.id,
                            usage=Usage(u.get("prompt_tokens", 0), u.get("completion_tokens", 0)), finish_reason=fin,
                            latency_ms=(time.perf_counter() - t0) * 1000, raw=d)

    def stream(self, req: ChatRequest) -> Iterator[StreamChunk]:
        for data in sse_data(http_lines(self._url("chat/completions"), self._payload(req, True), self._headers(), req.timeout_s, self.kind)):
            if data == "[DONE]":
                return
            try:
                d = json.loads(data)
            except ValueError:
                continue
            usage = None
            if d.get("usage"):
                usage = Usage(d["usage"].get("prompt_tokens", 0), d["usage"].get("completion_tokens", 0))
            choices = d.get("choices") or []
            if choices:
                c = choices[0]
                yield StreamChunk(delta=(c.get("delta") or {}).get("content") or "", finish_reason=c.get("finish_reason"), usage=usage)
            elif usage:
                yield StreamChunk(usage=usage)

    def embed(self, texts: list[str], model: str = "") -> EmbeddingResponse:
        d = http_json("POST", self._url("embeddings"), {"model": model, "input": texts}, self._headers(), self.cfg.timeout_s, self.kind)
        data = sorted(d.get("data", []), key=lambda x: x.get("index", 0))
        if len(data) != len(texts):
            raise ProviderError("embedding count mismatch", provider=self.kind, retryable=False)
        u = d.get("usage") or {}
        return EmbeddingResponse([x["embedding"] for x in data], d.get("model", model), self.cfg.id, Usage(u.get("prompt_tokens", 0), 0))

    def list_models(self) -> list[dict]:
        d = http_json("GET", self._url("models"), None, self._headers(), 15, self.kind)
        return [{"name": m.get("id"), "raw": m} for m in d.get("data", [])]


class DeepSeekAdapter(OpenAICompatAdapter):
    """MOD005: DeepSeek exposes an OpenAI-compatible API; reasoning content is separated from the answer."""
    kind = "deepseek"
    capabilities = ("chat", "stream", "json_mode", "tools")
    default_base = "https://api.deepseek.com/v1"

    def chat(self, req: ChatRequest) -> ChatResponse:
        resp = super().chat(req)
        try:
            msg = resp.raw["choices"][0]["message"]
            resp.raw["reasoning_content"] = msg.get("reasoning_content")
        except Exception:
            pass
        return resp

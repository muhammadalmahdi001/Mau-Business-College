"""MOD004 Anthropic API Adapter (Messages API)."""
from __future__ import annotations
import json
import time
from typing import Iterator
from .base import ChatRequest, ChatResponse, ProviderAdapter, ProviderConfig, StreamChunk, Usage, http_json, http_lines, sse_data
from ..errors import ProviderError


class AnthropicAdapter(ProviderAdapter):
    kind = "anthropic"
    capabilities = ("chat", "stream", "vision", "tools", "json_mode")
    API_VERSION = "2023-06-01"

    def __init__(self, cfg: ProviderConfig):
        super().__init__(cfg)
        cfg.base_url = cfg.base_url or "https://api.anthropic.com/v1"

    def _headers(self) -> dict:
        h = {"x-api-key": self.cfg.api_key, "anthropic-version": self.API_VERSION, **self.cfg.headers}
        return h

    def _payload(self, req: ChatRequest, stream: bool) -> dict:
        system = "\n\n".join(m.content for m in req.messages if m.role == "system")
        msgs = []
        for m in req.messages:
            if m.role == "system":
                continue
            if m.images:
                content = [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": i}} for i in m.images]
                content.append({"type": "text", "text": m.content})
            else:
                content = m.content
            msgs.append({"role": "assistant" if m.role == "assistant" else "user", "content": content})
        # Anthropic requires alternating roles starting with user: merge consecutive same-role messages
        merged: list[dict] = []
        for m in msgs:
            if merged and merged[-1]["role"] == m["role"] and isinstance(merged[-1]["content"], str) and isinstance(m["content"], str):
                merged[-1]["content"] += "\n\n" + m["content"]
            else:
                merged.append(m)
        if not merged or merged[0]["role"] != "user":
            merged.insert(0, {"role": "user", "content": "(conversation start)"})
        p = {"model": req.model, "messages": merged, "max_tokens": req.max_tokens, "temperature": req.temperature, "stream": stream}
        if system:
            p["system"] = system
        if req.stop:
            p["stop_sequences"] = req.stop
        if req.top_p is not None:
            p["top_p"] = req.top_p
        if req.json_mode:
            p["system"] = (p.get("system", "") + "\n\nRespond with a single valid JSON object only.").strip()
        p.update(req.extra)
        return p

    def chat(self, req: ChatRequest) -> ChatResponse:
        t0 = time.perf_counter()
        d = http_json("POST", self._url("messages"), self._payload(req, False), self._headers(), req.timeout_s, self.kind)
        blocks = d.get("content")
        if not isinstance(blocks, list):
            raise ProviderError("anthropic: malformed response", provider=self.kind, retryable=False)
        text = "".join(b.get("text", "") for b in blocks if b.get("type") == "text")
        u = d.get("usage") or {}
        fin = {"end_turn": "stop", "max_tokens": "length", "stop_sequence": "stop"}.get(d.get("stop_reason"), d.get("stop_reason") or "stop")
        return ChatResponse(text, d.get("model", req.model), self.cfg.id, Usage(u.get("input_tokens", 0), u.get("output_tokens", 0)), fin,
                            (time.perf_counter() - t0) * 1000, raw=d)

    def stream(self, req: ChatRequest) -> Iterator[StreamChunk]:
        tin = 0
        for data in sse_data(http_lines(self._url("messages"), self._payload(req, True), self._headers(), req.timeout_s, self.kind)):
            try:
                d = json.loads(data)
            except ValueError:
                continue
            t = d.get("type")
            if t == "message_start":
                tin = (d.get("message", {}).get("usage") or {}).get("input_tokens", 0)
            elif t == "content_block_delta" and d.get("delta", {}).get("type") == "text_delta":
                yield StreamChunk(delta=d["delta"].get("text", ""))
            elif t == "message_delta":
                fin = {"end_turn": "stop", "max_tokens": "length"}.get(d.get("delta", {}).get("stop_reason"), "stop")
                yield StreamChunk(finish_reason=fin, usage=Usage(tin, (d.get("usage") or {}).get("output_tokens", 0)))
            elif t == "error":
                raise ProviderError("anthropic stream error: " + json.dumps(d.get("error", {}))[:300], provider=self.kind)

    def list_models(self) -> list[dict]:
        d = http_json("GET", self._url("models"), None, self._headers(), 15, self.kind)
        return [{"name": m.get("id"), "raw": m} for m in d.get("data", [])]

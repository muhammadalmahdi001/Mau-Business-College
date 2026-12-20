"""MOD003 Gemini API Adapter (Generative Language API v1beta)."""
from __future__ import annotations
import json
import time
from typing import Iterator
from .base import (ChatRequest, ChatResponse, EmbeddingResponse, ProviderAdapter, ProviderConfig, StreamChunk, Usage,
                   http_json, http_lines, sse_data)
from ..errors import ProviderError


class GeminiAdapter(ProviderAdapter):
    kind = "gemini"
    capabilities = ("chat", "stream", "embeddings", "vision", "json_mode", "tools")

    def __init__(self, cfg: ProviderConfig):
        super().__init__(cfg)
        cfg.base_url = cfg.base_url or "https://generativelanguage.googleapis.com/v1beta"

    def _headers(self) -> dict:
        return {"x-goog-api-key": self.cfg.api_key, **self.cfg.headers}

    def _payload(self, req: ChatRequest) -> dict:
        system = "\n\n".join(m.content for m in req.messages if m.role == "system")
        contents = []
        for m in req.messages:
            if m.role == "system":
                continue
            parts = [{"text": m.content}] + [{"inline_data": {"mime_type": "image/png", "data": i}} for i in m.images]
            contents.append({"role": "model" if m.role == "assistant" else "user", "parts": parts})
        gen = {"temperature": req.temperature, "maxOutputTokens": req.max_tokens}
        if req.top_p is not None:
            gen["topP"] = req.top_p
        if req.stop:
            gen["stopSequences"] = req.stop
        if req.json_mode:
            gen["responseMimeType"] = "application/json"
        p = {"contents": contents, "generationConfig": gen}
        if system:
            p["systemInstruction"] = {"parts": [{"text": system}]}
        p.update(req.extra)
        return p

    @staticmethod
    def _text(d: dict) -> tuple[str, str]:
        cands = d.get("candidates") or []
        if not cands:
            block = (d.get("promptFeedback") or {}).get("blockReason")
            raise ProviderError(f"gemini returned no candidates{' (blocked: ' + block + ')' if block else ''}", provider="gemini", retryable=False)
        c = cands[0]
        text = "".join(p.get("text", "") for p in (c.get("content") or {}).get("parts", []))
        fin = {"STOP": "stop", "MAX_TOKENS": "length", "SAFETY": "content_filter"}.get(c.get("finishReason"), (c.get("finishReason") or "stop").lower())
        return text, fin

    @staticmethod
    def _usage(d: dict) -> Usage:
        u = d.get("usageMetadata") or {}
        return Usage(u.get("promptTokenCount", 0), u.get("candidatesTokenCount", 0))

    def chat(self, req: ChatRequest) -> ChatResponse:
        t0 = time.perf_counter()
        d = http_json("POST", self._url(f"models/{req.model}:generateContent"), self._payload(req), self._headers(), req.timeout_s, self.kind)
        text, fin = self._text(d)
        return ChatResponse(text, req.model, self.cfg.id, self._usage(d), fin, (time.perf_counter() - t0) * 1000, raw=d)

    def stream(self, req: ChatRequest) -> Iterator[StreamChunk]:
        url = self._url(f"models/{req.model}:streamGenerateContent?alt=sse")
        for data in sse_data(http_lines(url, self._payload(req), self._headers(), req.timeout_s, self.kind)):
            try:
                d = json.loads(data)
            except ValueError:
                continue
            try:
                text, fin = self._text(d)
            except ProviderError:
                continue
            u = self._usage(d)
            yield StreamChunk(delta=text, finish_reason=fin if (d.get("candidates") or [{}])[0].get("finishReason") else None, usage=u if u.total else None)

    def embed(self, texts: list[str], model: str = "text-embedding-004") -> EmbeddingResponse:
        reqs = [{"model": f"models/{model}", "content": {"parts": [{"text": t}]}} for t in texts]
        d = http_json("POST", self._url(f"models/{model}:batchEmbedContents"), {"requests": reqs}, self._headers(), self.cfg.timeout_s, self.kind)
        vecs = [e["values"] for e in d.get("embeddings", [])]
        if len(vecs) != len(texts):
            raise ProviderError("embedding count mismatch", provider=self.kind, retryable=False)
        return EmbeddingResponse(vecs, model, self.cfg.id)

    def list_models(self) -> list[dict]:
        d = http_json("GET", self._url("models"), None, self._headers(), 15, self.kind)
        return [{"name": m.get("name", "").replace("models/", ""), "raw": m} for m in d.get("models", [])]

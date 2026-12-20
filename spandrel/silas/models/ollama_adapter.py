"""MOD006 Ollama Local Model Adapter - native /api/chat NDJSON streaming, /api/embed, model pull and listing."""
from __future__ import annotations
import json
import time
from typing import Iterator
from .base import (ChatRequest, ChatResponse, EmbeddingResponse, ProviderAdapter, ProviderConfig, StreamChunk, Usage,
                   http_json, http_lines)


class OllamaAdapter(ProviderAdapter):
    kind = "ollama"
    capabilities = ("chat", "stream", "embeddings", "vision", "json_mode")

    def __init__(self, cfg: ProviderConfig):
        super().__init__(cfg)
        cfg.base_url = cfg.base_url or "http://localhost:11434"

    def _payload(self, req: ChatRequest, stream: bool) -> dict:
        msgs = []
        for m in req.messages:
            d = m.to_dict()
            if m.images:
                d["images"] = m.images
            msgs.append(d)
        opts = {"temperature": req.temperature, "num_predict": req.max_tokens}
        if req.top_p is not None:
            opts["top_p"] = req.top_p
        if req.stop:
            opts["stop"] = req.stop
        if "num_ctx" in self.cfg.options:
            opts["num_ctx"] = self.cfg.options["num_ctx"]
        p = {"model": req.model, "messages": msgs, "stream": stream, "options": opts, "keep_alive": self.cfg.options.get("keep_alive", "10m")}
        if req.json_mode:
            p["format"] = "json"
        return p

    def chat(self, req: ChatRequest) -> ChatResponse:
        t0 = time.perf_counter()
        d = http_json("POST", self._url("api/chat"), self._payload(req, False), self.cfg.headers, req.timeout_s, self.kind)
        fin = {"stop": "stop", "length": "length"}.get(d.get("done_reason"), "stop")
        return ChatResponse((d.get("message") or {}).get("content", ""), d.get("model", req.model), self.cfg.id,
                            Usage(d.get("prompt_eval_count", 0), d.get("eval_count", 0)), fin, (time.perf_counter() - t0) * 1000, raw=d)

    def stream(self, req: ChatRequest) -> Iterator[StreamChunk]:
        for line in http_lines(self._url("api/chat"), self._payload(req, True), self.cfg.headers, req.timeout_s, self.kind):
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if d.get("done"):
                yield StreamChunk(finish_reason={"length": "length"}.get(d.get("done_reason"), "stop"),
                                  usage=Usage(d.get("prompt_eval_count", 0), d.get("eval_count", 0)))
                return
            yield StreamChunk(delta=(d.get("message") or {}).get("content", ""))

    def embed(self, texts: list[str], model: str = "nomic-embed-text") -> EmbeddingResponse:
        d = http_json("POST", self._url("api/embed"), {"model": model, "input": texts}, self.cfg.headers, self.cfg.timeout_s, self.kind)
        return EmbeddingResponse(d.get("embeddings", []), model, self.cfg.id, Usage(d.get("prompt_eval_count", 0), 0))

    def list_models(self) -> list[dict]:
        d = http_json("GET", self._url("api/tags"), None, self.cfg.headers, 10, self.kind)
        return [{"name": m.get("name"), "size": m.get("size"), "raw": m} for m in d.get("models", [])]

    def pull(self, model: str) -> Iterator[dict]:
        """Download a model into the local Ollama store, yielding progress events."""
        for line in http_lines(self._url("api/pull"), {"model": model, "stream": True}, self.cfg.headers, 3600, self.kind):
            try:
                yield json.loads(line)
            except ValueError:
                continue

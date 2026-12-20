"""MOD008 Custom Institutional Model Adapter - integrates any in-house HTTP inference service via declarative templates.

options:
  request_template : JSON object with placeholders {{prompt}} {{messages}} {{system}} {{model}} {{max_tokens}} {{temperature}}
  response_path    : dotted path to the answer text, e.g. "result.output.0.text"
  usage_paths      : {"tokens_in": "usage.in", "tokens_out": "usage.out"}
  auth_header      : header name for the API key (default Authorization: Bearer)
  chat_path        : URL path (default "generate")
"""
from __future__ import annotations
import copy
import time
from .base import ChatRequest, ChatResponse, ProviderAdapter, ProviderConfig, Usage, http_json
from ..errors import ProviderError, ValidationError
from ..core.util import estimate_tokens


def dig(obj, path: str):
    cur = obj
    for part in path.split("."):
        if isinstance(cur, list):
            try:
                cur = cur[int(part)]
            except (ValueError, IndexError):
                return None
        elif isinstance(cur, dict):
            cur = cur.get(part)
        else:
            return None
        if cur is None:
            return None
    return cur


def _fill(node, ctx: dict):
    if isinstance(node, str):
        if node.startswith("{{") and node.endswith("}}") and node.count("{{") == 1:
            return ctx.get(node[2:-2].strip(), node)   # whole-value placeholder keeps native type
        for k, v in ctx.items():
            node = node.replace("{{" + k + "}}", str(v) if not isinstance(v, str) else v)
        return node
    if isinstance(node, dict):
        return {k: _fill(v, ctx) for k, v in node.items()}
    if isinstance(node, list):
        return [_fill(v, ctx) for v in node]
    return node


class CustomInstitutionalAdapter(ProviderAdapter):
    kind = "custom"
    capabilities = ("chat",)

    def __init__(self, cfg: ProviderConfig):
        super().__init__(cfg)
        o = cfg.options
        if "request_template" not in o or "response_path" not in o:
            raise ValidationError("custom adapter requires options.request_template and options.response_path")

    def chat(self, req: ChatRequest) -> ChatResponse:
        o = self.cfg.options
        system = "\n".join(m.content for m in req.messages if m.role == "system")
        prompt = "\n".join(f"{m.role}: {m.content}" for m in req.messages if m.role != "system")
        ctx = {"prompt": prompt, "system": system, "messages": [m.to_dict() for m in req.messages], "model": req.model,
               "max_tokens": req.max_tokens, "temperature": req.temperature}
        payload = _fill(copy.deepcopy(o["request_template"]), ctx)
        headers = dict(self.cfg.headers)
        if self.cfg.api_key:
            if o.get("auth_header"):
                headers[o["auth_header"]] = self.cfg.api_key
            else:
                headers["Authorization"] = f"Bearer {self.cfg.api_key}"
        t0 = time.perf_counter()
        d = http_json("POST", self._url(o.get("chat_path", "generate")), payload, headers, req.timeout_s, self.kind)
        text = dig(d, o["response_path"])
        if not isinstance(text, str):
            raise ProviderError(f"custom provider: nothing at response_path '{o['response_path']}'", provider=self.kind, retryable=False)
        up = o.get("usage_paths") or {}
        tin = dig(d, up["tokens_in"]) if up.get("tokens_in") else None
        tout = dig(d, up["tokens_out"]) if up.get("tokens_out") else None
        usage = Usage(int(tin) if tin is not None else estimate_tokens(prompt), int(tout) if tout is not None else estimate_tokens(text))
        return ChatResponse(text, req.model, self.cfg.id, usage, "stop", (time.perf_counter() - t0) * 1000, raw=d)

    def list_models(self) -> list[dict]:
        o = self.cfg.options
        if o.get("models_path"):
            d = http_json("GET", self._url(o["models_path"]), None, self.cfg.headers, 10, self.kind)
            return [{"name": m} for m in (dig(d, o["models_key"]) if o.get("models_key") else d) or []]
        return [{"name": o.get("model", "default")}]

"""MOD007 Hugging Face Model Adapter.

Three integration paths, all behind the standard adapter contract:

* ``HuggingFaceHubManager``   - download / cache inspection / offline verification of model repos (needs `huggingface_hub`
                                 only for the actual download; cache inspection is pure Python so it works offline).
* ``HuggingFaceLocalAdapter`` - run downloaded models in-process with `transformers` (chat, streaming) and
                                 `sentence-transformers` (embeddings, cross-encoder rerank).   [BLACK until installed]
* ``HuggingFaceInferenceAdapter`` - hosted Inference Providers / dedicated Inference Endpoints / self-hosted TGI.

The college downloads models once (scripts/download_models.py), after which SILAS can run with HF_HUB_OFFLINE=1.
"""
from __future__ import annotations
import importlib.util
import os
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Iterator

from ..errors import DependencyMissing, NotFound, ProviderError, ValidationError
from .base import (ChatRequest, ChatResponse, EmbeddingResponse, ProviderAdapter, ProviderConfig, StreamChunk, Usage,
                   http_json)
from .openai_compat import OpenAICompatAdapter


def _has(pkg: str) -> bool:
    return importlib.util.find_spec(pkg) is not None


def default_hf_home() -> Path:
    return Path(os.environ.get("HF_HOME") or os.environ.get("SILAS_HF_HOME") or Path.home() / ".cache" / "huggingface")


class HuggingFaceHubManager:
    """Cache-aware model management.  Layout follows huggingface_hub: <cache>/hub/models--org--name/snapshots/<rev>/..."""

    def __init__(self, hf_home: str | Path | None = None, token: str = ""):
        self.home = Path(hf_home) if hf_home else default_hf_home()
        self.hub = self.home / "hub"
        self.token = token or os.environ.get("HF_TOKEN", "")

    @staticmethod
    def _dir_name(repo_id: str) -> str:
        if repo_id.count("/") > 1 or not repo_id or repo_id.startswith(("/", ".")) or ".." in repo_id:
            raise ValidationError("invalid Hugging Face repo id")
        return "models--" + repo_id.replace("/", "--")

    def repo_path(self, repo_id: str) -> Path:
        return self.hub / self._dir_name(repo_id)

    def snapshots(self, repo_id: str) -> list[Path]:
        snaps = self.repo_path(repo_id) / "snapshots"
        return sorted([p for p in snaps.iterdir() if p.is_dir()], key=lambda p: p.stat().st_mtime, reverse=True) if snaps.exists() else []

    def resolve_snapshot(self, repo_id: str, revision: str | None = None) -> Path | None:
        root = self.repo_path(repo_id)
        if revision:
            ref = root / "refs" / revision
            if ref.exists():
                revision = ref.read_text().strip()
            p = root / "snapshots" / revision
            return p if p.exists() else None
        main = root / "refs" / "main"
        if main.exists():
            p = root / "snapshots" / main.read_text().strip()
            if p.exists():
                return p
        snaps = self.snapshots(repo_id)
        return snaps[0] if snaps else None

    def is_cached(self, repo_id: str, require_weights: bool = True) -> bool:
        snap = self.resolve_snapshot(repo_id)
        if not snap:
            return False
        names = {p.name for p in snap.rglob("*") if p.is_file() or p.is_symlink()}
        if "config.json" not in names and not any(n.endswith(".gguf") for n in names):
            return False
        if require_weights:
            return any(n.endswith((".safetensors", ".bin", ".gguf", ".onnx")) for n in names)
        return True

    def list_cached(self) -> list[dict]:
        out = []
        if not self.hub.exists():
            return out
        for d in sorted(self.hub.glob("models--*")):
            repo_id = d.name[len("models--"):].replace("--", "/")
            snap = self.resolve_snapshot(repo_id)
            size = sum(f.stat().st_size for f in (snap.rglob("*") if snap else []) if f.is_file())
            out.append({"repo_id": repo_id, "revision": snap.name if snap else None, "size_bytes": size, "complete": self.is_cached(repo_id)})
        return out

    def disk_usage_bytes(self) -> int:
        return sum(f.stat().st_size for f in self.hub.rglob("*") if f.is_file()) if self.hub.exists() else 0

    def download(self, repo_id: str, *, revision: str | None = None, allow_patterns: list[str] | None = None,
                 ignore_patterns: list[str] | None = None) -> Path:   # BLACK: needs huggingface_hub + internet
        self._dir_name(repo_id)
        if not _has("huggingface_hub"):
            raise DependencyMissing("huggingface_hub>=0.24", "Hugging Face model download")
        from huggingface_hub import snapshot_download
        try:
            path = snapshot_download(repo_id=repo_id, revision=revision, cache_dir=str(self.hub), token=self.token or None,
                                     allow_patterns=allow_patterns, ignore_patterns=ignore_patterns or ["*.msgpack", "*.h5", "*.ot", "flax_model*", "tf_model*"])
        except Exception as exc:
            raise ProviderError(f"download of {repo_id} failed: {exc}", provider="huggingface", retryable=True) from exc
        return Path(path)

    def delete(self, repo_id: str) -> bool:
        import shutil
        p = self.repo_path(repo_id)
        if not p.exists():
            return False
        shutil.rmtree(p)
        return True

    def require_local(self, repo_id: str) -> Path:
        snap = self.resolve_snapshot(repo_id)
        if not snap or not self.is_cached(repo_id, require_weights=False):
            raise NotFound(f"model '{repo_id}' is not downloaded; run scripts/download_models.py or HuggingFaceHubManager.download()",
                           detail={"repo_id": repo_id, "hf_home": str(self.home)})
        return snap


class _LocalModelCache:
    """LRU cache of loaded torch models so repeated calls do not reload multi-GB weights."""

    def __init__(self, capacity: int = 2):
        self.capacity = capacity
        self._items: OrderedDict[str, object] = OrderedDict()
        self._lock = threading.RLock()

    def get(self, key: str, loader):
        with self._lock:
            if key in self._items:
                self._items.move_to_end(key)
                return self._items[key]
            obj = loader()
            self._items[key] = obj
            while len(self._items) > self.capacity:
                self._items.popitem(last=False)
            return obj

    def clear(self):
        with self._lock:
            self._items.clear()


LOCAL_CACHE = _LocalModelCache()


class HuggingFaceLocalAdapter(ProviderAdapter):
    """Runs downloaded HF models in-process.  options: device (auto|cpu|cuda|mps), dtype, load_in_4bit, trust_remote_code(False!)."""
    kind = "huggingface_local"
    capabilities = ("chat", "stream", "embeddings", "rerank")

    def __init__(self, cfg: ProviderConfig):
        super().__init__(cfg)
        self.hub = HuggingFaceHubManager(cfg.options.get("hf_home"), cfg.api_key)

    # --- helpers
    def _need(self, *pkgs: str):
        for p in pkgs:
            if not _has(p):
                raise DependencyMissing(p, "Hugging Face local inference", hint=f"pip install -r requirements-hf.txt  ({p})")

    def _device(self) -> str:
        want = self.cfg.options.get("device", "auto")
        if want != "auto":
            return want
        import torch
        if torch.cuda.is_available():
            return "cuda"
        if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
            return "mps"
        return "cpu"

    def _load_causal(self, repo_id: str):
        self._need("torch", "transformers")
        path = self.hub.require_local(repo_id)
        def loader():
            import torch
            from transformers import AutoModelForCausalLM, AutoTokenizer
            tok = AutoTokenizer.from_pretrained(str(path), local_files_only=True, trust_remote_code=bool(self.cfg.options.get("trust_remote_code", False)))
            kw = {"local_files_only": True, "trust_remote_code": bool(self.cfg.options.get("trust_remote_code", False))}
            dtype = self.cfg.options.get("dtype", "auto")
            kw["torch_dtype"] = "auto" if dtype == "auto" else getattr(torch, dtype)
            if self.cfg.options.get("load_in_4bit"):
                from transformers import BitsAndBytesConfig
                kw["quantization_config"] = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_compute_dtype=torch.float16)
                kw["device_map"] = "auto"
            model = AutoModelForCausalLM.from_pretrained(str(path), **kw)
            if "device_map" not in kw:
                model.to(self._device())
            model.eval()
            return tok, model
        return LOCAL_CACHE.get(f"causal:{repo_id}:{path.name}", loader)

    def _prompt_ids(self, tok, req: ChatRequest):
        msgs = [m.to_dict() for m in req.messages]
        if getattr(tok, "chat_template", None):
            return tok.apply_chat_template(msgs, add_generation_prompt=True, return_tensors="pt", return_dict=True)
        text = "\n".join(f"{m['role']}: {m['content']}" for m in msgs) + "\nassistant:"
        return tok(text, return_tensors="pt")

    def _gen_kwargs(self, req: ChatRequest, tok) -> dict:
        kw = {"max_new_tokens": req.max_tokens, "do_sample": req.temperature > 0, "pad_token_id": tok.eos_token_id}
        if req.temperature > 0:
            kw["temperature"] = req.temperature
        if req.top_p is not None:
            kw["top_p"] = req.top_p
        return kw

    # --- chat
    def chat(self, req: ChatRequest) -> ChatResponse:
        self._need("torch", "transformers")
        import torch
        tok, model = self._load_causal(req.model)
        t0 = time.perf_counter()
        enc = {k: v.to(model.device) for k, v in self._prompt_ids(tok, req).items()}
        n_in = int(enc["input_ids"].shape[-1])
        with torch.inference_mode():
            out = model.generate(**enc, **self._gen_kwargs(req, tok))
        new = out[0][n_in:]
        text = tok.decode(new, skip_special_tokens=True)
        for s in req.stop:
            if s in text:
                text = text.split(s)[0]
        fin = "length" if len(new) >= req.max_tokens else "stop"
        return ChatResponse(text.strip(), req.model, self.cfg.id, Usage(n_in, int(len(new))), fin, (time.perf_counter() - t0) * 1000)

    def stream(self, req: ChatRequest) -> Iterator[StreamChunk]:
        self._need("torch", "transformers")
        import torch
        from transformers import TextIteratorStreamer
        tok, model = self._load_causal(req.model)
        enc = {k: v.to(model.device) for k, v in self._prompt_ids(tok, req).items()}
        n_in = int(enc["input_ids"].shape[-1])
        streamer = TextIteratorStreamer(tok, skip_prompt=True, skip_special_tokens=True, timeout=req.timeout_s)
        err: list[BaseException] = []
        def run():
            try:
                with torch.inference_mode():
                    model.generate(**enc, streamer=streamer, **self._gen_kwargs(req, tok))
            except BaseException as e:  # surfaced to the consumer below
                err.append(e)
                streamer.end()
        th = threading.Thread(target=run, daemon=True)
        th.start()
        n_out = 0
        for piece in streamer:
            n_out += 1
            yield StreamChunk(delta=piece)
        th.join()
        if err:
            raise ProviderError(f"huggingface_local generation failed: {err[0]}", provider=self.kind, retryable=False)
        yield StreamChunk(finish_reason="length" if n_out >= req.max_tokens else "stop", usage=Usage(n_in, n_out))

    # --- embeddings / rerank
    def embed(self, texts: list[str], model: str = "") -> EmbeddingResponse:
        self._need("sentence_transformers")
        repo = model or self.cfg.options.get("embedding_model") or "sentence-transformers/all-MiniLM-L6-v2"
        path = self.hub.require_local(repo)
        def loader():
            from sentence_transformers import SentenceTransformer
            return SentenceTransformer(str(path), device=self._device() if _has("torch") else "cpu")
        st = LOCAL_CACHE.get(f"st:{repo}:{path.name}", loader)
        prefix = self.cfg.options.get("document_prefix", "")
        vecs = st.encode([prefix + t for t in texts], normalize_embeddings=True, batch_size=int(self.cfg.options.get("batch_size", 32)), show_progress_bar=False)
        return EmbeddingResponse([list(map(float, v)) for v in vecs], repo, self.cfg.id)

    def rerank(self, query: str, docs: list[str], model: str = "") -> list[float]:
        self._need("sentence_transformers")
        repo = model or self.cfg.options.get("reranker_model") or "cross-encoder/ms-marco-MiniLM-L-6-v2"
        path = self.hub.require_local(repo)
        def loader():
            from sentence_transformers import CrossEncoder
            return CrossEncoder(str(path), device=self._device() if _has("torch") else "cpu")
        ce = LOCAL_CACHE.get(f"ce:{repo}:{path.name}", loader)
        return [float(s) for s in ce.predict([(query, d) for d in docs], show_progress_bar=False)]

    def list_models(self) -> list[dict]:
        return [{"name": m["repo_id"], "size": m["size_bytes"], "raw": m} for m in self.hub.list_cached() if m["complete"]]

    def health(self) -> dict:
        missing = [p for p in ("torch", "transformers") if not _has(p)]
        models = self.list_models()
        if missing:
            return {"status": "unhealthy", "error": f"missing packages: {', '.join(missing)}", "models": len(models)}
        return {"status": "healthy" if models else "degraded", "models": len(models), "device": self._device(), "hf_home": str(self.hub.home)}


class HuggingFaceInferenceAdapter(OpenAICompatAdapter):
    """Hosted Hugging Face Inference Providers (router), dedicated Inference Endpoints and self-hosted TGI/vLLM endpoints.

    - default: OpenAI-compatible router (https://router.huggingface.co/v1) with the HF token
    - options.text_generation_api = true  -> legacy /models/<id> text-generation + feature-extraction API
    """
    kind = "huggingface"
    default_base = "https://router.huggingface.co/v1"
    capabilities = ("chat", "stream", "embeddings", "json_mode")

    def embed(self, texts: list[str], model: str = "") -> EmbeddingResponse:
        if not self.cfg.options.get("text_generation_api"):
            try:
                return super().embed(texts, model)
            except ProviderError:
                pass  # fall through to feature-extraction
        base = self.cfg.options.get("inference_base", "https://api-inference.huggingface.co")
        d = http_json("POST", f"{base}/models/{model}/pipeline/feature-extraction", {"inputs": texts, "options": {"wait_for_model": True}},
                      self._headers(), self.cfg.timeout_s, self.kind)
        if not (isinstance(d, list) and d and isinstance(d[0], list)):
            raise ProviderError("unexpected feature-extraction response", provider=self.kind, retryable=False)
        vecs = [v if isinstance(v[0], float) else [sum(col) / len(v) for col in zip(*v)] for v in d]   # mean-pool token vectors if needed
        return EmbeddingResponse(vecs, model, self.cfg.id)

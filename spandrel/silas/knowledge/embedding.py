"""KNO014 Semantic Embedding Generation.

Order of preference: (1) any registered embedding model (Hugging Face sentence-transformers, Ollama, OpenAI-compatible, Gemini...)
through ModelService; (2) the built-in HashingEmbedder - a *lexical* feature-hashing embedding, deterministic, offline and
model-free. It is NOT semantic (no synonym understanding) and is labelled as such everywhere it is reported.
"""
from __future__ import annotations
import array
import hashlib
import math
import re
from dataclasses import dataclass
from ..core.util import tokenize
from ..errors import NoModelAvailable
from ..models.batch import BatchProcessor


def pack(vec: list[float]) -> bytes:
    return array.array("f", vec).tobytes()


def unpack(blob: bytes) -> list[float]:
    a = array.array("f")
    a.frombytes(blob)
    return a.tolist()


def l2norm(vec: list[float]) -> float:
    return math.sqrt(sum(x * x for x in vec))


class HashingEmbedder:
    """Signed feature hashing over word unigrams, bigrams and character trigrams -> fixed-dimension L2-normalised vector."""
    name = "builtin-hashing-v1"
    semantic = False

    def __init__(self, dim: int = 512):
        self.dim = dim

    @staticmethod
    def _h(s: str) -> int:
        return int.from_bytes(hashlib.blake2b(s.encode(), digest_size=8).digest(), "big")

    def _features(self, text: str):
        toks = tokenize(text)
        for t in toks:
            yield "w:" + t, 1.0
        for a, b in zip(toks, toks[1:]):
            yield f"b:{a}_{b}", 0.7
        for t in toks:
            if len(t) > 4:
                p = f"^{t}$"
                for i in range(len(p) - 2):
                    yield "c:" + p[i:i + 3], 0.25

    def embed_one(self, text: str) -> list[float]:
        v = [0.0] * self.dim
        for feat, w in self._features(text):
            h = self._h(feat)
            v[h % self.dim] += w if (h >> 63) & 1 else -w
        n = l2norm(v) or 1.0
        return [x / n for x in v]

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [self.embed_one(t) for t in texts]


@dataclass
class EmbedResult:
    vectors: list[list[float]]
    embedder: str          # identifier stored with each vector
    semantic: bool
    dim: int


class EmbeddingService:
    def __init__(self, models, hashing_dim: int = 512, allow_fallback: bool = True):
        self.models = models
        self.hashing = HashingEmbedder(hashing_dim)
        self.allow_fallback = allow_fallback
        self.batcher = BatchProcessor(concurrency=2, retries=1)

    def embed(self, principal, texts: list[str], *, classification: str = "internal", model_id: str | None = None, force_fallback: bool = False) -> EmbedResult:
        if not texts:
            return EmbedResult([], self.hashing.name, False, 0)
        if not force_fallback:
            try:
                def one_batch(batch):
                    r = self.models.embed(principal, batch, classification=classification, model_id=model_id)
                    return r.vectors, r.model
                idx_batches = self.batcher.split_for_embedding(texts, max_items=48, max_tokens=6000)
                res = self.batcher.map(idx_batches, lambda idxs: one_batch([texts[i] for i in idxs]))
                bad = [r for r in res if not r.ok]
                if bad:
                    raise NoModelAvailable(bad[0].error or "embedding batch failed")
                vecs: list[list[float] | None] = [None] * len(texts)
                used = {r.value[1] for r in res}
                if len(used) != 1:   # different models answered different batches: vectors would be incomparable -> redo with one model
                    first = sorted(used)[0]
                    res = self.batcher.map(idx_batches, lambda idxs: one_batch_with(self.models, principal, [texts[i] for i in idxs], classification, first))
                    bad = [r for r in res if not r.ok]
                    if bad:
                        raise NoModelAvailable(bad[0].error or "embedding batch failed")
                    used = {first}
                for idxs, r in zip(idx_batches, res):
                    for i, v in zip(idxs, r.value[0]):
                        vecs[i] = v
                dim = len(vecs[0])
                return EmbedResult(vecs, "model:" + used.pop(), True, dim)  # type: ignore[arg-type]
            except NoModelAvailable:
                if not self.allow_fallback:
                    raise
        return EmbedResult(self.hashing.embed(texts), self.hashing.name, False, self.hashing.dim)


def one_batch_with(models, principal, batch, classification, model_id):
    r = models.embed(principal, batch, classification=classification, model_id=model_id)
    return r.vectors, r.model

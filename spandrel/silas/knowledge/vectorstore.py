"""KNO015 Vector Database Integration - a VectorStore interface with a built-in SQLite implementation (exact cosine search,
numpy-accelerated when available) and a PostgreSQL/pgvector implementation (BLACK until pgvector is installed)."""
from __future__ import annotations
import importlib.util
from abc import ABC, abstractmethod
from dataclasses import dataclass
from ..core.db import Database
from ..errors import DependencyMissing
from .embedding import l2norm, pack, unpack

_NUMPY = importlib.util.find_spec("numpy") is not None


@dataclass
class VectorHit:
    chunk_id: str
    score: float


class VectorStore(ABC):
    name = "abstract"

    @abstractmethod
    def upsert(self, embedder: str, items: list[tuple[str, list[float]]]) -> int: ...
    @abstractmethod
    def delete_chunks(self, chunk_ids: list[str]) -> int: ...
    @abstractmethod
    def search(self, embedder: str, query_vec: list[float], *, tenant_id: str, top_k: int = 20, filters: dict | None = None) -> list[VectorHit]: ...
    @abstractmethod
    def stats(self, tenant_id: str | None = None) -> dict: ...


FILTER_SQL = {
    "approved_only": " AND d.approval_state='approved'",
}


def _filter_clause(filters: dict | None) -> tuple[str, list]:
    f = filters or {}
    sql, prm = " AND c.active=1", []
    if f.get("approved_only", True):
        sql += " AND d.approval_state='approved'"
    if f.get("not_expired", True):
        import time
        sql += " AND (d.expires_at IS NULL OR d.expires_at>?)"; prm.append(time.time())
    if f.get("document_ids"):
        sql += f" AND c.document_id IN ({','.join('?' * len(f['document_ids']))})"; prm += list(f["document_ids"])
    if f.get("source_ids"):
        sql += f" AND d.source_id IN ({','.join('?' * len(f['source_ids']))})"; prm += list(f["source_ids"])
    if f.get("max_classification_rank") is not None:
        ranks = ["public", "internal", "confidential", "restricted"]
        allowed = ranks[: f["max_classification_rank"] + 1]
        sql += f" AND d.classification IN ({','.join('?' * len(allowed))})"; prm += allowed
    if f.get("role"):
        sql += " AND d.source_id IN (SELECT id FROM knowledge_sources WHERE allowed_roles LIKE ?)"; prm.append(f'%"{f["role"]}"%')
    return sql, prm


class SqliteVectorStore(VectorStore):
    name = "sqlite-exact"

    def __init__(self, db: Database):
        self.db = db
        self._cache: dict[tuple, tuple] = {}

    def upsert(self, embedder: str, items: list[tuple[str, list[float]]]) -> int:
        n = 0
        with self.db.transaction():
            for cid, vec in items:
                self.db.execute("DELETE FROM embeddings WHERE chunk_id=? AND embedder=?", [cid, embedder])
                self.db.insert("embeddings", {"chunk_id": cid, "embedder": embedder, "dim": len(vec), "vector": pack(vec), "norm": l2norm(vec)})
                n += 1
        self._cache.clear()
        return n

    def delete_chunks(self, chunk_ids: list[str]) -> int:
        n = 0
        for i in range(0, len(chunk_ids), 500):
            part = chunk_ids[i:i + 500]
            n += self.db.execute(f"DELETE FROM embeddings WHERE chunk_id IN ({','.join('?' * len(part))})", part)
        self._cache.clear()
        return n

    def search(self, embedder: str, query_vec: list[float], *, tenant_id: str, top_k: int = 20, filters: dict | None = None) -> list[VectorHit]:
        clause, prm = _filter_clause(filters)
        rows = self.db.query("SELECT e.chunk_id,e.vector,e.norm,e.dim FROM embeddings e JOIN chunks c ON c.id=e.chunk_id JOIN documents d ON d.id=c.document_id "
                             "WHERE e.embedder=? AND c.tenant_id=?" + clause, [embedder, tenant_id] + prm)
        if not rows:
            return []
        qn = l2norm(query_vec) or 1.0
        rows = [r for r in rows if r["dim"] == len(query_vec)]
        if not rows:
            return []
        if _NUMPY:
            import numpy as np
            mat = np.frombuffer(b"".join(r["vector"] for r in rows), dtype=np.float32).reshape(len(rows), -1)
            norms = np.array([r["norm"] or 1.0 for r in rows], dtype=np.float32)
            sims = (mat @ np.array(query_vec, dtype=np.float32)) / (norms * qn)
            order = np.argsort(-sims)[:top_k]
            return [VectorHit(rows[i]["chunk_id"], float(sims[i])) for i in order]
        scored = []
        for r in rows:
            v = unpack(r["vector"])
            scored.append(VectorHit(r["chunk_id"], sum(a * b for a, b in zip(v, query_vec)) / ((r["norm"] or 1.0) * qn)))
        scored.sort(key=lambda h: -h.score)
        return scored[:top_k]

    def stats(self, tenant_id: str | None = None) -> dict:
        sql = "SELECT e.embedder, e.dim, COUNT(*) n FROM embeddings e JOIN chunks c ON c.id=e.chunk_id" + (" WHERE c.tenant_id=?" if tenant_id else "") + " GROUP BY e.embedder,e.dim"
        return {"backend": self.name, "numpy": _NUMPY, "embedders": self.db.query(sql, [tenant_id] if tenant_id else [])}


class PgVectorStore(VectorStore):   # BLACK: needs PostgreSQL + pgvector extension + psycopg
    """Stores vectors in a pgvector column (`chunk_vectors`) with an HNSW cosine index; filters reuse the same SQL clauses."""
    name = "pgvector"

    def __init__(self, db: Database, dim: int):
        if db.dialect != "postgresql":
            raise DependencyMissing("PostgreSQL + pgvector", "PgVectorStore", hint="set SILAS_DATABASE_URL=postgresql://... and CREATE EXTENSION vector")
        self.db, self.dim = db, dim
        db.execute("CREATE EXTENSION IF NOT EXISTS vector")
        db.execute(f"CREATE TABLE IF NOT EXISTS chunk_vectors(chunk_id TEXT NOT NULL, embedder TEXT NOT NULL, embedding vector({dim}) NOT NULL, PRIMARY KEY(chunk_id, embedder))")
        db.execute("CREATE INDEX IF NOT EXISTS ix_chunk_vectors_hnsw ON chunk_vectors USING hnsw (embedding vector_cosine_ops)")

    @staticmethod
    def _lit(vec: list[float]) -> str:
        return "[" + ",".join(f"{x:.7g}" for x in vec) + "]"

    def upsert(self, embedder: str, items):
        for cid, vec in items:
            self.db.execute("INSERT INTO chunk_vectors(chunk_id,embedder,embedding) VALUES(?,?,?::vector) ON CONFLICT(chunk_id,embedder) DO UPDATE SET embedding=EXCLUDED.embedding",
                            [cid, embedder, self._lit(vec)])
        return len(items)

    def delete_chunks(self, chunk_ids):
        return sum(self.db.execute("DELETE FROM chunk_vectors WHERE chunk_id=?", [c]) for c in chunk_ids)

    def search(self, embedder, query_vec, *, tenant_id, top_k=20, filters=None):
        clause, prm = _filter_clause(filters)
        rows = self.db.query("SELECT v.chunk_id, 1 - (v.embedding <=> ?::vector) AS score FROM chunk_vectors v JOIN chunks c ON c.id=v.chunk_id JOIN documents d ON d.id=c.document_id "
                             "WHERE v.embedder=? AND c.tenant_id=?" + clause + " ORDER BY v.embedding <=> ?::vector LIMIT ?",
                             [self._lit(query_vec), embedder, tenant_id] + prm + [self._lit(query_vec), top_k])
        return [VectorHit(r["chunk_id"], float(r["score"])) for r in rows]

    def stats(self, tenant_id=None):
        return {"backend": self.name, "rows": self.db.scalar("SELECT COUNT(*) FROM chunk_vectors", default=0)}

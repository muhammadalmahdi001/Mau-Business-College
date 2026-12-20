"""Database abstraction + migration system.

Features: OPS006 (Database Migration System), SIL011 (tenant-scoped schema), SIL001.
SQLite is the zero-dependency default (tests, single-node dev).  PostgreSQL (psycopg 3) is the
production backend - the dialect layer translates placeholders and DDL.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any, Iterable, Sequence

from ..errors import DependencyMissing, SilasError


def now() -> float:
    return time.time()


class _Null:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class Database:
    """Thread-safe DB facade.  url forms: sqlite:///path.db, sqlite:///:memory:, postgresql://..."""

    def __init__(self, url: str = "sqlite:///:memory:"):
        self.url = url
        self.dialect = "postgresql" if url.startswith(("postgres://", "postgresql://")) else "sqlite"
        self._local = threading.local()
        self._lock = threading.RLock()
        self._shared = None
        if self.dialect == "sqlite":
            self.path = url.replace("sqlite:///", "", 1) or ":memory:"
            if self.path != ":memory:" and os.path.dirname(self.path):
                os.makedirs(os.path.dirname(self.path), exist_ok=True)
            if self.path == ":memory:":
                self._shared = self._connect_sqlite(check_same_thread=False)
        else:
            self.path = None
            try:
                import psycopg  # noqa: F401
            except ImportError as exc:  # BLACK: postgres driver
                raise DependencyMissing("psycopg[binary]>=3.1", "PostgreSQL backend") from exc

    def _connect_sqlite(self, check_same_thread=True):
        conn = sqlite3.connect(self.path, check_same_thread=check_same_thread, timeout=30, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        if self.path != ":memory:":
            conn.execute("PRAGMA journal_mode=WAL")
        return conn

    def _conn(self):
        if self._shared is not None:
            return self._shared
        conn = getattr(self._local, "conn", None)
        if conn is None:
            if self.dialect == "sqlite":
                conn = self._connect_sqlite()
            else:  # pragma: no cover - BLACK
                import psycopg
                from psycopg.rows import dict_row
                conn = psycopg.connect(self.url, autocommit=True, row_factory=dict_row)
            self._local.conn = conn
        return conn

    def _sql(self, sql: str) -> str:
        if self.dialect == "postgresql":  # pragma: no cover - BLACK
            sql = sql.replace("?", "%s")
            sql = re.sub(r"\bINTEGER PRIMARY KEY AUTOINCREMENT\b", "BIGSERIAL PRIMARY KEY", sql)
            sql = re.sub(r"\bREAL\b", "DOUBLE PRECISION", sql)
            sql = re.sub(r"\bBLOB\b", "BYTEA", sql)
            sql = sql.replace("INSERT OR IGNORE", "INSERT")
        return sql

    def _guard(self):
        return self._lock if self._shared is not None else _Null()

    def execute(self, sql: str, params: Sequence[Any] = ()) -> int:
        with self._guard():
            cur = self._conn().execute(self._sql(sql), tuple(self._adapt(p) for p in params))
            return cur.rowcount

    def insert(self, table: str, row: dict, *, ignore: bool = False) -> int | None:
        cols = list(row)
        sql = f"INSERT {'OR IGNORE ' if ignore else ''}INTO {table} ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})"
        with self._guard():
            cur = self._conn().execute(self._sql(sql), [self._adapt(row[c]) for c in cols])
            return getattr(cur, "lastrowid", None)

    def update(self, table: str, row: dict, where: str, params: Sequence[Any] = ()) -> int:
        sets = ",".join(f"{c}=?" for c in row)
        return self.execute(f"UPDATE {table} SET {sets} WHERE {where}", list(row.values()) + list(params))

    def query(self, sql: str, params: Sequence[Any] = ()) -> list[dict]:
        with self._guard():
            cur = self._conn().execute(self._sql(sql), tuple(self._adapt(p) for p in params))
            return [dict(r) for r in cur.fetchall()]

    def one(self, sql: str, params: Sequence[Any] = ()) -> dict | None:
        rows = self.query(sql, params)
        return rows[0] if rows else None

    def scalar(self, sql: str, params: Sequence[Any] = (), default=None):
        r = self.one(sql, params)
        if not r:
            return default
        v = next(iter(r.values()))
        return default if v is None else v

    @staticmethod
    def _adapt(v):
        if isinstance(v, (dict, list)):
            return json.dumps(v, separators=(",", ":"), default=str)
        if isinstance(v, bool):
            return int(v)
        return v

    @contextmanager
    def transaction(self):
        with self._lock:
            conn = self._conn()
            conn.execute("BEGIN")
            try:
                yield self
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise

    def tables(self) -> list[str]:
        if self.dialect == "sqlite":
            return [r["name"] for r in self.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
        return [r["table_name"] for r in self.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'")]

    def backup_to(self, dest_path: str) -> int:
        """Consistent online backup (OPS007 / KNO034).  Returns bytes written."""
        if self.dialect != "sqlite":
            raise SilasError("Use pg_dump for PostgreSQL (scripts/backup_postgres.sh)")
        dst = sqlite3.connect(dest_path)
        try:
            with self._lock:
                self._conn().backup(dst)
        finally:
            dst.close()
        return os.path.getsize(dest_path)

    def close(self):
        conn = self._shared or getattr(self._local, "conn", None)
        if conn is not None:
            conn.close()
        self._local.conn = None


@dataclass
class Migration:
    version: int
    name: str
    features: list[str]
    up: list[str]
    down: list[str] = field(default_factory=list)


class MigrationRunner:
    """OPS006: ordered, idempotent, checksummed migrations with rollback."""

    def __init__(self, db: Database, migrations: Iterable[Migration]):
        self.db = db
        self.migrations = sorted(migrations, key=lambda m: m.version)
        versions = [m.version for m in self.migrations]
        if len(set(versions)) != len(versions):
            raise SilasError("Duplicate migration versions")
        db.execute("""CREATE TABLE IF NOT EXISTS schema_migrations(
            version INTEGER PRIMARY KEY, name TEXT NOT NULL, features TEXT NOT NULL,
            checksum TEXT NOT NULL, applied_at REAL NOT NULL)""")

    @staticmethod
    def checksum(m: Migration) -> str:
        return hashlib.sha256("\n".join(m.up).encode()).hexdigest()[:16]

    def applied(self) -> dict[int, dict]:
        return {r["version"]: r for r in self.db.query("SELECT * FROM schema_migrations")}

    def pending(self) -> list[Migration]:
        done = self.applied()
        return [m for m in self.migrations if m.version not in done]

    def upgrade(self, target: int | None = None) -> list[int]:
        done = self.applied()
        ran = []
        for m in self.migrations:
            if target is not None and m.version > target:
                break
            if m.version in done:
                if done[m.version]["checksum"] != self.checksum(m):
                    raise SilasError(f"Migration {m.version} {m.name} was modified after being applied")
                continue
            with self.db.transaction():          # all of one migration or none of it: a failure part-way leaves the schema as it was
                for stmt in m.up:
                    self.db.execute(stmt)
                self.db.insert("schema_migrations", {"version": m.version, "name": m.name, "features": ",".join(m.features),
                                                     "checksum": self.checksum(m), "applied_at": now()})
            ran.append(m.version)
        return ran

    def downgrade(self, target: int) -> list[int]:
        done = self.applied()
        undone = []
        for m in reversed(self.migrations):
            if m.version <= target or m.version not in done:
                continue
            with self.db.transaction():
                for stmt in m.down:
                    self.db.execute(stmt)
                self.db.execute("DELETE FROM schema_migrations WHERE version=?", [m.version])
            undone.append(m.version)
        return undone

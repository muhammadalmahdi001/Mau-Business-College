"""Privacy hub: one place where a person can see, take away and erase the data SILAS holds about them.

Every module that stores personal data registers a *provider*: what it holds (``summary``), how to export it (``export``), and what erasing it means (``plan``/``erase``).  The hub combines them:

* ``summary``  - for each provider, what is held (record counts per table) and for how long
* ``export``   - one ZIP: a JSON file per data set, a ``manifest.json`` (what is inside, record counts, SHA-256 of every file, the time and the person) and a ``README.txt`` that says in plain
                 words what is *not* in the bundle and why (for example audit records and other people's decisions)
* ``plan``     - exactly what an erasure would delete, anonymise or keep, with the reason for anything kept, *before* anything changes
* ``erase``    - performs the plan after the person types the confirmation phrase; refuses while records that must finish first (running agent runs, open workflow cases) exist

Exports never include secrets (credentials in text are redacted), other people's personal data, or records that belong to the institution rather than the person.  Every export and erasure is
written to the audit log with counts only - never with the data.
"""
from __future__ import annotations

import hashlib
import io
import json
import zipfile
from dataclasses import dataclass, field
from typing import Callable

from ..errors import Conflict, NotFound, ValidationError
from .db import Database, now
from .security import Principal
from .util import jloads

CONFIRM_PHRASE = "ERASE MY DATA"
MAX_ROWS = 20000


@dataclass
class DataSet:
    """One exportable collection: a file name inside the bundle, rows, and the SQL needed to count and erase it."""
    name: str
    table: str
    where: str
    params: list
    json_cols: tuple = ()
    drop_cols: tuple = ()
    erase: str = "delete"            # delete | anonymise | keep
    keep_reason: str = ""
    anonymise: dict = field(default_factory=dict)   # column -> replacement, used when erase == "anonymise"
    text_limit: int = 200_000


@dataclass
class Provider:
    name: str
    label: str
    description: str
    datasets: Callable[[Principal], list[DataSet]]
    blockers: Callable[[Database, Principal], list[str]] = lambda db, p: []
    notes: list = field(default_factory=list)
    retention: str = ""


def redact(text: str) -> str:
    from ..agt.tools import redact_secrets
    return redact_secrets(text)


def _decode(row: dict, ds: DataSet) -> dict:
    out = {}
    for k, v in row.items():
        if k in ds.drop_cols:
            continue
        if k in ds.json_cols and isinstance(v, str):
            v = jloads(v, v)
        if isinstance(v, str):
            v = redact(v[: ds.text_limit])
        elif isinstance(v, (dict, list)):
            v = json.loads(redact(json.dumps(v, default=str)))
        out[k] = v
    return out


class PrivacyHub:
    def __init__(self, app):
        self.app, self.db = app, app.db
        self.providers: dict[str, Provider] = {}

    def register(self, provider: Provider) -> None:
        self.providers[provider.name] = provider

    def _select(self, names: list[str] | None) -> list[Provider]:
        if not names:
            return list(self.providers.values())
        unknown = [n for n in names if n not in self.providers]
        if unknown:
            raise ValidationError(f"unknown data area(s) {unknown}", detail={"areas": sorted(self.providers)})
        return [self.providers[n] for n in names]

    def _count(self, ds: DataSet) -> int:
        return int(self.db.scalar(f"SELECT COUNT(*) FROM {ds.table} WHERE {ds.where}", ds.params, default=0))

    # ------------------------------------------------------------------ what is held
    def summary(self, p: Principal) -> dict:
        areas = []
        for pr in self.providers.values():
            sets = pr.datasets(p)
            counts = {ds.name: self._count(ds) for ds in sets}
            areas.append({"area": pr.name, "label": pr.label, "description": pr.description, "records": counts, "total": sum(counts.values()), "retention": pr.retention or None})
        return {"areas": areas, "total_records": sum(a["total"] for a in areas), "erase_confirmation_phrase": CONFIRM_PHRASE}

    # ------------------------------------------------------------------ export
    def export(self, p: Principal, areas: list[str] | None = None) -> bytes:
        files: dict[str, bytes] = {}
        manifest = {"generated_at": now(), "user_id": p.user_id, "tenant_id": p.tenant_id, "format": "silas-data-export/1", "areas": {}}
        notes: list[str] = []
        for pr in self._select(areas):
            area = {"label": pr.label, "datasets": {}}
            for ds in pr.datasets(p):
                n = self._count(ds)
                rows = self.db.query(f"SELECT * FROM {ds.table} WHERE {ds.where} ORDER BY rowid LIMIT {MAX_ROWS}", ds.params)
                body = json.dumps({"dataset": ds.name, "table": ds.table, "count": n, "truncated": n > len(rows), "records": [_decode(r, ds) for r in rows]}, indent=2, default=str, ensure_ascii=False).encode()
                path = f"{pr.name}/{ds.name}.json"
                files[path] = body
                area["datasets"][ds.name] = {"file": path, "records": len(rows), "total_records": n, "truncated": n > len(rows), "sha256": hashlib.sha256(body).hexdigest(), "on_erase": ds.erase}
            manifest["areas"][pr.name] = area
            notes += [f"[{pr.label}] {x}" for x in pr.notes]
        readme = ("SILAS data export\n=================\n\nThis bundle holds the personal data SILAS stores about you, one JSON file per data set (see manifest.json for counts and checksums).\n\n"
                  "What is NOT in it, and why:\n" + "\n".join(f"- {n}" for n in notes + ["Audit log entries about your actions are kept by the institution for accountability; they are not exported.",
                                                                                          "Other people's personal data (for example another person's request that mentions you) is never included.",
                                                                                          "Passwords, tokens and keys are never stored in readable form and are redacted from any text."]) + "\n")
        files["README.txt"] = readme.encode()
        manifest["files"] = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
        files["manifest.json"] = json.dumps(manifest, indent=2, default=str).encode()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for name in sorted(files):
                z.writestr(name, files[name])
        total = sum(d["records"] for a in manifest["areas"].values() for d in a["datasets"].values())
        self.app.audit.record("privacy.export", actor=p.user_id, tenant_id=p.tenant_id, target=p.user_id, detail={"areas": sorted(manifest["areas"]), "records": total})
        return buf.getvalue()

    # ------------------------------------------------------------------ erasure
    def plan(self, p: Principal, areas: list[str] | None = None) -> dict:
        out, blockers = [], []
        for pr in self._select(areas):
            for b in pr.blockers(self.db, p):
                blockers.append({"area": pr.name, "reason": b})
            for ds in pr.datasets(p):
                n = self._count(ds)
                out.append({"area": pr.name, "dataset": ds.name, "records": n, "action": ds.erase, "reason": ds.keep_reason or None})
        return {"actions": out, "blockers": blockers, "can_erase": not blockers, "will_delete": sum(a["records"] for a in out if a["action"] == "delete"), "will_anonymise": sum(a["records"] for a in out if a["action"] == "anonymise"),
                "will_keep": sum(a["records"] for a in out if a["action"] == "keep"), "confirmation_phrase": CONFIRM_PHRASE}

    def erase(self, p: Principal, confirm: str, areas: list[str] | None = None) -> dict:
        if (confirm or "").strip() != CONFIRM_PHRASE:
            raise ValidationError(f"type the confirmation phrase exactly: {CONFIRM_PHRASE}")
        plan = self.plan(p, areas)
        if plan["blockers"]:
            raise Conflict("some records must finish before your data can be erased", detail={"blockers": plan["blockers"]})
        done: dict[str, dict] = {}
        with self.db.transaction():
            for pr in self._select(areas):
                res = {}
                # child rows first (their parent rows are matched through the same condition)
                for ds in sorted(pr.datasets(p), key=lambda d: 0 if d.table.endswith(("_steps", "_results", "_events", "_versions")) else 1):
                    if ds.erase == "delete":
                        res[ds.name] = {"deleted": self.db.execute(f"DELETE FROM {ds.table} WHERE {ds.where}", ds.params)}
                    elif ds.erase == "anonymise":
                        sets = ", ".join(f"{c}=?" for c in ds.anonymise)
                        res[ds.name] = {"anonymised": self.db.execute(f"UPDATE {ds.table} SET {sets} WHERE {ds.where}", list(ds.anonymise.values()) + ds.params)}
                    else:
                        res[ds.name] = {"kept": self._count(ds), "reason": ds.keep_reason}
                done[pr.name] = res
        counts = {a: {k: sum(v for kk, v in d.items() if kk in ("deleted", "anonymised")) for k, d in r.items()} for a, r in done.items()}
        self.app.audit.record("privacy.erase", actor=p.user_id, tenant_id=p.tenant_id, target=p.user_id, detail={"counts": counts})
        return {"erased": True, "result": done, "note": "Your account itself is unchanged. Ask the administrator to deactivate it if you are leaving."}


def install_privacy(app) -> PrivacyHub:
    hub = PrivacyHub(app)
    app.privacy = hub
    from ..agt.privacy import agt_provider
    from ..ext.privacy import web_provider
    from ..ins.privacy import ins_provider
    from ..intg.install import intg_provider
    from ..adm.install import adm_provider
    from ..ops.install import ops_provider
    from ..sec.install import sec_provider
    for factory in (agt_provider, web_provider, ins_provider, sec_provider, intg_provider, adm_provider, ops_provider):
        hub.register(factory(app))
    return hub

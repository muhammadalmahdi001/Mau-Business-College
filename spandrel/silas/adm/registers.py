"""ADM027 AI Implementation Status Register, ADM028 AI Dependency Register.

* status register - the feature register the project keeps (``register/feature_register.json``: one row per feature code with GREEN / YELLOW / BLACK / RED status, files, tests and limits) made
                    queryable from the administration area: totals, per-module progress, a single feature with the live routes that serve it, what blocks a release, and *drift* - things the register
                    claims that the running system does not show (a file that is gone, a route citing an unknown code, a delivered feature with no route).
* dependency register - every package the manifests ask for compared with what is installed (version rules are checked, not just presence), which services and feature codes lose capability when
                    an optional package is missing, the external systems SILAS talks to (database, queue, model providers, portal connectors, command-line tools) and whether the BLACK dependencies in the
                    register could now be verified on this machine.

Both registers describe the installation honestly: a missing manifest or register file is reported as a gap, not papered over.
"""
from __future__ import annotations

import importlib.metadata
import importlib.util
import json
import os
import re
import shutil
import time
from collections import Counter, defaultdict
from pathlib import Path

from ..core.db import now
from ..core.security import Principal
from ..core.service_descriptor import ALL_SERVICES
from ..errors import NotFound, ValidationError
from ..sec.common import csv_rows
from .common import bounded, ratio, require_operator

PACKAGE_ROOT = Path(__file__).resolve().parents[2]
STATUSES = ("GREEN", "YELLOW", "BLACK", "RED")
IMPORT_NAMES = {"python-docx": "docx", "pymupdf": "fitz", "pillow": "PIL", "psycopg": "psycopg", "psycopg-binary": "psycopg", "sentence-transformers": "sentence_transformers", "huggingface-hub": "huggingface_hub",
                "python-pptx": "pptx", "pyyaml": "yaml", "scikit-learn": "sklearn", "opencv-python": "cv2", "beautifulsoup4": "bs4"}
REQ_RX = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*((?:[<>=!~]=?[^,#\s]+\s*,?\s*)*)\s*(?:;[^#]*)?(?:#\s*(.*))?$")


def norm_name(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def parse_version(text: str) -> tuple[int, ...]:
    parts = []
    for chunk in re.split(r"[.+-]", str(text)):
        m = re.match(r"\d+", chunk)
        if not m:
            break
        parts.append(int(m.group()))
    return tuple(parts) or (0,)


def _cmp(a: tuple[int, ...], b: tuple[int, ...]) -> int:
    width = max(len(a), len(b))
    a, b = a + (0,) * (width - len(a)), b + (0,) * (width - len(b))
    return (a > b) - (a < b)


def satisfies(installed: str, spec: str) -> tuple[bool, list[str]]:
    """Checks a version against a comma-separated specifier such as ``>=1.24,<2.0``; returns the clauses that fail."""
    have, failed = parse_version(installed), []
    for clause in [c.strip() for c in (spec or "").split(",") if c.strip()]:
        m = re.match(r"(>=|<=|==|!=|~=|>|<)\s*(.+)", clause)
        if not m:
            continue
        op, want = m.group(1), parse_version(m.group(2))
        c = _cmp(have, want)
        ok = {">=": c >= 0, "<=": c <= 0, "==": c == 0, "!=": c != 0, ">": c > 0, "<": c < 0}.get(op)
        if op == "~=":
            ok = c >= 0 and _cmp(have[:max(1, len(want) - 1)], want[:max(1, len(want) - 1)]) == 0
        if not ok:
            failed.append(clause)
    return not failed, failed


# ====================================================================== ADM027
class StatusRegister:
    """ADM027."""

    def __init__(self, app, root: Path | None = None):
        self.app = app
        self.root = Path(root) if root else PACKAGE_ROOT
        self._cache: tuple[float, dict] | None = None

    # ------------------------------------------------------------------ loading
    def _path(self, tenant: str) -> Path:
        configured = self.app.config.get("adm.register_path", tenant, "")
        return Path(configured) if configured else self.root / "register" / "feature_register.json"

    def load(self, tenant: str) -> dict | None:
        path = self._path(tenant)
        try:
            mtime = path.stat().st_mtime
        except OSError:
            return None
        if self._cache and self._cache[0] == mtime:
            return self._cache[1]
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if not isinstance(data.get("features"), list):
            return None
        self._cache = (mtime, data)
        return data

    def _need(self, tenant: str) -> dict:
        require_operator(self.app, tenant, "the implementation register")
        data = self.load(tenant)
        if data is None:
            raise NotFound("the feature register file is not installed on this server (register/feature_register.json); generate it with scripts/verify_register.py")
        return data

    @staticmethod
    def _lite(r: dict) -> dict:
        return {"code": r["code"], "name": r["name"], "module": r["module"], "service": r.get("service"), "status": r["implementation_status"], "ui_required": r.get("ui_required", False), "release_complete": r.get("release_complete", False),
                "planned_batch": r.get("planned_batch"), "limitation": r.get("remaining_limitations")}

    # ------------------------------------------------------------------ summaries
    def summary(self, tenant: str) -> dict:
        data = self._need(tenant)
        rows = data["features"]
        by_status = Counter(r["implementation_status"] for r in rows)
        total = len(rows)
        delivered = by_status["GREEN"] + by_status["YELLOW"]
        return {"generated_at": data.get("summary", {}).get("generated_at"), "total": total, "by_status": {s: by_status.get(s, 0) for s in STATUSES}, "delivered": delivered, "delivered_share": ratio(delivered, total),
                "release_complete": sum(1 for r in rows if r.get("release_complete")), "release_complete_share": ratio(sum(1 for r in rows if r.get("release_complete")), total),
                "ui_pending": sum(1 for r in rows if r.get("ui_required") and r["implementation_status"] != "RED"), "not_started": by_status["RED"], "with_tests": sum(1 for r in rows if r.get("tests"))}

    def modules(self, tenant: str) -> list[dict]:
        rows = self._need(tenant)["features"]
        names = {}
        mods: dict[str, Counter] = defaultdict(Counter)
        for r in rows:
            mods[r["module"]][r["implementation_status"]] += 1
            names[r["module"]] = r.get("module_name", r["module"])
            if r.get("release_complete"):
                mods[r["module"]]["release"] += 1
            if r.get("ui_required") and r["implementation_status"] != "RED":
                mods[r["module"]]["ui"] += 1
        out = []
        for m, c in mods.items():
            total = sum(c[s] for s in STATUSES)
            out.append({"module": m, "name": names[m], "total": total, "green": c["GREEN"], "yellow": c["YELLOW"], "black": c["BLACK"], "red": c["RED"], "delivered_share": ratio(c["GREEN"] + c["YELLOW"], total),
                        "release_complete": c["release"], "ui_pending": c["ui"], "state": "complete" if c["RED"] == 0 and c["BLACK"] == 0 and c["YELLOW"] == 0 else "not started" if c["RED"] == total else "in progress"})
        return sorted(out, key=lambda x: x["module"])

    def feature(self, tenant: str, code: str, routes: list[dict] | None = None) -> dict:
        rows = {r["code"]: r for r in self._need(tenant)["features"]}
        row = rows.get(code.upper())
        if not row:
            raise NotFound(f"feature code '{code}' is not in the register")
        live = [{"method": r["method"], "path": r["path"], "permission": r.get("permission")} for r in (routes or []) if code.upper() in (r.get("codes") or [])]
        files = row.get("files", [])
        return {**row, "routes": live, "route_count": len(live), "files_present": {f: (self.root / f).exists() for f in files}, "black": [b["id"] for b in self._need(tenant).get("black_register", []) if code.upper() in b.get("features", [])]}

    def search(self, tenant: str, *, q: str | None = None, status: str | None = None, module: str | None = None, service: str | None = None, ui_required: bool | None = None, limit: int = 100, offset: int = 0) -> dict:
        if status and status not in STATUSES:
            raise ValidationError(f"status must be one of {list(STATUSES)}")
        rows = self._need(tenant)["features"]
        if status:
            rows = [r for r in rows if r["implementation_status"] == status]
        if module:
            rows = [r for r in rows if r["module"] == module.upper()]
        if service:
            rows = [r for r in rows if r.get("service") == service]
        if ui_required is not None:
            rows = [r for r in rows if bool(r.get("ui_required")) == ui_required]
        if q:
            needle = q.lower()
            rows = [r for r in rows if needle in r["name"].lower() or needle in r["code"].lower() or needle in (r.get("remaining_limitations") or "").lower()]
        limit = bounded(limit, 1, 500)
        return {"total": len(rows), "features": [self._lite(r) for r in rows[max(0, offset):max(0, offset) + limit]], "offset": offset, "limit": limit}

    # ------------------------------------------------------------------ what stands in the way
    def blockers(self, tenant: str) -> dict:
        data = self._need(tenant)
        rows = {r["code"]: r for r in data["features"]}
        black = []
        for b in data.get("black_register", []):
            feats = [rows[c] for c in b.get("features", []) if c in rows]
            black.append({"id": b["id"], "missing": b.get("missing"), "features": [f["code"] for f in feats], "worst_status": "BLACK" if any(f["implementation_status"] == "BLACK" for f in feats) else "YELLOW",
                          "how_to_verify": b.get("verify") or b.get("verification") or b.get("activation")})
        yellow = [self._lite(r) for r in rows.values() if r["implementation_status"] == "YELLOW"]
        red = Counter(r["module"] for r in rows.values() if r["implementation_status"] == "RED")
        ui = Counter(r["module"] for r in rows.values() if r.get("ui_required") and r["implementation_status"] != "RED")
        return {"black_dependencies": black, "yellow_features": len(yellow), "yellow_sample": yellow[:25], "not_started_by_module": dict(red), "needs_interface_by_module": dict(ui),
                "release_blockers": sum(1 for r in rows.values() if r["implementation_status"] in ("BLACK", "RED"))}

    def release_gate(self, tenant: str, *, require_modules: list[str] | None = None) -> dict:
        """A yes/no for 'could this go live for the modules we care about?', with the reasons, so the answer can be checked rather than believed."""
        data = self._need(tenant)
        wanted = [m.upper() for m in (require_modules or sorted({r["module"] for r in data["features"]}))]
        reasons = []
        for r in data["features"]:
            if r["module"] not in wanted:
                continue
            st = r["implementation_status"]
            if st == "RED":
                reasons.append({"code": r["code"], "reason": "not built"})
            elif st == "BLACK":
                reasons.append({"code": r["code"], "reason": "cannot be run here: " + (", ".join(r.get("missing_dependencies") or []) or "dependency missing")})
            elif r.get("ui_required"):
                reasons.append({"code": r["code"], "reason": "needs its screen"})
        return {"modules": wanted, "ready": not reasons, "reasons": reasons[:100], "total_reasons": len(reasons), "checked_features": sum(1 for r in data["features"] if r["module"] in wanted)}

    # ------------------------------------------------------------------ drift
    def drift(self, tenant: str, routes: list[dict] | None = None) -> dict:
        data = self._need(tenant)
        rows = {r["code"]: r for r in data["features"]}
        problems: list[dict] = []
        for r in rows.values():
            if r["implementation_status"] in ("GREEN", "YELLOW", "BLACK"):
                for f in r.get("files", []):
                    if not (self.root / f).exists():
                        problems.append({"kind": "file_missing", "code": r["code"], "detail": f})
                if r["implementation_status"] in ("GREEN", "YELLOW") and not r.get("tests"):
                    problems.append({"kind": "no_test", "code": r["code"], "detail": "delivered without a referenced automated test"})
        cited: dict[str, int] = Counter()
        for route in routes or []:
            for code in route.get("codes") or []:
                cited[code] += 1
                if code not in rows:
                    problems.append({"kind": "unknown_code", "code": code, "detail": f"{route['method']} {route['path']} cites a code that is not in the register"})
        if routes:
            for r in rows.values():
                code = r["code"]
                if r["implementation_status"] in ("GREEN", "YELLOW") and r.get("service") and any("api/routes" in f for f in r.get("files", [])) and not cited.get(code):
                    problems.append({"kind": "no_route", "code": code, "detail": "the register lists a route file but no live route cites this code"})
        kinds = Counter(p["kind"] for p in problems)
        return {"problems": problems[:300], "total": len(problems), "by_kind": dict(kinds), "routes_checked": len(routes or []), "clean": not problems}

    def export_csv(self, p: Principal, **filters) -> bytes:
        res = self.search(p.tenant_id, limit=500, **filters)
        self.app.audit.record("adm.register.export", actor=p.user_id, tenant_id=p.tenant_id, detail={"rows": len(res["features"])})
        return csv_rows(["code", "name", "module", "service", "status", "ui_required", "release_complete", "limitation"],
                        [[f["code"], f["name"], f["module"], f["service"], f["status"], f["ui_required"], f["release_complete"], f["limitation"]] for f in res["features"]])


# ====================================================================== ADM028
class DependencyRegister:
    """ADM028."""

    MANIFESTS = (("core", "requirements.txt"), ("production", "requirements-prod.txt"), ("huggingface", "requirements-hf.txt"))

    def __init__(self, app, root: Path | None = None):
        self.app = app
        self.root = Path(root) if root else PACKAGE_ROOT
        self.db = app.db

    # ------------------------------------------------------------------ manifests
    def manifest(self) -> dict:
        entries, missing_files = [], []
        for group, fn in self.MANIFESTS:
            path = self.root / fn
            if not path.exists():
                missing_files.append(fn)
                continue
            for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                text = line.strip()
                if not text or text.startswith(("#", "-r", "-c", "--")):
                    continue
                m = REQ_RX.match(text)
                if not m:
                    entries.append({"group": group, "file": fn, "line": lineno, "raw": text, "name": None, "problem": "line not understood"})
                    continue
                name, extras, spec, comment = m.group(1), m.group(2) or "", (m.group(3) or "").replace(" ", "").rstrip(","), (m.group(4) or "").strip()
                entries.append({"group": group, "file": fn, "line": lineno, "name": norm_name(name), "extras": extras, "spec": spec, "note": comment, "pinned": "==" in spec, "bounded": "<" in spec or "==" in spec or "~=" in spec})
        return {"entries": entries, "missing_manifests": missing_files, "groups": sorted({e["group"] for e in entries})}

    @staticmethod
    def _installed(name: str) -> str | None:
        try:
            return importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            return None

    @staticmethod
    def _importable(name: str) -> bool:
        mod = IMPORT_NAMES.get(name, name.replace("-", "_"))
        try:
            return importlib.util.find_spec(mod.split(".")[0]) is not None
        except (ImportError, ValueError):
            return False

    def packages(self) -> dict:
        man = self.manifest()
        out, seen = [], set()
        for e in man["entries"]:
            if not e.get("name"):
                out.append({**e, "status": "unreadable"})
                continue
            version = self._installed(e["name"])
            if version is None and not self._importable(e["name"]):
                status, failed = "missing", []
            elif version is None:
                status, failed = "present_unversioned", []
            else:
                ok, failed = satisfies(version, e["spec"])
                status = "ok" if ok else "wrong_version"
            used_by = sorted(d.name for d in ALL_SERVICES if any(norm_name(pk.split("[")[0]) == e["name"] or IMPORT_NAMES.get(e["name"]) == pk for pk in d.optional_packages))
            key = (e["group"], e["name"])
            if key in seen:
                continue
            seen.add(key)
            out.append({"package": e["name"], "group": e["group"], "required": e["spec"] or "any", "installed": version, "status": status, "violates": failed, "pinned": e["pinned"], "bounded": e["bounded"], "used_by": used_by, "note": e["note"]})
        counts = Counter(p["status"] for p in out)
        core_bad = [p["package"] for p in out if p["group"] == "core" and p["status"] in ("missing", "wrong_version")]
        return {"packages": out, "counts": dict(counts), "core_ok": not core_bad, "core_problems": core_bad, "missing_manifests": man["missing_manifests"],
                "unbounded": sorted(p["package"] for p in out if not p.get("bounded") and p["status"] != "unreadable")[:40]}

    # ------------------------------------------------------------------ effect of what is missing
    def degradations(self) -> dict:
        features_by_service = {d.name: d.features for d in ALL_SERVICES}
        out = []
        for d in ALL_SERVICES:
            missing = [pk for pk in d.optional_packages if not self._importable(norm_name(pk.split("[")[0]))]
            if missing:
                out.append({"service": d.name, "missing": missing, "present": [pk for pk in d.optional_packages if pk not in missing], "capabilities_at_risk": list(d.capabilities)[:8],
                            "feature_codes": features_by_service[d.name][:3] + (["..."] if len(features_by_service[d.name]) > 3 else []), "fallback": self._fallback(d.name, missing)})
        return {"services": out, "affected": len(out), "healthy": len(out) == 0}

    @staticmethod
    def _fallback(service: str, missing: list[str]) -> str:
        hints = {"torch": "local Hugging Face models cannot run; hosted or Ollama providers still work", "transformers": "local Hugging Face models cannot run; hosted or Ollama providers still work",
                 "sentence_transformers": "embeddings fall back to a configured embedding provider", "fitz": "PDF extraction falls back to the built-in text-layer reader", "pypdf": "PDF extraction falls back to the built-in text-layer reader",
                 "pytesseract": "scanned documents cannot be read (no OCR)", "docx": "Word export uses the built-in minimal writer", "reportlab": "PDF export uses the built-in minimal writer", "openpyxl": "spreadsheet files cannot be read or written",
                 "pptx": "PowerPoint files cannot be read or written", "pgvector": "vector search runs in-process instead of in PostgreSQL", "chronos": "forecasting falls back to statistical methods"}
        for pk in missing:
            if pk in hints:
                return hints[pk]
        return "features that need the missing package report a clear error instead of failing silently"

    # ------------------------------------------------------------------ external systems
    def external(self, tenant: str) -> dict:
        t0 = time.perf_counter()
        db_ok = self.db.scalar("SELECT 1") == 1
        systems = [{"name": "database", "kind": self.db.dialect, "ok": db_ok, "detail": f"{len(self.db.tables())} tables, answered in {round((time.perf_counter() - t0) * 1000, 1)} ms"}]
        redis_url = self.app.settings.redis_url
        if redis_url:
            ok, detail = self._redis(redis_url)
            systems.append({"name": "queue (redis)", "kind": "redis", "ok": ok, "detail": detail})
        else:
            systems.append({"name": "queue (redis)", "kind": "redis", "ok": True, "detail": "not configured; the database job queue is used"})
        for prov in self.app.model_registry.list_providers(tenant):
            local = prov["kind"] in ("ollama", "huggingface_local", "local")
            has_key = bool(self.app.model_keys.get_secret(tenant, prov["id"])) or local
            systems.append({"name": f"model provider: {prov['name']}", "kind": prov["kind"], "ok": bool(prov["enabled"]) and has_key, "detail": ("enabled" if prov["enabled"] else "disabled") + ("" if has_key else ", no API key"),
                            "data_policy": prov["data_policy"]})
        if "intg_connectors" in self.db.tables():
            for c in self.db.query("SELECT name, kind, enabled, status, last_ok_at, last_error FROM intg_connectors WHERE tenant_id=?", [tenant]):
                stale = c["last_ok_at"] is None or now() - c["last_ok_at"] > 3600 * 6
                systems.append({"name": f"connector: {c['name']}", "kind": c["kind"], "ok": bool(c["enabled"]) and c["status"] == "up" and not stale,
                                "detail": c["last_error"] or ("never reached" if c["last_ok_at"] is None else "last reached " + str(round((now() - c["last_ok_at"]) / 60)) + " minutes ago")})
        tools = [{"name": "tesseract (OCR)", "path": shutil.which("tesseract")}, {"name": "libreoffice (conversion)", "path": shutil.which("soffice") or shutil.which("libreoffice")}, {"name": "pg_dump (PostgreSQL backups)", "path": shutil.which("pg_dump")},
                 {"name": "git", "path": shutil.which("git")}]
        hf = Path(self.app.settings.hf_home) if self.app.settings.hf_home else None
        storage = {"documents": self._dir(self.app.settings.document_dir), "backups": self._dir(self.app.settings.backup_dir), "huggingface_cache": self._dir(str(hf)) if hf else None}
        return {"systems": systems, "unhealthy": [s["name"] for s in systems if not s["ok"]], "tools": [{**t, "installed": t["path"] is not None} for t in tools], "storage": storage}

    @staticmethod
    def _dir(path: str) -> dict:
        p = Path(path)
        if not p.exists():
            return {"path": str(p), "exists": False}
        try:
            u = shutil.disk_usage(p)
            return {"path": str(p), "exists": True, "free_gb": round(u.free / 1e9, 2), "writable": os.access(p, os.W_OK)}
        except OSError:
            return {"path": str(p), "exists": True, "writable": os.access(p, os.W_OK)}

    @staticmethod
    def _redis(url: str) -> tuple[bool, str]:
        if importlib.util.find_spec("redis") is None:
            return False, "the redis package is not installed"
        try:
            import redis  # type: ignore
            client = redis.Redis.from_url(url, socket_connect_timeout=1.5, socket_timeout=1.5)
            client.ping()
            return True, "answered a ping"
        except Exception as exc:  # noqa: BLE001 - any failure to reach the server is the answer
            return False, f"cannot reach the server: {type(exc).__name__}"

    # ------------------------------------------------------------------ BLACK register against this machine
    def black_status(self, tenant: str, register: StatusRegister) -> dict:
        data = register.load(tenant)
        if data is None:
            raise NotFound("the feature register file is not installed on this server")
        known = set(IMPORT_NAMES) | {"torch", "transformers", "redis", "pgvector", "tesseract", "psycopg", "pymupdf", "pytesseract", "accelerate", "bitsandbytes", "numpy"}
        out = []
        for b in data.get("black_register", []):
            text = (b.get("missing") or "").lower()
            wanted = sorted({k for k in known if re.search(r"(?<![a-z])" + re.escape(k) + r"(?![a-z])", text)})
            present = [k for k in wanted if self._importable(k) or shutil.which(k)]
            absent = [k for k in wanted if k not in present]
            out.append({"id": b["id"], "features": b.get("features", []), "needs": wanted, "present": present, "absent": absent, "can_try_now": bool(wanted) and not absent, "missing_text": b.get("missing")})
        return {"items": out, "verifiable_now": [o["id"] for o in out if o["can_try_now"]], "still_blocked": [o["id"] for o in out if not o["can_try_now"]]}

    def offline(self, tenant: str) -> dict:
        hf = self.app.settings.hf_home
        checks = [{"check": "HF_HUB_OFFLINE is set", "ok": os.environ.get("HF_HUB_OFFLINE") == "1", "detail": "models are loaded from disk only" if os.environ.get("HF_HUB_OFFLINE") == "1" else "set HF_HUB_OFFLINE=1 once models are downloaded"},
                  {"check": "model cache exists", "ok": bool(hf) and Path(hf).exists(), "detail": hf or "no cache folder configured"},
                  {"check": "offline bundle script present", "ok": (self.root / "scripts" / "offline_bundle.sh").exists(), "detail": "scripts/offline_bundle.sh"}]
        wanted = [self.app.settings.hf_chat_model, self.app.settings.hf_embedding_model, self.app.settings.hf_reranker_model]
        for repo in [w for w in wanted if w]:
            folder = Path(hf) / "hub" / ("models--" + repo.replace("/", "--")) if hf else None
            checks.append({"check": f"weights present: {repo}", "ok": bool(folder and folder.exists()), "detail": "downloaded" if folder and folder.exists() else "not downloaded (python scripts/download_models.py)"})
        return {"checks": checks, "ready": all(c["ok"] for c in checks), "problems": [c["check"] for c in checks if not c["ok"]]}

    def overview(self, tenant: str, register: StatusRegister | None = None) -> dict:
        pk = self.packages()
        ext = self.external(tenant)
        deg = self.degradations()
        verdict = "blocked" if not pk["core_ok"] or "database" in ext["unhealthy"] else "degraded" if ext["unhealthy"] or deg["affected"] or pk["counts"].get("wrong_version") else "complete"
        return {"verdict": verdict, "packages": pk["counts"], "core_ok": pk["core_ok"], "services_with_missing_packages": [s["service"] for s in deg["services"]], "unhealthy_systems": ext["unhealthy"], "tools_missing": [t["name"] for t in ext["tools"] if not t["installed"]],
                "unbounded_packages": len(pk["unbounded"])}

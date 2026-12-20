"""Operator CLI:  python -m silas.cli <command>   (OPS003 installation / OPS004 dependency detection / OPS006 migrations)."""
from __future__ import annotations
import argparse
import importlib.util
import json
import os
import sys
import time

from .core.config import Settings
from .core.lifecycle import SilasApp
from .core.registry import DependencyManager
from .core.security import SecretBox
from .core.service_descriptor import ALL_SERVICES


def _app(migrate=True) -> SilasApp:
    return SilasApp.create(Settings.from_env(), migrate=migrate)


def cmd_check_deps(a):
    """OPS004 Offline Dependency Detection - reports what is installed and what each BLACK feature still needs."""
    dm = DependencyManager()
    for d in ALL_SERVICES:
        dm.add(d)
    missing = dm.missing_packages()
    groups = {"core (stdlib only)": [], "hugging-face local inference": ["torch", "transformers", "sentence_transformers", "huggingface_hub"], "pdf": ["fitz", "pypdf"],
              "ocr": ["PIL", "pytesseract"], "postgres": ["psycopg"], "pgvector client": ["pgvector"], "redis queue": ["redis"], "crypto": ["cryptography"], "office extras": ["docx", "openpyxl", "pptx"]}
    out = {g: {p: importlib.util.find_spec(p) is not None for p in pk} for g, pk in groups.items() if pk}
    import shutil
    out["system binaries"] = {"tesseract": shutil.which("tesseract") is not None, "pg_dump": shutil.which("pg_dump") is not None}
    print(json.dumps({"python": sys.version.split()[0], "optional_missing_by_service": missing, "installed": out}, indent=2))
    return 0


def cmd_migrate(a):
    from .core.db import Database, MigrationRunner
    from .core.schema import ALL_MIGRATIONS
    runner = MigrationRunner(Database(Settings.from_env().database_url), ALL_MIGRATIONS)      # no app wiring: works on an empty database
    if a.target is not None and a.target < 0:
        print("downgraded:", runner.downgrade(abs(a.target) - 1))
    else:
        print("applied:", runner.upgrade(a.target), "| pending now:", [m.version for m in runner.pending()])
    return 0


def cmd_create_admin(a):
    app = _app()
    app.tenants.ensure(a.tenant, a.tenant_name or a.tenant)
    u = app.users.upsert_external(a.tenant, a.external_id, role="admin", email=a.email, display_name=a.name)
    p = app.users.principal(u["id"])
    print(json.dumps({"user_id": u["id"], "token": app.tokens.issue(p, ttl_s=a.ttl)}, indent=2))
    return 0


def cmd_genkeys(a):
    import secrets
    print(f"SILAS_SECRET_KEY={secrets.token_urlsafe(48)}\nSILAS_FERNET_KEY={SecretBox().key}\nSILAS_PORTAL_SSO_SECRET={secrets.token_urlsafe(32)}")
    return 0


def cmd_hf_pull(a):
    """Download Hugging Face models listed in the manifest (or --repo) and register them. Needs huggingface_hub + internet (BLACK)."""
    app = _app()
    manifest = json.load(open(a.manifest)) if a.manifest and os.path.exists(a.manifest) else {"chat": [], "embedding": [], "rerank": []}
    repos = {"chat": list(manifest.get("chat", [])), "embedding": list(manifest.get("embedding", [])), "rerank": list(manifest.get("rerank", []))}
    for r in a.repo or []:
        repos[a.kind].append(r)
    for kind, lst in repos.items():
        for repo in lst:
            if app.hf_hub.is_cached(repo):
                print(f"[cached ] {repo}")
                continue
            print(f"[download] {repo} ...", flush=True)
            path = app.hf_hub.download(repo)
            print(f"[done    ] {repo} -> {path}")
    from .models.install import bootstrap_huggingface
    res = bootstrap_huggingface(app, app.settings.default_tenant, chat_models=repos["chat"], embedding_models=repos["embedding"], reranker_models=repos["rerank"])
    print(json.dumps(res, indent=2))
    return 0


def cmd_diagnose(a):
    app = _app()
    app.start()
    try:
        print(json.dumps(app.diagnostics.run(), indent=2, default=str))
    finally:
        app.stop()
    return 0


def cmd_verify_audit(a):
    r = _app().audit.verify_chain()
    print(json.dumps(r))
    return 0 if r["ok"] else 1


def cmd_backup_db(a):
    app = _app()
    os.makedirs(app.settings.backup_dir, exist_ok=True)
    path = os.path.join(app.settings.backup_dir, f"silas_{time.strftime('%Y%m%dT%H%M%SZ', time.gmtime())}.db")
    print("wrote", path, app.db.backup_to(path), "bytes")
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(prog="silas")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check-deps").set_defaults(fn=cmd_check_deps)
    m = sub.add_parser("migrate"); m.add_argument("--target", type=int, default=None, help="version to migrate to; negative N rolls back to below N"); m.set_defaults(fn=cmd_migrate)
    c = sub.add_parser("create-admin"); c.add_argument("--tenant", default="mau-business-college"); c.add_argument("--tenant-name", default="MAU BUSINESS COLLEGE")
    c.add_argument("--external-id", default="admin"); c.add_argument("--email", default=""); c.add_argument("--name", default="Administrator"); c.add_argument("--ttl", type=int, default=86400); c.set_defaults(fn=cmd_create_admin)
    sub.add_parser("genkeys").set_defaults(fn=cmd_genkeys)
    h = sub.add_parser("hf-pull"); h.add_argument("--manifest", default="models.manifest.json"); h.add_argument("--repo", action="append"); h.add_argument("--kind", default="chat", choices=["chat", "embedding", "rerank"]); h.set_defaults(fn=cmd_hf_pull)
    sub.add_parser("diagnose").set_defaults(fn=cmd_diagnose)
    sub.add_parser("verify-audit").set_defaults(fn=cmd_verify_audit)
    sub.add_parser("backup-db").set_defaults(fn=cmd_backup_db)
    a = ap.parse_args(argv)
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())

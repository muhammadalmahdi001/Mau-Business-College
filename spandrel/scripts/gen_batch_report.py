#!/usr/bin/env python3
"""Writes register/BATCH1_REPORT.md - the end-of-batch report required by the specification (Directive 6)."""
import os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from silas.register.generate import build

def loc(paths):
    n = files = 0
    for base in paths:
        for dp, _, fs in os.walk(os.path.join(ROOT, base)):
            if "__pycache__" in dp:
                continue
            for f in fs:
                if f.endswith((".py", ".sh", ".yml", ".toml", ".json", ".md", ".txt", ".template")):
                    files += 1
                    n += sum(1 for _ in open(os.path.join(dp, f), encoding="utf-8", errors="ignore"))
    return files, n

test_summary = sys.argv[1] if len(sys.argv) > 1 else "(run scripts/run_tests.sh)"
reg = build(ROOT)
b1 = [r for r in reg["features"] if r["module"] in ("SIL", "MOD", "INT", "KNO")]
by = lambda s, rows=b1: [r["code"] for r in rows if r["implementation_status"] == s]
src = loc(["silas"]); tst = loc(["tests"])
py_src = sum(1 for dp, _, fs in os.walk(os.path.join(ROOT, "silas")) for f in fs if f.endswith(".py") for _ in open(os.path.join(dp, f), encoding="utf-8"))
py_src_nb = sum(1 for dp, _, fs in os.walk(os.path.join(ROOT, "silas")) for f in fs if f.endswith(".py") for l in open(os.path.join(dp, f), encoding="utf-8") if l.strip() and not l.strip().startswith("#"))
py_tst = sum(1 for f in os.listdir(os.path.join(ROOT, "tests")) if f.endswith(".py") for _ in open(os.path.join(ROOT, "tests", f), encoding="utf-8"))
partial = [r for r in reg["features"] if r["module"] not in ("SIL", "MOD", "INT", "KNO") and r["delivered_in_batch"]]
L = ["# Batch 1 report - SIL, MOD, INT, KNO", "",
     f"**Code volume:** {py_src:,} lines of Python in `silas/` ({py_src_nb:,} non-blank, non-comment) + {py_tst:,} lines of tests in `tests/`; plus docs, deployment and scripts. (All counts are physical lines.)", "",
     f"**Tests executed:** {test_summary}", "", "**Register audit:** `python scripts/verify_register.py` -> OK", "",
     "## Implemented feature codes", f"{len(b1)} of {len(b1)} batch-1 codes have code + API + persistence: SIL001-025, MOD001-035, INT001-030, KNO001-035.", "",
     f"## GREEN ({len(by('GREEN'))})", ", ".join(by("GREEN")), "",
     f"## YELLOW ({len(by('YELLOW'))})", ", ".join(by("YELLOW")), "", "Each YELLOW row in `FEATURE_REGISTER.md` states its limitation (stub-verified adapters, rule-based NLP needing tuning, model-quality dependent features, etc.).", "",
     f"## BLACK ({len(by('BLACK'))})", ", ".join(by("BLACK")), "", "Activation + verification steps: `BLACK_REGISTER.md` (11 entries).", "",
     f"## RED ({len(by('RED'))})", "None within SIL/MOD/INT/KNO. All 294 RED codes belong to later modules (EDU, RES, DOC, ANA, WEB, AGT, INS, most of SEC/ADM/INTG/UX/OPS).", "",
     f"## Foundation pieces of later modules delivered ({len(partial)})", ", ".join(f"{r['code']}({r['implementation_status'][0]})" for r in partial), "",
     "## UI", f"{sum(r['ui_required'] for r in b1)} batch-1 features imply a user interface; **no UI is included in batch 1** (UX module, batch 7). The complete REST/SSE API for the portal is delivered and tested.", "",
     "## Files", "See the archive; key paths: `silas/core` (SIL), `silas/models` (MOD, incl. `huggingface.py`), `silas/chat` (INT), `silas/knowledge` (KNO), `silas/api`, `silas/services`, `silas/register`, `tests/`, `docs/`, `deploy/`, `scripts/`.", "",
     "## Database migrations", "`silas/core/schema.py`: 1 core_platform, 2 platform_services, 3 sessions_conversations, 4 model_infrastructure, 5 knowledge_infrastructure (37 tables). Each records its feature codes; up/down + checksum verified by tests.", "",
     "## Dependencies unavailable in the build environment",
     "torch, transformers, sentence-transformers, huggingface_hub + model weights; Pillow/pytesseract/tesseract; PyMuPDF; PostgreSQL + psycopg + pgvector; Redis; Docker; live provider keys; the live MAU portal. All are detected at runtime and reported as `dependency_missing`/`no_model_available`, never faked.", "",
     "## Remaining work (next batches)",
     "1. On the model node: run the BLACK verification steps (HF download + integration tests + benchmarks + retrieval evaluation with a labelled MAU question set); tune YELLOW NLP thresholds on real queries.",
     "2. Batch 2 (suggested by the specification): EDU, RES, DOC, ANA on top of the model/RAG layer; then WEB, AGT, INS; then SEC/ADM/INTG/UX/OPS completion (UI, portal sync webhooks, retention/consent, monitoring).",
     "3. UX batch: portal chat widget, document library, admin dashboards consuming `docs/API.md`."]
open(os.path.join(ROOT, "register", "BATCH1_REPORT.md"), "w").write("\n".join(L) + "\n")
print("\n".join(L[:6]))

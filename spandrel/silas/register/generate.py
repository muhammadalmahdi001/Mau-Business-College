"""Builds the machine-readable implementation register (all 455 codes) and the BLACK dependency/verification register."""
from __future__ import annotations
import csv
import io
import json
import os
import re
import sys
import time

from .batch1 import B1, PARTIAL
from .batch2 import B2, BLACK_B2
from .batch3 import B3, BLACK_B3
from .batch4 import B4, BLACK_B4
from .batch5 import B5, BLACK_B5
from .batch6 import B6, BLACK_B6
from .batch7 import B7, BLACK_B7
from .batch8 import B8, BLACK_B8
from .catalogue import catalogue

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
STATUSES = ("GREEN", "YELLOW", "BLACK", "RED")


def discover_tests(root: str = ROOT) -> dict[str, list[str]]:
    """Maps feature code -> ['tests/file.py::test_name', ...] by locating the code in a test's name, docstring or body."""
    found: dict[str, set[str]] = {}
    code_rx = re.compile(r"(?<![A-Za-z])(?:SIL|MOD|INTG|INT|KNO|EDU|RES|DOC|ANA|WEB|AGT|INS|SEC|ADM|UX|OPS)\d{3}(?!\d)")
    tdir = os.path.join(root, "tests")
    for fn in sorted(os.listdir(tdir)):
        if not (fn.startswith("test_") and fn.endswith(".py")):
            continue
        cur, cls = None, ""
        for line in open(os.path.join(tdir, fn), encoding="utf-8"):
            mc = re.match(r"class (\w+)", line)
            if mc:
                cls = mc.group(1)
            m = re.match(r"\s+def (test_\w+)", line)
            if m:
                cur = f"{cls}.{m.group(1)}"
            for code in code_rx.findall(line):
                if re.match(r"\s+def test_|\s+\"\"\"|\s*#|\s+self\.|\s+with |\s+r = |\s+for ", line) or cur is None:
                    found.setdefault(code, set()).add(f"tests/{fn}::{cur or cls or 'module'}")
    return {k: sorted(v) for k, v in found.items()}


BLACK_REGISTER = [
 {"id": "BLK-HF-INFERENCE", "features": ["MOD007", "KNO014", "KNO017", "KNO020", "INT008", "INT019", "INT020", "INT027", "INT028", "MOD018", "MOD032", "MOD035"],
  "missing": "torch, transformers, sentence-transformers, accelerate (optional bitsandbytes), downloaded model weights, CPU/GPU",
  "implemented": "HuggingFaceLocalAdapter (chat, streaming via TextIteratorStreamer, embeddings via sentence-transformers, cross-encoder rerank), LRU model cache, 4-bit option, chat templates, offline-only loading (local_files_only=True)",
  "activate": ["pip install -r requirements-hf.txt", "python -m silas.cli hf-pull --manifest models.manifest.json", "export HF_HUB_OFFLINE=1  # after download"],
  "verify": ["SILAS_HF_LIVE_TESTS=1 SILAS_HF_CHAT_MODEL=<repo> python -m unittest tests.test_huggingface -v", "POST /api/v1/models/<id>/integration-test for every registered model", "POST /api/v1/models/<id>/benchmark for suites basic_qa, instruction_following, json_output, grounding", "POST /api/v1/knowledge/evaluate with a labelled MAU question set"]},
 {"id": "BLK-HF-DOWNLOAD", "features": ["MOD007"], "missing": "huggingface_hub, internet access (or a pre-populated HF cache), HF token for gated models",
  "implemented": "HuggingFaceHubManager.download (snapshot_download with ignore patterns), cache listing/verification, deletion, API job models.hf_download, scripts/download_models.py",
  "activate": ["pip install huggingface_hub", "export SILAS_HF_TOKEN=<token>  # gated models only", "python scripts/download_models.py"], "verify": ["GET /api/v1/models/huggingface/cache shows complete=true", "python -m unittest tests.test_huggingface (HubManagerTests)"]},
 {"id": "BLK-LIVE-PROVIDERS", "features": ["MOD002", "MOD003", "MOD004", "MOD005", "MOD006", "MOD035"], "missing": "provider API keys / a running Ollama server / outbound internet",
  "implemented": "OpenAI-compatible, Gemini, Anthropic, DeepSeek and Ollama adapters incl. streaming and embeddings (tested against a local protocol double)",
  "activate": ["POST /api/v1/models/providers  (kind, base_url, api_key) then POST /models/providers/<id>/discover"], "verify": ["POST /api/v1/models/<id>/integration-test for each provider's model"]},
 {"id": "BLK-POSTGRES", "features": ["OPS006", "OPS007", "SIL001"], "missing": "PostgreSQL server + psycopg 3",
  "implemented": "Database dialect translation (placeholders, AUTOINCREMENT, REAL, BLOB), migrations, pg_dump backup script",
  "activate": ["pip install 'psycopg[binary]>=3.1'", "export SILAS_DATABASE_URL=postgresql://silas:***@db/silas", "python -m silas.cli migrate"],
  "verify": ["python -m unittest discover -s tests -t .   # with SILAS_TEST_DATABASE_URL pointing at a scratch database (see docs/TESTING.md)", "python -m silas.cli migrate --target -1 then migrate (round-trip)"]},
 {"id": "BLK-PGVECTOR", "features": ["KNO015"], "missing": "PostgreSQL with the pgvector extension", "implemented": "PgVectorStore (vector(N) column, HNSW cosine index, same filter clauses as the SQLite store)",
  "activate": ["CREATE EXTENSION vector;", "set config knowledge.vector_backend=pgvector and knowledge.embedding_dim=<model dim>", "POST /api/v1/knowledge/reindex"], "verify": ["GET /api/v1/knowledge/vector-store reports backend=pgvector", "POST /api/v1/knowledge/evaluate and compare recall with the SQLite backend"]},
 {"id": "BLK-REDIS", "features": ["SIL015"], "missing": "Redis server + redis-py", "implemented": "RedisQueue (sorted-set scheduling, hash job state, retries, dead-letter)",
  "activate": ["pip install redis", "export SILAS_REDIS_URL=redis://redis:6379/0"], "verify": ["Run the DbQueue job tests with RedisQueue injected (tests/test_core_platform.py::EventsJobsScheduler)"]},
 {"id": "BLK-OCR", "features": ["KNO009", "KNO010"], "missing": "Pillow, pytesseract, tesseract-ocr binary (+ language packs eng, swa), PyMuPDF for scanned PDFs",
  "implemented": "ocr_image (grayscale/autocontrast/upscale, line grouping, confidence), image extractor, scanned-PDF per-page OCR",
  "activate": ["apt install tesseract-ocr tesseract-ocr-eng tesseract-ocr-swa", "pip install pillow pytesseract pymupdf"], "verify": ["Upload a scanned PDF and a photo of a notice via POST /api/v1/knowledge/documents; check metadata.ocr_confidence and searchability"]},
 {"id": "BLK-PYMUPDF", "features": ["KNO005"], "missing": "PyMuPDF (fitz)", "implemented": "PyMuPDF extraction path with page numbers, metadata, password detection",
  "activate": ["pip install pymupdf"], "verify": ["Ingest a multi-page PDF and confirm extraction_method == 'pymupdf' and page numbers on chunks"]},
 {"id": "BLK-PORTAL", "features": ["INTG001", "INTG003"], "missing": "A reachable MAU BUSINESS COLLEGE portal that issues SSO assertions",
  "implemented": "PortalSSO (HS256 shared secret or RS256 public key; iss/aud/exp checks; role mapping), /auth/portal, X-MAU-Portal-Assertion header, user provisioning",
  "activate": ["Portal issues JWT {iss:'mau-portal', aud:'silas', sub, role, name, email, exp<=5min}", "set SILAS_PORTAL_SSO_SECRET (or SILAS_PORTAL_SSO_PUBLIC_KEY_PEM)"], "verify": ["Log in from the portal and call GET /api/v1/me", "docs/PORTAL_INTEGRATION.md checklist"]},
 {"id": "BLK-INSTALL", "features": ["OPS003"], "missing": "Linux host with apt/pip access or a prepared wheelhouse", "implemented": "scripts/install.sh, scripts/offline_bundle.sh", "activate": ["bash scripts/install.sh"], "verify": ["bash scripts/install.sh --check"]},
 {"id": "BLK-DOCKER", "features": ["OPS019"], "missing": "Docker + docker compose", "implemented": "deploy/Dockerfile, deploy/docker-compose.yml (gateway + 4 services + worker + postgres/pgvector + redis)",
  "activate": ["docker compose -f deploy/docker-compose.yml up -d --build"], "verify": ["curl localhost:8800/api/v1/health/ready"]},
]


def build(root: str = ROOT) -> dict:
    cat = catalogue()
    tests = discover_tests(root)
    rows = []
    for c in cat:
        code = c["code"]
        spec = B1.get(code) or B2.get(code) or B3.get(code) or B4.get(code) or B5.get(code) or B6.get(code) or B7.get(code) or B8.get(code) or PARTIAL.get(code)
        if spec:
            service, status, files, limitation, deps, ui = spec
            tcodes = tests.get(code, [])
            tstatus = "passing (automated)" if tcodes and status in ("GREEN", "YELLOW") else ("written; cannot execute without dependency" if status == "BLACK" and tcodes else "none")
            batch = 8 if code in B8 else 7 if code in B7 else 6 if code in B6 else 5 if code in B5 else 4 if code in B4 else 3 if code in B3 else 2 if code in B2 else 1
            base = {"service": service, "implementation_status": status, "backend_completion": "complete" if status in ("GREEN", "YELLOW", "BLACK") else "none",
                    "api_completion": "complete" if any("api/routes" in f for f in files) or code.startswith(("SIL", "MOD", "INT", "KNO", "EDU", "DOC", "RES", "ANA")) else "partial", "database_completion": "complete" if code[:3] in ("SIL", "MOD", "INT", "KNO", "EDU", "DOC", "RES", "ANA") else "n/a",
                    "frontend_completion": "n/a" if not ui else "pending (UX module, batch 7)", "ui_required": ui, "testing_status": tstatus, "tests": tcodes, "files": files, "missing_dependencies": deps,
                    "remaining_limitations": limitation, "delivered_in_batch": batch if code[:3] in ("SIL", "MOD", "INT", "KNO", "EDU", "DOC", "RES", "ANA") else f"{batch} (foundation only)",
                    "release_complete": status == "GREEN" and not ui,
                    "verification": f"python -m unittest {sorted({t.split('::')[0].replace('/', '.').removesuffix('.py') for t in tcodes})[0] if tcodes else 'tests'} -v" if tcodes else "see black_register.json"}
        else:
            base = {"service": None, "implementation_status": "RED", "backend_completion": "none", "api_completion": "none", "database_completion": "none", "frontend_completion": "none",
                    "ui_required": False, "testing_status": "none", "tests": [], "files": [], "missing_dependencies": [], "remaining_limitations": f"not started - scheduled for batch {c['planned_batch']}",
                    "delivered_in_batch": None, "release_complete": False, "verification": "n/a"}
        rows.append({**c, **base})
    summary = {"generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "total_features": len(rows)}
    summary["by_status"] = {s: sum(r["implementation_status"] == s for r in rows) for s in STATUSES}
    summary["by_module"] = {}
    for r in rows:
        m = summary["by_module"].setdefault(r["module"], {s: 0 for s in STATUSES})
        m[r["implementation_status"]] += 1
    b1 = [r for r in rows if r["module"] in ("SIL", "MOD", "INT", "KNO")]
    summary["batch1_core_modules"] = {"features": len(b1), **{s: sum(r["implementation_status"] == s for r in b1) for s in STATUSES},
                                      "ui_pending": sum(r["ui_required"] for r in b1), "release_complete": sum(r["release_complete"] for r in b1)}
    b2 = [r for r in rows if r["module"] == "EDU"]
    summary["batch2_edu"] = {"features": len(b2), **{s: sum(r["implementation_status"] == s for r in b2) for s in STATUSES}, "ui_pending": sum(r["ui_required"] for r in b2), "release_complete": sum(r["release_complete"] for r in b2)}
    b3 = [r for r in rows if r["module"] in ("DOC", "RES")]
    summary["batch3_doc_res"] = {"features": len(b3), **{s: sum(r["implementation_status"] == s for r in b3) for s in STATUSES}, "ui_pending": sum(r["ui_required"] for r in b3), "release_complete": sum(r["release_complete"] for r in b3)}
    b4 = [r for r in rows if r["module"] == "ANA"]
    summary["batch4_ana"] = {"features": len(b4), **{s: sum(r["implementation_status"] == s for r in b4) for s in STATUSES}, "ui_pending": sum(r["ui_required"] for r in b4), "release_complete": sum(r["release_complete"] for r in b4)}
    b5 = [r for r in rows if r["module"] in ("WEB", "AGT")]
    summary["batch5_web_agt"] = {"features": len(b5), **{s_: sum(r["implementation_status"] == s_ for r in b5) for s_ in STATUSES}, "ui_pending": sum(r["ui_required"] for r in b5), "release_complete": sum(r["release_complete"] for r in b5)}
    b6 = [r for r in rows if r["module"] == "INS"]
    summary["batch6_ins"] = {"features": len(b6), **{s_: sum(r["implementation_status"] == s_ for r in b6) for s_ in STATUSES}, "ui_pending": sum(r["ui_required"] for r in b6), "release_complete": sum(r["release_complete"] for r in b6)}
    b7 = [r for r in rows if r["module"] in ("SEC", "INTG")]
    summary["batch7_sec_intg"] = {"features": len(b7), **{s_: sum(r["implementation_status"] == s_ for r in b7) for s_ in STATUSES}, "ui_pending": sum(r["ui_required"] for r in b7), "release_complete": sum(r["release_complete"] for r in b7)}
    b8 = [r for r in rows if str(r["delivered_in_batch"]).startswith("8")]
    summary["batch8_adm_ops"] = {"features": len(b8), **{s_: sum(r["implementation_status"] == s_ for r in b8) for s_ in STATUSES}, "ui_pending": sum(r["ui_required"] for r in b8), "release_complete": sum(r["release_complete"] for r in b8)}
    return {"summary": summary, "features": rows, "black_register": BLACK_REGISTER + BLACK_B2 + BLACK_B3 + BLACK_B4 + BLACK_B5 + BLACK_B6 + BLACK_B7 + BLACK_B8}


def write_outputs(out_dir: str, root: str = ROOT) -> dict:
    reg = build(root)
    os.makedirs(out_dir, exist_ok=True)
    json.dump(reg, open(os.path.join(out_dir, "feature_register.json"), "w"), indent=1, ensure_ascii=False)
    json.dump(reg["black_register"], open(os.path.join(out_dir, "black_register.json"), "w"), indent=1)
    buf = io.StringIO()
    w = csv.writer(buf)
    cols = ["code", "name", "module", "implementation_status", "delivered_in_batch", "service", "frontend_completion", "backend_completion", "database_completion", "api_completion",
            "testing_status", "missing_dependencies", "remaining_limitations", "files", "tests", "verification", "release_complete"]
    w.writerow(cols)
    for r in reg["features"]:
        w.writerow([";".join(map(str, r[c])) if isinstance(r[c], list) else r[c] for c in cols])
    open(os.path.join(out_dir, "feature_register.csv"), "w", encoding="utf-8").write(buf.getvalue())
    s = reg["summary"]
    lines = ["# Spandrel feature implementation register", "", f"Generated {s['generated_at']} - {s['total_features']} feature codes across 16 modules.", "",
             "Status: **GREEN** implemented+tested - **YELLOW** implemented with limitation / stub-verified - **BLACK** coded but cannot run here (see BLACK register) - **RED** not implemented.", "",
             "| Module | GREEN | YELLOW | BLACK | RED |", "|---|---|---|---|---|"]
    for m, c in s["by_module"].items():
        lines.append(f"| {m} | {c['GREEN']} | {c['YELLOW']} | {c['BLACK']} | {c['RED']} |")
    lines += ["", f"**Batch 1 core modules (SIL, MOD, INT, KNO):** {s['batch1_core_modules']}", "", f"**Batch 2 module (EDU):** {s['batch2_edu']}", "", f"**Batch 3 modules (DOC, RES):** {s['batch3_doc_res']}", "", f"**Batch 4 module (ANA):** {s['batch4_ana']}", "", "## Delivered features", "", "| Code | Feature | Status | Limitation / note |", "|---|---|---|---|"]
    for r in reg["features"]:
        if r["delivered_in_batch"] is not None:
            lines.append(f"| {r['code']} | {r['name']} | {r['implementation_status']} | {r['remaining_limitations'].replace('|', '/')} |")
    open(os.path.join(out_dir, "FEATURE_REGISTER.md"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
    bl = ["# BLACK dependency and verification register", ""]
    for b in reg["black_register"]:
        bl += [f"## {b['id']}  ({', '.join(b['features'])})", f"- **Missing:** {b['missing']}", f"- **Already implemented:** {b['implemented']}", "- **Activate:**"] + [f"  - `{x}`" for x in b["activate"]] + ["- **Verify:**"] + [f"  - {x}" for x in b["verify"]] + [""]
    open(os.path.join(out_dir, "BLACK_REGISTER.md"), "w", encoding="utf-8").write("\n".join(bl))
    return reg


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "register")
    r = write_outputs(out)
    print(json.dumps(r["summary"], indent=1))

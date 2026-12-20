"""ANA030 Analysis Reproducibility.

* ``canonical`` / ``result_hash`` - a stable SHA-256 of a result: keys sorted, floats rounded to 9 significant digits, volatile keys (timings, timestamps) dropped.  Two runs that agree on the hash agree on every figure.
* ``diff_results``  - a path-by-path comparison with numeric tolerance, used when a replay does *not* match so the reviewer sees exactly what moved.
* ``environment``   - interpreter, platform and engine version captured with every run.
* ``build_bundle``  - a self-contained ZIP: the exact data (CSV), the run parameters, the expected results and hashes, a ``reproduce.py`` script that re-executes the runs with the SILAS analysis package and
  reports MATCH / DIFFERENT for each, a MANIFEST with SHA-256 of every file, and a README.  Anyone with the package can verify a figure in a report without access to the portal.
Model-assisted runs are flagged non-deterministic and are excluded from hash verification (their numeric results are still checked against the data by their own verification steps).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import io
import json
import math
import platform
import sys
import zipfile

from ..errors import ValidationError

VOLATILE = {"elapsed_ms", "generated_at", "created_at", "updated_at", "duration_ms", "ms", "timestamp", "_created_at", "run_id", "_id"}
SIG = 9


def _round(v):
    if isinstance(v, bool) or v is None or isinstance(v, (int, str)):
        return v
    if isinstance(v, float):
        if math.isnan(v) or math.isinf(v):
            return None
        return float(f"{v:.{SIG}g}")
    return v


def normalise(o, drop_volatile: bool = True):
    if isinstance(o, dict):
        return {str(k): normalise(v, drop_volatile) for k, v in sorted(o.items(), key=lambda kv: str(kv[0])) if not (drop_volatile and k in VOLATILE)}
    if isinstance(o, (list, tuple)):
        return [normalise(v, drop_volatile) for v in o]
    if isinstance(o, (dt.date, dt.datetime)):
        return o.isoformat()
    if isinstance(o, set):
        return sorted(normalise(v, drop_volatile) for v in o)
    return _round(o)


def canonical(o) -> str:
    return json.dumps(normalise(o), sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def result_hash(o) -> str:
    return hashlib.sha256(canonical(o).encode("utf-8")).hexdigest()


def diff_results(a, b, *, rel_tol: float = 1e-9, abs_tol: float = 1e-12, limit: int = 50) -> list[dict]:
    """Differences between two results, numeric values compared with a tolerance.  Each entry: path, expected, got."""
    out: list[dict] = []
    na, nb = normalise(a), normalise(b)

    def walk(x, y, path):
        if len(out) >= limit:
            return
        if isinstance(x, dict) and isinstance(y, dict):
            for k in sorted(set(x) | set(y)):
                if k not in x:
                    out.append({"path": f"{path}.{k}", "expected": None, "got": "present", "note": "extra in replay"})
                elif k not in y:
                    out.append({"path": f"{path}.{k}", "expected": "present", "got": None, "note": "missing in replay"})
                else:
                    walk(x[k], y[k], f"{path}.{k}")
        elif isinstance(x, list) and isinstance(y, list):
            if len(x) != len(y):
                out.append({"path": path, "expected": f"{len(x)} items", "got": f"{len(y)} items"})
            for i, (u, v) in enumerate(zip(x, y)):
                walk(u, v, f"{path}[{i}]")
        elif isinstance(x, (int, float)) and isinstance(y, (int, float)) and not isinstance(x, bool) and not isinstance(y, bool):
            if not math.isclose(float(x), float(y), rel_tol=rel_tol, abs_tol=abs_tol):
                out.append({"path": path, "expected": x, "got": y})
        elif x != y:
            out.append({"path": path, "expected": x, "got": y})
    walk(na, nb, "$")
    return out


def environment() -> dict:
    from .runners import ENGINE_VERSION
    return {"engine": ENGINE_VERSION, "python": sys.version.split()[0], "implementation": platform.python_implementation(), "platform": platform.platform(), "float_digits_compared": SIG,
            "randomness": "none, or seeded (k-means seed 7 with restarts; forecast bootstrap seed 20260101; sampling seed recorded in parameters)"}


REPRODUCE_PY = '''#!/usr/bin/env python3
"""Re-runs every analysis in this bundle on the bundled data and compares the result hashes.

Usage:   python reproduce.py            (needs the SILAS package on PYTHONPATH: pip install -e <silas>  or  PYTHONPATH=<silas-root>)
Exit code 0 when every deterministic run reproduces exactly, 1 otherwise.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
try:
    from silas.ana import ingest, repro, runners
except ImportError:
    sys.exit("the SILAS package is not importable; set PYTHONPATH to the SILAS root (the folder containing 'silas/')")

manifest = json.load(open(os.path.join(HERE, "runs.json"), encoding="utf-8"))
frame, report = ingest.read_csv(open(os.path.join(HERE, "data.csv"), "rb").read(), header=True, dayfirst=False)
if manifest["dataset"]["fingerprint"] != frame.fingerprint():
    print("WARNING: the data re-read from data.csv has fingerprint", frame.fingerprint()[:16], "but the run used", manifest["dataset"]["fingerprint"][:16])
    print("         (CSV re-reading can change column types; compare results below with that in mind)")
bad = 0
for run in manifest["runs"]:
    if not run["deterministic"]:
        print(f"SKIP   {run['kind']:<20} model-assisted run: not hash-verified")
        continue
    fn = runners.REGISTRY[run["kind"]].fn
    params = dict(run["params"])
    fr = runners.sample_frame(frame, params.pop("sample", None)) if run.get("needs_dataset", True) else None
    try:
        result = fn(fr, params, {"dataset_name": manifest["dataset"]["name"]})
    except Exception as exc:
        print(f"ERROR  {run['kind']:<20} {type(exc).__name__}: {exc}")
        bad += 1
        continue
    h = repro.result_hash(result)
    if h == run["result_hash"]:
        print(f"MATCH  {run['kind']:<20} {h[:16]}")
    else:
        bad += 1
        print(f"DIFFER {run['kind']:<20} expected {run['result_hash'][:16]} got {h[:16]}")
        for d in repro.diff_results(run["expected_result"], result)[:8]:
            print("         ", d)
print("reproduced" if not bad else f"{bad} run(s) did not reproduce")
sys.exit(1 if bad else 0)
'''


def build_bundle(dataset: dict, csv_text: str, runs: list[dict], *, title: str = "SILAS analysis bundle", note: str = "") -> bytes:
    """``runs`` items: {kind, params, result, result_hash, deterministic, needs_dataset, run_id, created_at}."""
    if not runs:
        raise ValidationError("select at least one run to export")
    files: dict[str, bytes] = {}
    manifest = {"title": title, "created_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "environment": environment(), "dataset": {k: dataset[k] for k in ("name", "version", "fingerprint", "rows", "columns") if k in dataset},
                "runs": [{"run_id": r.get("run_id"), "kind": r["kind"], "params": r["params"], "deterministic": r["deterministic"], "needs_dataset": r.get("needs_dataset", True), "result_hash": r["result_hash"],
                          "expected_result": normalise(r["result"]) if r["deterministic"] else None, "created_at": r.get("created_at")} for r in runs]}
    files["data.csv"] = csv_text.encode("utf-8")
    files["runs.json"] = json.dumps(manifest, indent=1, ensure_ascii=False, default=str).encode("utf-8")
    files["reproduce.py"] = REPRODUCE_PY.encode("utf-8")
    det = sum(1 for r in runs if r["deterministic"])
    files["README.md"] = (f"# {title}\n\n{note}\n\nDataset **{dataset.get('name')}** version {dataset.get('version')} ({dataset.get('rows')} rows, {dataset.get('columns')} columns).\n"
                          f"Fingerprint: `{dataset.get('fingerprint')}`\n\n## What is in this bundle\n\n- `data.csv` - the exact data the analyses ran on\n- `runs.json` - every analysis: its kind, parameters, expected result and SHA-256 of that result\n"
                          f"- `reproduce.py` - re-executes the analyses with the SILAS analysis package and prints MATCH or DIFFER for each\n- `MANIFEST.json` - SHA-256 of every file here\n\n"
                          f"## How to verify\n\n1. Put the SILAS source on your Python path (`PYTHONPATH=/path/to/silas-root`).\n2. `python reproduce.py`\n\n"
                          f"{det} of {len(runs)} runs are deterministic and are hash-checked; the others used a language model and are listed but not verified.\n\n"
                          f"## Environment when the runs were made\n\n- engine: {environment()['engine']}\n- python: {environment()['python']}\n- numbers compared to {SIG} significant digits\n").encode("utf-8")
    files["MANIFEST.json"] = json.dumps({n: hashlib.sha256(b).hexdigest() for n, b in files.items()}, indent=1).encode()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for n, b in files.items():
            zi = zipfile.ZipInfo(n, date_time=(2026, 1, 1, 0, 0, 0))              # fixed timestamps so identical content gives an identical archive
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, b)
    return buf.getvalue()


def verify_bundle(data: bytes) -> dict:
    """Checks a bundle's internal integrity (MANIFEST hashes) without running anything."""
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ValidationError("not a valid bundle") from exc
    names = set(z.namelist())
    if "MANIFEST.json" not in names:
        raise ValidationError("MANIFEST.json is missing")
    man = json.loads(z.read("MANIFEST.json"))
    problems = []
    for n, h in man.items():
        if n not in names:
            problems.append(f"{n}: missing")
        elif hashlib.sha256(z.read(n)).hexdigest() != h:
            problems.append(f"{n}: contents changed since the bundle was made")
    extra = names - set(man) - {"MANIFEST.json"}
    problems += [f"{n}: not listed in the manifest" for n in sorted(extra)]
    return {"intact": not problems, "problems": problems, "files": sorted(names)}

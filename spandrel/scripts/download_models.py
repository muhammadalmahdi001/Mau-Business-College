#!/usr/bin/env python3
"""Download the Hugging Face models listed in models.manifest.json into SILAS_HF_HOME and register them with SILAS.

    pip install -r requirements-hf.txt
    export SILAS_HF_HOME=./data/hf SILAS_HF_TOKEN=...   # token only for gated repos
    python scripts/download_models.py [--manifest models.manifest.json] [--only chat|embedding|rerank|ana_timeseries] [--dry-run]

After success run with HF_HUB_OFFLINE=1 so nothing is ever fetched at serving time."""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from silas.models.huggingface import HuggingFaceHubManager


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", default="models.manifest.json")
    ap.add_argument("--only", choices=["chat", "embedding", "rerank", "ana_timeseries"], help="ana_timeseries downloads the optional Chronos forecaster used by ANA014 (it is not part of the default set)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--register", action="store_true", help="also register downloaded models with the configured SILAS database")
    a = ap.parse_args()
    manifest = json.load(open(a.manifest))
    hub = HuggingFaceHubManager(os.environ.get("SILAS_HF_HOME"), os.environ.get("SILAS_HF_TOKEN", ""))
    default_groups = ("embedding", "rerank", "chat")
    groups = default_groups if not a.only else (a.only,)                      # optional groups (ana_timeseries) are downloaded only when asked for by name
    todo = [(k, r) for k in groups for r in manifest.get(k, [])]
    print(f"HF home: {hub.home}")
    failed = 0
    for kind, repo in todo:
        if hub.is_cached(repo):
            print(f"  [cached  ] {kind:9s} {repo}")
            continue
        if a.dry_run:
            print(f"  [would dl] {kind:9s} {repo}")
            continue
        try:
            print(f"  [download] {kind:9s} {repo} ...", flush=True)
            hub.download(repo)
            print(f"  [ok      ] {repo}")
        except Exception as exc:
            failed += 1
            print(f"  [FAILED  ] {repo}: {exc}", file=sys.stderr)
    if a.register and not failed and not a.dry_run:
        from silas.cli import main as cli
        cli(["hf-pull", "--manifest", a.manifest])
    print(f"disk usage: {hub.disk_usage_bytes() / 1e9:.2f} GB")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

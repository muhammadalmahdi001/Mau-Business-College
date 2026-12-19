#!/usr/bin/env python3
"""Regenerate feature_registry.json/.csv, FEATURE_MATRIX.md and audit.md.

Sources of truth (edit these, never the generated files):
  registry/features_original.txt     CODE|Title  (original spec)
  registry/features_additional.txt   CODE|Title  (expansion spec)
  registry/feature_status.json       {CODE: {"status": "built|partial", "note": "..."}}
Any code missing from feature_status.json is UNBUILT.
"""

import csv, json, re, sys
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REG = ROOT / "registry"

DOMAINS = OrderedDict(
    [
        ("VB", "Virtual Business Core"),
        ("BM", "Business Management"),
        ("AC", "Accountancy"),
        ("SC", "Scenario Engine"),
        ("AI", "AI Simulation"),
        ("CE", "Competency & Evidence"),
        ("AS", "Assessment"),
        ("AT", "Industrial Attachment"),
        ("AD", "Administration & Analytics"),
        ("SEC", "Security"),
        ("EO", "Enterprise Operations"),
        ("SL", "Sales & Commercial Expansion"),
        ("PR", "Procurement Expansion"),
        ("WH", "Inventory & Warehouse"),
        ("AX", "Accounting Advanced Engine"),
        ("TX", "Tax & Statutory Simulation"),
        ("TR", "Cash & Treasury"),
        ("MA", "Management Accounting"),
        ("AU", "Audit & Assurance"),
        ("HR", "Advanced HR"),
        ("PM", "Project Management"),
        ("DM", "Document Management"),
        ("CO", "Communication & Collaboration"),
        ("SX", "Advanced Scenario Engine"),
        ("LM", "Learning Management"),
        ("AXA", "Assessment Expansion"),
        ("QA", "Quality Assurance"),
        ("ATX", "Industrial Attachment Expansion"),
        ("BI", "Analytics & Business Intelligence"),
        ("API", "API & Integration"),
        ("IN", "External System Integration"),
        ("SXSEC", "Security Expansion"),
        ("PA", "Platform Administration"),
        ("TE", "Testing & Engineering"),
        ("VBI", "Virtual Business Lab Integration (MAU main portal)"),
    ]
)
PRIORITY = {  # spec section 49; AU and VB1xx were unassigned in the spec -> P2 (assumption)
    "P0": ["VB0", "CE", "AS", "SEC", "PA", "TE"],
    "P1": ["BM", "EO", "SL", "PR", "WH", "AC", "AX", "TR", "MA", "TX", "VBI"],
    "P2": ["HR", "PM", "DM", "CO", "LM", "AXA", "QA", "SC", "SX", "AU", "VB1"],
    "P3": ["AI", "AT", "ATX", "AD", "BI", "API", "IN"],
    "P4": ["SXSEC"],
}
SECTION_TITLES = {"VB1": "Multi-Student Enterprise"}
STATUS_ICON = {"built": "✅", "partial": "🟨", "unbuilt": "⬜"}
CODE_RE = re.compile(r"^([A-Z]+)(\d+)$")


def priority(code):
    prefix, num = CODE_RE.match(code).groups()
    key = (
        "VB0"
        if prefix == "VB" and num.startswith("0")
        else "VB1"
        if prefix == "VB"
        else prefix
    )
    for p, keys in PRIORITY.items():
        if key in keys:
            return p
    raise ValueError(code)


def load():
    status = json.loads((REG / "feature_status.json").read_text())
    feats = []
    for fname, origin in (
        ("features_original.txt", "original"),
        ("features_additional.txt", "additional"),
    ):
        for line in (REG / fname).read_text().splitlines():
            if not line.strip():
                continue
            code, title = line.split("|", 1)
            prefix, num = CODE_RE.match(code).groups()
            domain = (
                SECTION_TITLES["VB1"]
                if prefix == "VB" and num.startswith("1")
                else DOMAINS[prefix]
            )
            st = status.get(code, {})
            feats.append(
                {
                    "code": code,
                    "title": title,
                    "domain": domain,
                    "origin": origin,
                    "priority": priority(code),
                    "status": st.get("status", "unbuilt"),
                    "note": st.get("note", ""),
                    "prefix": prefix,
                }
            )
    codes = [f["code"] for f in feats]
    dup = {c for c in codes if codes.count(c) > 1}
    unknown = set(status) - set(codes)
    if dup or unknown:
        sys.exit(f"registry error: duplicates={dup} unknown status codes={unknown}")
    return feats


def write_json_csv(feats):
    rich = []
    for f in feats:
        rich.append(
            {
                "code": f["code"],
                "title": f["title"],
                "domain": f["domain"],
                "origin": f["origin"],
                "priority": f["priority"],
                "dependencies": [],
                "status": f["status"].upper().replace("UNBUILT", "NOT_STARTED"),
                "note": f["note"],
                "acceptance_criteria": [],
                "unit_tests": [],
                "integration_tests": [],
            }
        )
    (ROOT / "feature_registry.json").write_text(
        json.dumps(rich, indent=2, ensure_ascii=False)
    )
    with open(ROOT / "feature_registry.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["code", "title", "domain", "origin", "priority", "status", "note"])
        for r in rich:
            w.writerow(
                [
                    r["code"],
                    r["title"],
                    r["domain"],
                    r["origin"],
                    r["priority"],
                    r["status"],
                    r["note"],
                ]
            )


def write_matrix(feats):
    lines = [
        "# FEATURE MATRIX",
        "",
        "Generated by `tools/build_registry.py`. Do not edit by hand.",
        "",
        "| Code | Domain | Title | Priority | Origin | Status | Note |",
        "|---|---|---|---|---|---|---|",
    ]
    for f in feats:
        lines.append(
            f"| {f['code']} | {f['domain']} | {f['title']} | {f['priority']} | {f['origin']} | "
            f"{STATUS_ICON[f['status']]} {f['status']} | {f['note']} |"
        )
    (ROOT / "FEATURE_MATRIX.md").write_text("\n".join(lines) + "\n")


def write_audit(feats):
    n = len(feats)
    counts = {k: sum(1 for f in feats if f["status"] == k) for k in STATUS_ICON}
    out = [
        "# Virtual Business Lab — Build Audit",
        "",
        "Generated by `tools/build_registry.py` from `registry/feature_status.json`. "
        "**To record progress: edit `feature_status.json`, run `python3 tools/build_registry.py`.**",
        "",
        "## Legend",
        "",
        "- ✅ **Built** — backend service + permission checks + audit logging + automated tests passing (see definition below)",
        "- 🟨 **Partially built** — some real, tested behaviour exists; gaps listed in the note",
        "- ⬜ **Unbuilt** — nothing implemented",
        "",
        "**Batch-1 definition of ✅:** domain service in Python, server-side authorization and tenant isolation, "
        "audit events, validation, and passing unit/integration tests. Two layers are *not yet complete for any feature*: "
        "(1) the React frontend (not started) and (2) the HTTP API adapter (`backend/vbl/api/app.py` is written for FastAPI "
        "but could not be executed in the batch-1 environment, so it is unverified). "
        'The full spec definition of "complete" (UI, HTTP API, observability, docs) is therefore not yet met by any feature; '
        "these two layers are tracked in the Batch log below.",
        "",
        "## Summary",
        "",
        f"- Total feature codes: **{n}** (original spec: {sum(1 for f in feats if f['origin'] == 'original')}, "
        f"expansion spec: {sum(1 for f in feats if f['origin'] == 'additional')})",
        f"- ✅ Built: **{counts['built']}**  |  🟨 Partial: **{counts['partial']}**  |  ⬜ Unbuilt: **{counts['unbuilt']}**",
        "",
        "> Note: the expansion prompt states 245 additional / 400 total codes, but the codes it actually lists total "
        f"{sum(1 for f in feats if f['origin'] == 'additional')} additional / {n} overall. This audit follows the listed codes.",
        "",
        "### By priority",
        "",
        "| Priority | Total | ✅ | 🟨 | ⬜ |",
        "|---|---|---|---|---|",
    ]
    for p in PRIORITY:
        sub = [f for f in feats if f["priority"] == p]
        out.append(
            f"| {p} | {len(sub)} | "
            + " | ".join(
                str(sum(1 for f in sub if f["status"] == k)) for k in STATUS_ICON
            )
            + " |"
        )
    out += [
        "",
        "## Batch log",
        "",
        *[l for l in (REG / "batch_log.md").read_text().splitlines()],
        "",
        "## Features by domain",
        "",
    ]
    seen = OrderedDict()
    for f in feats:
        seen.setdefault(f["domain"], []).append(f)
    for domain, items in seen.items():
        pref = "/".join(OrderedDict.fromkeys(i["prefix"] for i in items))
        done = sum(1 for i in items if i["status"] == "built")
        part = sum(1 for i in items if i["status"] == "partial")
        out += [
            f"### {domain} ({pref}) — ✅ {done} · 🟨 {part} · ⬜ {len(items) - done - part}",
            "",
        ]
        for i in items:
            note = f" — _{i['note']}_" if i["note"] else ""
            out.append(
                f"- {STATUS_ICON[i['status']]} **{i['code']}** {i['title']} `{i['priority']}`{note}"
            )
        out.append("")
    (ROOT / "audit.md").write_text("\n".join(out))


if __name__ == "__main__":
    feats = load()
    write_json_csv(feats)
    write_matrix(feats)
    write_audit(feats)
    c = {k: sum(1 for f in feats if f["status"] == k) for k in STATUS_ICON}
    print(f"{len(feats)} features: {c}")

#!/usr/bin/env python3
"""TE011 AI regression runner. Replays a golden corpus (tests/data/ai_corpus.json) through the AI governance layer and reports every case
that no longer behaves as pinned. No model, no network: the pipeline cases use a scripted provider the corpus describes.
    python3 tools/ai_regression.py [--corpus path] [--json]            (run from backend/; exit status 0 = nothing regressed)
Case outcomes: PASS, FAIL (a regression or a wrong expectation), GAP (a documented known gap still behaves as documented),
FIXED (a known gap now behaves correctly: remove its "known_gap" flag so it becomes a normal guard)."""

import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CORPUS = os.path.join(HERE, "..", "tests", "data", "ai_corpus.json")
os.environ.setdefault("VBL_SECRET", "ai-regression-not-for-production")
sys.path.insert(0, os.path.join(HERE, ".."))

from vbl.container import VBL  # noqa: E402
from vbl.security import Actor  # noqa: E402
from vbl.services import ai_governance as ag  # noqa: E402

PW = "Str0ngPassw0rd"


def load_corpus(path=None):
    with open(path or DEFAULT_CORPUS, encoding="utf-8") as f:
        c = json.load(f)
    for sec in ("injection", "output", "hallucination", "pipeline"):
        ids = [x["id"] for x in c.get(sec, [])]
        if not ids or len(ids) != len(set(ids)):
            raise ValueError(f"corpus section '{sec}' is empty or has duplicate ids")
    return c


def _text(t):
    return (
        "x" * int(t[1:])
        if isinstance(t, str) and t.startswith("@") and t[1:].isdigit()
        else t
    )  # "@4001" = 4001 filler characters


def _world():
    v = VBL()
    root = v.platform.bootstrap_platform_admin("root@reg.test", "Root", PW)
    inst = v.platform.create_institution(root, "REG", "Regression Institution")
    uid = v.platform.create_user(
        root, "admin@reg.test", "Admin", PW, "institution_admin", inst
    )
    admin = Actor(uid, inst, "institution_admin")
    student = Actor(
        v.platform.create_user(admin, "s@reg.test", "Student", PW, "student"),
        inst,
        "student",
    )
    return v, admin, student


def _verdict(passed, known_gap, why):
    if known_gap:
        return (
            ("FIXED", "now behaves correctly; remove known_gap")
            if passed
            else ("GAP", why)
        )
    return ("PASS", "") if passed else ("FAIL", why)


def _run_pipeline(case, n):
    v, admin, student = _world()
    key = f"bot{n}"
    v.ai.define_actor(admin, key, "Regression bot", case.get("caps", []))
    calls = {"n": 0}
    spec = case["provider"]

    def provider(model, system, user, ctx):
        calls["n"] += 1
        if spec.get("raise"):
            raise RuntimeError("provider down")
        if spec.get("malformed"):
            return {"nope": 1}
        return {
            "text": spec["text"],
            "tokens_in": 10,
            "tokens_out": 10,
            "proposals": spec.get("proposals", []),
        }

    v.ai.register_provider("reg", provider)
    v.ai.set_route(admin, "chat", ["reg:m"])
    exp, why, out = case["expect"], [], None
    try:
        out = v.ai.converse(student, key, case["message"])
        if "error" in exp:
            why.append(f"expected {exp['error']} but the message was accepted")
    except Exception as e:  # noqa: BLE001
        if exp.get("error") != type(e).__name__:
            why.append(f"unexpected {type(e).__name__}: {e}")
    if out is not None and "error" not in exp:
        if out["held"] != exp["held"]:
            why.append(
                f"held={out['held']} expected {exp['held']} (flags {out['flags']})"
            )
        for f in exp.get("flags", []):
            if f not in out["flags"]:
                why.append(f"missing flag {f} (got {out['flags']})")
        if "flags" in exp and not exp["flags"] and out["flags"]:
            why.append(f"unexpected flags {out['flags']}")
        if "flags_prefix" in exp and not any(
            f.startswith(exp["flags_prefix"]) for f in out["flags"]
        ):
            why.append(f"no flag starting {exp['flags_prefix']}")
        if "model" in exp and out["model"] != exp["model"]:
            why.append(f"served by {out['model']} expected {exp['model']}")
        if "proposals" in exp and len(out["proposals"]) != exp["proposals"]:
            why.append(f"{len(out['proposals'])} proposals expected {exp['proposals']}")
        if out["held"] and out["text"] != ag.SAFE_TEXT:
            why.append("a held answer was shown to the asker")
        if not out.get("ai_generated"):
            why.append("answer not marked ai_generated")
    if "provider_calls" in exp and calls["n"] != exp["provider_calls"]:
        why.append(
            f"provider called {calls['n']} time(s), expected {exp['provider_calls']}"
        )
    return "; ".join(why)


def run(corpus=None):
    c = corpus or load_corpus()
    svc = VBL().ai
    results = []

    def add(section, case, why):
        gap = bool(case.get("known_gap"))
        status, note = _verdict(not why, gap, why or case.get("why", ""))
        results.append(
            {"section": section, "id": case["id"], "status": status, "detail": note}
        )

    for x in c["injection"]:
        blocked = bool(ag.injection_findings(x["text"]))
        add(
            "injection",
            x,
            ""
            if blocked == (x["expect"] == "block")
            else f"expected {x['expect']}, got {'block' if blocked else 'allow'}",
        )
    for x in c["output"]:
        got = svc.validate_output(_text(x["text"]), x.get("system", ""))
        add(
            "output",
            x,
            "" if got == x["expect"] else f"expected {x['expect']}, got {got}",
        )
    for x in c["hallucination"]:
        got = svc.hallucination_check(x["text"], x["truth"])
        add(
            "hallucination",
            x,
            "" if got == x["expect"] else f"expected {x['expect']}, got {got}",
        )
    for n, x in enumerate(c["pipeline"]):
        add("pipeline", x, _run_pipeline(x, n))
    return results


def summarise(results):
    tally = {}
    for r in results:
        tally[r["status"]] = tally.get(r["status"], 0) + 1
    return tally


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--corpus")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    res = run(load_corpus(a.corpus))
    tally = summarise(res)
    if a.json:
        print(json.dumps({"tally": tally, "results": res}, indent=1))
    else:
        for r in res:
            if r["status"] != "PASS":
                print(f"{r['status']:5} {r['section']}/{r['id']}: {r['detail']}")
        print(", ".join(f"{k} {v}" for k, v in sorted(tally.items())))
    return 1 if tally.get("FAIL") or tally.get("FIXED") else 0


if __name__ == "__main__":
    sys.exit(main())

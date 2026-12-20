"""OPS002 Dependency Manifest Management, OPS004 Offline Dependency Detection, OPS005 Dependency Health Checking.

* manifests   - the three requirements files are read as data: contradictions between them, unbounded constraints, duplicates and constraints the installed package already violates are reported, and
                a *lock* is generated from what is installed (name, version and a fingerprint of the package's own file list and hashes from its RECORD), so a later check can tell an upgrade, a removal
                and a modified package apart.  The lock is JSON plus a pinned requirements text file; neither needs the network.
* offline     - whether this machine can reach the package index and model hub right now (DNS and a short TCP connect, never a download), whether a local wheel directory covers the manifests, and what
                an offline install would still lack.
* health      - every installed distribution that the manifests name, checked: version rule, declared requirements of each package satisfied by what is installed, duplicate installs of one name, packages
                that fail to import, and the licence families present (copyleft licences are listed for a human to read, not judged).
"""
from __future__ import annotations

import hashlib
import importlib
import importlib.metadata as md
import json
import os
import platform
import re
import socket
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

from ..adm.registers import IMPORT_NAMES, PACKAGE_ROOT, DependencyRegister, norm_name, parse_version, satisfies
from ..core.db import now
from ..errors import NotFound, ValidationError

COPYLEFT = re.compile(r"(?i)\b(agpl|gpl|lgpl|mpl|eupl|cddl|epl)\b")
PROBES = (("package index", "pypi.org", 443), ("package files", "files.pythonhosted.org", 443), ("model hub", "huggingface.co", 443))


def record_fingerprint(dist: md.Distribution) -> str | None:
    """Hash of the distribution's RECORD (every file it installed, with the hash recorded at install time); changes if the package is modified, reinstalled differently or partly deleted."""
    try:
        text = dist.read_text("RECORD")
    except Exception:  # noqa: BLE001
        text = None
    if not text:
        return None
    lines = sorted(l.strip() for l in text.splitlines() if l.strip() and not l.split(",")[0].endswith((".pyc", "RECORD", "INSTALLER", "REQUESTED")))
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()[:24]


def licence_of(dist: md.Distribution) -> str:
    meta = dist.metadata
    lic = (meta.get("License-Expression") or meta.get("License") or "").strip()
    if not lic or lic.upper() == "UNKNOWN" or len(lic) > 80:
        cls = [c.split("::")[-1].strip() for c in (meta.get_all("Classifier") or []) if c.startswith("License ::")]
        lic = cls[0] if cls else "unknown"
    return lic[:60]


class Dependencies:
    """OPS002 / OPS004 / OPS005."""

    def __init__(self, app, root: Path | None = None):
        self.app, self.db = app, app.db
        self.root = Path(root) if root else PACKAGE_ROOT
        self.reg = DependencyRegister(app, self.root)

    # ------------------------------------------------------------------ OPS002 manifests
    def analyse_manifests(self) -> dict:
        man = self.reg.manifest()
        by_name: dict[str, list[dict]] = defaultdict(list)
        for e in man["entries"]:
            if e.get("name"):
                by_name[e["name"]].append(e)
        findings: list[dict] = []
        for name, entries in by_name.items():
            groups = [e["group"] for e in entries]
            if len(groups) != len(set(groups)):
                findings.append({"severity": "low", "package": name, "problem": "listed more than once in the same manifest"})
            specs = {e["spec"] for e in entries if e["spec"]}
            if len(specs) > 1:
                findings.append({"severity": "medium", "package": name, "problem": f"different constraints in different manifests: {sorted(specs)}"})
            for e in entries:
                if not e["spec"]:
                    findings.append({"severity": "low", "package": name, "problem": f"no version constraint in {e['file']} (a new major release could break the build)"})
                elif not e["bounded"]:
                    findings.append({"severity": "info", "package": name, "problem": f"{e['file']} sets a lower bound only ({e['spec']})"})
        core = {n for n, es in by_name.items() if any(e["group"] == "core" for e in es)}
        prod = {n for n, es in by_name.items() if any(e["group"] == "production" for e in es)}
        if prod:
            for n in sorted(core - prod):
                findings.append({"severity": "info", "package": n, "problem": "in requirements.txt but not in requirements-prod.txt (fine if prod includes it with -r)"})
        for e in man["entries"]:
            if not e.get("name"):
                findings.append({"severity": "medium", "package": None, "problem": f"{e['file']} line {e['line']} could not be read: {e['raw'][:60]}"})
        for name, entries in by_name.items():
            v = self.reg._installed(name)
            for e in entries:
                if v and e["spec"] and not satisfies(v, e["spec"])[0]:
                    findings.append({"severity": "high", "package": name, "problem": f"installed {v} violates {e['spec']} from {e['file']}"})
        rank = {"high": 0, "medium": 1, "low": 2, "info": 3}
        findings.sort(key=lambda f: (rank[f["severity"]], f["package"] or ""))
        return {"manifests": {g: sum(1 for e in man["entries"] if e["group"] == g) for g in man["groups"]}, "missing_manifest_files": man["missing_manifests"], "packages": len(by_name), "findings": findings,
                "pinned_exactly": sum(1 for es in by_name.values() if any(e["pinned"] for e in es)), "bounded": sum(1 for es in by_name.values() if any(e["bounded"] for e in es))}

    def build_lock(self) -> dict:
        names = {e["name"] for e in self.reg.manifest()["entries"] if e.get("name")}
        wanted, seen, stack = {}, set(), list(names)
        while stack:
            n = stack.pop()
            if n in seen:
                continue
            seen.add(n)
            try:
                dist = md.distribution(n)
            except md.PackageNotFoundError:
                continue
            reqs = [self._req_name(r) for r in (dist.requires or []) if not self._is_extra(r)]
            wanted[norm_name(n)] = {"name": norm_name(n), "version": dist.version, "fingerprint": record_fingerprint(dist), "requires": sorted({r for r in reqs if r}), "direct": n in names}
            stack.extend(r for r in reqs if r)
        packages = sorted(wanted.values(), key=lambda p: p["name"])
        return {"format": "silas-lock/1", "generated_at": now(), "python": platform.python_version(), "platform": platform.platform(), "packages": packages,
                "fingerprint": hashlib.sha256(json.dumps([(p["name"], p["version"], p["fingerprint"]) for p in packages]).encode()).hexdigest()[:24]}

    @staticmethod
    def _is_extra(req: str) -> bool:
        """True for requirements that only apply when an optional extra is installed (``; extra == "x"``)."""
        return ";" in req and re.search(r"extra\s*==", req.split(";", 1)[1]) is not None

    @staticmethod
    def _req_name(req: str) -> str | None:
        m = re.match(r"\s*([A-Za-z0-9][A-Za-z0-9._-]*)", req)
        return norm_name(m.group(1)) if m else None

    def lock_text(self, lock: dict | None = None) -> str:
        lock = lock or self.build_lock()
        head = [f"# SILAS lock - generated {time.strftime('%Y-%m-%d %H:%M:%S', time.gmtime(lock['generated_at']))} UTC", f"# python {lock['python']} on {lock['platform']}", f"# fingerprint {lock['fingerprint']}"]
        return "\n".join(head + [f"{p['name']}=={p['version']}" + ("" if p["direct"] else "  # transitive") for p in lock["packages"]]) + "\n"

    def save_lock(self, path: str | None = None) -> dict:
        lock = self.build_lock()
        target = Path(path) if path else self.root / "requirements.lock.json"
        target.write_text(json.dumps(lock, indent=1), encoding="utf-8")
        target.with_suffix(".txt").write_text(self.lock_text(lock), encoding="utf-8")
        return {"path": str(target), "packages": len(lock["packages"]), "fingerprint": lock["fingerprint"]}

    def verify_lock(self, lock: dict | None = None, path: str | None = None) -> dict:
        if lock is None:
            target = Path(path) if path else self.root / "requirements.lock.json"
            if not target.exists():
                raise NotFound("no lock file; create one with POST /ops/dependencies/lock")
            lock = json.loads(target.read_text(encoding="utf-8"))
        if lock.get("format") != "silas-lock/1":
            raise ValidationError("not a SILAS lock file")
        drift = []
        for p in lock["packages"]:
            try:
                dist = md.distribution(p["name"])
            except md.PackageNotFoundError:
                drift.append({"package": p["name"], "kind": "removed", "locked": p["version"], "installed": None})
                continue
            if dist.version != p["version"]:
                cmp = (parse_version(dist.version) > parse_version(p["version"])) - (parse_version(dist.version) < parse_version(p["version"]))
                drift.append({"package": p["name"], "kind": "upgraded" if cmp > 0 else "downgraded", "locked": p["version"], "installed": dist.version})
            elif p.get("fingerprint") and record_fingerprint(dist) != p["fingerprint"]:
                drift.append({"package": p["name"], "kind": "modified", "locked": p["version"], "installed": dist.version, "note": "same version but different installed files"})
        locked = {p["name"] for p in lock["packages"]}
        direct_now = {e["name"] for e in self.reg.manifest()["entries"] if e.get("name")}
        for n in sorted(direct_now - locked):
            if self.reg._installed(n):
                drift.append({"package": n, "kind": "not_in_lock", "locked": None, "installed": self.reg._installed(n)})
        return {"in_sync": not drift, "drift": drift, "checked": len(lock["packages"]), "lock_generated_at": lock.get("generated_at"), "python_changed": lock.get("python") != platform.python_version()}

    # ------------------------------------------------------------------ OPS004 offline detection
    @staticmethod
    def _reach(host: str, port: int, timeout: float) -> dict:
        t0 = time.perf_counter()
        try:
            addr = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)[0][4]
        except OSError as exc:
            return {"host": host, "dns": False, "tcp": False, "problem": f"cannot resolve ({exc.__class__.__name__})", "ms": round((time.perf_counter() - t0) * 1000)}
        try:
            with socket.create_connection(addr[:2], timeout=timeout):
                return {"host": host, "dns": True, "tcp": True, "ms": round((time.perf_counter() - t0) * 1000)}
        except OSError as exc:
            return {"host": host, "dns": True, "tcp": False, "problem": f"cannot connect ({exc.__class__.__name__})", "ms": round((time.perf_counter() - t0) * 1000)}

    def connectivity(self, timeout: float = 1.5, probes: list[tuple[str, str, int]] | None = None) -> dict:
        results = []
        for label, host, port in (probes or PROBES):
            results.append({"target": label, **self._reach(host, port, timeout)})
        up = sum(1 for r in results if r["tcp"])
        mode = "online" if up == len(results) else "offline" if up == 0 else "partial"
        env = {k: bool(os.environ.get(k)) for k in ("HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "PIP_INDEX_URL", "PIP_FIND_LINKS", "PIP_NO_INDEX", "HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE")}
        return {"mode": mode, "checks": results, "proxy_configured": env["HTTPS_PROXY"] or env["HTTP_PROXY"], "environment": env,
                "advice": {"online": "installs and model downloads can proceed", "partial": "some services are unreachable; a proxy or firewall rule may be missing",
                           "offline": "install from a local wheel directory and set HF_HUB_OFFLINE=1"}[mode]}

    def wheelhouse(self, path: str | None = None) -> dict:
        candidates = [path] if path else [os.environ.get("PIP_FIND_LINKS", ""), str(self.root / "wheelhouse"), str(self.root / "wheels")]
        folder = next((Path(c) for c in candidates if c and Path(c).is_dir()), None)
        if folder is None:
            return {"found": False, "searched": [c for c in candidates if c]}
        files = [f.name for f in folder.iterdir() if f.suffix in (".whl", ".gz", ".zip")]
        have: dict[str, set[str]] = defaultdict(set)
        for f in files:
            m = re.match(r"([A-Za-z0-9_.]+?)-(\d[^-]*)", f)
            if m:
                have[norm_name(m.group(1))].add(m.group(2))
        covered, missing, wrong = [], [], []
        for e in self.reg.manifest()["entries"]:
            if not e.get("name"):
                continue
            versions = have.get(e["name"])
            if not versions:
                missing.append(e["name"])
            elif e["spec"] and not any(satisfies(v, e["spec"])[0] for v in versions):
                wrong.append({"package": e["name"], "have": sorted(versions), "need": e["spec"]})
            else:
                covered.append(e["name"])
        return {"found": True, "path": str(folder), "files": len(files), "covered": sorted(set(covered)), "missing": sorted(set(missing)), "wrong_version": wrong, "complete": not missing and not wrong,
                "note": "transitive dependencies are not checked; build the directory with `pip download -r requirements-prod.txt -d wheelhouse` on a connected machine"}

    def offline_readiness(self, timeout: float = 1.0) -> dict:
        conn = self.connectivity(timeout)
        wh = self.wheelhouse()
        models = self.reg.offline(self.app.settings.default_tenant)
        needs_offline = conn["mode"] != "online"
        problems = []
        if needs_offline and not wh["found"]:
            problems.append("this machine cannot reach the package index and no wheel directory was found")
        if wh.get("found") and not wh["complete"]:
            problems.append(f"the wheel directory lacks {len(wh['missing'])} package(s) and has {len(wh['wrong_version'])} with the wrong version")
        if needs_offline and not models["ready"]:
            problems.append("model weights are not all present locally: " + "; ".join(models["problems"][:3]))
        return {"mode": conn["mode"], "ready_to_install_offline": bool(wh.get("complete")), "ready_to_run_offline": models["ready"], "problems": problems, "connectivity": conn, "wheelhouse": wh, "models": models}

    # ------------------------------------------------------------------ OPS005 health
    def health(self, *, import_check: bool = True) -> dict:
        findings: list[dict] = []
        man = self.reg.manifest()
        installed_versions: dict[str, list[str]] = defaultdict(list)
        for d in md.distributions():
            n = d.metadata.get("Name")
            if n:
                installed_versions[norm_name(n)].append(d.version)
        for n, vs in installed_versions.items():
            if len(vs) > 1:
                differ = len(set(vs)) > 1
                findings.append({"severity": "medium" if differ else "info", "package": n, "problem": (f"installed with different versions {sorted(set(vs))}; which copy loads depends on path order" if differ
                                                                                                   else f"the same version is installed {len(vs)} times in the search path (harmless, but wasteful)")})
        listed = {e["name"]: e for e in man["entries"] if e.get("name")}
        results = []
        for name, e in sorted(listed.items()):
            v = self.reg._installed(name)
            row = {"package": name, "group": e["group"], "required": e["spec"] or "any", "installed": v, "status": "ok", "licence": None, "unmet_requirements": [], "imports": None}
            if v is None:
                row["status"] = "missing" if not self.reg._importable(name) else "present_unversioned"
                if row["status"] == "missing":
                    findings.append({"severity": "high" if e["group"] == "core" else "low", "package": name, "problem": f"not installed ({e['group']} manifest)"})
                results.append(row)
                continue
            ok, failed = satisfies(v, e["spec"])
            if not ok:
                row["status"] = "wrong_version"
                findings.append({"severity": "high", "package": name, "problem": f"installed {v} violates {failed}"})
            dist = md.distribution(name)
            row["licence"] = licence_of(dist)
            for r in dist.requires or []:
                if self._is_extra(r):
                    continue
                rn = self._req_name(r)
                spec = re.sub(r"\s", "", re.sub(r"^[A-Za-z0-9._-]+(\[[^\]]*\])?\(?|\)?\s*(;.*)?$", "", r.strip()))
                if not rn:
                    continue
                if ";" in r and "python_version" in r.split(";", 1)[1]:
                    continue
                dep_v = self.reg._installed(rn)
                if dep_v is None:
                    if not self.reg._importable(rn):
                        row["unmet_requirements"].append(f"{rn} (not installed)")
                elif spec and not satisfies(dep_v, spec)[0]:
                    row["unmet_requirements"].append(f"{rn}{spec} (installed {dep_v})")
            if row["unmet_requirements"]:
                findings.append({"severity": "medium", "package": name, "problem": "its own requirements are not met: " + "; ".join(row["unmet_requirements"][:3])})
            if import_check and e["group"] == "core":
                mod = IMPORT_NAMES.get(name, name.replace("-", "_"))
                try:
                    importlib.import_module(mod.split(".")[0])
                    row["imports"] = True
                except Exception as exc:  # noqa: BLE001 - any import failure is the finding
                    row["imports"] = False
                    row["status"] = "import_failed"
                    findings.append({"severity": "high", "package": name, "problem": f"installed but cannot be imported: {type(exc).__name__}: {str(exc)[:80]}"})
            results.append(row)
        fam = Counter()
        copyleft = []
        for r in results:
            if r["licence"]:
                fam["copyleft" if COPYLEFT.search(r["licence"]) else "unknown" if r["licence"] == "unknown" else "other"] += 1
                if COPYLEFT.search(r["licence"]):
                    copyleft.append({"package": r["package"], "licence": r["licence"]})
        rank = {"high": 0, "medium": 1, "low": 2, "info": 3}
        findings.sort(key=lambda f: (rank[f["severity"]], f["package"] or ""))
        score = max(0, 100 - 25 * sum(f["severity"] == "high" for f in findings) - 8 * sum(f["severity"] == "medium" for f in findings) - 2 * sum(f["severity"] == "low" for f in findings))
        verdict = "unhealthy" if any(f["severity"] == "high" for f in findings) else "attention" if findings else "healthy"
        return {"verdict": verdict, "score": score, "packages": results, "findings": findings, "licences": {"families": dict(fam), "copyleft_to_review": copyleft}, "checked": len(results), "python": platform.python_version(),
                "missing_manifests": man["missing_manifests"]}

    def tree(self, package: str, depth: int = 3) -> dict:
        def node(name: str, d: int, seen: frozenset) -> dict:
            try:
                dist = md.distribution(name)
            except md.PackageNotFoundError:
                return {"name": name, "installed": None}
            out = {"name": norm_name(name), "version": dist.version}
            if d > 0 and norm_name(name) not in seen:
                kids = sorted({self._req_name(r) for r in (dist.requires or []) if not self._is_extra(r)} - {None})
                out["requires"] = [node(k, d - 1, seen | {norm_name(name)}) for k in kids]
            return out
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", package):
            raise ValidationError("not a package name")
        return node(package, max(1, min(depth, 5)), frozenset())

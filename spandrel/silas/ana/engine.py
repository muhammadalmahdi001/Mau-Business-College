"""The ANA engine: the service layer behind every ANA endpoint.

Responsibilities: ingest uploads (ANA002-ANA004), run any registered analysis on a dataset version with access control, audit, metering and size guards (ANA001 and every analysis feature), record each run with
its parameters, dataset fingerprint and result hash (ANA030), keep KPI definitions and dashboards (ANA019), apply transformation pipelines as new dataset versions with lineage (ANA026), store dataset documentation
inputs (ANA027), assemble and store reports (ANA017) and export / verify reproducibility bundles (ANA030).  Heavy runs can be queued as background jobs.
"""
from __future__ import annotations

import datetime as dt
import time

from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id
from ..errors import Forbidden, NotFound, ValidationError
from . import bi, ingest, repro, report as report_mod, runners, transform
from .frame import Frame
from .runners import ENGINE_VERSION, REGISTRY
from .store import AnaStore

TODAY_KINDS = {"quality": "today", "fin_fee_ledger": "as_at", "insights": "today", "recommendations": "today", "document": "today", "auto": "today"}
MAX_PARAM_BYTES = 200_000
MAX_RESULT_BYTES = 8_000_000


class AnaEngine:
    def __init__(self, app, store: AnaStore):
        self.app, self.db, self.store = app, app.db, store

    # ================================================================== ingest
    def upload(self, p: Principal, filename: str, data: bytes, *, name: str | None = None, fmt: str | None = None, description: str = "", classification: str = "internal", tags: list | None = None, **opts) -> dict:
        p.require("ana.use")
        if not data:
            raise ValidationError("the file is empty")
        max_mb = float(self.app.config.get("ana.max_upload_mb", 40))
        if len(data) > max_mb * 1_000_000:
            raise ValidationError(f"the file is {len(data) / 1e6:.1f} MB; the limit is {max_mb:g} MB")
        fr, rep = ingest.read_any(filename, data, fmt=fmt, **opts)
        ds = self.store.create(p, name or _name_from(filename), fr, description=description, source_filename=filename, fmt=rep.get("format", fmt or "csv"), read_report=rep, classification=classification, tags=tags)
        self.app.metering.record("ana.upload_bytes", len(data), tenant_id=p.tenant_id, user_id=p.user_id)
        return {"dataset": ds, "read_report": rep, "preview": fr.preview(15), "columns": [{"name": n, "dtype": d, "unit": fr.units.get(n)} for n, d in zip(fr.names, fr.dtypes)]}

    def from_records(self, p: Principal, name: str, records: list[dict] | None = None, *, header: list | None = None, rows: list | None = None, description: str = "", classification: str = "internal") -> dict:
        p.require("ana.use")
        if records is not None:
            if not records or not all(isinstance(r, dict) for r in records):
                raise ValidationError("records must be a non-empty list of objects")
            fr = Frame.from_records(records)
        else:
            if not header or rows is None:
                raise ValidationError("send records, or header and rows")
            fr = Frame.from_rows(header, rows)
        ds = self.store.create(p, name, fr, description=description, source_filename=None, fmt="records", read_report={"format": "records", "rows": fr.nrows, "columns": fr.ncols, "warnings": fr.notes}, classification=classification)
        return {"dataset": ds, "preview": fr.preview(15)}

    def preview(self, p: Principal, dataset_id: str, *, version: int | None = None, offset: int = 0, limit: int = 50) -> dict:
        fr, info = self.store.frame(p, dataset_id, version)
        offset, limit = max(0, offset), max(1, min(limit, 500))
        sub = fr.take(range(offset, min(fr.nrows, offset + limit)))
        out = sub.preview(limit)
        out.update({"offset": offset, "total_rows": fr.nrows, "version": info["version"], "fingerprint": info["fingerprint"]})
        return out

    def export_csv(self, p: Principal, dataset_id: str, version: int | None = None) -> tuple[str, str]:
        fr, info = self.store.frame(p, dataset_id, version)
        self.app.audit.record("ana.dataset_exported", actor=p.user_id, tenant_id=p.tenant_id, target=dataset_id, detail={"version": info["version"], "format": "csv"})
        return fr.to_csv(), f"{info['name']}_v{info['version']}.csv"

    def resolver(self, p: Principal):
        return lambda dataset_id: self.store.frame(p, dataset_id)[0]

    # ================================================================== runs
    def kinds(self) -> list[dict]:
        return [{"kind": r.kind, "feature": r.feature, "needs_dataset": r.needs_dataset, "deterministic": r.deterministic, "max_rows": r.max_rows, "summary": r.summary} for r in sorted(REGISTRY.values(), key=lambda r: (r.feature, r.kind))]

    def plan(self, p: Principal, dataset_id: str, *, goal: str | None = None, date_col: str | None = None) -> dict:
        fr, info = self.store.frame(p, dataset_id)
        return {"dataset": info, "steps": runners.plan(fr, goal=goal, date_col=date_col)}

    def run(self, p: Principal, kind: str, dataset_id: str | None, params: dict | None = None, *, version: int | None = None, save: bool = True, label: str | None = None, context: dict | None = None) -> dict:
        p.require("ana.use")
        r = REGISTRY.get(kind)
        if r is None:
            raise NotFound(f"unknown analysis '{kind}'", detail={"kinds": sorted(REGISTRY)})
        params = dict(params or {})
        if len(jdumps(params)) > MAX_PARAM_BYTES:
            raise ValidationError("parameters are too large")
        if r.kind in TODAY_KINDS and not params.get(TODAY_KINDS[r.kind]):
            params[TODAY_KINDS[r.kind]] = dt.date.today().isoformat()          # recorded so the run can be reproduced on another day
        self.app.metering.check_quota("ana.runs", tenant_id=p.tenant_id, user_id=p.user_id)
        ctx: dict = {"app": self.app, "principal": p, "hub": getattr(self.app, "hf_hub", None), "resolver": self.resolver(p)}
        ctx.update(context or {})
        fr, info = None, {"dataset_id": None, "version": None, "fingerprint": None, "name": None}
        if r.needs_dataset:
            if not dataset_id:
                raise ValidationError("this analysis needs a dataset_id")
            full, info = self.store.frame(p, dataset_id, version)
            vi = self.store.version_info(p, dataset_id, info["version"])
            if params.get("sample"):
                fr = runners.sample_frame(full, params["sample"])
            else:
                fr = full
            if fr.nrows > r.max_rows:
                raise ValidationError(f"'{kind}' is limited to {r.max_rows:,} rows and this dataset has {fr.nrows:,}; add a sample, e.g. \"sample\": {{\"n\": {min(r.max_rows, 50000)}, \"seed\": 1}}")
            ctx.update({"dataset_name": info["name"], "lineage": vi["lineage"], "read_report": vi["read_report"]})
        t0 = time.monotonic()
        run_params = {k: v for k, v in params.items()}
        try:
            result = r.fn(fr, {k: v for k, v in params.items() if k != "sample"}, ctx)
        except ValidationError:
            raise
        except (KeyError, TypeError, ValueError, IndexError, ZeroDivisionError, OverflowError) as exc:
            self.app.audit.record("ana.run_failed", actor=p.user_id, tenant_id=p.tenant_id, target=dataset_id, outcome="error", detail={"kind": kind, "error": f"{type(exc).__name__}: {exc}"})
            raise ValidationError(f"the analysis could not be completed with these inputs ({type(exc).__name__}: {exc}); check the parameter names and the column types") from exc
        ms = round(1000 * (time.monotonic() - t0), 1)
        rh = repro.result_hash(result)
        out = {"kind": kind, "feature": r.feature, "result": result, "result_hash": rh, "deterministic": r.deterministic, "duration_ms": ms, "dataset": {k: info[k] for k in ("dataset_id", "name", "version", "fingerprint")}, "params": run_params,
               "engine": ENGINE_VERSION}
        if info.get("fingerprint") and params.get("sample"):
            out["sampled_rows"] = fr.nrows
        self.app.metering.record("ana.runs", 1, tenant_id=p.tenant_id, user_id=p.user_id, dimension=kind)
        if save:
            blob = jdumps(result)
            if len(blob) > MAX_RESULT_BYTES:
                raise ValidationError("the result is too large to store; narrow the analysis")
            rid = new_id("ar")
            self.db.insert("ana_runs", {"id": rid, "tenant_id": p.tenant_id, "dataset_id": dataset_id if r.needs_dataset else None, "version": info["version"], "kind": kind, "feature": r.feature, "label": (label or "")[:160] or None,
                                        "params": jdumps(run_params), "result": blob, "result_hash": rh, "dataset_fingerprint": info.get("fingerprint"), "engine_version": ENGINE_VERSION, "deterministic": 1 if r.deterministic else 0,
                                        "duration_ms": ms, "status": "ok", "created_by": p.user_id, "created_at": now()})
            out["run_id"] = rid
        return out

    def submit(self, p: Principal, kind: str, dataset_id: str | None, params: dict | None = None, *, version: int | None = None, label: str | None = None) -> dict:
        """Queue a run as a background job (for large datasets); poll GET /ana/jobs/<id>."""
        p.require("ana.use")
        if kind not in REGISTRY:
            raise NotFound(f"unknown analysis '{kind}'")
        if dataset_id:
            self.store.meta(p, dataset_id)
        jid = self.app.jobs.submit("ana.run", {"user_id": p.user_id, "tenant_id": p.tenant_id, "role": p.role, "kind": kind, "dataset_id": dataset_id, "params": params or {}, "version": version, "label": label}, queue="default", tenant_id=p.tenant_id)
        return {"job_id": jid, "status": "queued", "poll": f"/api/v1/ana/jobs/{jid}"}

    def job_handler(self, job: dict) -> dict:
        pl = job["payload"] if "payload" in job else job
        pr = Principal(user_id=pl["user_id"], tenant_id=pl["tenant_id"], role=pl.get("role", "student"))
        res = self.run(pr, pl["kind"], pl.get("dataset_id"), pl.get("params"), version=pl.get("version"), label=pl.get("label"))
        return {"run_id": res.get("run_id"), "kind": res["kind"], "result_hash": res["result_hash"]}

    def job_status(self, p: Principal, job_id: str) -> dict:
        j = self.app.jobs.queue.get(job_id)
        if not j or j.get("tenant_id") != p.tenant_id or (j.get("payload") or {}).get("user_id") != p.user_id:
            raise NotFound("job not found")
        return {"job_id": job_id, "status": j.get("status"), "result": j.get("result"), "error": j.get("error"), "attempts": j.get("attempts")}

    def get_run(self, p: Principal, run_id: str, *, include_result: bool = True) -> dict:
        r = self.db.one("SELECT * FROM ana_runs WHERE id=?", [run_id])
        if not r or r["tenant_id"] != p.tenant_id:
            raise NotFound("run not found")
        if r["dataset_id"]:
            self.store.meta(p, r["dataset_id"])                      # same access rule as the dataset
        elif r["created_by"] != p.user_id:
            raise NotFound("run not found")
        out = self._run_public(r)
        if include_result:
            out["result"] = jloads(r["result"], {})
        return out

    @staticmethod
    def _run_public(r: dict) -> dict:
        return {"run_id": r["id"], "kind": r["kind"], "feature": r["feature"], "label": r["label"], "dataset_id": r["dataset_id"], "version": r["version"], "params": jloads(r["params"], {}), "result_hash": r["result_hash"],
                "dataset_fingerprint": r["dataset_fingerprint"], "engine_version": r["engine_version"], "deterministic": bool(r["deterministic"]), "duration_ms": r["duration_ms"], "created_by": r["created_by"], "created_at": r["created_at"]}

    def list_runs(self, p: Principal, *, dataset_id: str | None = None, kind: str | None = None, limit: int = 50) -> list[dict]:
        sql, args = "SELECT * FROM ana_runs WHERE tenant_id=?", [p.tenant_id]
        if dataset_id:
            self.store.meta(p, dataset_id)
            sql += " AND dataset_id=?"; args.append(dataset_id)
        else:
            sql += " AND (created_by=? OR dataset_id IN (SELECT dataset_id FROM ana_shares WHERE user_id=?))"; args += [p.user_id, p.user_id]
        if kind:
            sql += " AND kind=?"; args.append(kind)
        rows = self.db.query(sql + " ORDER BY created_at DESC LIMIT ?", args + [max(1, min(limit, 200))])
        return [self._run_public(r) for r in rows]

    def delete_run(self, p: Principal, run_id: str) -> dict:
        r = self.get_run(p, run_id, include_result=False)
        if r["created_by"] != p.user_id:
            if not (r["dataset_id"] and self.store.role(p, r["dataset_id"]) == "owner"):
                raise Forbidden("only the person who made a run, or the dataset owner, can delete it")
        self.db.execute("DELETE FROM ana_runs WHERE id=?", [run_id])
        return {"deleted": run_id}

    def verify_run(self, p: Principal, run_id: str) -> dict:
        """Re-executes a stored run on the exact dataset version it used and compares result hashes (ANA030)."""
        stored = self.get_run(p, run_id)
        if not stored["deterministic"]:
            return {"run_id": run_id, "verified": None, "reason": "this run used a language model, so its prose is not reproducible; its figures are checked by the analysis itself"}
        again = self.run(p, stored["kind"], stored["dataset_id"], stored["params"], version=stored["version"], save=False)
        same = again["result_hash"] == stored["result_hash"]
        out = {"run_id": run_id, "kind": stored["kind"], "verified": same, "stored_hash": stored["result_hash"], "replayed_hash": again["result_hash"], "dataset_fingerprint": stored["dataset_fingerprint"],
               "engine_then": stored["engine_version"], "engine_now": ENGINE_VERSION}
        if stored["dataset_id"]:
            _, info = self.store.frame(p, stored["dataset_id"], stored["version"])
            out["dataset_unchanged"] = info["fingerprint"] == stored["dataset_fingerprint"]
        if not same:
            out["differences"] = repro.diff_results(stored["result"], again["result"])
            out["likely_cause"] = ("the engine version changed" if stored["engine_version"] != ENGINE_VERSION else "the dataset version's contents changed" if out.get("dataset_unchanged") is False else "an analysis with a time or random input; compare the differences")
        return out

    def compare_runs(self, p: Principal, run_a: str, run_b: str) -> dict:
        a, b = self.get_run(p, run_a), self.get_run(p, run_b)
        return {"same_kind": a["kind"] == b["kind"], "identical": a["result_hash"] == b["result_hash"], "differences": repro.diff_results(a["result"], b["result"]), "a": {k: a[k] for k in ("run_id", "kind", "version", "created_at")}, "b": {k: b[k] for k in ("run_id", "kind", "version", "created_at")}}

    def export_bundle(self, p: Principal, dataset_id: str, run_ids: list[str], *, title: str = "SILAS analysis bundle", note: str = "") -> bytes:
        fr, info = self.store.frame(p, dataset_id)
        runs = []
        v = None
        for rid in run_ids:
            r = self.get_run(p, rid)
            if r["dataset_id"] != dataset_id and REGISTRY[r["kind"]].needs_dataset:
                raise ValidationError(f"run {rid} belongs to a different dataset")
            if REGISTRY[r["kind"]].needs_dataset:
                if v is not None and r["version"] != v:
                    raise ValidationError("all runs in one bundle must use the same dataset version")
                v = r["version"]
            runs.append({"run_id": rid, "kind": r["kind"], "params": r["params"], "result": r["result"], "result_hash": r["result_hash"], "deterministic": r["deterministic"], "needs_dataset": REGISTRY[r["kind"]].needs_dataset, "created_at": r["created_at"]})
        fr_v, info_v = self.store.frame(p, dataset_id, v) if v else (fr, info)
        self.app.audit.record("ana.bundle_exported", actor=p.user_id, tenant_id=p.tenant_id, target=dataset_id, detail={"runs": len(runs), "version": info_v["version"]})
        return repro.build_bundle({"name": info_v["name"], "version": info_v["version"], "fingerprint": info_v["fingerprint"], "rows": fr_v.nrows, "columns": fr_v.ncols}, fr_v.to_csv(), runs, title=title, note=note)

    # ================================================================== transformations (ANA026)
    def transform(self, p: Principal, dataset_id: str, steps: list[dict], *, save: str = "version", new_name: str | None = None, version: int | None = None) -> dict:
        p.require("ana.use")
        if save not in ("preview", "version", "new_dataset"):
            raise ValidationError("save must be preview, version or new_dataset")
        fr, info = self.store.frame(p, dataset_id, version)
        res = transform.run_pipeline(fr, steps, self.resolver(p))
        out = {"log": res["log"], "rows_in": res["rows_in"], "rows_out": res["rows_out"], "columns": res["columns_out"], "preview": res["frame"].preview(20), "fingerprint": res["frame"].fingerprint(), "deterministic": True}
        lineage = [{"op": "transform", "from_version": info["version"], "from_fingerprint": info["fingerprint"], "steps": steps, "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "by": p.user_id}]
        if save == "version":
            out["dataset"] = self.store.add_version(p, dataset_id, res["frame"], lineage, parent_version=info["version"])
        elif save == "new_dataset":
            nm_ = (new_name or f"{info['name']} (transformed)").strip()
            out["dataset"] = self.store.create(p, nm_, res["frame"], description=f"Derived from {info['name']} v{info['version']}", fmt="derived", read_report={"format": "derived", "rows": res["frame"].nrows, "warnings": []})
            self.db.update("ana_versions", {"lineage": jdumps(lineage)}, "dataset_id=? AND version=1", [out["dataset"]["id"]])
        return out

    # ================================================================== documentation inputs (ANA027)
    def set_documentation(self, p: Principal, dataset_id: str, *, descriptions: dict | None = None, units: dict | None = None, owner: str | None = None, purpose: str | None = None, notes: list | None = None) -> dict:
        self.store.meta(p, dataset_id, "editor")
        cur = self.documentation(p, dataset_id)
        new = {"descriptions": {**cur["descriptions"], **(descriptions or {})}, "units": {**cur["units"], **(units or {})}, "owner": owner if owner is not None else cur["owner"], "purpose": purpose if purpose is not None else cur["purpose"], "notes": notes if notes is not None else cur["notes"]}
        self.db.execute("DELETE FROM ana_docs WHERE dataset_id=?", [dataset_id])
        self.db.insert("ana_docs", {"dataset_id": dataset_id, "tenant_id": p.tenant_id, "content": jdumps(new), "updated_by": p.user_id, "updated_at": now()})
        return new

    def documentation(self, p: Principal, dataset_id: str) -> dict:
        self.store.meta(p, dataset_id)
        r = self.db.one("SELECT content FROM ana_docs WHERE dataset_id=?", [dataset_id])
        base = {"descriptions": {}, "units": {}, "owner": None, "purpose": None, "notes": []}
        return {**base, **jloads(r["content"], {})} if r else base

    def document(self, p: Principal, dataset_id: str, *, version: int | None = None, draft_with_model: bool = False, allow_examples: bool = False, save: bool = True) -> dict:
        d = self.documentation(p, dataset_id)
        out = self.run(p, "document", dataset_id, {"descriptions": d["descriptions"], "units": d["units"], "owner": d["owner"], "purpose": d["purpose"], "notes": d["notes"]}, version=version, save=save)
        res = out["result"]
        if draft_with_model:
            from . import datadoc
            fr, _ = self.store.frame(p, dataset_id, version)
            res["model_drafts"] = datadoc.draft_descriptions(self.app, p, fr, context=d.get("purpose") or "", allow_examples=allow_examples)
        return {"run_id": out.get("run_id"), **res}

    # ================================================================== KPIs and dashboards (ANA019)
    def kpi_create(self, p: Principal, spec: dict, *, dataset_id: str | None = None) -> dict:
        p.require("ana.use")
        clean = bi.validate_kpi(spec)
        if dataset_id:
            fr, _ = self.store.frame(p, dataset_id)
            for k in ("column", "date_column"):
                if clean.get(k) and not fr.has(clean[k]):
                    raise ValidationError(f"column '{clean[k]}' is not in the dataset")
            bi.evaluate_kpi(fr, clean)                       # fails now, not later, if the definition cannot be computed
        kid = new_id("kp")
        self.db.insert("ana_kpis", {"id": kid, "tenant_id": p.tenant_id, "owner_id": p.user_id, "dataset_id": dataset_id, "name": clean["name"], "spec": jdumps(clean), "created_at": now()})
        return self.kpi_get(p, kid)

    def kpi_get(self, p: Principal, kid: str) -> dict:
        r = self.db.one("SELECT * FROM ana_kpis WHERE id=?", [kid])
        if not r or r["tenant_id"] != p.tenant_id or (r["owner_id"] != p.user_id and not (r["dataset_id"] and self.store.role(p, r["dataset_id"]))):
            raise NotFound("KPI not found")
        return {"id": r["id"], "name": r["name"], "dataset_id": r["dataset_id"], "spec": jloads(r["spec"], {}), "owner_id": r["owner_id"], "created_at": r["created_at"]}

    def kpi_list(self, p: Principal, dataset_id: str | None = None) -> list[dict]:
        rows = self.db.query("SELECT * FROM ana_kpis WHERE tenant_id=? AND (owner_id=? OR dataset_id IN (SELECT dataset_id FROM ana_shares WHERE user_id=?))" + (" AND dataset_id=?" if dataset_id else "") + " ORDER BY created_at DESC",
                             [p.tenant_id, p.user_id, p.user_id] + ([dataset_id] if dataset_id else []))
        return [{"id": r["id"], "name": r["name"], "dataset_id": r["dataset_id"], "spec": jloads(r["spec"], {})} for r in rows]

    def kpi_delete(self, p: Principal, kid: str) -> dict:
        k = self.kpi_get(p, kid)
        if k["owner_id"] != p.user_id:
            raise Forbidden("only the owner can delete a KPI")
        self.db.execute("DELETE FROM ana_kpis WHERE id=?", [kid])
        return {"deleted": kid}

    def kpi_evaluate(self, p: Principal, kid: str, dataset_id: str | None = None, **kw) -> dict:
        k = self.kpi_get(p, kid)
        ds = dataset_id or k["dataset_id"]
        if not ds:
            raise ValidationError("this KPI is not tied to a dataset; pass dataset_id")
        return self.run(p, "kpi", ds, {"kpi": k["spec"], **{a: b for a, b in kw.items() if b}})

    def dashboard_create(self, p: Principal, dataset_id: str, name: str, tiles: list[dict]) -> dict:
        p.require("ana.use")
        fr, _ = self.store.frame(p, dataset_id, need="viewer")
        bi.dashboard(fr, tiles)                            # validates every tile against the data
        did = new_id("db")
        ts = now()
        self.db.insert("ana_dashboards", {"id": did, "tenant_id": p.tenant_id, "owner_id": p.user_id, "dataset_id": dataset_id, "name": name.strip()[:160], "tiles": jdumps(tiles), "created_at": ts, "updated_at": ts})
        return self.dashboard_get(p, did)

    def dashboard_get(self, p: Principal, did: str) -> dict:
        r = self.db.one("SELECT * FROM ana_dashboards WHERE id=?", [did])
        if not r or r["tenant_id"] != p.tenant_id:
            raise NotFound("dashboard not found")
        self.store.meta(p, r["dataset_id"])
        return {"id": r["id"], "name": r["name"], "dataset_id": r["dataset_id"], "tiles": jloads(r["tiles"], []), "owner_id": r["owner_id"], "updated_at": r["updated_at"]}

    def dashboard_list(self, p: Principal) -> list[dict]:
        rows = self.db.query("SELECT * FROM ana_dashboards WHERE tenant_id=? AND (owner_id=? OR dataset_id IN (SELECT dataset_id FROM ana_shares WHERE user_id=?)) ORDER BY updated_at DESC", [p.tenant_id, p.user_id, p.user_id])
        return [{"id": r["id"], "name": r["name"], "dataset_id": r["dataset_id"], "tiles": len(jloads(r["tiles"], []))} for r in rows]

    def dashboard_render(self, p: Principal, did: str, **kw) -> dict:
        d = self.dashboard_get(p, did)
        out = self.run(p, "dashboard", d["dataset_id"], {"tiles": d["tiles"], **{a: b for a, b in kw.items() if b}}, save=False)
        return {"dashboard": {"id": did, "name": d["name"]}, **out["result"], "dataset": out["dataset"]}

    def dashboard_delete(self, p: Principal, did: str) -> dict:
        d = self.dashboard_get(p, did)
        if d["owner_id"] != p.user_id:
            raise Forbidden("only the owner can delete a dashboard")
        self.db.execute("DELETE FROM ana_dashboards WHERE id=?", [did])
        return {"deleted": did}

    # ================================================================== reports (ANA017)
    def build_report(self, p: Principal, title: str, run_ids: list[str], *, fmt: str = "html", author: str | None = None, polish: bool = False, store: bool = True) -> dict:
        p.require("ana.use")
        if not run_ids:
            raise ValidationError("choose at least one run")
        if len(run_ids) > 40:
            raise ValidationError("a report can include at most 40 runs")
        runs, ds_ids = [], set()
        for rid in run_ids:
            r = self.get_run(p, rid)
            runs.append({"run_id": rid, "kind": r["kind"], "params": r["params"], "result": r["result"], "result_hash": r["result_hash"], "created_at": r["created_at"]})
            if r["dataset_id"]:
                ds_ids.add((r["dataset_id"], r["version"]))
        dataset = None
        if len(ds_ids) == 1:
            did, ver = next(iter(ds_ids))
            _, info = self.store.frame(p, did, ver)
            dataset = {"name": info["name"], "version": info["version"], "rows": info["rows"], "columns": info["columns"], "fingerprint": info["fingerprint"]}
        rep = report_mod.build_report(title, runs, dataset=dataset, author=author or p.display_name or p.email or "")
        note = None
        if polish:
            pol = report_mod.polish_summary(self.app, p, rep["summary"], runs)
            if pol["source"] == "model+rules":
                rep["summary"] = pol["summary"]
                for i, (k, v) in enumerate(rep["blocks"]):
                    if k == "h1" and v == "Summary":
                        rep["blocks"][i + 1] = ("p", pol["summary"])
                        break
            note = pol.get("note") or pol["source"]
        data, mime, ext = report_mod.render(rep, fmt, title=title)
        rid_ = None
        if store:
            rid_ = new_id("rp")
            self.db.insert("ana_reports", {"id": rid_, "tenant_id": p.tenant_id, "owner_id": p.user_id, "dataset_id": next(iter(ds_ids))[0] if len(ds_ids) == 1 else None, "title": title[:200], "format": ext, "run_ids": jdumps(run_ids),
                                           "content": data, "size_bytes": len(data), "summary": rep["summary"][:1000], "created_at": now()})
            self.app.audit.record("ana.report_built", actor=p.user_id, tenant_id=p.tenant_id, target=rid_, detail={"runs": len(run_ids), "format": ext})
        return {"report_id": rid_, "format": ext, "mime": mime, "size_bytes": len(data), "summary": rep["summary"], "sections": rep["sections"], "polish": note, "content": data}

    def report_get(self, p: Principal, rid: str) -> dict:
        r = self.db.one("SELECT * FROM ana_reports WHERE id=?", [rid])
        if not r or r["tenant_id"] != p.tenant_id:
            raise NotFound("report not found")
        if r["owner_id"] != p.user_id and not (r["dataset_id"] and self.store.role(p, r["dataset_id"])):
            raise NotFound("report not found")
        return r

    def report_list(self, p: Principal, dataset_id: str | None = None) -> list[dict]:
        rows = self.db.query("SELECT id, title, format, run_ids, size_bytes, summary, dataset_id, created_at FROM ana_reports WHERE tenant_id=? AND (owner_id=? OR dataset_id IN (SELECT dataset_id FROM ana_shares WHERE user_id=?))"
                             + (" AND dataset_id=?" if dataset_id else "") + " ORDER BY created_at DESC LIMIT 100", [p.tenant_id, p.user_id, p.user_id] + ([dataset_id] if dataset_id else []))
        return [{"report_id": r["id"], "title": r["title"], "format": r["format"], "runs": len(jloads(r["run_ids"], [])), "size_bytes": r["size_bytes"], "summary": r["summary"], "dataset_id": r["dataset_id"], "created_at": r["created_at"]} for r in rows]

    # ================================================================== status
    def status(self) -> dict:
        from .forecast import HFTimeSeriesForecaster
        return {"engine": ENGINE_VERSION, "analyses": len(REGISTRY), "datasets": self.db.scalar("SELECT COUNT(*) FROM ana_datasets WHERE deleted_at IS NULL", default=0), "runs": self.db.scalar("SELECT COUNT(*) FROM ana_runs", default=0),
                "model_assist": {"models_registered": bool(self.app.model_registry.list_models(self.app.settings.default_tenant, enabled_only=True)), "used_for": ["nlq planning", "explanation wording", "report summary wording", "column descriptions"],
                                 "never_used_for": ["computing any figure", "writing SQL", "deciding statistical tests"]},
                "hf_timeseries": HFTimeSeriesForecaster.availability(hub=getattr(self.app, "hf_hub", None))}


def _name_from(filename: str) -> str:
    import os
    base = os.path.splitext(os.path.basename(filename or "dataset"))[0].replace("_", " ").strip()
    return (base or "dataset")[:160]

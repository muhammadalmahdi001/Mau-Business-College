"""Batch 28: IN015 data import framework (CSV -> validate -> commit, per company) and IN010 accounting export (generic and Xero-style journal CSV,
chart of accounts CSV). Imports are two-step: `validate` stores a job and reports every bad row; `commit` applies it atomically through the
normal CompanyService methods (so permissions, audit and the suspended-company lock all still apply)."""

import csv, hashlib, io, re
from ..audit import record
from ..db import dumps, loads, now
from ..errors import Conflict, NotFound, ValidationFailed
from ..security import require, require_institution

MAX_ROWS = 2000
TARGETS = {  # target -> {field: (type, required)}
    "customers": {
        "name": ("text", True),
        "credit_limit_minor": ("int", False),
        "payment_terms_days": ("int", False),
    },
    "suppliers": {
        "name": ("text", True),
        "payment_terms_days": ("int", False),
        "lead_time_days": ("int", False),
    },
    "products": {
        "sku": ("text", True),
        "name": ("text", True),
        "price_minor": ("int", True),
        "cost_minor": ("int", False),
        "stock_qty": ("int", False),
        "kind": ("text", False),
    },
    "employees": {
        "name": ("text", True),
        "salary_minor": ("int", True),
        "employee_no": ("text", False),
        "department": ("text", False),
        "position": ("text", False),
        "status": ("text", False),
    },
}


def _money(minor):
    return f"{minor / 100:.2f}"


def _safe(v):
    """Spreadsheet formula injection: a text cell starting with = + - @ (or a tab/CR) is executed by Excel/Sheets when the file is opened. Prefix a quote.
    Only for TEXT cells; numbers are written by _money and must stay numeric."""
    v = "" if v is None else str(v)
    return "'" + v if v[:1] in ("=", "+", "-", "@", "\t", "\r") else v


class DataExchangeService:
    def __init__(self, v):
        self.v, self.db = v, v.db

    # ---- IN015 import -----------------------------------------------------------------------------------------------
    def _parse(self, target, text, mapping):
        spec = TARGETS[target]
        if len(text) > 2_000_000:
            raise ValidationFailed("file too large (2 MB limit)")
        rdr = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
        if not rdr.fieldnames:
            raise ValidationFailed("the file has no header row")
        cols = {h.strip().lower(): h for h in rdr.fieldnames if h}
        mapping = {f: (mapping or {}).get(f, f) for f in spec}
        missing = [
            f
            for f, (_, req) in spec.items()
            if req and mapping[f].strip().lower() not in cols
        ]
        if missing:
            raise ValidationFailed(
                "required column(s) not found in the file: " + ", ".join(missing)
            )
        rows, errors, seen = [], [], set()
        for i, raw in enumerate(rdr, start=2):  # line 1 is the header
            if i - 1 > MAX_ROWS:
                raise ValidationFailed(f"at most {MAX_ROWS} rows per import")
            row, bad = {}, []
            for f, (typ, req) in spec.items():
                src = cols.get(mapping[f].strip().lower())
                val = (raw.get(src) or "").strip() if src else ""
                if val == "":
                    if req:
                        bad.append(f"{f} is required")
                    continue
                if typ == "int":
                    try:
                        row[f] = int(val)
                        if row[f] < 0:
                            raise ValueError
                    except ValueError:
                        bad.append(
                            f"{f} must be a whole number >= 0 (integer minor units), got '{val[:20]}'"
                        )
                else:
                    row[f] = val[:200]
            key = (
                row.get("employee_no")
                if target == "employees"
                else (row.get("sku") or row.get("name") or "")
            ) or ""
            key = key.lower()
            if key and key in seen:
                bad.append("duplicate within the file")
            seen.add(key)
            if bad:
                errors.append({"line": i, "problems": bad})
            else:
                rows.append(row)
        return rows, errors, mapping

    def validate(self, actor, company_id, target, csv_text, mapping=None):
        inst = require_institution(actor)
        self.v.company._company(actor, company_id, write=True)
        if target not in TARGETS:
            raise ValidationFailed(
                "target must be one of: " + ", ".join(sorted(TARGETS))
            )
        if not isinstance(csv_text, str) or not csv_text.strip():
            raise ValidationFailed("csv text required")
        rows, errors, mapping = self._parse(target, csv_text, mapping)
        existing = {
            r["k"].lower()
            for r in self.db.all(
                f"SELECT {'sku' if target == 'products' else 'name'} k FROM {target} WHERE company_id=?",
                (company_id,),
            )
        }
        for r in list(rows):
            k = (r.get("sku") or r["name"]).lower() if target != "employees" else None
            if k and k in existing:
                errors.append(
                    {
                        "line": None,
                        "problems": [
                            f"'{r.get('sku') or r['name']}' already exists in this company"
                        ],
                    }
                )
                rows.remove(r)
        summary = None
        if target == "employees":
            rows, summary = self._plan_employees(company_id, rows, errors)
        h = hashlib.sha256((target + company_id + csv_text).encode()).hexdigest()
        with self.db.tx():
            jid = self.db.insert(
                "import_jobs",
                institution_id=inst,
                company_id=company_id,
                target=target,
                status="VALIDATED",
                total=len(rows) + len(errors),
                valid=len(rows),
                errors=dumps(errors[:200]),
                rows=dumps(rows),
                mapping=dumps(mapping),
                source_hash=h,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "import.validate",
                "import_job",
                jid,
                {"target": target, "valid": len(rows), "errors": len(errors)},
            )
        return {
            "job_id": jid,
            "target": target,
            "valid": len(rows),
            "error_count": len(errors),
            "errors": errors[:50],
            **({"plan": summary} if summary else {}),
        }

    EMP_STATUS = ("ACTIVE", "ON_LEAVE", "SUSPENDED", "EXITED")

    def _plan_employees(self, company_id, rows, errors):
        """IN011: a roster row with an employee_no that exists in the company UPDATES that person (only if something differs); a new or missing number creates one.
        Department and position are matched by name and must already exist. Nothing here writes; `commit` carries the plan out."""
        depts = {
            d["name"].lower(): d["id"]
            for d in self.db.all(
                "SELECT id,name FROM departments WHERE company_id=?", (company_id,)
            )
        }
        poss = {
            p["title"].lower(): p["id"]
            for p in self.db.all(
                "SELECT id,title FROM positions WHERE company_id=?", (company_id,)
            )
        }
        have = {
            e["employee_no"]: e
            for e in self.db.all(
                "SELECT * FROM employees WHERE company_id=?", (company_id,)
            )
        }
        plan, out = {"create": 0, "update": 0, "unchanged": 0}, []
        for r in rows:
            bad = []
            if r.get("department") and r["department"].lower() not in depts:
                bad.append(
                    f"department '{r['department']}' does not exist in this company"
                )
            if r.get("position") and r["position"].lower() not in poss:
                bad.append(f"position '{r['position']}' does not exist in this company")
            if r.get("status") and r["status"].upper() not in self.EMP_STATUS:
                bad.append("status must be one of " + ", ".join(self.EMP_STATUS))
            if r.get("employee_no") and not re.fullmatch(
                r"[A-Za-z0-9][A-Za-z0-9._-]{0,19}", r["employee_no"]
            ):
                bad.append(
                    "employee_no must be 1-20 letters, digits, dot, dash or underscore"
                )
            if bad:
                errors.append(
                    {
                        "line": None,
                        "problems": [
                            f"{r.get('employee_no') or r['name']}: " + b for b in bad
                        ],
                    }
                )
                continue
            r = dict(r)
            r["department_id"] = (
                depts.get(r.pop("department", "").lower())
                if r.get("department")
                else None
            )
            r["position_id"] = (
                poss.get(r.pop("position", "").lower()) if r.get("position") else None
            )
            r.pop("department", None), r.pop("position", None)
            if r.get("status"):
                r["status"] = r["status"].upper()
            cur = have.get(r.get("employee_no"))
            if not cur:
                r["_action"] = "create"
            else:
                diff = [
                    k
                    for k, cv in (
                        ("name", cur["name"]),
                        ("salary_minor", cur["salary_minor"]),
                        ("department_id", cur["department_id"]),
                        ("position_id", cur["position_id"]),
                        ("status", cur["status"]),
                    )
                    if k in r and r[k] is not None and r[k] != cv
                ]
                r["_action"] = "update" if diff else "unchanged"
                r["_id"] = cur["id"]
            plan[r["_action"]] += 1
            out.append(r)
        return out, plan

    def commit(self, actor, job_id, skip_invalid=False):
        inst = require_institution(actor)
        j = self.db.one(
            "SELECT * FROM import_jobs WHERE id=? AND institution_id=?", (job_id, inst)
        )
        if (
            not j
            or j["created_by"] != actor.user_id
            and not actor.can("company.manage")
        ):
            raise NotFound("import job")
        if j["status"] != "VALIDATED":
            raise Conflict(f"job is {j['status'].lower()}")
        if loads(j["errors"]) and not skip_invalid:
            raise ValidationFailed(
                "the file has errors; fix it and validate again, or commit with skip_invalid=true to import only the valid rows"
            )
        if self.db.one(
            "SELECT 1 x FROM import_jobs WHERE company_id=? AND source_hash=? AND status='COMMITTED'",
            (j["company_id"], j["source_hash"]),
        ):
            raise Conflict("this exact file was already imported into this company")
        self._actor_for_apply, self._cid_for_apply = actor, j["company_id"]
        add = {
            "customers": lambda r: self.v.company.add_customer(
                actor,
                j["company_id"],
                r["name"],
                r.get("credit_limit_minor", 0),
                r.get("payment_terms_days", 30),
            ),
            "suppliers": lambda r: self.v.company.add_supplier(
                actor,
                j["company_id"],
                r["name"],
                r.get("payment_terms_days", 30),
                r.get("lead_time_days", 7),
            ),
            "products": lambda r: self.v.company.add_product(
                actor,
                j["company_id"],
                r["sku"],
                r["name"],
                r["price_minor"],
                r.get("cost_minor", 0),
                r.get("stock_qty", 0),
                r.get("kind", "PRODUCT").upper(),
            ),
            "employees": self._apply_employee,
        }[j["target"]]
        rows = loads(j["rows"])
        with self.db.tx():  # all or nothing: one failing row undoes the whole import
            for r in rows:
                add(r)
            self.db.run(
                "UPDATE import_jobs SET status='COMMITTED',committed_at=? WHERE id=?",
                (now(), job_id),
            )
            record(
                self.db,
                actor,
                "import.commit",
                "import_job",
                job_id,
                {"target": j["target"], "rows": len(rows)},
            )
        extra = {}
        if j["target"] == "employees":
            extra = {
                "created": sum(r.get("_action", "create") == "create" for r in rows),
                "updated": sum(r.get("_action") == "update" for r in rows),
                "unchanged": sum(r.get("_action") == "unchanged" for r in rows),
            }
        return {
            "job_id": job_id,
            "imported": len(rows),
            "skipped": j["total"] - len(rows),
            **extra,
        }

    def _apply_employee(self, r):
        actor, cid = self._actor_for_apply, self._cid_for_apply
        co = self.v.company
        act = r.get("_action", "create")
        if act == "create":
            eid = co.add_employee(
                actor,
                cid,
                r["name"],
                r["salary_minor"],
                r.get("department_id"),
                r.get("position_id"),
                r.get("employee_no"),
            )
            if r.get("status") and r["status"] != "ACTIVE":
                co.set_employee_status(actor, cid, eid, r["status"])
        elif act == "update":
            cur = self.db.one("SELECT * FROM employees WHERE id=?", (r["_id"],))
            chg = {
                "name": r["name"] if r["name"] != cur["name"] else None,
                "salary_minor": r["salary_minor"]
                if r["salary_minor"] != cur["salary_minor"]
                else None,
                "department_id": r["department_id"]
                if r.get("department_id") not in (None, cur["department_id"])
                else None,
                "position_id": r["position_id"]
                if r.get("position_id") not in (None, cur["position_id"])
                else None,
            }
            if any(v is not None for v in chg.values()):
                co.update_employee(actor, cid, r["_id"], **chg)
            if r.get("status") and r["status"] != cur["status"]:
                co.set_employee_status(actor, cid, r["_id"], r["status"])

    def list_jobs(self, actor, company_id):
        self.v.company._company(actor, company_id)
        return self.db.all(
            "SELECT id,target,status,total,valid,created_by,created_at,committed_at FROM import_jobs WHERE company_id=? ORDER BY created_at DESC",
            (company_id,),
        )

    def templates(self):
        return {
            t: {"columns": list(s), "required": [f for f, (_, r) in s.items() if r]}
            for t, s in TARGETS.items()
        }

    # ---- IN010 accounting export ------------------------------------------------------------------------------------
    def export_journals(self, actor, company_id, from_date, to_date, fmt="generic"):
        """fmt 'generic': one row per journal line (major units, separate debit/credit). fmt 'xero': Xero-style manual journal columns, signed amount
        (debit positive, credit negative). The Xero layout follows Xero's published manual-journal CSV but has not been tried against a live Xero import."""
        require(actor, "accounting.read")
        self.v.accounting._co(actor, company_id)
        if fmt not in ("generic", "xero"):
            raise ValidationFailed("fmt must be generic or xero")
        if not (
            isinstance(from_date, str)
            and isinstance(to_date, str)
            and from_date <= to_date
        ):
            raise ValidationFailed(
                "from_date and to_date (YYYY-MM-DD) required, from <= to"
            )
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(
            [
                "journal_no",
                "date",
                "account_code",
                "account_name",
                "description",
                "debit",
                "credit",
            ]
            if fmt == "generic"
            else [
                "*Narration",
                "*Date",
                "Description",
                "*AccountCode",
                "*TaxRate",
                "*Amount",
            ]
        )
        n = 0
        for jr in self.db.all(
            "SELECT id FROM journals WHERE company_id=? AND date>=? AND date<=? ORDER BY number",
            (company_id, from_date, to_date),
        ):
            j = self.v.accounting.get_journal(actor, company_id, jr["id"])
            for l in j["lines"]:
                n += 1
                memo = l["memo"] or j.get("description") or ""
                if fmt == "generic":
                    w.writerow(
                        [
                            j["number"],
                            j["date"],
                            l["account"],
                            _safe(l["account_name"]),
                            _safe(memo),
                            _money(l["debit_minor"]) if l["debit_minor"] else "",
                            _money(l["credit_minor"]) if l["credit_minor"] else "",
                        ]
                    )
                else:
                    w.writerow(
                        [
                            f"VBL journal {j['number']}",
                            j["date"],
                            _safe(memo),
                            l["account"],
                            "No Tax",
                            _money(l["debit_minor"] - l["credit_minor"]),
                        ]
                    )
        record(
            self.db,
            actor,
            "export.journals",
            "company",
            company_id,
            {"from": from_date, "to": to_date, "format": fmt, "lines": n},
        )
        return buf.getvalue()

    def export_chart(self, actor, company_id):
        require(actor, "accounting.read")
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(["code", "name", "type", "active"])
        for a in self.v.accounting.list_accounts(actor, company_id):
            w.writerow(
                [
                    a["code"],
                    _safe(a["name"]),
                    a.get("type", a.get("kind", "")),
                    a.get("active", 1),
                ]
            )
        record(self.db, actor, "export.chart", "company", company_id, {})
        return buf.getvalue()

    # ---- IN011 HR integration (export side; the import side is the IN015 employees target, whose columns this file also carries) ----------
    def export_hr_roster(self, actor, company_id):
        """Employee roster as CSV: employee number, id, name, department, position, salary (minor and major units), status. The same file can be edited and imported back through
        the IN015 employees target: rows are matched by employee_no, so a changed row updates that person and an unchanged row does nothing (batch 49)."""
        self.v.company._company(actor, company_id)
        rows = self.db.all(
            "SELECT e.id,e.employee_no,e.name,e.salary_minor,e.status,d.name dept,p.title pos FROM employees e LEFT JOIN departments d ON d.id=e.department_id "
            "LEFT JOIN positions p ON p.id=e.position_id WHERE e.company_id=? ORDER BY e.name",
            (company_id,),
        )
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(
            [
                "employee_no",
                "employee_id",
                "name",
                "department",
                "position",
                "salary_minor",
                "salary",
                "status",
            ]
        )
        for r in rows:
            w.writerow(
                [
                    r["employee_no"],
                    r["id"],
                    _safe(r["name"]),
                    _safe(r["dept"]),
                    _safe(r["pos"]),
                    r["salary_minor"],
                    _money(r["salary_minor"]),
                    r["status"],
                ]
            )
        record(
            self.db,
            actor,
            "export.hr_roster",
            "company",
            company_id,
            {"employees": len(rows)},
        )
        return buf.getvalue()

    def export_hr_absence(self, actor, company_id):
        """Batch 49 (IN011): the leave, overtime and attendance feed for an HRIS or payroll bureau: one row per record with the employee number, kind, dates, size and status."""
        self.v.company._company(actor, company_id)
        no = {
            e["id"]: (e["employee_no"], e["name"])
            for e in self.db.all(
                "SELECT id,employee_no,name FROM employees WHERE company_id=?",
                (company_id,),
            )
        }
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(
            [
                "kind",
                "employee_no",
                "name",
                "type",
                "start_date",
                "end_date",
                "days_or_hours",
                "status",
            ]
        )
        n = 0
        for kind in ("leave_request", "overtime", "attendance"):
            for r in self.v.enterprise.list(actor, company_id, kind):
                d, (eno, nm) = r["data"], no.get(r["data"].get("employee"), ("", ""))
                if kind == "leave_request":
                    from datetime import date

                    days = (
                        date.fromisoformat(d["end_date"])
                        - date.fromisoformat(d["start_date"])
                    ).days + 1
                    row = [
                        kind,
                        eno,
                        _safe(nm),
                        d["leave_type"],
                        d["start_date"],
                        d["end_date"],
                        days,
                        r["status"],
                    ]
                elif kind == "overtime":
                    row = [
                        kind,
                        eno,
                        _safe(nm),
                        f"x{d.get('rate_multiplier', 1.5)}",
                        d["date"],
                        d["date"],
                        d["hours"],
                        r["status"],
                    ]
                else:
                    row = [
                        kind,
                        eno,
                        _safe(nm),
                        d["code"],
                        d["date"],
                        d["date"],
                        "",
                        r["status"],
                    ]
                w.writerow(row)
                n += 1
        record(self.db, actor, "export.hr_absence", "company", company_id, {"rows": n})
        return buf.getvalue()

    def export_payroll_register(self, actor, company_id, run_id):
        """One payroll run as CSV: per employee gross, deductions (gross - net) and net, with a totals row. Needs accounting.read like the run itself."""
        require(actor, "accounting.read")
        run = self.v.payroll.get_run(actor, company_id, run_id)
        names = {
            e["id"]: e["name"]
            for e in self.db.all(
                "SELECT id,name FROM employees WHERE company_id=?", (company_id,)
            )
        }
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow(
            [
                "period_start",
                "period_end",
                "status",
                "employee",
                "gross",
                "deductions",
                "net",
            ]
        )
        for l in run["lines"]:
            w.writerow(
                [
                    run["period_start"],
                    run["period_end"],
                    run["status"],
                    _safe(names.get(l["employee_id"], l["employee_id"])),
                    _money(l["gross_minor"]),
                    _money(l["gross_minor"] - l["net_minor"]),
                    _money(l["net_minor"]),
                ]
            )
        w.writerow(
            [
                run["period_start"],
                run["period_end"],
                run["status"],
                "TOTAL",
                _money(run["total_gross_minor"]),
                _money(run["total_gross_minor"] - run["total_net_minor"]),
                _money(run["total_net_minor"]),
            ]
        )
        record(
            self.db,
            actor,
            "export.payroll_register",
            "payroll_run",
            run_id,
            {"lines": len(run["lines"])},
        )
        return buf.getvalue()

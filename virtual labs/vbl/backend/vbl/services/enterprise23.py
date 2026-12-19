"""Batch 23: connects the batch 20-22 registers to each other and to the ledger, payroll, trade, stock and assessment services.
Each method here is a consumer of one or more registers that previously stood alone."""

import datetime as dt
import json
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from . import enterprise_kinds23  # noqa: F401
from .accounting import _date
from .enterprise import _weekdays
from .enterprise22 import Enterprise22

EVIDENCE_KINDS = (
    "business_plan",
    "bmc",
    "swot",
    "pestel",
    "market_research",
    "business_email",
    "business_letter",
    "memo",
    "report_doc",
    "presentation",
    "campaign",
    "decision",
    "management_problem",
    "meeting",
    "project_status_report",
    "policy",
    "business_process",
    "action_item",
    "channel_post",
    "announcement",
    "supplier_dispute",
    "risk",
    "expense_claim",
    "task",
)
WORKDAYS = 22


class Enterprise23(Enterprise22):
    competency = None

    def attach(self, trade, subledger, competency):
        """Registers the cross-service guards; called once by the container."""
        self.competency = competency
        trade.po_guards.append(self._po_guard)
        subledger.payment_guards.append(self._payment_guard)

    # ---- lab artefacts feed the competency evidence pipeline (BM001-BM065, CO*, DM*, EO009, EO012, PM009) ------------------
    def submit_evidence(self, actor, cid, rid, competency_id):
        """Hash-chains a snapshot of a company record as assessable evidence for a competency (provenance: company, record, version)."""
        self._read(actor, cid)
        r = self._load(cid, rid)
        if not self._visible(actor, cid, r):
            raise NotFound("record")
        if r["kind"] not in EVIDENCE_KINDS:
            raise ValidationFailed(
                f"{r['kind']} records cannot be submitted as evidence"
            )
        if r["status"] == "DRAFT":
            raise Conflict("finish the draft before submitting it as evidence")
        title = (
            r["data"].get("title")
            or r["data"].get("name")
            or r["data"].get("subject")
            or r["kind"]
        )
        body = json.dumps(
            {
                "kind": r["kind"],
                "status": r["status"],
                "version": r["version"],
                "data": r["data"],
            },
            sort_keys=True,
            default=str,
        )
        return self.competency.capture_evidence(
            actor,
            competency_id,
            f"{r['kind']}: {title}"[:200],
            body,
            "DOCUMENT",
            f"ent:{cid}:{rid}:v{r['version']}",
            cid,
        )

    # ---- supplier governance (PR003-PR007, PR014, PR015, PR018) ------------------------------------------------------------
    def _po_guard(self, actor, cid, supplier_id, date):
        cs = self.list(actor, cid, "supplier_contract", None, {"supplier": supplier_id})
        if cs and not any(
            c["status"] == "ACTIVE"
            and c["data"]["start_date"] <= date <= c["data"]["end_date"]
            for c in cs
        ):
            raise Conflict(
                "supplier has contracts but none is ACTIVE on the order date"
            )
        pq = self.list(actor, cid, "supplier_prequal", None, {"supplier": supplier_id})
        if pq and not any(p["status"] == "QUALIFIED" for p in pq):
            raise Conflict("supplier has not passed prequalification")
        risk = self.list(actor, cid, "supplier_risk", None, {"supplier": supplier_id})
        if risk and risk[-1]["data"]["rating"] == "HIGH":
            raise Conflict(
                "supplier's latest risk assessment is HIGH; resolve or re-assess before ordering"
            )

    def _payment_guard(self, actor, cid, supplier_id, date, amount):
        held = sum(
            d["data"].get("amount_minor") or 0
            for st in ("OPEN", "INVESTIGATING", "ESCALATED")
            for d in self.list(
                actor, cid, "supplier_dispute", st, {"supplier": supplier_id}
            )
        )
        if held and self.sub._balance(cid, "AP", supplier_id) - amount < held:
            raise ValidationFailed(
                f"{held} is held against open disputes; the payment would release it"
            )

    def raise_fraud_cases(self, actor, cid, from_date, to_date):
        """PR018: opens a case for every red flag that has none yet (one per flagged document)."""
        self._write(actor, cid)
        have = {
            c["data"].get("document")
            for c in self.list(actor, cid, "procurement_fraud_case")
        }
        out = []
        for f in self.procurement_red_flags(actor, cid, from_date, to_date):
            if f["document"] in have:
                continue
            doc = self.db.one(
                "SELECT party_id,amount_minor FROM sl_documents WHERE id=?",
                (f["document"],),
            )
            out.append(
                self._insert(
                    actor,
                    cid,
                    "procurement_fraud_case",
                    {
                        "pattern": f["pattern"],
                        "description": f.get("detail")
                        or f["pattern"].replace("_", " ").title(),
                        "supplier": doc["party_id"],
                        "amount_minor": doc["amount_minor"],
                        "document": f["document"],
                    },
                )
            )
        return out

    def _t_procurement_fraud_case(self, actor, cid, r, to, reason):
        if to == "CONFIRMED" and r["data"].get("supplier"):
            self.db.run(
                "UPDATE suppliers SET status='SUSPENDED' WHERE id=? AND company_id=?",
                (r["data"]["supplier"], cid),
            )

    # ---- sales: segments, pricing, verification, CRM, territories (SL006-SL011, SL013/14, SL021-SL023, BM010) -------------------
    def refresh_segment(self, actor, cid, segment_id, from_date, to_date):
        self._write(actor, cid)
        seg = self._load(cid, segment_id, "customer_segment")
        floor = seg["data"].get("min_annual_sales_minor") or 0
        have = {
            m["data"]["customer"]
            for m in self.list(
                actor, cid, "segment_member", None, {"segment": segment_id}
            )
        }
        add = [
            c["customer"]
            for c in self.segment_customers(
                actor, cid, from_date, to_date, floor, floor
            )
            if c["sales_minor"] >= floor
            and c["sales_minor"] > 0
            and c["customer"] not in have
        ]
        return [
            self._insert(
                actor, cid, "segment_member", {"segment": segment_id, "customer": c}
            )
            for c in add
        ]

    def _segments_of(self, actor, cid, customer_id):
        return (
            {
                m["data"]["segment"]
                for m in self.list(
                    actor, cid, "segment_member", None, {"customer": customer_id}
                )
            }
            if customer_id
            else set()
        )

    def price_for(self, actor, cid, product_id, on_date, customer_id=None):
        """SL022/SL023 + segments: a list restricted to a segment applies only to its members and beats general lists."""
        self._read(actor, cid)
        on = _date(on_date, "on_date")
        p = self.db.one(
            "SELECT price_minor FROM products WHERE id=? AND company_id=?",
            (product_id, cid),
        )
        if not p:
            raise NotFound("product")
        mine, best = self._segments_of(actor, cid, customer_id), None
        for it in self.list(
            actor, cid, "price_list_item", None, {"product": product_id}
        ):
            pl = self._load(cid, it["data"]["price_list"])
            d = pl["data"]
            if pl["status"] != "ACTIVE" or not (
                d["valid_from"] <= on and (not d.get("valid_to") or on <= d["valid_to"])
            ):
                continue
            if d.get("segment") and d["segment"] not in mine:
                continue
            key = (bool(d.get("segment")), d["valid_from"])
            if best is None or key > best[0]:
                best = (key, it["data"]["price_minor"], d["name"])
        base = best[1] if best else p["price_minor"]
        promo = max(
            [
                r["data"]["discount_pct"]
                for r in self.list(
                    actor, cid, "promotion", "ACTIVE", {"product": product_id}
                )
                if r["data"]["start_date"] <= on <= r["data"]["end_date"]
            ],
            default=0,
        )
        return {
            "base_minor": p["price_minor"],
            "list_price_minor": base,
            "list": best[2] if best else None,
            "promo_pct": promo,
            "final_minor": round(base * (100 - promo) / 100),
        }

    def _invoice_core(
        self,
        actor,
        cid,
        customer_id,
        date,
        lines,
        discount_request_id=None,
        revenue_account="4000",
    ):
        """Prices each line (list, segment, promotion), applies one APPROVED discount request and posts the AR invoice. Stock leaves through delivery notes."""
        self._human_writer(actor, cid)
        if not isinstance(lines, list) or not lines:
            raise ValidationFailed("lines required")
        total, detail = 0, []
        for ln in lines:
            q = ln.get("qty")
            if isinstance(q, bool) or not isinstance(q, int) or q <= 0:
                raise ValidationFailed("each line needs a positive integer qty")
            px = self.price_for(actor, cid, ln.get("product"), date, customer_id)
            total += px["final_minor"] * q
            detail.append(
                {"product": ln["product"], "qty": q, "unit_minor": px["final_minor"]}
            )
        dr = None
        if discount_request_id:
            dr = self._load(cid, discount_request_id, "discount_request")
            if dr["status"] != "APPROVED" or dr["data"].get("applied_to"):
                raise Conflict("discount request must be APPROVED and unused")
            if dr["data"].get("customer") and dr["data"]["customer"] != customer_id:
                raise ValidationFailed("discount was approved for a different customer")
            total = round(total * (100 - dr["data"]["discount_pct"]) / 100)
        with self.db.tx():
            inv = self.sub.customer_invoice(
                actor, cid, customer_id, date, total, revenue_account, reference=None
            )
            if dr:
                self._save(
                    actor,
                    dr,
                    {**dr["data"], "applied_to": inv},
                    dr["status"],
                    "applied to invoice",
                    "discount_request.applied",
                )
        return {"invoice": inv, "total_minor": total, "lines": detail}

    def _t_credit_assessment(self, actor, cid, r, to, reason):
        if to == "APPROVED" and not any(
            v["status"] == "VERIFIED"
            for v in self.list(
                actor,
                cid,
                "customer_verification",
                None,
                {"customer": r["data"]["customer"]},
            )
        ):
            raise Conflict(
                "customer identity must be VERIFIED (customer_verification) before a credit limit is granted"
            )
        return super()._t_credit_assessment(actor, cid, r, to, reason)

    def create(self, actor, company_id, kind, data):
        rid = super().create(actor, company_id, kind, data)
        if kind == "crm_interaction":
            d = self._load(company_id, rid)["data"]
            if d.get("follow_up_date") and d.get("owner"):
                tid = self._insert(
                    actor,
                    company_id,
                    "task",
                    {
                        "title": "Follow up: " + d["summary"][:60],
                        "assignee": d["owner"],
                        "due_date": d["follow_up_date"],
                        "priority": "MEDIUM",
                    },
                )
                rec = self._load(company_id, rid)
                self._save(
                    actor,
                    rec,
                    {**rec["data"], "task": tid},
                    rec["status"],
                    "follow-up task created",
                    "crm_interaction.task",
                )
        elif kind == "fs_review":
            self._recheck_fs(actor, company_id, rid)
        return rid

    def _t_crm_interaction(self, actor, cid, r, to, reason):
        t = r["data"].get("task")
        if to == "DONE" and t and self._load(cid, t)["status"] == "OPEN":
            self.transition(actor, cid, t, "IN_PROGRESS", _internal=True)
            self.transition(actor, cid, t, "DONE", _internal=True)

    def due_follow_ups(self, actor, cid, as_of):
        self._read(actor, cid)
        return [
            r
            for r in self.list(actor, cid, "crm_interaction", "OPEN")
            if r["data"].get("follow_up_date")
            and r["data"]["follow_up_date"] <= _date(as_of, "as_of")
        ]

    def auto_assign_lead(self, actor, cid, lead_id):
        """SL003/SL007: give a lead to the rep of its territory with the fewest live leads."""
        self._write(actor, cid)
        lead = self._load(cid, lead_id, "lead")
        reps = (
            [
                r["data"]["employee"]
                for r in self.list(
                    actor,
                    cid,
                    "sales_rep",
                    None,
                    {"territory": lead["data"].get("territory")},
                )
            ]
            if lead["data"].get("territory")
            else []
        )
        if not reps:
            raise Conflict("no sales representative covers this lead's territory")
        load = lambda e: sum(
            len(self.list(actor, cid, "lead", s, {"assigned_to": e}))
            for s in ("NEW", "CONTACTED", "QUALIFIED")
        )
        pick = min(reps, key=lambda e: (load(e), e))
        self.update(
            actor, cid, lead_id, {"assigned_to": pick}, "auto-assigned by territory"
        )
        return pick

    def territory_performance(self, actor, cid, period):
        """SL006-SL008: won value per territory (via the owner's sales_rep record) against member targets."""
        self._read(actor, cid)
        by = {}
        for rep in self.list(actor, cid, "sales_rep"):
            t = rep["data"].get("territory") or "UNASSIGNED"
            b = by.setdefault(t, {"reps": 0, "target_minor": 0, "won_minor": 0})
            b["reps"] += 1
            e = rep["data"]["employee"]
            b["target_minor"] += sum(
                x["data"]["target_minor"]
                for x in self.list(
                    actor, cid, "sales_target", None, {"employee": e, "period": period}
                )
            )
            b["won_minor"] += sum(
                o["data"]["value_minor"]
                for o in self.list(actor, cid, "opportunity", "WON", {"owner": e})
                if o["data"].get("won_on", "")[:7] == period
            )
        for b in by.values():
            b["attainment_pct"] = (
                round(100 * b["won_minor"] / b["target_minor"], 1)
                if b["target_minor"]
                else None
            )
        return by

    def sales_dashboard(self, actor, cid, from_date, to_date):
        out = super().sales_dashboard(actor, cid, from_date, to_date)
        out["targets"] = self.target_attainment(
            actor, cid, _date(to_date, "to_date")[:7]
        )
        out["territories"] = self.territory_performance(
            actor, cid, _date(to_date, "to_date")[:7]
        )
        return out

    def customer_360(self, actor, cid, customer_id):
        out = super().customer_360(actor, cid, customer_id)
        f = lambda kind: [
            r
            for r in self.list(actor, cid, kind)
            if r["data"].get("customer") == customer_id
        ]
        out.update(
            verification=f("customer_verification"),
            onboarding=f("customer_onboarding"),
            credit_assessments=f("credit_assessment"),
            segments=sorted(self._segments_of(actor, cid, customer_id)),
            returns=f("sales_return"),
            refunds=f("refund"),
        )
        return out

    # ---- HR: skills, training, discipline, exits, payroll inputs (HR002-HR020, PR-free) --------------------------------------
    def _t_training(self, actor, cid, r, to, reason):
        d = r["data"]
        if to == "COMPLETED" and d.get("skill") and d.get("skill_level"):
            cur = self.list(
                actor,
                cid,
                "skill",
                None,
                {"employee": d["employee"], "skill": d["skill"]},
            )
            if not cur:
                self._insert(
                    actor,
                    cid,
                    "skill",
                    {
                        "employee": d["employee"],
                        "skill": d["skill"],
                        "level": d["skill_level"],
                    },
                )
            elif cur[0]["data"]["level"] < d["skill_level"]:
                self.update(
                    actor,
                    cid,
                    cur[0]["id"],
                    {"level": d["skill_level"]},
                    f"training: {d['title']}",
                )

    def position_fit(self, actor, cid, employee_id, position_id, min_level=3):
        """HR002/HR010: required skills of the job analysis vs the employee's skills matrix, with planned training that closes each gap."""
        self._read(actor, cid)
        ja = self.list(actor, cid, "job_analysis", None, {"position": position_id})
        if not ja:
            raise NotFound("job analysis for that position")
        have = {
            s["data"]["skill"].lower(): s["data"]["level"]
            for s in self.list(actor, cid, "skill", None, {"employee": employee_id})
        }
        planned = {
            t["data"].get("skill", "").lower()
            for t in self.list(
                actor, cid, "training", "PLANNED", {"employee": employee_id}
            )
        }
        gaps = [
            {
                "skill": s,
                "level": have.get(s.lower(), 0),
                "training_planned": s.lower() in planned,
            }
            for s in ja[0]["data"].get("required_skills", [])
            if have.get(s.lower(), 0) < min_level
        ]
        return {"fit": not gaps, "gaps": gaps}

    def _t_disciplinary(self, actor, cid, r, to, reason):
        if to == "DECIDED":
            out = r["data"].get("outcome")
            if not out:
                raise Conflict("record the outcome on the case before it is decided")
            if out == "TERMINATION":
                return {
                    "exit_record": self._insert(
                        actor,
                        cid,
                        "employee_exit",
                        {
                            "employee": r["data"]["employee"],
                            "reason_type": "TERMINATION",
                            "last_day": dt.date.today().isoformat(),
                        },
                    )
                }

    def _t_employee_exit(self, actor, cid, r, to, reason):
        super()._t_employee_exit(actor, cid, r, to, reason)
        if to == "COMPLETED":
            for c in self.list(
                actor,
                cid,
                "employment_contract",
                "ACTIVE",
                {"employee": r["data"]["employee"]},
            ):
                self.transition(
                    actor,
                    cid,
                    c["id"],
                    "TERMINATED",
                    "employee exit completed",
                    _internal=True,
                )
            for lv in self.list(
                actor,
                cid,
                "leave_request",
                "PENDING",
                {"employee": r["data"]["employee"]},
            ):
                self.transition(
                    actor,
                    cid,
                    lv["id"],
                    "CANCELLED",
                    "employee has exited",
                    _internal=True,
                )

    def apply_hr_inputs(self, actor, cid, run_id):
        """Recomputes each DRAFT payroll line from salary + approved overtime - absences - unpaid leave (idempotent; PAYE etc. are kept)."""
        self._human_writer(actor, cid)
        run = self.payroll._run(cid, run_id, ("DRAFT",))
        s, e = run["period_start"], run["period_end"]
        a, b = dt.date.fromisoformat(s), dt.date.fromisoformat(e)
        out = []
        for line in self.payroll._lines(run_id):
            emp = self.db.one(
                "SELECT salary_minor FROM employees WHERE id=?", (line["employee_id"],)
            )
            sal, daily = emp["salary_minor"], emp["salary_minor"] // WORKDAYS
            absent = sum(
                1
                for x in self.list(
                    actor,
                    cid,
                    "attendance",
                    None,
                    {"employee": line["employee_id"], "code": "ABSENT"},
                )
                if s <= x["data"]["date"] <= e
            )
            unpaid = 0
            for lv in self.list(
                actor,
                cid,
                "leave_request",
                "APPROVED",
                {"employee": line["employee_id"], "leave_type": "UNPAID"},
            ):
                lo, hi = (
                    max(a, dt.date.fromisoformat(lv["data"]["start_date"])),
                    min(b, dt.date.fromisoformat(lv["data"]["end_date"])),
                )
                unpaid += _weekdays(lo, hi) if lo <= hi else 0
            weighted = sum(
                o["data"]["hours"] * o["data"].get("rate_multiplier", 1.5)
                for o in self.list(
                    actor,
                    cid,
                    "overtime",
                    "APPROVED",
                    {"employee": line["employee_id"]},
                )
                if s <= o["data"]["date"] <= e
            )
            gross = sal + int(sal / (WORKDAYS * 8) * weighted)
            keep = [
                d
                for d in line["deductions"]
                if d["type"] not in ("ABSENCE", "UNPAID_LEAVE")
            ]
            add = [
                {"type": t, "amount_minor": n * daily}
                for t, n in (("ABSENCE", absent), ("UNPAID_LEAVE", unpaid))
                if n
            ]
            self.payroll.adjust_line(
                actor,
                cid,
                run_id,
                line["employee_id"],
                gross_minor=gross,
                deductions=keep + add,
            )
            out.append(
                {
                    "employee": line["employee_id"],
                    "gross_minor": gross,
                    "absent_days": absent,
                    "unpaid_leave_days": unpaid,
                    "overtime_hours": weighted,
                }
            )
        return out

    def hr_alerts(self, actor, cid, as_of, within_days=30):
        """HR005-HR020: expiring documents and contracts, exited incumbents with no ready successor."""
        self._read(actor, cid)
        t = dt.date.fromisoformat(_date(as_of, "as_of"))
        lim = (t + dt.timedelta(days=within_days)).isoformat()
        docs = [
            x
            for x in self.list(actor, cid, "hr_document")
            if x["data"].get("expiry_date") and x["data"]["expiry_date"] <= lim
        ]
        cons = [
            x
            for x in self.list(actor, cid, "employment_contract", "ACTIVE")
            if x["data"].get("end_date") and x["data"]["end_date"] <= lim
        ]
        exited = {
            x["data"]["employee"]
            for x in self.list(actor, cid, "employee_exit", "COMPLETED")
        }
        risks = [
            s["data"]["position"]
            for s in self.list(actor, cid, "succession_plan")
            if s["data"].get("incumbent") in exited
        ]
        ready = {
            s["data"]["position"]
            for s in self.list(actor, cid, "succession_plan")
            if s["data"]["readiness"] == "READY_NOW"
            and s["data"]["successor"] not in exited
        }
        return {
            "stale_grievances": self.stale_grievances(actor, cid, as_of),
            "documents_expiring": [x["id"] for x in docs],
            "contracts_ending": [x["id"] for x in cons],
            "vacated_positions_without_ready_successor": sorted(
                set(p for p in risks if p not in ready)
            ),
        }

    def employee_file(self, actor, cid, employee_id):
        """HR008: one place for everything held about an employee."""
        self._read(actor, cid)
        if not self.db.one(
            "SELECT 1 FROM employees WHERE id=? AND company_id=?", (employee_id, cid)
        ):
            raise NotFound("employee")
        f = lambda kind, st=None: self.list(
            actor, cid, kind, st, {"employee": employee_id}
        )
        rv = f("performance_review")
        return {
            "records": f("employee_record"),
            "documents": f("hr_document"),
            "contracts": f("employment_contract"),
            "skills": f("skill"),
            "training": f("training"),
            "reviews": rv,
            "leave": f("leave_request"),
            "disciplinary": f("disciplinary"),
            "grievances": f("grievance"),
            "succession": [
                s
                for s in self.list(actor, cid, "succession_plan")
                if employee_id in (s["data"].get("incumbent"), s["data"]["successor"])
            ],
            "avg_review_score": round(
                sum(
                    (
                        r["data"]["quality"]
                        + r["data"]["productivity"]
                        + r["data"]["teamwork"]
                    )
                    / 3
                    for r in rv
                )
                / len(rv),
                2,
            )
            if rv
            else None,
        }

    # ---- policies (EO009) ------------------------------------------------------------------------------------------------
    def _v_policy_ack(self, actor, cid, d, cur):
        if self._load(cid, d["policy"])["status"] != "ACTIVE":
            raise Conflict("only ACTIVE policies can be acknowledged")

    def policy_compliance(self, actor, cid, policy_id):
        self._read(actor, cid)
        done = {
            a["data"]["employee"]
            for a in self.list(actor, cid, "policy_ack", None, {"policy": policy_id})
        }
        rows = self.db.all(
            "SELECT id,name FROM employees WHERE company_id=? AND status='ACTIVE' ORDER BY name",
            (cid,),
        )
        return {
            "acknowledged": len(done),
            "outstanding": [r for r in rows if r["id"] not in done],
        }

    # ---- projects (PM002-PM010) ---------------------------------------------------------------------------------------------
    def _v_project_task(self, actor, cid, d, cur):
        super()._v_project_task(actor, cid, d, cur)
        if d.get("assignee") and not self.list(
            actor,
            cid,
            "project_member",
            None,
            {"project": d["project"], "employee": d["assignee"]},
        ):
            raise Conflict("assignee is not a member of the project team")

    def _v_project_expense(self, actor, cid, d, cur):
        super()._v_project_expense(actor, cid, d, cur)
        spent = sum(
            e["data"]["amount_minor"]
            for e in self.list(
                actor, cid, "project_expense", None, {"project": d["project"]}
            )
        )
        b = self._load(cid, d["project"])["data"]["budget_minor"]
        if spent + d["amount_minor"] > b:
            raise Conflict(
                f"expense would exceed the project budget ({b - spent} remaining)"
            )

    def pay_project_expense(
        self, actor, cid, rid, date, expense_account="6200", bank_account="1000"
    ):
        self._human_writer(actor, cid)
        r = self._in_status(cid, rid, "project_expense", "RECORDED")
        with self.db.tx():
            jid = self.acct._post(
                actor,
                cid,
                _date(date, "date"),
                "Project expense: " + r["data"]["description"],
                [
                    {"account": expense_account, "debit": r["data"]["amount_minor"]},
                    {"account": bank_account, "credit": r["data"]["amount_minor"]},
                ],
                "MANUAL",
                rid,
                None,
            )
            self._finish(actor, cid, rid, "PAID", date, {"journal_id": jid}, "paid")
        return jid

    # ---- organisation structure: cost / profit centres, units, branches (EO004-EO008) ------------------------------------------
    def _paid_in(self, actor, cid, kind, field, value, f, t):
        return sum(
            x["data"]["amount_minor"]
            for x in self.list(actor, cid, kind, "PAID", {field: value})
            if f <= (x["data"].get("paid_on") or x["data"].get("date") or "") <= t
        )

    def cost_centre_report(self, actor, cid, cc, from_date, to_date):
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        c = self._load(cid, cc, "cost_centre")
        spent = self._paid_in(
            actor, cid, "expense_claim", "cost_centre", cc, f, t
        ) + self._paid_in(actor, cid, "project_expense", "cost_centre", cc, f, t)
        b = c["data"].get("budget_minor")
        return {
            "cost_centre": cc,
            "spent_minor": spent,
            "budget_minor": b,
            "remaining_minor": None if b is None else b - spent,
            "over_budget": b is not None and spent > b,
        }

    def _v_expense_claim(self, actor, cid, d, cur):
        super()._v_expense_claim(actor, cid, d, cur)
        if d.get("cost_centre") and not cur:
            c = self._load(cid, d["cost_centre"])
            if c["data"].get("budget_minor") is not None:
                spent = sum(
                    x["data"]["amount_minor"]
                    for st in ("SUBMITTED", "APPROVED", "PAID")
                    for x in self.list(
                        actor, cid, "expense_claim", st, {"cost_centre": c["id"]}
                    )
                )
                if spent + d["amount_minor"] > c["data"]["budget_minor"]:
                    raise Conflict("claim would exceed the cost centre budget")

    def profit_centre_report(self, actor, cid, pc, period):
        c = self._load(cid, pc, "profit_centre")
        won = sum(
            o["data"]["value_minor"]
            for o in self.list(actor, cid, "opportunity", "WON", {"profit_centre": pc})
            if o["data"].get("won_on", "")[:7] == period
        )
        tg = c["data"].get("revenue_target_minor")
        return {
            "profit_centre": pc,
            "won_minor": won,
            "target_minor": tg,
            "attainment_pct": round(100 * won / tg, 1) if tg else None,
        }

    def business_unit_report(self, actor, cid, unit_id, from_date, to_date):
        self._load(cid, unit_id, "business_unit")
        ccs = [
            c["id"]
            for c in self.list(
                actor, cid, "cost_centre", None, {"business_unit": unit_id}
            )
        ]
        pcs = [
            c["id"]
            for c in self.list(
                actor, cid, "profit_centre", None, {"business_unit": unit_id}
            )
        ]
        period = _date(to_date, "to_date")[:7]
        cost = [self.cost_centre_report(actor, cid, c, from_date, to_date) for c in ccs]
        prof = [self.profit_centre_report(actor, cid, p, period) for p in pcs]
        return {
            "cost_centres": len(ccs),
            "profit_centres": len(pcs),
            "spent_minor": sum(x["spent_minor"] for x in cost),
            "won_minor": sum(x["won_minor"] for x in prof),
        }

    def branch_report(self, actor, cid, branch_id):
        self._load(cid, branch_id, "branch")
        f = lambda k: self.list(actor, cid, k, None, {"branch": branch_id})
        whs = f("warehouse")
        return {
            "warehouses": len(whs),
            "stock_units": sum(
                x["qty"] for w in whs for x in self.warehouse_stock(actor, cid, w["id"])
            ),
            "cost_centres": len(f("cost_centre")),
            "profit_centres": len(f("profit_centre")),
        }

    # ---- warehouse traceability: batches (FEFO) and serials on dispatch/return (WH005-WH007) --------------------------------------
    def _v_batch(self, actor, cid, d, cur):
        super()._v_batch(actor, cid, d, cur)
        live = sum(
            b["data"]["qty"]
            for st in ("AVAILABLE", "QUARANTINED")
            for b in self.list(actor, cid, "batch", st, {"product": d["product"]})
            if not (cur and b["id"] == cur["id"])
        )
        if live + d["qty"] > self._stocked(d["product"]):
            raise Conflict(
                "batch quantities would exceed the stock on hand for the product"
            )

    def _on_dispatch_items(self, actor, cid, rid, d, date):
        used = []
        for it in d["items"]:
            p = it["product"]
            batches = [
                self._load(cid, b["id"])
                for b in self.list(actor, cid, "batch", None, {"product": p})
            ]
            if batches:
                usable = sorted(
                    (
                        b
                        for b in batches
                        if b["status"] == "AVAILABLE"
                        and (
                            not b["data"].get("expiry_date")
                            or b["data"]["expiry_date"] >= date
                        )
                    ),
                    key=lambda b: (
                        b["data"].get("expiry_date") or "9999",
                        b["created_at"],
                    ),
                )
                need = it["qty"]
                if sum(b["data"]["qty"] for b in usable) < need:
                    raise Conflict(
                        "not enough unexpired, released batch stock for " + p
                    )
                for b in usable:
                    take = min(need, b["data"]["qty"])
                    if take:
                        left = b["data"]["qty"] - take
                        self._save(
                            actor,
                            b,
                            {**b["data"], "qty": left},
                            b["status"],
                            f"dispatch {d['reference']}",
                            "batch.issue",
                        )
                        if left == 0:
                            self.transition(
                                actor, cid, b["id"], "CONSUMED", _internal=True
                            )
                        used.append(
                            {
                                "batch": b["id"],
                                "batch_no": b["data"]["batch_no"],
                                "qty": take,
                            }
                        )
                        need -= take
                    if not need:
                        break
            if self.list(actor, cid, "serial_number", None, {"product": p}):
                sers = it.get("serials") or []
                if len(sers) != it["qty"] or len(set(sers)) != len(sers):
                    raise ValidationFailed(
                        f"give {it['qty']} distinct serial numbers for serial-tracked product"
                    )
                for s in sers:
                    rec = self.list(
                        actor,
                        cid,
                        "serial_number",
                        "IN_STOCK",
                        {"product": p, "serial": s},
                    )
                    if not rec:
                        raise Conflict(f"serial {s} is not in stock")
                    self.transition(actor, cid, rec[0]["id"], "SOLD", _internal=True)
        if used:
            r = self._load(cid, rid)
            self._save(
                actor,
                r,
                {**r["data"], "batches": used},
                r["status"],
                "batches issued",
                "dispatch.batches",
            )

    def _after_return(self, actor, cid, r, condition):
        s = r["data"].get("serial")
        if s:
            rec = self.list(
                actor,
                cid,
                "serial_number",
                "SOLD",
                {"product": r["data"]["product"], "serial": s},
            )
            if not rec:
                raise Conflict(f"serial {s} was not sold")
            self.transition(actor, cid, rec[0]["id"], "RETURNED", _internal=True)
            self.transition(
                actor,
                cid,
                rec[0]["id"],
                "IN_STOCK" if condition == "RESALEABLE" else "DAMAGED",
                _internal=True,
            )

    # ---- statements and processes ------------------------------------------------------------------------------------------------
    def _recheck_fs(self, actor, cid, rid):
        r = self._load(cid, rid)
        res = self.run_fs_review_checks(
            actor, cid, r["data"]["period_from"], r["data"]["period_to"]
        )
        self._save(
            actor,
            r,
            {**r["data"], "checks": res["checks"], "all_ok": res["all_ok"]},
            r["status"],
            "checks run",
            "fs_review.checks",
        )

    def _t_fs_review(self, actor, cid, r, to, reason):
        if to in ("REVIEWED", "SIGNED_OFF"):
            res = self.run_fs_review_checks(
                actor, cid, r["data"]["period_from"], r["data"]["period_to"]
            )
            if to == "SIGNED_OFF" and not res["all_ok"]:
                raise Conflict(
                    "cannot sign off: "
                    + "; ".join(c["item"] for c in res["checks"] if not c["ok"])
                )
            return {"checks": res["checks"], "all_ok": res["all_ok"]}

    def start_process(self, actor, cid, process_id, subject_ref):
        """EO012/EO014: runs a business process through the workflow engine (definition is created from its steps on first use)."""
        self._write(actor, cid)
        p = self._load(cid, process_id, "business_process")
        if p["status"] != "ACTIVE":
            raise Conflict("process is not ACTIVE")
        wd = next(
            (
                w
                for w in self.list(
                    actor,
                    cid,
                    "workflow_definition",
                    "ACTIVE",
                    {"name": p["data"]["name"]},
                )
            ),
            None,
        )
        if wd is None:
            wid = self._insert(
                actor,
                cid,
                "workflow_definition",
                {
                    "name": p["data"]["name"],
                    "subject": "business_process",
                    "stages": p["data"]["steps"],
                },
            )
            self.transition(actor, cid, wid, "ACTIVE", _internal=True)
        else:
            wid = wd["id"]
        return self._insert(
            actor,
            cid,
            "workflow_instance",
            {"definition": wid, "subject_ref": subject_ref},
        )

    # ---- second wave: recruitment budget, contracts, SKUs, risks, SLA, search (batch 23b) ------------------------------------
    def _v_vacancy(self, actor, cid, d, cur):
        """HR003/BM050: an open vacancy must fit inside the approved position-level workforce plan, if there is one."""
        if not d.get("position"):
            return
        plans = self.list(
            actor, cid, "workforce_plan", "APPROVED", {"position": d["position"]}
        )
        if not plans:
            return
        planned = max(p["data"]["planned_headcount"] for p in plans)
        have = self.db.one(
            "SELECT COUNT(*) n FROM employees WHERE company_id=? AND position_id=? AND status='ACTIVE'",
            (cid, d["position"]),
        )["n"]
        open_heads = sum(
            v["data"]["headcount"]
            for v in self.list(
                actor, cid, "vacancy", "OPEN", {"position": d["position"]}
            )
            if not (cur and v["id"] == cur["id"])
        )
        if have + open_heads + d["headcount"] > planned:
            raise Conflict(
                f"vacancy exceeds the approved workforce plan ({planned} planned, {have} in post, {open_heads} already advertised)"
            )

    def _v_dispatch(self, actor, cid, d, cur):
        """WH004: dispatch lines may name a SKU code or barcode instead of a product id."""
        for it in d["items"] if isinstance(d.get("items"), list) else []:
            if (
                isinstance(it, dict)
                and not it.get("product")
                and (it.get("sku") or it.get("barcode"))
            ):
                hit = next(
                    (
                        s
                        for s in self.list(actor, cid, "sku")
                        if s["data"]["sku_code"] == it.get("sku")
                        or (
                            it.get("barcode")
                            and s["data"].get("barcode") == it["barcode"]
                        )
                    ),
                    None,
                )
                if not hit:
                    raise NotFound("SKU")
                it["product"] = hit["data"]["product"]
        super()._v_dispatch(actor, cid, d, cur)

    def find_sku(self, actor, cid, code):
        self._read(actor, cid)
        hit = next(
            (
                s
                for s in self.list(actor, cid, "sku")
                if code in (s["data"]["sku_code"], s["data"].get("barcode"))
            ),
            None,
        )
        if not hit:
            raise NotFound("SKU")
        return {
            **hit["data"],
            "id": hit["id"],
            "stock_qty": self._stocked(hit["data"]["product"]),
        }

    def _customer_contract_gate(self, actor, cid, customer_id, date):
        cs = self.list(actor, cid, "customer_contract", None, {"customer": customer_id})
        if cs and not any(
            c["status"] == "ACTIVE"
            and c["data"]["start_date"] <= date <= c["data"]["end_date"]
            for c in cs
        ):
            raise Conflict(
                "customer has contracts but none is ACTIVE on the invoice date"
            )

    def invoice_from_prices(
        self,
        actor,
        cid,
        customer_id,
        date,
        lines,
        discount_request_id=None,
        revenue_account="4000",
    ):
        self._customer_contract_gate(actor, cid, customer_id, _date(date, "date"))
        return self._invoice_core(
            actor, cid, customer_id, date, lines, discount_request_id, revenue_account
        )

    def _t_customer_onboarding(self, actor, cid, r, to, reason):
        super()._t_customer_onboarding(actor, cid, r, to, reason)
        if to == "COMPLETED" and not any(
            v["status"] == "VERIFIED"
            for v in self.list(
                actor,
                cid,
                "customer_verification",
                None,
                {"customer": r["data"]["customer"]},
            )
        ):
            raise Conflict(
                "onboarding cannot complete until the customer's identity is VERIFIED"
            )

    def _t_project(self, actor, cid, r, to, reason):
        super()._t_project(actor, cid, r, to, reason)
        if to == "CLOSED":
            if self.list(actor, cid, "milestone", "PENDING", {"project": r["id"]}):
                raise Conflict("milestone(s) still pending")
            if self.list(
                actor, cid, "project_expense", "RECORDED", {"project": r["id"]}
            ):
                raise Conflict("unpaid project expenses must be paid before closing")
            live = [
                x
                for st in ("IDENTIFIED", "MITIGATING")
                for x in self.list(actor, cid, "risk", st, {"project": r["id"]})
            ]
            if live:
                raise Conflict(
                    f"{len(live)} project risk(s) are still open (accept or close them first)"
                )

    def project_status(self, actor, cid, project_id):
        """PM008/PM009: budget, spend, tasks, milestones and risk exposure for a status report."""
        self._read(actor, cid)
        p = self._load(cid, project_id, "project")
        f = lambda k, st=None: self.list(actor, cid, k, st, {"project": project_id})
        spent = sum(e["data"]["amount_minor"] for e in f("project_expense"))
        risks = [x for x in f("risk") if x["status"] in ("IDENTIFIED", "MITIGATING")]
        return {
            "budget_minor": p["data"]["budget_minor"],
            "spent_minor": spent,
            "tasks_done": len(f("project_task", "DONE")),
            "tasks_total": len(f("project_task")),
            "milestones_pending": len(f("milestone", "PENDING")),
            "open_risks": len(risks),
            "risk_exposure": sum(
                x["data"]["likelihood"] * x["data"]["impact"] for x in risks
            ),
        }

    def service_request_sla(self, actor, cid, as_of):
        """EO017: per receiving department, open requests, oldest age and how many are past the tightest escalation rule."""
        self._read(actor, cid)
        now = dt.datetime.fromisoformat(as_of)
        limit = min(
            (
                r["data"]["after_hours"]
                for r in self.list(
                    actor,
                    cid,
                    "escalation_rule",
                    "ACTIVE",
                    {"subject": "SERVICE_REQUEST"},
                )
            ),
            default=None,
        )
        out = {}
        for r in self.list(actor, cid, "service_request"):
            if r["status"] in ("RESOLVED", "CLOSED"):
                continue
            age = (
                now - dt.datetime.fromisoformat(r["created_at"]).replace(tzinfo=None)
            ).total_seconds() / 3600
            b = out.setdefault(
                r["data"]["to_department"],
                {"open": 0, "oldest_hours": 0, "breached": 0},
            )
            b["open"] += 1
            b["oldest_hours"] = max(b["oldest_hours"], int(age))
            b["breached"] += bool(limit is not None and age >= limit)
        return out

    SEARCH_KINDS = (
        "document",
        "announcement",
        "channel_post",
        "meeting",
        "policy",
        "memo",
        "business_letter",
        "business_email",
        "report_doc",
        "action_item",
        "decision",
    )

    def search_company(self, actor, cid, q):
        """DM001/DM007/CO002/CO003/CO009: one search across documents, announcements, channel posts, meeting minutes, policies and letters."""
        self._read(actor, cid)
        if not isinstance(q, str) or len(q.strip()) < 2:
            raise ValidationFailed("query must be at least 2 characters")
        q, out = q.strip().lower(), []
        for k in self.SEARCH_KINDS:
            for r in self.list(actor, cid, k):
                text = " ".join(
                    x
                    if isinstance(x, str)
                    else " ".join(map(str, x))
                    if isinstance(x, list)
                    else ""
                    for x in r["data"].values()
                ).lower()
                if q in text:
                    out.append(
                        {
                            "id": r["id"],
                            "kind": k,
                            "title": r["data"].get("title")
                            or r["data"].get("subject")
                            or r["data"].get("description")
                            or k,
                            "status": r["status"],
                        }
                    )
        return out

    def campaign_results(self, actor, cid, campaign_id):
        """BM040: leads a campaign produced, how many became WON opportunities, and the value."""
        self._read(actor, cid)
        c = self._load(cid, campaign_id, "campaign")
        leads = self.list(actor, cid, "lead", None, {"campaign": campaign_id})
        won = [
            o
            for o in self.list(actor, cid, "opportunity", "WON")
            if o["data"].get("lead") in {l["id"] for l in leads}
        ]
        v = sum(o["data"]["value_minor"] for o in won)
        return {
            "campaign": c["data"].get("name") or c["data"].get("title"),
            "leads": len(leads),
            "won": len(won),
            "won_minor": v,
        }

    # ---- warehouse locations and bins (WH002, WH003) ----------------------------------------------------------------------------
    def _bin_wh(self, cid, bin_id):
        b = self._load(cid, bin_id, "wh_bin")
        return b, self._load(cid, b["data"]["location"])["data"]["warehouse"]

    def _binned(self, cid, wid, pid):
        return self.db.one(
            "SELECT COALESCE(SUM(bs.qty),0) q FROM wh_bin_stock bs JOIN ent_records b ON b.id=bs.bin_id JOIN ent_records l ON l.id=json_extract(b.data,'$.location')"
            " WHERE bs.company_id=? AND bs.product_id=? AND json_extract(l.data,'$.warehouse')=?",
            (cid, pid, wid),
        )["q"]

    def _wh_add(self, cid, wid, pid, delta):
        super()._wh_add(cid, wid, pid, delta)
        if delta < 0 and self._wh_qty(wid, pid) < self._binned(cid, wid, pid):
            raise Conflict(
                "the remaining stock is held in bins; take it out of its bin first"
            )

    def bin_put(self, actor, cid, bin_id, product_id, qty):
        """Puts warehouse stock into a bin, respecting the bin's capacity."""
        self._human_writer(actor, cid)
        self._pos(qty)
        b, wid = self._bin_wh(cid, bin_id)
        if qty > self._wh_qty(wid, product_id) - self._binned(cid, wid, product_id):
            raise Conflict("that quantity is not available un-binned in the warehouse")
        cap = b["data"].get("capacity_units")
        used = self.db.one(
            "SELECT COALESCE(SUM(qty),0) q FROM wh_bin_stock WHERE bin_id=?", (bin_id,)
        )["q"]
        if cap is not None and used + qty > cap:
            raise Conflict(f"bin capacity is {cap}; {cap - used} free")
        self.db.run(
            "INSERT INTO wh_bin_stock(company_id,bin_id,product_id,qty) VALUES(?,?,?,?) ON CONFLICT(bin_id,product_id) DO UPDATE SET qty=qty+?",
            (cid, bin_id, product_id, qty, qty),
        )

    def bin_take(self, actor, cid, bin_id, product_id, qty):
        self._human_writer(actor, cid)
        self._pos(qty)
        self._bin_wh(cid, bin_id)
        have = self.db.one(
            "SELECT qty FROM wh_bin_stock WHERE bin_id=? AND product_id=?",
            (bin_id, product_id),
        )
        if not have or have["qty"] < qty:
            raise Conflict("the bin does not hold that quantity")
        self.db.run(
            "UPDATE wh_bin_stock SET qty=qty-? WHERE bin_id=? AND product_id=?",
            (qty, bin_id, product_id),
        )

    def bin_contents(self, actor, cid, bin_id):
        self._read(actor, cid)
        return self.db.all(
            "SELECT product_id,qty FROM wh_bin_stock WHERE bin_id=? AND qty>0",
            (bin_id,),
        )

    # ---- complaints, performance, meetings, documents, hiring, grievances -------------------------------------------------------------
    def resolve_complaint(
        self, actor, cid, complaint_id, resolution, refund_amount_minor=None
    ):
        """BM014: resolving logs a CRM interaction on the customer and, if compensation is due, raises a PENDING refund request."""
        self._write(actor, cid)
        c = self._load(cid, complaint_id, "complaint")
        if c["status"] != "INVESTIGATING":
            raise Conflict("only complaints under investigation can be resolved")
        if not (isinstance(resolution, str) and resolution.strip()):
            raise ValidationFailed("resolution is required")
        d, refund = c["data"], None
        with self.db.tx():
            if refund_amount_minor:
                if not d.get("customer"):
                    raise ValidationFailed(
                        "a refund needs the complaint to name a customer"
                    )
                refund = self._insert(
                    actor,
                    cid,
                    "refund",
                    {
                        "customer": d["customer"],
                        "amount_minor": refund_amount_minor,
                        "reason": "Complaint: " + resolution.strip()[:200],
                        "method": "BANK",
                    },
                )
            if d.get("customer"):
                self._insert(
                    actor,
                    cid,
                    "crm_interaction",
                    {
                        "customer": d["customer"],
                        "channel": "OTHER",
                        "summary": "Complaint resolved: " + resolution.strip()[:200],
                        "date": dt.date.today().isoformat(),
                    },
                )
            self.transition(
                actor, cid, complaint_id, "RESOLVED", resolution, _internal=True
            )
            rec = self._load(cid, complaint_id)
            self._save(
                actor,
                rec,
                {
                    **rec["data"],
                    "resolution": resolution.strip(),
                    **({"refund": refund} if refund else {}),
                },
                rec["status"],
                "resolution recorded",
                "complaint.resolution",
            )
        return refund

    def _t_performance_review(self, actor, cid, r, to, reason):
        """A submitted review with a dimension below 3 plans a training for the weakest one (once)."""
        d = r["data"]
        if to == "SUBMITTED":
            dims = {k: d[k] for k in ("quality", "productivity", "teamwork")}
            k, v = min(dims.items(), key=lambda kv: (kv[1], kv[0]))
            if v < 3:
                tid = self._insert(
                    actor,
                    cid,
                    "training",
                    {
                        "title": f"Improve {k} ({d['period']})",
                        "employee": d["employee"],
                        "date": (dt.date.today() + dt.timedelta(days=30)).isoformat(),
                        "hours": 8,
                        "skill": k,
                        "skill_level": 3,
                    },
                )
                return {"training_planned": tid}

    def _t_meeting(self, actor, cid, r, to, reason):
        if to == "HELD" and not r["data"].get("minutes"):
            raise Conflict("record the minutes before marking the meeting held")

    def open_actions(self, actor, cid, as_of):
        self._read(actor, cid)
        t = _date(as_of, "as_of")
        rows = self.list(actor, cid, "action_item", "OPEN")
        return {
            "open": len(rows),
            "overdue": [x["id"] for x in rows if x["data"]["due_date"] < t],
        }

    def _v_document(self, actor, cid, d, cur):
        if d.get("linked_record"):
            self._load(cid, d["linked_record"])

    def documents_for(self, actor, cid, record_id):
        self._read(actor, cid)
        return [
            x
            for x in self.list(actor, cid, "document")
            if x["data"].get("linked_record") == record_id
        ]

    def disposal_due(self, actor, cid, as_of):
        """DM002: ARCHIVED documents whose category retention period has run out."""
        self._read(actor, cid)
        t = dt.date.fromisoformat(_date(as_of, "as_of"))
        out = []
        for doc in self.list(actor, cid, "document", "ARCHIVED"):
            yrs = self._load(cid, doc["data"]["category"])["data"].get(
                "retention_years"
            )
            arch = doc["updated_at"][:10]
            if yrs is not None and t >= dt.date.fromisoformat(arch).replace(
                year=dt.date.fromisoformat(arch).year + yrs
            ):
                out.append(doc["id"])
        return out

    def dispose_document(self, actor, cid, doc_id, as_of):
        self._write(actor, cid)
        if doc_id not in self.disposal_due(actor, cid, as_of):
            raise Conflict(
                "retention period has not run out (or the document is not ARCHIVED)"
            )
        self.transition(
            actor, cid, doc_id, "DISPOSED", effective_date=as_of, _internal=True
        )

    def vacancy_pipeline(self, actor, cid, vacancy_id):
        self._read(actor, cid)
        cs = self.list(actor, cid, "candidate", None, {"vacancy": vacancy_id})
        by = {}
        for c in cs:
            by[c["status"]] = by.get(c["status"], 0) + 1
        iv = self.list(actor, cid, "interview")
        scores = [
            (
                i["data"]["technical"]
                + i["data"]["communication"]
                + i["data"]["cultural_fit"]
            )
            / 3
            for i in iv
            if i["data"]["candidate"] in {c["id"] for c in cs}
        ]
        return {
            "by_status": by,
            "interviews": len(scores),
            "avg_interview_score": round(sum(scores) / len(scores), 2)
            if scores
            else None,
        }

    def _t_offer(self, actor, cid, r, to, reason):
        out = super()._t_offer(actor, cid, r, to, reason)
        if (
            to == "ACCEPTED"
        ):  # the hire fills the vacancy: everyone still in the pipeline is closed out
            cand = self._load(cid, r["data"]["candidate"])
            vac = cand["data"]["vacancy"]
            for c in self.list(actor, cid, "candidate", None, {"vacancy": vac}):
                if c["id"] != cand["id"] and c["status"] in (
                    "APPLIED",
                    "SHORTLISTED",
                    "INTERVIEWED",
                    "OFFERED",
                ):
                    self.transition(
                        actor,
                        cid,
                        c["id"],
                        "REJECTED",
                        "vacancy filled",
                        _internal=True,
                    )
            if self._load(cid, vac)["status"] == "OPEN":
                self.transition(actor, cid, vac, "FILLED", _internal=True)
        return out

    def _t_grievance(self, actor, cid, r, to, reason):
        if to == "ESCALATED" and r["data"].get("employee_against"):
            return {
                "disciplinary": self._insert(
                    actor,
                    cid,
                    "disciplinary",
                    {
                        "employee": r["data"]["employee_against"],
                        "allegation": "Escalated grievance: "
                        + r["data"]["subject"][:120],
                    },
                )
            }

    def stale_grievances(self, actor, cid, as_of, days=14):
        self._read(actor, cid)
        t = dt.datetime.fromisoformat(_date(as_of, "as_of") + "T00:00:00")
        return [
            g["id"]
            for g in self.list(actor, cid, "grievance")
            if g["status"] in ("FILED", "ACKNOWLEDGED", "INVESTIGATING", "ESCALATED")
            and (
                t - dt.datetime.fromisoformat(g["created_at"]).replace(tzinfo=None)
            ).days
            >= days
        ]

    def sync_calendar_tasks(self, actor, cid, as_of, within_days=7):
        """EO018: turns calendar events happening within the window into tasks (once each)."""
        self._write(actor, cid)
        t = dt.date.fromisoformat(_date(as_of, "as_of"))
        lim = (t + dt.timedelta(days=within_days)).isoformat()
        have = {x["data"].get("title") for x in self.list(actor, cid, "task")}
        return [
            self._insert(
                actor,
                cid,
                "task",
                {
                    "title": "Calendar: " + e["data"]["title"],
                    "due_date": e["data"]["date"],
                    "priority": "MEDIUM",
                },
            )
            for e in self.list(actor, cid, "calendar_event")
            if t.isoformat() <= e["data"]["date"] <= lim
            and "Calendar: " + e["data"]["title"] not in have
        ]

    def continuity_readiness(self, actor, cid, as_of, max_age_days=365):
        """EO020: per continuity plan, is there a recent drill and did recovery meet the plan's RTO?"""
        t = dt.date.fromisoformat(_date(as_of, "as_of"))
        out = []
        for p in self.list(actor, cid, "continuity_plan", "ACTIVE"):
            drills = sorted(
                self.list(actor, cid, "continuity_drill", None, {"plan": p["id"]}),
                key=lambda r: r["data"]["drill_date"],
            )
            last = drills[-1]["data"] if drills else None
            if not last:
                state = "NEVER_TESTED"
            elif (t - dt.date.fromisoformat(last["drill_date"])).days > int(
                max_age_days
            ):
                state = "OVERDUE"
            elif not last.get("met_rto"):
                state = "RTO_MISSED"
            else:
                state = "READY"
            out.append(
                {
                    "plan": p["data"]["name"],
                    "critical_function": p["data"]["critical_function"],
                    "rto_hours": p["data"]["rto_hours"],
                    "drills": len(drills),
                    "last_drill": last["drill_date"] if last else None,
                    "last_recovery_hours": last["actual_recovery_hours"]
                    if last
                    else None,
                    "state": state,
                }
            )
        return {
            "as_of": as_of,
            "plans": out,
            "ready": sum(1 for x in out if x["state"] == "READY"),
            "not_ready": sum(1 for x in out if x["state"] != "READY"),
        }

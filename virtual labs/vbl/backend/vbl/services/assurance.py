"""Audit & assurance (AU001-AU015).

An engagement (AU001 planning, AU011 internal-vs-external via `type`) moves PLANNING -> FIELDWORK -> COMPLETE.
Everything filed against it -- objectives, risk entries (AU003, and AU012 fraud risk via the fraud-triangle
helper), evidence, samples, working papers, findings, recommendations, follow-ups, control tests, substantive
tests, trail reviews -- is an immutable historical record, like every other audit-trail table in this codebase;
only the engagement's own status is ever updated, and only through the two transition methods below.

Where real company data exists, these pull from it rather than taking a client-supplied figure: materiality
(AU004) is a percentage of a real P&L/balance-sheet benchmark for the engagement's period; sampling (AU006) draws
its population from real journal_lines for an account and period; substantive testing (AU014) compares a tested
figure against the account's real ledger balance, evaluated against the engagement's own materiality; audit trail
review (AU015) is a thin wrapper around the platform's own hash-chain verification and ledger integrity checker,
not a reimplementation of either. Risk assessment (AU003), control testing (AU013), and the decision-support
parts of a scenario (fraud triangle scoring, sample selection) necessarily take scenario/judgement inputs -- there
is no "real" risk rating or control-testing outcome to look up.
"""

import json, random
from ..audit import record, verify_chain
from ..db import dumps, now
from ..errors import Conflict, NotFound, ValidationFailed
from ..security import require
from .accounting import _amount, _date

BENCHMARKS = ("REVENUE", "TOTAL_ASSETS", "NET_PROFIT")


def _score_level(score, low_max, medium_max):
    return "LOW" if score <= low_max else "MEDIUM" if score <= medium_max else "HIGH"


class AssuranceService:
    def __init__(self, db, company_service, accounting):
        self.db = db
        self.companies = company_service
        self.acct = accounting

    def _co(self, actor, company_id, write=False):
        require(actor, "assurance.perform" if write else "assurance.read")
        return self.companies._company(actor, company_id, write=write)

    def _engagement(self, company_id, engagement_id):
        e = self.db.one(
            "SELECT * FROM audit_engagements WHERE id=? AND company_id=?",
            (engagement_id, company_id),
        )
        if not e:
            raise NotFound("engagement")
        return e

    def _fieldwork(self, company_id, engagement_id):
        e = self._engagement(company_id, engagement_id)
        if e["status"] == "COMPLETE":
            raise Conflict("engagement is already closed")
        return e

    # ---- AU001 audit planning / AU011 internal audit scenario (type=INTERNAL) ---------------------------------
    def create_engagement(
        self, actor, company_id, type_, period_start, period_end, scope
    ):
        self._co(actor, company_id, write=True)
        if type_ not in ("EXTERNAL", "INTERNAL"):
            raise ValidationFailed("type must be EXTERNAL or INTERNAL")
        if not isinstance(scope, str) or not scope.strip():
            raise ValidationFailed("scope is required")
        s, e = _date(period_start, "period_start"), _date(period_end, "period_end")
        if s > e:
            raise ValidationFailed("period_start must not be after period_end")
        with self.db.tx():
            eid = self.db.insert(
                "audit_engagements",
                institution_id=actor.institution_id,
                company_id=company_id,
                type=type_,
                period_start=s,
                period_end=e,
                scope=scope.strip(),
                status="PLANNING",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.engagement.create",
                "audit_engagement",
                eid,
                {"type": type_, "period": [s, e]},
            )
            return eid

    def get_engagement(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        return self._engagement(company_id, engagement_id)

    def list_engagements(self, actor, company_id, status=None):
        self._co(actor, company_id)
        q, a = "SELECT * FROM audit_engagements WHERE company_id=?", [company_id]
        if status:
            q += " AND status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY period_start", a)

    def start_fieldwork(self, actor, company_id, engagement_id):
        self._co(actor, company_id, write=True)
        with self.db.tx():
            e = self._engagement(company_id, engagement_id)
            if e["status"] != "PLANNING":
                raise Conflict("engagement is not in planning")
            self.db.run(
                "UPDATE audit_engagements SET status='FIELDWORK' WHERE id=?",
                (engagement_id,),
            )
            record(
                self.db,
                actor,
                "assurance.engagement.start_fieldwork",
                "audit_engagement",
                engagement_id,
            )

    def close_engagement(self, actor, company_id, engagement_id):
        """Requires assurance.manage (trainer/institution admin), the same sign-off gate as payroll/budget
        approval elsewhere -- and at least one working paper on file, so an engagement can't be concluded with
        no documentation at all."""
        require(actor, "assurance.manage")
        self._co(actor, company_id, write=True)
        with self.db.tx():
            e = self._engagement(company_id, engagement_id)
            if e["status"] == "COMPLETE":
                raise Conflict("engagement is already closed")
            if not self.db.one(
                "SELECT 1 FROM audit_working_papers WHERE engagement_id=?",
                (engagement_id,),
            ):
                raise ValidationFailed(
                    "cannot close an engagement with no working papers on file"
                )
            self.db.run(
                "UPDATE audit_engagements SET status='COMPLETE', closed_by=?, closed_at=? WHERE id=?",
                (actor.user_id, now(), engagement_id),
            )
            record(
                self.db,
                actor,
                "assurance.engagement.close",
                "audit_engagement",
                engagement_id,
            )

    # ---- AU002 audit objectives -------------------------------------------------------------------------------
    def add_objective(self, actor, company_id, engagement_id, description):
        self._co(actor, company_id, write=True)
        if not isinstance(description, str) or not description.strip():
            raise ValidationFailed("description is required")
        with self.db.tx():
            self._fieldwork(company_id, engagement_id)
            oid = self.db.insert(
                "audit_objectives",
                engagement_id=engagement_id,
                description=description.strip(),
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.objective.add",
                "audit_objective",
                oid,
                {"engagement_id": engagement_id},
            )
            return oid

    def list_objectives(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        return self.db.all(
            "SELECT * FROM audit_objectives WHERE engagement_id=? ORDER BY created_at",
            (engagement_id,),
        )

    # ---- AU003 audit risk assessment / AU012 fraud risk scenario -----------------------------------------------
    def assess_risk(
        self, actor, company_id, engagement_id, area, category, likelihood, impact
    ):
        self._co(actor, company_id, write=True)
        if category not in ("FINANCIAL", "OPERATIONAL", "COMPLIANCE", "FRAUD"):
            raise ValidationFailed(
                "category must be FINANCIAL, OPERATIONAL, COMPLIANCE or FRAUD"
            )
        if not isinstance(area, str) or not area.strip():
            raise ValidationFailed("area is required")
        for v, label in ((likelihood, "likelihood"), (impact, "impact")):
            if isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= 5:
                raise ValidationFailed(f"{label} must be an integer between 1 and 5")
        score = likelihood * impact
        level = _score_level(
            score, 8, 15
        )  # 1-25 scale: <=8 LOW, 9-15 MEDIUM, >=16 HIGH
        with self.db.tx():
            self._fieldwork(company_id, engagement_id)
            rid = self.db.insert(
                "audit_risks",
                engagement_id=engagement_id,
                area=area.strip(),
                category=category,
                likelihood=likelihood,
                impact=impact,
                score=score,
                level=level,
                detail=None,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.risk.assess",
                "audit_risk",
                rid,
                {"area": area, "category": category, "score": score, "level": level},
            )
            return {"risk_id": rid, "score": score, "level": level}

    def assess_fraud_risk(
        self,
        actor,
        company_id,
        engagement_id,
        area,
        pressure,
        opportunity,
        rationalization,
    ):
        """The classic fraud triangle: each factor scored 1-5; summed score (3-15) bands to a level."""
        self._co(actor, company_id, write=True)
        if not isinstance(area, str) or not area.strip():
            raise ValidationFailed("area is required")
        for v, label in (
            (pressure, "pressure"),
            (opportunity, "opportunity"),
            (rationalization, "rationalization"),
        ):
            if isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= 5:
                raise ValidationFailed(f"{label} must be an integer between 1 and 5")
        score = pressure + opportunity + rationalization
        level = _score_level(
            score, 6, 10
        )  # 3-15 scale: <=6 LOW, 7-10 MEDIUM, >=11 HIGH
        detail = dumps(
            {
                "pressure": pressure,
                "opportunity": opportunity,
                "rationalization": rationalization,
            }
        )
        with self.db.tx():
            self._fieldwork(company_id, engagement_id)
            rid = self.db.insert(
                "audit_risks",
                engagement_id=engagement_id,
                area=area.strip(),
                category="FRAUD",
                likelihood=None,
                impact=None,
                score=score,
                level=level,
                detail=detail,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.risk.assess_fraud",
                "audit_risk",
                rid,
                {"area": area, "score": score, "level": level},
            )
            return {
                "risk_id": rid,
                "score": score,
                "level": level,
                "factors": {
                    "pressure": pressure,
                    "opportunity": opportunity,
                    "rationalization": rationalization,
                },
            }

    def list_risks(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        rows = self.db.all(
            "SELECT * FROM audit_risks WHERE engagement_id=? ORDER BY score DESC",
            (engagement_id,),
        )
        for r in rows:
            if r["detail"]:
                r["detail"] = json.loads(r["detail"])
        return rows

    # ---- AU004 materiality simulation -------------------------------------------------------------------------
    def compute_materiality(
        self,
        actor,
        company_id,
        engagement_id,
        benchmark,
        percentage_bp,
        performance_pct_bp=7500,
        trivial_pct_bp=500,
    ):
        self._co(actor, company_id)
        if benchmark not in BENCHMARKS:
            raise ValidationFailed(f"benchmark must be one of {', '.join(BENCHMARKS)}")
        for v, label in (
            (percentage_bp, "percentage_bp"),
            (performance_pct_bp, "performance_pct_bp"),
            (trivial_pct_bp, "trivial_pct_bp"),
        ):
            if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= 10000:
                raise ValidationFailed(
                    f"{label} must be an integer between 0 and 10000 (hundredths of a percent)"
                )
        with self.db.tx():
            e = self._fieldwork(company_id, engagement_id)
            if benchmark == "TOTAL_ASSETS":
                value = self.acct.balance_sheet(actor, company_id, e["period_end"])[
                    "total_assets_minor"
                ]
            else:
                pl = self.acct.profit_and_loss(
                    actor, company_id, e["period_start"], e["period_end"]
                )
                value = (
                    pl["total_revenue_minor"]
                    if benchmark == "REVENUE"
                    else pl["net_profit_minor"]
                )
            if value <= 0:
                raise ValidationFailed(
                    f"{benchmark} for the period is not positive; choose a different benchmark"
                )
            materiality = value * percentage_bp // 10000
            performance = materiality * performance_pct_bp // 10000
            trivial = materiality * trivial_pct_bp // 10000
            mid = self.db.insert(
                "audit_materiality",
                engagement_id=engagement_id,
                benchmark=benchmark,
                benchmark_value_minor=value,
                percentage_bp=percentage_bp,
                materiality_minor=materiality,
                performance_materiality_minor=performance,
                trivial_threshold_minor=trivial,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.materiality.compute",
                "audit_materiality",
                mid,
                {
                    "benchmark": benchmark,
                    "value_minor": value,
                    "materiality_minor": materiality,
                },
            )
            return {
                "materiality_id": mid,
                "benchmark": benchmark,
                "benchmark_value_minor": value,
                "materiality_minor": materiality,
                "performance_materiality_minor": performance,
                "trivial_threshold_minor": trivial,
            }

    def _latest_materiality(self, engagement_id):
        return self.db.one(
            "SELECT * FROM audit_materiality WHERE engagement_id=? ORDER BY created_at DESC LIMIT 1",
            (engagement_id,),
        )

    def get_materiality(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        m = self._latest_materiality(engagement_id)
        if not m:
            raise NotFound("materiality has not been computed for this engagement yet")
        return m

    # ---- AU005 audit evidence ----------------------------------------------------------------------------------
    def add_evidence(
        self, actor, company_id, engagement_id, description, source, obtained_at
    ):
        self._co(actor, company_id, write=True)
        if not isinstance(description, str) or not description.strip():
            raise ValidationFailed("description is required")
        if not isinstance(source, str) or not source.strip():
            raise ValidationFailed("source is required")
        d = _date(obtained_at, "obtained_at")
        with self.db.tx():
            self._fieldwork(company_id, engagement_id)
            eid = self.db.insert(
                "audit_evidence",
                engagement_id=engagement_id,
                description=description.strip(),
                source=source.strip(),
                obtained_at=d,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.evidence.add",
                "audit_evidence",
                eid,
                {"engagement_id": engagement_id, "source": source},
            )
            return eid

    def list_evidence(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        return self.db.all(
            "SELECT * FROM audit_evidence WHERE engagement_id=? ORDER BY obtained_at",
            (engagement_id,),
        )

    # ---- AU006 audit sampling ----------------------------------------------------------------------------------
    def sample_transactions(
        self,
        actor,
        company_id,
        engagement_id,
        account_code,
        method,
        sample_size,
        seed=None,
    ):
        """Population is every journal line actually posted to account_code within the engagement's period --
        never a client-supplied list -- so a selected sample always traces back to real journals."""
        self._co(actor, company_id, write=True)
        if method not in ("RANDOM", "SYSTEMATIC"):
            raise ValidationFailed("method must be RANDOM or SYSTEMATIC")
        if (
            isinstance(sample_size, bool)
            or not isinstance(sample_size, int)
            or sample_size <= 0
        ):
            raise ValidationFailed("sample_size must be a positive integer")
        seed = seed if seed is not None else 0
        if isinstance(seed, bool) or not isinstance(seed, int):
            raise ValidationFailed("seed must be an integer")
        with self.db.tx():
            e = self._fieldwork(company_id, engagement_id)
            acct = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(account_code)),
            )
            if not acct:
                raise ValidationFailed(f"unknown account {account_code!r}")
            population = self.db.all(
                "SELECT j.id journal_id,j.number,j.date,l.debit_minor,l.credit_minor FROM journal_lines l"
                " JOIN journals j ON j.id=l.journal_id WHERE l.account_id=? AND j.date>=? AND j.date<=? ORDER BY j.number",
                (acct["id"], e["period_start"], e["period_end"]),
            )
            if sample_size > len(population):
                raise ValidationFailed(
                    f"sample_size ({sample_size}) exceeds the population ({len(population)})"
                )
            rng = random.Random(seed)
            if method == "RANDOM":
                chosen = rng.sample(population, sample_size)
            else:
                interval = len(population) // sample_size
                start = rng.randrange(interval) if interval else 0
                chosen = [
                    population[start + i * interval]
                    for i in range(sample_size)
                    if start + i * interval < len(population)
                ]
            items = [
                {
                    "journal_id": c["journal_id"],
                    "number": c["number"],
                    "date": c["date"],
                    "amount_minor": c["debit_minor"] or c["credit_minor"],
                }
                for c in chosen
            ]
            sid = self.db.insert(
                "audit_samples",
                engagement_id=engagement_id,
                account_code=acct["code"],
                method=method,
                population_size=len(population),
                sample_size=len(items),
                seed=seed,
                items=dumps(items),
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.sample.draw",
                "audit_sample",
                sid,
                {
                    "account": acct["code"],
                    "method": method,
                    "population_size": len(population),
                    "sample_size": len(items),
                },
            )
            return {
                "sample_id": sid,
                "population_size": len(population),
                "items": items,
            }

    def get_sample(self, actor, company_id, engagement_id, sample_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        s = self.db.one(
            "SELECT * FROM audit_samples WHERE id=? AND engagement_id=?",
            (sample_id, engagement_id),
        )
        if not s:
            raise NotFound("sample")
        s["items"] = json.loads(s["items"])
        return s

    # ---- AU007 audit working papers -----------------------------------------------------------------------------
    def add_working_paper(self, actor, company_id, engagement_id, ref, title, content):
        self._co(actor, company_id, write=True)
        if not all(isinstance(x, str) and x.strip() for x in (ref, title, content)):
            raise ValidationFailed("ref, title and content are all required")
        with self.db.tx():
            self._fieldwork(company_id, engagement_id)
            if self.db.one(
                "SELECT id FROM audit_working_papers WHERE engagement_id=? AND ref=?",
                (engagement_id, ref.strip()),
            ):
                raise Conflict(
                    f"working paper {ref!r} already exists on this engagement"
                )
            wid = self.db.insert(
                "audit_working_papers",
                engagement_id=engagement_id,
                ref=ref.strip(),
                title=title.strip(),
                content=content.strip(),
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.working_paper.file",
                "audit_working_paper",
                wid,
                {"ref": ref, "title": title},
            )
            return wid

    def list_working_papers(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        return self.db.all(
            "SELECT * FROM audit_working_papers WHERE engagement_id=? ORDER BY ref",
            (engagement_id,),
        )

    # ---- AU008 audit findings ----------------------------------------------------------------------------------
    def record_finding(
        self,
        actor,
        company_id,
        engagement_id,
        description,
        severity,
        working_paper_ref=None,
    ):
        self._co(actor, company_id, write=True)
        if severity not in ("LOW", "MEDIUM", "HIGH", "CRITICAL"):
            raise ValidationFailed("severity must be LOW, MEDIUM, HIGH or CRITICAL")
        if not isinstance(description, str) or not description.strip():
            raise ValidationFailed("description is required")
        with self.db.tx():
            self._fieldwork(company_id, engagement_id)
            wp_id = None
            if working_paper_ref is not None:
                wp = self.db.one(
                    "SELECT id FROM audit_working_papers WHERE engagement_id=? AND ref=?",
                    (engagement_id, working_paper_ref),
                )
                if not wp:
                    raise NotFound("working paper")
                wp_id = wp["id"]
            fid = self.db.insert(
                "audit_findings",
                engagement_id=engagement_id,
                working_paper_id=wp_id,
                description=description.strip(),
                severity=severity,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.finding.record",
                "audit_finding",
                fid,
                {"engagement_id": engagement_id, "severity": severity},
            )
            return fid

    def list_findings(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        return self.db.all(
            "SELECT * FROM audit_findings WHERE engagement_id=? ORDER BY created_at",
            (engagement_id,),
        )

    def _finding(self, company_id, finding_id):
        f = self.db.one(
            "SELECT f.* FROM audit_findings f JOIN audit_engagements e ON e.id=f.engagement_id"
            " WHERE f.id=? AND e.company_id=?",
            (finding_id, company_id),
        )
        if not f:
            raise NotFound("finding")
        return f

    # ---- AU009 audit recommendations ----------------------------------------------------------------------------
    def add_recommendation(
        self, actor, company_id, finding_id, recommendation, priority
    ):
        self._co(actor, company_id, write=True)
        if priority not in ("LOW", "MEDIUM", "HIGH"):
            raise ValidationFailed("priority must be LOW, MEDIUM or HIGH")
        if not isinstance(recommendation, str) or not recommendation.strip():
            raise ValidationFailed("recommendation is required")
        with self.db.tx():
            f = self._finding(company_id, finding_id)
            self._fieldwork(company_id, f["engagement_id"])
            rid = self.db.insert(
                "audit_recommendations",
                finding_id=finding_id,
                recommendation=recommendation.strip(),
                priority=priority,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.recommendation.add",
                "audit_recommendation",
                rid,
                {"finding_id": finding_id, "priority": priority},
            )
            return rid

    def list_recommendations(self, actor, company_id, finding_id):
        self._co(actor, company_id)
        self._finding(company_id, finding_id)
        return self.db.all(
            "SELECT * FROM audit_recommendations WHERE finding_id=? ORDER BY created_at",
            (finding_id,),
        )

    def _recommendation(self, company_id, recommendation_id):
        r = self.db.one(
            "SELECT r.* FROM audit_recommendations r JOIN audit_findings f ON f.id=r.finding_id"
            " JOIN audit_engagements e ON e.id=f.engagement_id WHERE r.id=? AND e.company_id=?",
            (recommendation_id, company_id),
        )
        if not r:
            raise NotFound("recommendation")
        return r

    # ---- AU010 audit follow-up ----------------------------------------------------------------------------------
    def record_followup(
        self, actor, company_id, recommendation_id, status, date, note=""
    ):
        self._co(actor, company_id, write=True)
        if status not in ("OPEN", "IN_PROGRESS", "RESOLVED"):
            raise ValidationFailed("status must be OPEN, IN_PROGRESS or RESOLVED")
        d = _date(date, "date")
        with self.db.tx():
            self._recommendation(company_id, recommendation_id)
            fid = self.db.insert(
                "audit_followups",
                recommendation_id=recommendation_id,
                status=status,
                note=(note or "").strip() or None,
                date=d,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.followup.record",
                "audit_followup",
                fid,
                {"recommendation_id": recommendation_id, "status": status},
            )
            return fid

    def followup_history(self, actor, company_id, recommendation_id):
        self._co(actor, company_id)
        self._recommendation(company_id, recommendation_id)
        rows = self.db.all(
            "SELECT * FROM audit_followups WHERE recommendation_id=? ORDER BY date, created_at",
            (recommendation_id,),
        )
        return {
            "history": rows,
            "current_status": rows[-1]["status"] if rows else "OPEN",
        }

    # ---- AU013 control testing ----------------------------------------------------------------------------------
    def test_control(
        self,
        actor,
        company_id,
        engagement_id,
        control_description,
        sample_size,
        exceptions_found,
        tolerable_rate_bp,
    ):
        self._co(actor, company_id, write=True)
        if not isinstance(control_description, str) or not control_description.strip():
            raise ValidationFailed("control_description is required")
        if (
            isinstance(sample_size, bool)
            or not isinstance(sample_size, int)
            or sample_size <= 0
        ):
            raise ValidationFailed("sample_size must be a positive integer")
        if (
            isinstance(exceptions_found, bool)
            or not isinstance(exceptions_found, int)
            or not 0 <= exceptions_found <= sample_size
        ):
            raise ValidationFailed(
                "exceptions_found must be an integer between 0 and sample_size"
            )
        if (
            isinstance(tolerable_rate_bp, bool)
            or not isinstance(tolerable_rate_bp, int)
            or not 0 <= tolerable_rate_bp <= 10000
        ):
            raise ValidationFailed(
                "tolerable_rate_bp must be an integer between 0 and 10000"
            )
        deviation_rate_bp = exceptions_found * 10000 // sample_size
        conclusion = (
            "EFFECTIVE" if deviation_rate_bp <= tolerable_rate_bp else "NOT_EFFECTIVE"
        )
        with self.db.tx():
            self._fieldwork(company_id, engagement_id)
            tid = self.db.insert(
                "audit_control_tests",
                engagement_id=engagement_id,
                control_description=control_description.strip(),
                sample_size=sample_size,
                exceptions_found=exceptions_found,
                tolerable_rate_bp=tolerable_rate_bp,
                deviation_rate_bp=deviation_rate_bp,
                conclusion=conclusion,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.control_test.record",
                "audit_control_test",
                tid,
                {
                    "engagement_id": engagement_id,
                    "deviation_rate_bp": deviation_rate_bp,
                    "conclusion": conclusion,
                },
            )
            return {
                "control_test_id": tid,
                "deviation_rate_bp": deviation_rate_bp,
                "conclusion": conclusion,
            }

    def list_control_tests(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        return self.db.all(
            "SELECT * FROM audit_control_tests WHERE engagement_id=? ORDER BY created_at",
            (engagement_id,),
        )

    # ---- AU014 substantive testing --------------------------------------------------------------------------------
    def substantive_test(
        self,
        actor,
        company_id,
        engagement_id,
        account_code,
        tested_minor,
        tolerance_minor=None,
    ):
        """recorded_minor is the account's real ledger balance as at the engagement's period end -- never
        client-supplied. Tolerance defaults to the engagement's own (latest-computed) materiality."""
        self._co(actor, company_id, write=True)
        tested = _amount(tested_minor, "tested_minor")
        with self.db.tx():
            e = self._fieldwork(company_id, engagement_id)
            if not self.db.one(
                "SELECT 1 FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(account_code)),
            ):
                raise ValidationFailed(f"unknown account {account_code!r}")
            recorded = self.acct.ledger(
                actor, company_id, str(account_code), to_date=e["period_end"]
            )["closing_minor"]
            if tolerance_minor is None:
                m = self._latest_materiality(engagement_id)
                if not m:
                    raise ValidationFailed(
                        "no tolerance given and materiality has not been computed for this engagement"
                    )
                tolerance = m["materiality_minor"]
            else:
                tolerance = _amount(tolerance_minor, "tolerance_minor")
            variance = tested - recorded
            within = abs(variance) <= tolerance
            tid = self.db.insert(
                "audit_substantive_tests",
                engagement_id=engagement_id,
                account_code=str(account_code),
                recorded_minor=recorded,
                tested_minor=tested,
                variance_minor=variance,
                within_tolerance=1 if within else 0,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.substantive_test.record",
                "audit_substantive_test",
                tid,
                {
                    "engagement_id": engagement_id,
                    "account": str(account_code),
                    "variance_minor": variance,
                    "within_tolerance": within,
                },
            )
            return {
                "substantive_test_id": tid,
                "recorded_minor": recorded,
                "tested_minor": tested,
                "variance_minor": variance,
                "tolerance_minor": tolerance,
                "within_tolerance": within,
            }

    def list_substantive_tests(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        return self.db.all(
            "SELECT * FROM audit_substantive_tests WHERE engagement_id=? ORDER BY created_at",
            (engagement_id,),
        )

    # ---- AU015 audit trail review -----------------------------------------------------------------------------------
    def review_audit_trail(self, actor, company_id, engagement_id):
        """Thin wrapper: re-verifies the platform's own hash-chained audit log and re-runs the ledger integrity
        checker, and files the combined result as part of this engagement's record. Neither check is
        reimplemented here -- this calls the real ones."""
        self._co(actor, company_id, write=True)
        with self.db.tx():
            self._fieldwork(company_id, engagement_id)
            chain_ok, bad_seq = verify_chain(self.db)
            integrity = self.acct.integrity_check(actor, company_id)
            rid = self.db.insert(
                "audit_trail_reviews",
                engagement_id=engagement_id,
                chain_ok=1 if chain_ok else 0,
                chain_detail=(None if chain_ok else f"first bad sequence: {bad_seq}"),
                integrity_ok=1 if integrity["ok"] else 0,
                integrity_issues=dumps(integrity["issues"]),
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "assurance.trail_review.record",
                "audit_trail_review",
                rid,
                {
                    "engagement_id": engagement_id,
                    "chain_ok": chain_ok,
                    "integrity_ok": integrity["ok"],
                },
            )
            return {
                "trail_review_id": rid,
                "chain_ok": chain_ok,
                "chain_bad_sequence": bad_seq,
                "integrity_ok": integrity["ok"],
                "integrity_issues": integrity["issues"],
            }

    def list_trail_reviews(self, actor, company_id, engagement_id):
        self._co(actor, company_id)
        self._engagement(company_id, engagement_id)
        rows = self.db.all(
            "SELECT * FROM audit_trail_reviews WHERE engagement_id=? ORDER BY created_at",
            (engagement_id,),
        )
        for r in rows:
            r["integrity_issues"] = json.loads(r["integrity_issues"])
        return rows

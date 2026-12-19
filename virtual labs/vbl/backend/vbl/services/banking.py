"""Cashbook, bank statements, bank reconciliation (AC050-AC053, AC017).
Statements are generated from the company's own cashbook with seeded, realistic discrepancies. The answer key is stored
apart and only readable by assessors; a submitted reconciliation is locked and becomes evidence with provenance."""

import datetime
import json
import random
from ..audit import record
from ..db import dumps, new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require
from .accounting import _date

TRANSPOSE_MIN = (
    10_000  # only lines of at least KES 100.00 can carry a transposition error
)


def _transpose(n):
    s = str(n)
    for i in range(len(s) - 1):
        if s[i] != s[i + 1]:
            t = s[:i] + s[i + 1] + s[i] + s[i + 2 :]
            if t[0] != "0":
                return int(t)
    return n


class BankingService:
    def __init__(self, db, accounting, competency):
        self.db = db
        self.acct = accounting
        self.competency = competency

    def _bank_account(self, company_id, code):
        a = self.db.one(
            "SELECT * FROM accounts WHERE company_id=? AND code=?", (company_id, code)
        )
        if not a or a["type"] != "ASSET" or a["control"]:
            raise ValidationFailed(
                "bank account must be an ASSET account that is not a control account"
            )
        return a

    def _book_lines(self, account_id, start, end):
        return self.db.all(
            "SELECT l.id, j.date, j.number, j.description, j.source_type, j.created_at, (l.debit_minor-l.credit_minor) amount_minor"
            " FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE l.account_id=? AND j.date>=? AND j.date<=?"
            " ORDER BY j.date,j.number,l.line_no",
            (account_id, start, end),
        )

    # ---- AC050 cashbook -----------------------------------------------------------------------------
    def cashbook(self, actor, company_id, account_code, from_date=None, to_date=None):
        self.acct._co(actor, company_id)
        self._bank_account(company_id, account_code)
        led = self.acct.ledger(actor, company_id, account_code, from_date, to_date)
        for e in led["entries"]:
            e["receipt_minor"], e["payment_minor"] = (
                e.pop("debit_minor"),
                e.pop("credit_minor"),
            )
        return led

    # ---- AC017 / AC053 statement generation ----------------------------------------------------------------
    def generate_statement(
        self, actor, company_id, account_code, period_start, period_end, seed
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot generate scenarios into the books")
        s, e = _date(period_start, "period_start"), _date(period_end, "period_end")
        if s > e:
            raise ValidationFailed("period_start must not be after period_end")
        acct = self._bank_account(company_id, account_code)
        with self.db.tx():
            lines = self._book_lines(acct["id"], s, e)
            if len(lines) < 3:
                raise ValidationFailed(
                    "need at least 3 cashbook entries in the period to build a realistic statement"
                )
            rnd = random.Random(seed)
            n = len(lines)
            timing_idx = set(rnd.sample(range(n), max(1, n // 6)))
            err_pool = [
                i
                for i in range(n)
                if i not in timing_idx
                and abs(lines[i]["amount_minor"]) >= TRANSPOSE_MIN
                and _transpose(abs(lines[i]["amount_minor"]))
                != abs(lines[i]["amount_minor"])
            ]
            err_idx = set(rnd.sample(err_pool, 1)) if err_pool else set()
            out, key = [], {"unbooked": [], "timing": [], "amount_errors": []}
            end_d = datetime.date.fromisoformat(e)
            for i, ln in enumerate(lines):
                amt = ln["amount_minor"]
                if i in timing_idx:
                    key["timing"].append(
                        {
                            "ledger_line_id": ln["id"],
                            "type": "DEPOSIT_IN_TRANSIT"
                            if amt > 0
                            else "UNPRESENTED_PAYMENT",
                            "amount_minor": amt,
                        }
                    )
                    continue
                bank_amt = amt
                if i in err_idx:
                    bank_amt = (1 if amt > 0 else -1) * _transpose(abs(amt))
                d = min(
                    datetime.date.fromisoformat(ln["date"])
                    + datetime.timedelta(days=rnd.randint(0, 3)),
                    end_d,
                )
                out.append(
                    {
                        "date": d.isoformat(),
                        "description": f"BOOK {ln['description'][:40]}",
                        "reference": f"J{ln['number']}",
                        "amount_minor": bank_amt,
                        "_book": ln["id"] if i in err_idx else None,
                        "_kind": "ERR" if i in err_idx else None,
                        "_book_amt": amt,
                    }
                )
            extras = [
                (
                    "Monthly account fee",
                    "CHG",
                    "BANK_CHARGE",
                    -rnd.randint(150, 900) * 100,
                )
            ]
            if rnd.random() < 0.7:
                extras.append(
                    ("Interest earned", "INT", "INTEREST", rnd.randint(20, 300) * 100)
                )
            if rnd.random() < 0.6:
                extras.append(
                    (
                        "Standing order - insurance",
                        "SO",
                        "STANDING_ORDER",
                        -rnd.randint(500, 3000) * 100,
                    )
                )
            for desc, ref, typ, amt in extras:
                out.append(
                    {
                        "date": e,
                        "description": desc,
                        "reference": ref,
                        "amount_minor": amt,
                        "_kind": typ,
                        "_book": None,
                    }
                )
            out.sort(key=lambda r: (r["date"], r["reference"]))
            opening = self.acct.ledger(actor, company_id, account_code, s, e)[
                "opening_minor"
            ]
            closing = opening + sum(r["amount_minor"] for r in out)
            sid = self.db.insert(
                "bank_statements",
                institution_id=actor.institution_id,
                company_id=company_id,
                account_id=acct["id"],
                period_start=s,
                period_end=e,
                opening_minor=opening,
                closing_minor=closing,
                seed=seed,
                created_by=actor.user_id,
                created_at=now(),
            )
            for no, r in enumerate(out, 1):
                r["_id"] = self.db.insert(
                    "bank_lines",
                    statement_id=sid,
                    line_no=no,
                    date=r["date"],
                    description=r["description"],
                    reference=r["reference"],
                    amount_minor=r["amount_minor"],
                )
                if r["_kind"] == "ERR":
                    key["amount_errors"].append(
                        {
                            "ledger_line_id": r["_book"],
                            "bank_line_id": r["_id"],
                            "book_minor": r["_book_amt"],
                            "bank_minor": r["amount_minor"],
                        }
                    )
                elif r["_kind"]:
                    key["unbooked"].append(
                        {
                            "bank_line_id": r["_id"],
                            "type": r["_kind"],
                            "amount_minor": r["amount_minor"],
                        }
                    )
            self.db.run(
                "INSERT INTO bank_statement_keys(statement_id,key) VALUES (?,?)",
                (sid, dumps(key)),
            )
            record(
                self.db,
                actor,
                "bank.statement.generate",
                "bank_statement",
                sid,
                {"account": account_code, "seed": seed, "lines": len(out)},
            )
            return sid

    # ---- AC051 (batch 19): import/manually enter a statement instead of generating one, e.g. a real
    # export or a scenario the trainer wants full control over. No answer key exists for these. ------------
    def import_statement(
        self, actor, company_id, account_code, period_start, period_end, lines
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot import statements into the books")
        s, e = _date(period_start, "period_start"), _date(period_end, "period_end")
        if s > e:
            raise ValidationFailed("period_start must not be after period_end")
        if not lines:
            raise ValidationFailed("at least one statement line is required")
        acct = self._bank_account(company_id, account_code)
        parsed = []
        for idx, ln in enumerate(lines):
            d = _date(ln.get("date"), f"lines[{idx}].date")
            if d < s or d > e:
                raise ValidationFailed(
                    f"lines[{idx}].date falls outside the statement period"
                )
            desc = ln.get("description")
            if not isinstance(desc, str) or not desc.strip():
                raise ValidationFailed(f"lines[{idx}].description is required")
            amt = ln.get("amount_minor")
            if isinstance(amt, bool) or not isinstance(amt, int) or amt == 0:
                raise ValidationFailed(
                    f"lines[{idx}].amount_minor must be a non-zero integer"
                )
            parsed.append((d, desc.strip(), ln.get("reference"), amt))
        with self.db.tx():
            opening = self.acct.ledger(actor, company_id, account_code, s, e)[
                "opening_minor"
            ]
            closing = opening + sum(p[3] for p in parsed)
            sid = self.db.insert(
                "bank_statements",
                institution_id=actor.institution_id,
                company_id=company_id,
                account_id=acct["id"],
                period_start=s,
                period_end=e,
                opening_minor=opening,
                closing_minor=closing,
                seed=None,
                created_by=actor.user_id,
                created_at=now(),
            )
            for no, (d, desc, ref, amt) in enumerate(parsed, 1):
                self.db.insert(
                    "bank_lines",
                    statement_id=sid,
                    line_no=no,
                    date=d,
                    description=desc,
                    reference=ref,
                    amount_minor=amt,
                )
            record(
                self.db,
                actor,
                "bank.statement.import",
                "bank_statement",
                sid,
                {"account": account_code, "lines": len(parsed)},
            )
            return sid

    def _statement(self, actor, company_id, statement_id):
        self.acct._co(actor, company_id)
        st = self.db.one(
            "SELECT * FROM bank_statements WHERE id=? AND company_id=?",
            (statement_id, company_id),
        )
        if not st:
            raise NotFound("statement")
        return st

    def get_statement(self, actor, company_id, statement_id):
        st = self._statement(actor, company_id, statement_id)
        st["lines"] = self.db.all(
            "SELECT id,line_no,date,description,reference,amount_minor FROM bank_lines WHERE statement_id=? ORDER BY line_no",
            (statement_id,),
        )
        return st  # never includes the answer key

    def get_answer_key(self, actor, company_id, statement_id):
        require(actor, "assessment.read_all")
        st = self._statement(actor, company_id, statement_id)
        if st["seed"] is None:
            raise ValidationFailed(
                "this statement was imported/manually entered; it has no generated answer key"
            )
        return json.loads(
            self.db.one(
                "SELECT key FROM bank_statement_keys WHERE statement_id=?",
                (statement_id,),
            )["key"]
        )

    # ---- AC051 / AC052 reconciliation --------------------------------------------------------------------------------
    def start_reconciliation(self, actor, company_id, statement_id):
        self.acct._co(actor, company_id, write=True)
        st = self._statement(actor, company_id, statement_id)
        with self.db.tx():
            if self.db.one(
                "SELECT id FROM reconciliations WHERE statement_id=? AND created_by=? AND status='DRAFT'",
                (statement_id, actor.user_id),
            ):
                raise Conflict(
                    "you already have a draft reconciliation for this statement"
                )
            rid = self.db.insert(
                "reconciliations",
                institution_id=actor.institution_id,
                company_id=company_id,
                statement_id=statement_id,
                status="DRAFT",
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "bank.recon.start",
                "reconciliation",
                rid,
                {"statement_id": statement_id},
            )
            return rid

    def _recon(self, actor, company_id, recon_id, need_draft=False, read=False):
        self.acct._co(actor, company_id, write=not read)
        r = self.db.one(
            "SELECT * FROM reconciliations WHERE id=? AND company_id=?",
            (recon_id, company_id),
        )
        if not r or (
            r["created_by"] != actor.user_id and not actor.can("assessment.read_all")
        ):
            raise NotFound("reconciliation")
        if need_draft and r["status"] != "DRAFT":
            raise Conflict("reconciliation is submitted and locked")
        return r

    def view(self, actor, company_id, recon_id):
        r = self._recon(actor, company_id, recon_id, read=True)
        st = self.db.one(
            "SELECT * FROM bank_statements WHERE id=?", (r["statement_id"],)
        )
        grp = {
            (m["kind"], m["line_id"]): m["group_no"]
            for m in self.db.all(
                "SELECT * FROM recon_matches WHERE reconciliation_id=?", (recon_id,)
            )
        }
        bank = [
            {**b, "group": grp.get(("BANK", b["id"]))}
            for b in self.db.all(
                "SELECT * FROM bank_lines WHERE statement_id=? ORDER BY line_no",
                (st["id"],),
            )
        ]
        book = [
            {**b, "group": grp.get(("BOOK", b["id"]))}
            for b in self._book_lines(
                st["account_id"], st["period_start"], st["period_end"]
            )
        ]
        return {
            "reconciliation": r,
            "bank_lines": bank,
            "book_lines": book,
            "statement_closing_minor": st["closing_minor"],
        }

    def match(self, actor, company_id, recon_id, bank_line_ids, ledger_line_ids):
        """Group-match bank lines with cashbook lines. Signed sums must be equal (money in positive)."""
        r = self._recon(actor, company_id, recon_id, need_draft=True)
        if not bank_line_ids or not ledger_line_ids:
            raise ValidationFailed(
                "a match needs at least one bank line and one cashbook line"
            )
        if len(set(bank_line_ids)) != len(bank_line_ids) or len(
            set(ledger_line_ids)
        ) != len(ledger_line_ids):
            raise ValidationFailed("duplicate line in match")
        with self.db.tx():
            st = self.db.one(
                "SELECT * FROM bank_statements WHERE id=?", (r["statement_id"],)
            )
            book = {
                b["id"]: b
                for b in self._book_lines(
                    st["account_id"], st["period_start"], st["period_end"]
                )
            }
            bank = {
                b["id"]: b
                for b in self.db.all(
                    "SELECT * FROM bank_lines WHERE statement_id=?", (st["id"],)
                )
            }
            if any(i not in bank for i in bank_line_ids) or any(
                i not in book for i in ledger_line_ids
            ):
                raise NotFound("line not part of this reconciliation")
            taken = {
                (m["kind"], m["line_id"])
                for m in self.db.all(
                    "SELECT kind,line_id FROM recon_matches WHERE reconciliation_id=?",
                    (recon_id,),
                )
            }
            if any(("BANK", i) in taken for i in bank_line_ids) or any(
                ("BOOK", i) in taken for i in ledger_line_ids
            ):
                raise Conflict("a line is already matched; unmatch its group first")
            bs, ls = (
                sum(bank[i]["amount_minor"] for i in bank_line_ids),
                sum(book[i]["amount_minor"] for i in ledger_line_ids),
            )
            if bs != ls:
                raise ValidationFailed(
                    f"amounts differ: bank {bs} vs cashbook {ls} (difference {bs - ls}); an adjustment may be needed"
                )
            g = self.db.one(
                "SELECT COALESCE(MAX(group_no),0)+1 g FROM recon_matches WHERE reconciliation_id=?",
                (recon_id,),
            )["g"]
            for i in bank_line_ids:
                self.db.run(
                    "INSERT INTO recon_matches VALUES (?,?,?,?)",
                    (recon_id, g, "BANK", i),
                )
            for i in ledger_line_ids:
                self.db.run(
                    "INSERT INTO recon_matches VALUES (?,?,?,?)",
                    (recon_id, g, "BOOK", i),
                )
            record(
                self.db,
                actor,
                "bank.recon.match",
                "reconciliation",
                recon_id,
                {"group": g, "bank": bank_line_ids, "book": ledger_line_ids},
            )
            return g

    def unmatch(self, actor, company_id, recon_id, group_no):
        self._recon(actor, company_id, recon_id, need_draft=True)
        with self.db.tx():
            if not self.db.one(
                "SELECT 1 FROM recon_matches WHERE reconciliation_id=? AND group_no=?",
                (recon_id, group_no),
            ):
                raise NotFound("match group")
            self.db.run(
                "DELETE FROM recon_matches WHERE reconciliation_id=? AND group_no=?",
                (recon_id, group_no),
            )
            record(
                self.db,
                actor,
                "bank.recon.unmatch",
                "reconciliation",
                recon_id,
                {"group": group_no},
            )

    def _compute(self, recon):
        st = self.db.one(
            "SELECT * FROM bank_statements WHERE id=?", (recon["statement_id"],)
        )
        matched = {
            (m["kind"], m["line_id"])
            for m in self.db.all(
                "SELECT kind,line_id FROM recon_matches WHERE reconciliation_id=?",
                (recon["id"],),
            )
        }
        unmatched_bank = [
            b
            for b in self.db.all(
                "SELECT * FROM bank_lines WHERE statement_id=? ORDER BY line_no",
                (st["id"],),
            )
            if ("BANK", b["id"]) not in matched
        ]
        book = self._book_lines(st["account_id"], st["period_start"], st["period_end"])
        unmatched_book = [b for b in book if ("BOOK", b["id"]) not in matched]
        dit = [b for b in unmatched_book if b["amount_minor"] > 0]
        unp = [b for b in unmatched_book if b["amount_minor"] < 0]
        cash_closing = st["opening_minor"] + sum(b["amount_minor"] for b in book)
        adjusted_bank = (
            st["closing_minor"]
            + sum(b["amount_minor"] for b in dit)
            + sum(b["amount_minor"] for b in unp)
        )
        return st, unmatched_bank, dit, unp, cash_closing, adjusted_bank

    def submit_reconciliation(self, actor, company_id, recon_id, competency_id=None):
        r = self._recon(actor, company_id, recon_id, need_draft=True)
        with self.db.tx():
            st, ub, dit, unp, cash, adj = self._compute(r)
            if ub:
                raise Conflict(
                    f"{len(ub)} bank line(s) are not matched to the cashbook; post adjustments for items missing from the books and match them"
                )
            if cash != adj:
                raise Conflict(
                    f"does not reconcile: adjusted bank balance {adj} vs cashbook balance {cash} (difference {adj - cash})"
                )
            adjustments = self.db.all(
                "SELECT DISTINCT j.number,j.description,j.created_at FROM recon_matches m JOIN journal_lines l ON l.id=m.line_id"
                " JOIN journals j ON j.id=l.journal_id WHERE m.reconciliation_id=? AND m.kind='BOOK' AND j.created_at>? AND j.source_type IN ('MANUAL','ADJUSTMENT')"
                " ORDER BY j.number",
                (recon_id, st["created_at"]),
            )
            row = lambda b: {
                "ledger_line_id": b["id"],
                "date": b["date"],
                "journal_number": b["number"],
                "description": b["description"],
                "amount_minor": b["amount_minor"],
            }
            snap = {
                "statement_id": st["id"],
                "period": [st["period_start"], st["period_end"]],
                "bank_closing_minor": st["closing_minor"],
                "deposits_in_transit": [row(b) for b in dit],
                "unpresented_payments": [row(b) for b in unp],
                "adjusted_bank_balance_minor": adj,
                "cashbook_balance_minor": cash,
                "difference_minor": adj - cash,
                "reconciled": True,
                "adjustment_journals": [
                    {"number": a["number"], "description": a["description"]}
                    for a in adjustments
                ],
            }
            self.db.run(
                "UPDATE reconciliations SET status='SUBMITTED', submitted_at=?, snapshot=? WHERE id=?",
                (now(), dumps(snap), recon_id),
            )
            evidence_id = None
            if competency_id:
                evidence_id = self.competency.capture_evidence(
                    actor,
                    competency_id,
                    f"Bank reconciliation {st['period_start']} to {st['period_end']}",
                    dumps(snap),
                    "TRANSACTION",
                    f"reconciliation:{recon_id}",
                    company_id=company_id,
                )
            record(
                self.db,
                actor,
                "bank.recon.submit",
                "reconciliation",
                recon_id,
                {"evidence_id": evidence_id, "reconciled": True},
            )
            return {
                "reconciliation_id": recon_id,
                "evidence_id": evidence_id,
                "snapshot": snap,
            }

    # ---- assessor decision support (never a decision) -----------------------------------------------------------------
    def check_against_key(self, actor, company_id, recon_id):
        require(actor, "assessment.read_all")
        r = self._recon(actor, company_id, recon_id, read=True)
        key = self.get_answer_key(actor, company_id, r["statement_id"])
        st, ub, dit, unp, cash, adj = self._compute(r)
        matched = {}
        for m in self.db.all(
            "SELECT * FROM recon_matches WHERE reconciliation_id=?", (recon_id,)
        ):
            matched.setdefault(m["group_no"], {"BANK": set(), "BOOK": set()})[
                m["kind"]
            ].add(m["line_id"])
        group_of = lambda kind, lid: next(
            (g for g, v in matched.items() if lid in v[kind]), None
        )
        adj_line = lambda lid: bool(
            self.db.one(
                "SELECT 1 FROM journal_lines l JOIN journals j ON j.id=l.journal_id WHERE l.id=? AND j.created_at>? AND j.source_type IN ('MANUAL','ADJUSTMENT')",
                (lid, st["created_at"]),
            )
        )
        findings = []
        exp_timing = {t["ledger_line_id"] for t in key["timing"]}
        got_timing = {b["id"] for b in dit + unp}
        findings.append(
            {
                "check": "timing differences identified",
                "ok": exp_timing == got_timing,
                "expected": len(exp_timing),
                "found": len(got_timing),
            }
        )
        for u in key["unbooked"]:
            g = group_of("BANK", u["bank_line_id"])
            ok = g is not None and any(adj_line(l) for l in matched[g]["BOOK"])
            findings.append(
                {
                    "check": f"{u['type']} recorded in cashbook",
                    "ok": ok,
                    "amount_minor": u["amount_minor"],
                }
            )
        for a in key["amount_errors"]:
            g = group_of("BANK", a["bank_line_id"])
            ok = (
                g is not None
                and a["ledger_line_id"] in matched[g]["BOOK"]
                and any(adj_line(l) for l in matched[g]["BOOK"])
            )
            findings.append(
                {
                    "check": "amount error corrected",
                    "ok": ok,
                    "difference_minor": a["bank_minor"] - a["book_minor"],
                }
            )
        return {
            "reconciliation_status": r["status"],
            "findings": findings,
            "all_ok": all(f["ok"] for f in findings),
            "note": "Decision support only; the competency decision remains with the human assessor.",
        }

    # ---- AC053 (batch 19): dispute/follow-up workflow for a discrepancy raised during reconciliation ---------
    def raise_dispute(
        self,
        actor,
        company_id,
        recon_id,
        reason,
        bank_line_id=None,
        ledger_line_id=None,
    ):
        r = self._recon(actor, company_id, recon_id, read=True)
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("reason is required")
        if bank_line_id is None and ledger_line_id is None:
            raise ValidationFailed(
                "a dispute must reference a bank line, a cashbook line, or both"
            )
        st = self.db.one(
            "SELECT * FROM bank_statements WHERE id=?", (r["statement_id"],)
        )
        if bank_line_id is not None and not self.db.one(
            "SELECT 1 FROM bank_lines WHERE id=? AND statement_id=?",
            (bank_line_id, st["id"]),
        ):
            raise NotFound("bank line not part of this statement")
        if ledger_line_id is not None:
            book = {
                b["id"]
                for b in self._book_lines(
                    st["account_id"], st["period_start"], st["period_end"]
                )
            }
            if ledger_line_id not in book:
                raise NotFound("cashbook line not part of this statement's period")
        with self.db.tx():
            did = self.db.insert(
                "bank_disputes",
                institution_id=actor.institution_id,
                company_id=company_id,
                reconciliation_id=recon_id,
                bank_line_id=bank_line_id,
                ledger_line_id=ledger_line_id,
                reason=reason.strip(),
                status="OPEN",
                raised_by=actor.user_id,
                raised_at=now(),
            )
            record(
                self.db,
                actor,
                "bank.dispute.raise",
                "bank_dispute",
                did,
                {"reconciliation_id": recon_id},
            )
            return did

    def _dispute(self, actor, company_id, dispute_id):
        self.acct._co(actor, company_id, write=True)
        d = self.db.one(
            "SELECT * FROM bank_disputes WHERE id=? AND company_id=?",
            (dispute_id, company_id),
        )
        if not d:
            raise NotFound("dispute")
        return d

    def add_followup(self, actor, company_id, dispute_id, note):
        if not isinstance(note, str) or not note.strip():
            raise ValidationFailed("note is required")
        with self.db.tx():
            d = self._dispute(actor, company_id, dispute_id)
            if d["status"] == "RESOLVED":
                raise Conflict("dispute is already resolved")
            trail = (
                d["notes"] + " | " if d["notes"] else ""
            ) + f"[{now()}] {actor.user_id}: {note.strip()}"
            self.db.run(
                "UPDATE bank_disputes SET status='FOLLOWED_UP', notes=? WHERE id=?",
                (trail, dispute_id),
            )
            record(
                self.db,
                actor,
                "bank.dispute.followup",
                "bank_dispute",
                dispute_id,
                {"note": note},
            )
        return dispute_id

    def resolve_dispute(self, actor, company_id, dispute_id, resolution_note):
        if not isinstance(resolution_note, str) or not resolution_note.strip():
            raise ValidationFailed("resolution_note is required")
        with self.db.tx():
            d = self._dispute(actor, company_id, dispute_id)
            if d["status"] == "RESOLVED":
                raise Conflict("dispute is already resolved")
            if d["raised_by"] == actor.user_id:
                raise Forbidden(
                    "the person who raised a dispute cannot also resolve it"
                )
            trail = (
                d["notes"] + " | " if d["notes"] else ""
            ) + f"[{now()}] {actor.user_id} resolved: {resolution_note.strip()}"
            self.db.run(
                "UPDATE bank_disputes SET status='RESOLVED', notes=?, resolved_by=?, resolved_at=? WHERE id=?",
                (trail, actor.user_id, now(), dispute_id),
            )
            record(
                self.db,
                actor,
                "bank.dispute.resolve",
                "bank_dispute",
                dispute_id,
                {"resolution_note": resolution_note},
            )

    def list_disputes(self, actor, company_id, status=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM bank_disputes WHERE company_id=?", [company_id]
        if status:
            q += " AND status=?"
            a.append(status)
        return self.db.all(q + " ORDER BY raised_at DESC", a)

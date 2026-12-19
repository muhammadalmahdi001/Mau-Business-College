"""Batch 26 - AC024 Accounting Errors.

Two jobs.  (1) A working register of errors found in a company's books: log it, propose the correcting entry, post it through the
existing adjusting-journal path (category ERROR_CORRECTION) and close the error with the journal that fixed it.  (2) Feedback on a
trial balance a student *prepared*: compare it with the ledger, find which accounts disagree and say which classic error pattern
(omitted balance, balance on the wrong side, transposed digits, slide, single-sided entry) the differences look like.

The ledger itself cannot go out of balance (every journal must balance), so the errors that matter in the live books are the six that a
trial balance does not reveal - omission, commission, principle, compensating, original entry, reversal.  The trial-balance-affecting
kinds (single entry, transposition, casting) exist for the prepared-trial-balance exercise and for `diagnose_difference`.
Corrections are always new entries: nothing is deleted or edited (the journal tables are append-only).
"""

from ..audit import record
from ..db import now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..security import require
from .accounting import _date

CATALOGUE = {
    "OMISSION": dict(
        name="Error of omission",
        affects_tb=False,
        params=("debit_account", "credit_account", "amount_minor"),
        description="A transaction was left out of the books completely, so both sides are missing and the trial balance still agrees.",
        correction="Post the transaction that was never recorded.",
    ),
    "COMMISSION": dict(
        name="Error of commission",
        affects_tb=False,
        params=("wrong_account", "right_account", "amount_minor", "side"),
        description="Right amount and right kind of account, but the wrong account (e.g. posted to the wrong customer or expense).",
        correction="Move the amount from the wrong account to the right one on the side it was posted.",
    ),
    "PRINCIPLE": dict(
        name="Error of principle",
        affects_tb=False,
        params=("wrong_account", "right_account", "amount_minor", "side"),
        description="Posted to the wrong class of account (e.g. a machine bought was debited to repairs expense).",
        correction="Move the amount from the wrong class of account to the right one.",
    ),
    "ORIGINAL_ENTRY": dict(
        name="Error of original entry",
        affects_tb=False,
        params=("debit_account", "credit_account", "recorded_minor", "correct_minor"),
        description="The wrong amount was used on both sides of an otherwise correct entry.",
        correction="Post the difference between the correct and the recorded amount (reverse the excess if it was overstated).",
    ),
    "REVERSAL": dict(
        name="Error of reversal",
        affects_tb=False,
        params=("debit_account", "credit_account", "amount_minor"),
        description="The right accounts and amount but debit and credit swapped.",
        correction="Post twice the amount in the correct direction: once to cancel the wrong entry, once to record the right one.",
    ),
    "COMPENSATING": dict(
        name="Compensating errors",
        affects_tb=False,
        params=(),
        description="Two or more errors whose effects cancel out, so the trial balance agrees. Correct each error separately.",
        correction="Log and correct each underlying error on its own.",
    ),
    "SINGLE_ENTRY": dict(
        name="One-sided entry",
        affects_tb=True,
        params=(),
        description="Only one side of an entry was posted. The ledger refuses these; they occur in a hand-prepared trial balance.",
        correction="Find the missing side; until found, carry the difference in the suspense account.",
    ),
    "TRANSPOSITION": dict(
        name="Transposition of digits",
        affects_tb=True,
        params=(),
        description="Two adjacent digits swapped when copying (e.g. 5,400 written as 4,500); the difference is always divisible by 9.",
        correction="Re-copy the figure correctly.",
    ),
    "CASTING": dict(
        name="Casting / extraction error",
        affects_tb=True,
        params=(),
        description="A column was added up wrongly or a balance was extracted incorrectly.",
        correction="Re-add the column / re-extract the balance.",
    ),
}
SIDES = ("DEBIT", "CREDIT")


def _amt(v, label):
    if isinstance(v, bool) or not isinstance(v, int) or v <= 0:
        raise ValidationFailed(f"{label} must be a positive integer (minor units)")
    return v


def _acct(v, label):
    if not isinstance(v, str) or not v.strip():
        raise ValidationFailed(f"{label} is required")
    return v.strip()


def correction_lines(kind, **p):
    """Pure: the correcting journal lines for a kind of error. Lines use the posting format {account, debit, credit}."""
    if kind not in CATALOGUE:
        raise ValidationFailed("unknown error kind")
    if kind in ("COMPENSATING", "SINGLE_ENTRY", "TRANSPOSITION", "CASTING"):
        raise ValidationFailed(
            f"{CATALOGUE[kind]['name']} has no single correcting entry: {CATALOGUE[kind]['correction']}"
        )
    if kind == "OMISSION":
        dr, cr, a = (
            _acct(p.get("debit_account"), "debit_account"),
            _acct(p.get("credit_account"), "credit_account"),
            _amt(p.get("amount_minor"), "amount_minor"),
        )
        return [
            {"account": dr, "debit": a, "credit": 0},
            {"account": cr, "debit": 0, "credit": a},
        ]
    if kind in ("COMMISSION", "PRINCIPLE"):
        wrong, right, a = (
            _acct(p.get("wrong_account"), "wrong_account"),
            _acct(p.get("right_account"), "right_account"),
            _amt(p.get("amount_minor"), "amount_minor"),
        )
        side = (p.get("side") or "").upper()
        if side not in SIDES:
            raise ValidationFailed(
                "side must be DEBIT or CREDIT: the side on which the amount was wrongly posted"
            )
        if wrong == right:
            raise ValidationFailed(
                "wrong_account and right_account are the same account"
            )
        if (
            side == "DEBIT"
        ):  # it was debited to the wrong account: credit that one, debit the right one
            return [
                {"account": right, "debit": a, "credit": 0},
                {"account": wrong, "debit": 0, "credit": a},
            ]
        return [
            {"account": wrong, "debit": a, "credit": 0},
            {"account": right, "debit": 0, "credit": a},
        ]
    if kind == "ORIGINAL_ENTRY":
        dr, cr = (
            _acct(p.get("debit_account"), "debit_account"),
            _acct(p.get("credit_account"), "credit_account"),
        )
        rec, cor = (
            _amt(p.get("recorded_minor"), "recorded_minor"),
            _amt(p.get("correct_minor"), "correct_minor"),
        )
        if rec == cor:
            raise ValidationFailed(
                "recorded and correct amounts are the same: there is no error"
            )
        d = abs(cor - rec)
        if cor > rec:  # understated: post the shortfall in the original direction
            return [
                {"account": dr, "debit": d, "credit": 0},
                {"account": cr, "debit": 0, "credit": d},
            ]
        return [
            {"account": cr, "debit": d, "credit": 0},
            {"account": dr, "debit": 0, "credit": d},
        ]
    # REVERSAL: debit_account/credit_account are the CORRECT direction; the books have them the other way round
    dr, cr, a = (
        _acct(p.get("debit_account"), "debit_account"),
        _acct(p.get("credit_account"), "credit_account"),
        _amt(p.get("amount_minor"), "amount_minor"),
    )
    return [
        {"account": dr, "debit": 2 * a, "credit": 0},
        {"account": cr, "debit": 0, "credit": 2 * a},
    ]


def diagnose_difference(difference_minor, candidate_amounts=()):
    """Pure: why might a trial balance be out by this much? Returns ranked hypotheses; amounts the caller supplies (balances or postings
    they suspect) are matched against each one. Classic checks only - it narrows the search, it does not find the error."""
    if isinstance(difference_minor, bool) or not isinstance(difference_minor, int):
        raise ValidationFailed("difference_minor must be an integer")
    d = abs(difference_minor)
    side = "debits exceed credits" if difference_minor > 0 else "credits exceed debits"
    if d == 0:
        return {
            "difference_minor": 0,
            "side": None,
            "hypotheses": [],
            "note": "The trial balance agrees. That does not prove the books are right: omission, commission, principle, "
            "compensating, original-entry and reversal errors do not disturb it.",
        }
    amounts = sorted(
        {
            a
            for a in candidate_amounts
            if isinstance(a, int) and not isinstance(a, bool) and a > 0
        }
    )
    h = []
    hits = [a for a in amounts if a == d]
    h.append(
        dict(
            kind="SINGLE_ENTRY",
            score=3 if hits else 1,
            why=f"one side of an entry of {d} may be missing ({side}); look for a posting of exactly that amount",
            matching_amounts=hits,
        )
    )
    if d % 2 == 0:
        hits = [a for a in amounts if a * 2 == d]
        h.append(
            dict(
                kind="WRONG_SIDE",
                score=3 if hits else 2,
                why=f"an amount of {d // 2} may have been posted on the wrong side (a debit entered as a credit moves the difference by twice the amount)",
                matching_amounts=hits,
            )
        )
    if d % 9 == 0:
        hits = [a for a in amounts if _is_transposition_pair(a, d)]
        h.append(
            dict(
                kind="TRANSPOSITION",
                score=3 if hits else 2,
                why="the difference is divisible by 9, which is the signature of two adjacent digits swapped (e.g. 54 written as 45)",
                matching_amounts=hits,
            )
        )
    if d % 10 == 0 or d % 100 == 0:
        h.append(
            dict(
                kind="CASTING",
                score=1,
                why="a round difference often points at an addition (casting) slip in a column of the trial balance or an account balance",
            )
        )
    h.sort(key=lambda x: -x["score"])
    return {"difference_minor": difference_minor, "side": side, "hypotheses": h}


def _is_transposition_pair(amount, diff):
    """True when swapping two adjacent digits of `amount` moves it by exactly `diff`."""
    s = str(amount)
    for i in range(len(s) - 1):
        if s[i] == s[i + 1]:
            continue
        t = s[:i] + s[i + 1] + s[i] + s[i + 2 :]
        if t[0] != "0" and abs(int(t) - amount) == diff:
            return True
    return False


def _same_digits_transposed(a, b):
    sa, sb = str(a), str(b)
    if a == b or len(sa) != len(sb):
        return False
    return any(
        sa[:i] + sa[i + 1] + sa[i] + sa[i + 2 :] == sb for i in range(len(sa) - 1)
    )


class AccountingErrorsService:
    def __init__(self, db, accounting, journal_workflow, ledger_controls):
        self.db, self.acct, self.jw, self.lc = (
            db,
            accounting,
            journal_workflow,
            ledger_controls,
        )

    # ---- reference --------------------------------------------------------------------------------------------------
    def error_catalogue(self):
        return [
            dict(
                kind=k,
                name=v["name"],
                affects_trial_balance=v["affects_tb"],
                description=v["description"],
                correction=v["correction"],
                params=list(v["params"]),
            )
            for k, v in CATALOGUE.items()
        ]

    correction_lines = staticmethod(correction_lines)
    diagnose_difference = staticmethod(diagnose_difference)

    # ---- register ---------------------------------------------------------------------------------------------------
    def log_error(
        self,
        actor,
        company_id,
        kind,
        description,
        amount_minor,
        discovered_on,
        journal_id=None,
    ):
        self.acct._co(actor, company_id, write=True)
        if kind not in CATALOGUE:
            raise ValidationFailed("kind must be one of " + ", ".join(CATALOGUE))
        if not isinstance(description, str) or not description.strip():
            raise ValidationFailed("description is required")
        if (
            isinstance(amount_minor, bool)
            or not isinstance(amount_minor, int)
            or amount_minor < 0
        ):
            raise ValidationFailed("amount_minor must be a non-negative integer")
        d = _date(discovered_on, "discovered_on")
        if journal_id and not self.db.one(
            "SELECT id FROM journals WHERE id=? AND company_id=?",
            (journal_id, company_id),
        ):
            raise NotFound("journal")
        with self.db.tx():
            eid = self.db.insert(
                "accounting_errors",
                institution_id=actor.institution_id,
                company_id=company_id,
                kind=kind,
                journal_id=journal_id,
                description=description.strip(),
                amount_minor=amount_minor,
                affects_trial_balance=int(CATALOGUE[kind]["affects_tb"]),
                discovered_on=d,
                status="OPEN",
                logged_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                "accounting_error.log",
                "accounting_error",
                eid,
                {"kind": kind, "amount_minor": amount_minor, "journal": journal_id},
            )
            return eid

    def _error(self, company_id, error_id):
        e = self.db.one(
            "SELECT * FROM accounting_errors WHERE id=? AND company_id=?",
            (error_id, company_id),
        )
        if not e:
            raise NotFound("accounting error")
        return e

    def list_errors(self, actor, company_id, status=None):
        self.acct._co(actor, company_id)
        q, a = "SELECT * FROM accounting_errors WHERE company_id=?", [company_id]
        if status:
            if status not in ("OPEN", "CORRECTED", "WRITTEN_OFF"):
                raise ValidationFailed("status must be OPEN, CORRECTED or WRITTEN_OFF")
            q, a = q + " AND status=?", a + [status]
        return self.db.all(q + " ORDER BY created_at, rowid", tuple(a))

    def suggest_correction(self, actor, company_id, error_id, **params):
        """The correcting entry for a logged error. Nothing is posted."""
        self.acct._co(actor, company_id)
        e = self._error(company_id, error_id)
        if e["status"] != "OPEN":
            raise Conflict(f"error is already {e['status']}")
        p = dict(params)
        p.setdefault("amount_minor", e["amount_minor"] or None)
        return {
            "error_id": error_id,
            "kind": e["kind"],
            "lines": correction_lines(e["kind"], **p),
            "explanation": CATALOGUE[e["kind"]]["correction"],
        }

    def correct_error(self, actor, company_id, error_id, date, lines, reason):
        """Posts the correcting entry (adjusting journal, category ERROR_CORRECTION) and closes the error with the journal that fixed it.
        If the error was logged against a journal that is itself wrong in both amount and accounts, use LedgerControls.correct_journal
        (reverse and repost) and close the error with `resolve_error`."""
        self.acct._co(actor, company_id, write=True)
        e = self._error(company_id, error_id)
        if e["status"] != "OPEN":
            raise Conflict(f"error is already {e['status']}")
        with self.db.tx():
            jid = self.jw.post_adjusting_journal(
                actor,
                company_id,
                date,
                f"Correction of {CATALOGUE[e['kind']]['name'].lower()}: {e['description']}"[
                    :200
                ],
                lines,
                reason,
                category="ERROR_CORRECTION",
            )
            self._close(actor, e, "CORRECTED", jid, reason)
            return jid

    def resolve_error(self, actor, company_id, error_id, correction_journal_id, reason):
        """Close an error whose correction was posted another way (e.g. LedgerControls.correct_journal)."""
        self.acct._co(actor, company_id, write=True)
        e = self._error(company_id, error_id)
        if e["status"] != "OPEN":
            raise Conflict(f"error is already {e['status']}")
        if not self.db.one(
            "SELECT id FROM journals WHERE id=? AND company_id=?",
            (correction_journal_id, company_id),
        ):
            raise NotFound("journal")
        with self.db.tx():
            self._close(actor, e, "CORRECTED", correction_journal_id, reason)

    def write_off_error(self, actor, company_id, error_id, reason):
        """An error too small to be worth correcting. Needs the approver permission and a reason; the decision is on the audit trail."""
        self.acct._co(actor, company_id, write=True)
        require(actor, "accounting.manage")
        e = self._error(company_id, error_id)
        if e["status"] != "OPEN":
            raise Conflict(f"error is already {e['status']}")
        with self.db.tx():
            self._close(actor, e, "WRITTEN_OFF", None, reason)

    def _close(self, actor, e, status, jid, reason):
        if not isinstance(reason, str) or not reason.strip():
            raise ValidationFailed("a reason is required")
        self.db.run(
            "UPDATE accounting_errors SET status=?, correction_journal_id=?, resolution=?, resolved_by=?, resolved_at=? WHERE id=?",
            (status, jid, reason.strip(), actor.user_id, now(), e["id"]),
        )
        record(
            self.db,
            actor,
            f"accounting_error.{status.lower()}",
            "accounting_error",
            e["id"],
            {"journal": jid, "reason": reason.strip()},
        )

    def error_summary(self, actor, company_id):
        rows = self.list_errors(actor, company_id)
        by_kind = {}
        for r in rows:
            k = by_kind.setdefault(
                r["kind"],
                {
                    "kind": r["kind"],
                    "open": 0,
                    "corrected": 0,
                    "written_off": 0,
                    "open_amount_minor": 0,
                },
            )
            k[r["status"].lower()] += 1
            if r["status"] == "OPEN":
                k["open_amount_minor"] += r["amount_minor"]
        return {
            "total": len(rows),
            "open": sum(1 for r in rows if r["status"] == "OPEN"),
            "by_kind": sorted(by_kind.values(), key=lambda x: x["kind"]),
        }

    # ---- a student's prepared trial balance vs the ledger -------------------------------------------------------------
    def compare_prepared_trial_balance(
        self, actor, company_id, prepared_rows, as_at=None
    ):
        """prepared_rows: [{code, debit_minor, credit_minor}] as the student wrote them. Compared account by account with the ledger.
        Only reads: nothing is posted and no error is logged. The ledger's own totals are never taken from the client."""
        self.acct._co(actor, company_id)
        if not isinstance(prepared_rows, list) or not prepared_rows:
            raise ValidationFailed("prepared_rows must be a non-empty list")
        prep = {}
        for i, r in enumerate(prepared_rows, 1):
            if (
                not isinstance(r, dict)
                or not isinstance(r.get("code"), str)
                or not r["code"].strip()
            ):
                raise ValidationFailed(f"row {i}: code is required")
            dr, cr = r.get("debit_minor", 0), r.get("credit_minor", 0)
            for v, n in ((dr, "debit_minor"), (cr, "credit_minor")):
                if isinstance(v, bool) or not isinstance(v, int) or v < 0:
                    raise ValidationFailed(
                        f"row {i}: {n} must be a non-negative integer"
                    )
            if r["code"].strip() in prep:
                raise ValidationFailed(f"row {i}: account {r['code']} listed twice")
            prep[r["code"].strip()] = (dr, cr)
        tb = self.acct.trial_balance(actor, company_id, as_at)
        led = {r["code"]: (r["debit_minor"], r["credit_minor"]) for r in tb["rows"]}
        findings = []
        for code in sorted(set(prep) | set(led)):
            pd_, pc = prep.get(code, (0, 0))
            ld, lc = led.get(code, (0, 0))
            if (pd_, pc) == (ld, lc):
                continue
            pnet, lnet = pd_ - pc, ld - lc
            f = {
                "code": code,
                "prepared_debit_minor": pd_,
                "prepared_credit_minor": pc,
                "ledger_debit_minor": ld,
                "ledger_credit_minor": lc,
                "variance_minor": pnet - lnet,
            }
            if code not in prep:
                f["pattern"], f["note"] = (
                    "OMITTED_BALANCE",
                    "the ledger has a balance on this account that your trial balance leaves out",
                )
            elif code not in led:
                f["pattern"], f["note"] = (
                    "NOT_IN_LEDGER",
                    "your trial balance lists an account that has no balance in the ledger (wrong account, or a balance that nets to zero)",
                )
            elif pnet == -lnet and pnet != 0:
                f["pattern"], f["note"] = (
                    "WRONG_SIDE",
                    "the amount is right but it is on the opposite side to the ledger balance",
                )
            elif _same_digits_transposed(abs(pnet), abs(lnet)) and (pnet > 0) == (
                lnet > 0
            ):
                f["pattern"], f["note"] = (
                    "TRANSPOSITION",
                    "two adjacent digits are swapped compared with the ledger balance",
                )
            else:
                f["pattern"], f["note"] = (
                    "AMOUNT_DIFFERS",
                    "the balance differs from the ledger; recheck the account's postings and your extraction",
                )
            findings.append(f)
        pdt, pct = sum(v[0] for v in prep.values()), sum(v[1] for v in prep.values())
        return {
            "as_at": as_at,
            "prepared_total_debit_minor": pdt,
            "prepared_total_credit_minor": pct,
            "prepared_difference_minor": pdt - pct,
            "prepared_balances": pdt == pct,
            "ledger_total_debit_minor": tb["total_debit_minor"],
            "ledger_total_credit_minor": tb["total_credit_minor"],
            "agrees_with_ledger": not findings,
            "findings": findings,
            "diagnosis": diagnose_difference(
                pdt - pct,
                [
                    x
                    for f in findings
                    for x in (
                        f["prepared_debit_minor"],
                        f["prepared_credit_minor"],
                        f["ledger_debit_minor"],
                        f["ledger_credit_minor"],
                    )
                    if x
                ],
            ),
        }

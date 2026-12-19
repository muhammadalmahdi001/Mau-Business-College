"""Customer (AR) and supplier (AP) subledgers: invoices, payments/receipts, credit/debit notes, allocation,
statements, ageing. Every document posts a journal to the control account in the same transaction, so the
subledger and the general ledger cannot drift (checked by AccountingService.integrity_check)."""

import datetime
from ..audit import record
from ..db import new_id, now
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from .accounting import _date

CFG = {
    "AR": {
        "table": "customers",
        "inc": "D",
        "prefix": {"INVOICE": "INV", "PAYMENT": "RCT", "CREDIT_NOTE": "CN"},
        "other": {
            "INVOICE": ("REVENUE",),
            "PAYMENT": ("ASSET",),
            "CREDIT_NOTE": ("REVENUE", "EXPENSE"),
        },
    },
    "AP": {
        "table": "suppliers",
        "inc": "C",
        "prefix": {"INVOICE": "SINV", "PAYMENT": "PAY", "CREDIT_NOTE": "DN"},
        "other": {
            "INVOICE": ("ASSET", "EXPENSE", "LIABILITY"),
            "PAYMENT": ("ASSET",),
            "CREDIT_NOTE": ("ASSET", "EXPENSE"),
        },
    },
}
BUCKETS = ("current", "d1_30", "d31_60", "d61_90", "d90_plus")


class SubledgerService:
    def __init__(self, db, accounting, tax=None):
        self.db = db
        self.acct = accounting
        self.tax = tax
        self.payment_guards = []  # callables(actor, company_id, supplier_id, date, amount); raise to hold a payment

    # ---- helpers -----------------------------------------------------------------------------
    def _party(self, company_id, ledger, party_id):
        if ledger not in CFG:
            raise ValidationFailed("ledger must be AR (customers) or AP (suppliers)")
        p = self.db.one(
            f"SELECT * FROM {CFG[ledger]['table']} WHERE id=? AND company_id=?",
            (party_id, company_id),
        )
        if not p:
            raise NotFound("customer" if ledger == "AR" else "supplier")
        return p

    def _outstanding(self, invoice_id, as_at="9999-12-31"):
        inv = self.db.one(
            "SELECT amount_minor FROM sl_documents WHERE id=?", (invoice_id,)
        )
        used = self.db.one(
            "SELECT COALESCE(SUM(a.amount_minor),0) u FROM sl_allocations a JOIN sl_documents s ON s.id=a.settling_doc_id"
            " WHERE a.invoice_id=? AND s.date<=?",
            (invoice_id, as_at),
        )["u"]
        return inv["amount_minor"] - used

    def _balance(self, company_id, ledger, party_id, as_at="9999-12-31"):
        return self.db.one(
            "SELECT COALESCE(SUM(CASE doc_type WHEN 'INVOICE' THEN amount_minor ELSE -amount_minor END),0) b FROM sl_documents"
            " WHERE company_id=? AND ledger=? AND party_id=? AND date<=?",
            (company_id, ledger, party_id, as_at),
        )["b"]

    def _unallocated(self, doc_id):
        d = self.db.one("SELECT amount_minor FROM sl_documents WHERE id=?", (doc_id,))
        return (
            d["amount_minor"]
            - self.db.one(
                "SELECT COALESCE(SUM(amount_minor),0) u FROM sl_allocations WHERE settling_doc_id=?",
                (doc_id,),
            )["u"]
        )

    def party_balance(self, actor, company_id, ledger, party_id):
        self.acct._co(actor, company_id)
        self._party(company_id, ledger, party_id)
        return self._balance(company_id, ledger, party_id)

    # ---- document creation -----------------------------------------------------------------------
    def _create(
        self,
        actor,
        company_id,
        ledger,
        doc_type,
        party_id,
        date,
        amount,
        other_code,
        reference=None,
        due_date=None,
        allocations=None,
        description=None,
        allow_types=None,
        skip_credit=False,
    ):
        self.acct._co(actor, company_id, write=True)
        if actor.kind != "human":
            raise Forbidden("AI actors cannot post to the ledger")
        if ledger not in CFG:
            raise ValidationFailed("ledger must be AR (customers) or AP (suppliers)")
        cfg = CFG[ledger]
        if isinstance(amount, bool) or not isinstance(amount, int) or amount <= 0:
            raise ValidationFailed("amount must be a positive integer (minor units)")
        d = _date(date, "date")
        with self.db.tx():
            party = self._party(company_id, ledger, party_id)
            if party["status"] != "ACTIVE":
                raise ValidationFailed("party is not active")
            control = self.db.one(
                "SELECT code FROM accounts WHERE company_id=? AND control=? AND active=1",
                (company_id, ledger),
            )
            if not control:
                raise ValidationFailed(
                    f"no active {ledger} control account; seed the chart of accounts first"
                )
            other = self.db.one(
                "SELECT * FROM accounts WHERE company_id=? AND code=?",
                (company_id, str(other_code)),
            )
            if (
                not other
                or other["control"]
                or other["type"] not in (allow_types or cfg["other"][doc_type])
            ):
                raise ValidationFailed(
                    f"account {other_code!r} is not valid for a {ledger} {doc_type.lower().replace('_', ' ')}"
                )
            if doc_type == "INVOICE":
                due = (
                    _date(due_date, "due_date")
                    if due_date
                    else (
                        datetime.date.fromisoformat(d)
                        + datetime.timedelta(days=party["payment_terms_days"])
                    ).isoformat()
                )
                if due < d:
                    raise ValidationFailed("due_date cannot be before the invoice date")
                if (
                    ledger == "AR"
                    and not skip_credit
                    and self._balance(company_id, "AR", party_id) + amount
                    > party["credit_limit_minor"]
                ):
                    raise ValidationFailed(
                        f"credit limit exceeded (limit {party['credit_limit_minor']}, balance {self._balance(company_id, 'AR', party_id)})"
                    )
                if ledger == "AP":
                    if not isinstance(reference, str) or not reference.strip():
                        raise ValidationFailed(
                            "supplier invoice number (reference) is required"
                        )
                    if self.db.one(
                        "SELECT id FROM sl_documents WHERE company_id=? AND ledger='AP' AND party_id=? AND doc_type='INVOICE' AND reference=?",
                        (company_id, party_id, reference.strip()),
                    ):
                        raise Conflict(
                            "duplicate supplier invoice: this invoice number was already recorded for this supplier"
                        )
            else:
                due = None
            inc_control = (
                cfg["inc"]
                if doc_type == "INVOICE"
                else ("C" if cfg["inc"] == "D" else "D")
            )
            side = lambda s: "debit" if s == "D" else "credit"
            opp = "C" if inc_control == "D" else "D"
            lines = [
                {"account": control["code"], side(inc_control): amount},
                {"account": other["code"], side(opp): amount},
            ]
            docid = new_id()
            n = self.db.one(
                "SELECT COUNT(*)+1 n FROM sl_documents WHERE company_id=? AND ledger=? AND doc_type=?",
                (company_id, ledger, doc_type),
            )["n"]
            number = f"{cfg['prefix'][doc_type]}-{n:06d}"
            label = f"{number} {'customer' if ledger == 'AR' else 'supplier'} {party['name']}"
            jid = self.acct._post(
                actor,
                company_id,
                d,
                description or label,
                lines,
                "SUBLEDGER",
                f"sl:{docid}",
                None,
                allow_control=True,
            )
            self.db.insert(
                "sl_documents",
                id=docid,
                institution_id=actor.institution_id,
                company_id=company_id,
                ledger=ledger,
                party_id=party_id,
                doc_type=doc_type,
                number=number,
                date=d,
                due_date=due,
                amount_minor=amount,
                reference=reference.strip() if isinstance(reference, str) else None,
                journal_id=jid,
                created_by=actor.user_id,
                created_at=now(),
            )
            record(
                self.db,
                actor,
                f"sl.{ledger.lower()}.{doc_type.lower()}",
                "sl_document",
                docid,
                {
                    "number": number,
                    "party_id": party_id,
                    "amount_minor": amount,
                    "journal_id": jid,
                },
            )
            if allocations:
                if doc_type == "INVOICE":
                    raise ValidationFailed(
                        "invoices cannot be allocated to other documents"
                    )
                self._allocate(actor, company_id, docid, allocations)
            return docid

    def _allocate(self, actor, company_id, doc_id, allocations):
        doc = self.db.one(
            "SELECT * FROM sl_documents WHERE id=? AND company_id=?",
            (doc_id, company_id),
        )
        if not doc:
            raise NotFound("document")
        if doc["doc_type"] == "INVOICE":
            raise ValidationFailed("only payments and credit notes can be allocated")
        if not isinstance(allocations, list) or not allocations:
            raise ValidationFailed("allocations must be a non-empty list")
        remaining, seen = self._unallocated(doc_id), set()
        for a in allocations:
            iid, amt = (
                (a or {}).get("invoice_id"),
                (a or {}).get("amount", (a or {}).get("amount_minor")),
            )  # every other money field is *_minor, so accept that name too
            if isinstance(amt, bool) or not isinstance(amt, int) or amt <= 0:
                raise ValidationFailed("allocation amount must be a positive integer")
            inv = self.db.one(
                "SELECT * FROM sl_documents WHERE id=? AND company_id=? AND ledger=? AND party_id=? AND doc_type='INVOICE'",
                (iid, company_id, doc["ledger"], doc["party_id"]),
            )
            if not inv:
                raise ValidationFailed(
                    "allocation must target an invoice of the same party"
                )
            if iid in seen:
                raise ValidationFailed("duplicate invoice in allocations")
            seen.add(iid)
            if amt > remaining:
                raise ValidationFailed(
                    "allocations exceed the unallocated amount of the document"
                )
            if amt > self._outstanding(iid):
                raise ValidationFailed(
                    f"allocation exceeds outstanding balance of {inv['number']}"
                )
            remaining -= amt
            self.db.insert(
                "sl_allocations",
                company_id=company_id,
                ledger=doc["ledger"],
                settling_doc_id=doc_id,
                invoice_id=iid,
                amount_minor=amt,
                created_at=now(),
            )
        record(
            self.db,
            actor,
            "sl.allocate",
            "sl_document",
            doc_id,
            {"allocations": allocations},
        )

    def allocate(self, actor, company_id, doc_id, allocations):
        """Apply the unallocated ('on account') part of a payment or credit note to invoices."""
        self.acct._co(actor, company_id, write=True)
        with self.db.tx():
            self._allocate(actor, company_id, doc_id, allocations)

    # ---- named operations (spec codes AC010-AC013, AC030/31, AC040/41) -------------------------------
    def customer_invoice(
        self,
        actor,
        company_id,
        customer_id,
        date,
        amount_minor,
        revenue_account="4000",
        due_date=None,
        reference=None,
    ):
        return self._create(
            actor,
            company_id,
            "AR",
            "INVOICE",
            customer_id,
            date,
            amount_minor,
            revenue_account,
            reference,
            due_date,
        )

    def customer_receipt(
        self,
        actor,
        company_id,
        customer_id,
        date,
        amount_minor,
        bank_account="1000",
        allocations=None,
        reference=None,
    ):
        return self._create(
            actor,
            company_id,
            "AR",
            "PAYMENT",
            customer_id,
            date,
            amount_minor,
            bank_account,
            reference,
            None,
            allocations,
        )

    def customer_refund(
        self,
        actor,
        company_id,
        customer_id,
        date,
        amount_minor,
        bank_account="1000",
        credit_note_id=None,
        reference=None,
    ):
        """Pays a customer's credit balance back out (Dr receivable / Cr bank). If credit_note_id is given, that note's unapplied
        amount is allocated to the refund so the ledger nets to zero."""
        with self.db.tx():
            self.acct._co(actor, company_id, write=True)
            bal = self._balance(company_id, "AR", customer_id)
            if (
                isinstance(amount_minor, bool)
                or not isinstance(amount_minor, int)
                or amount_minor <= 0
            ):
                raise ValidationFailed(
                    "amount must be a positive integer (minor units)"
                )
            if amount_minor > -bal:
                raise ValidationFailed(
                    f"refund exceeds the credit held for the customer ({max(0, -bal)})"
                )
            doc = self._create(
                actor,
                company_id,
                "AR",
                "INVOICE",
                customer_id,
                date,
                amount_minor,
                bank_account,
                reference or "REFUND",
                None,
                None,
                None,
                allow_types=("ASSET",),
                skip_credit=True,
            )
            if credit_note_id:
                n = self.db.one(
                    "SELECT id,party_id,doc_type FROM sl_documents WHERE id=? AND company_id=?",
                    (credit_note_id, company_id),
                )
                if (
                    not n
                    or n["party_id"] != customer_id
                    or n["doc_type"] != "CREDIT_NOTE"
                ):
                    raise NotFound("credit note")
                self._allocate(
                    actor,
                    company_id,
                    credit_note_id,
                    [
                        {
                            "invoice_id": doc,
                            "amount": min(
                                amount_minor, self._unallocated(credit_note_id)
                            ),
                        }
                    ],
                )
            return doc

    def customer_credit_note(
        self,
        actor,
        company_id,
        customer_id,
        date,
        amount_minor,
        revenue_account="4000",
        allocations=None,
        reference=None,
        tax_code=None,
    ):
        """tax_code (TX006/TX011 symmetry with invoices): amount_minor is tax-exclusive; the customer is
        credited for the tax-inclusive gross, and the output tax previously recognised on that amount is
        reversed back out of the tax control account (TaxService.reclassify_from_document(reverse=True))."""
        if tax_code and not self.tax:
            raise ValidationFailed("tax service not available")
        with self.db.tx():
            amount = amount_minor
            if tax_code:
                amount = self.tax.compute_tax(
                    actor, company_id, tax_code, amount_minor, "EXCLUSIVE", date
                )["gross_minor"]
            docid = self._create(
                actor,
                company_id,
                "AR",
                "CREDIT_NOTE",
                customer_id,
                date,
                amount,
                revenue_account,
                reference,
                None,
                allocations,
            )
            if tax_code:
                self.tax.reclassify_from_document(
                    actor,
                    company_id,
                    tax_code,
                    date,
                    revenue_account,
                    amount_minor,
                    "EXCLUSIVE",
                    "Tax reversal on customer credit note",
                    source_ref=f"sl_credit_note:{docid}",
                    reverse=True,
                )
            return docid

    def supplier_invoice(
        self,
        actor,
        company_id,
        supplier_id,
        date,
        amount_minor,
        invoice_number,
        debit_account="5000",
        due_date=None,
    ):
        return self._create(
            actor,
            company_id,
            "AP",
            "INVOICE",
            supplier_id,
            date,
            amount_minor,
            debit_account,
            invoice_number,
            due_date,
        )

    def supplier_payment(
        self,
        actor,
        company_id,
        supplier_id,
        date,
        amount_minor,
        bank_account="1000",
        allocations=None,
        reference=None,
    ):
        for g in self.payment_guards:
            g(actor, company_id, supplier_id, date, amount_minor)
        return self._create(
            actor,
            company_id,
            "AP",
            "PAYMENT",
            supplier_id,
            date,
            amount_minor,
            bank_account,
            reference,
            None,
            allocations,
        )

    def supplier_debit_note(
        self,
        actor,
        company_id,
        supplier_id,
        date,
        amount_minor,
        credit_account="5000",
        allocations=None,
        reference=None,
        tax_code=None,
    ):
        """tax_code: amount_minor is tax-exclusive; the supplier's AP is debited for the tax-inclusive gross, and
        the input tax previously recognised on that amount is reversed back out of the tax control account."""
        if tax_code and not self.tax:
            raise ValidationFailed("tax service not available")
        with self.db.tx():
            amount = amount_minor
            if tax_code:
                amount = self.tax.compute_tax(
                    actor, company_id, tax_code, amount_minor, "EXCLUSIVE", date
                )["gross_minor"]
            docid = self._create(
                actor,
                company_id,
                "AP",
                "CREDIT_NOTE",
                supplier_id,
                date,
                amount,
                credit_account,
                reference,
                None,
                allocations,
            )
            if tax_code:
                self.tax.reclassify_from_document(
                    actor,
                    company_id,
                    tax_code,
                    date,
                    credit_account,
                    amount_minor,
                    "EXCLUSIVE",
                    "Tax reversal on supplier debit note",
                    source_ref=f"sl_debit_note:{docid}",
                    reverse=True,
                )
            return docid

    def list_documents(self, actor, company_id, ledger, party_id=None):
        self.acct._co(actor, company_id)
        q, a = (
            "SELECT * FROM sl_documents WHERE company_id=? AND ledger=?",
            [company_id, ledger],
        )
        if party_id:
            q += " AND party_id=?"
            a.append(party_id)
        docs = self.db.all(q + " ORDER BY date,number", a)
        for d in docs:
            d["outstanding_minor"] = (
                self._outstanding(d["id"]) if d["doc_type"] == "INVOICE" else None
            )
            d["unallocated_minor"] = (
                self._unallocated(d["id"]) if d["doc_type"] != "INVOICE" else None
            )
        return docs

    # ---- AC032 / AC042 statement ----------------------------------------------------------------------
    def statement(self, actor, company_id, ledger, party_id, from_date, to_date):
        self.acct._co(actor, company_id)
        party = self._party(company_id, ledger, party_id)
        f, t = _date(from_date, "from_date"), _date(to_date, "to_date")
        bal = opening = self._balance(
            company_id,
            ledger,
            party_id,
            (datetime.date.fromisoformat(f) - datetime.timedelta(days=1)).isoformat(),
        )
        rows = []
        for d in self.db.all(
            "SELECT * FROM sl_documents WHERE company_id=? AND ledger=? AND party_id=? AND date>=? AND date<=? ORDER BY date,number",
            (company_id, ledger, party_id, f, t),
        ):
            bal += (
                d["amount_minor"] if d["doc_type"] == "INVOICE" else -d["amount_minor"]
            )
            rows.append(
                {
                    "date": d["date"],
                    "number": d["number"],
                    "type": d["doc_type"],
                    "reference": d["reference"],
                    "debit_minor": d["amount_minor"]
                    if (d["doc_type"] == "INVOICE") == (ledger == "AR")
                    else 0,
                    "credit_minor": 0
                    if (d["doc_type"] == "INVOICE") == (ledger == "AR")
                    else d["amount_minor"],
                    "balance_minor": bal,
                }
            )
        return {
            "party": {"id": party["id"], "name": party["name"]},
            "ledger": ledger,
            "from": f,
            "to": t,
            "opening_minor": opening,
            "rows": rows,
            "closing_minor": bal,
        }

    # ---- AC033 / AC043 ageing ---------------------------------------------------------------------------
    def ageing(self, actor, company_id, ledger, as_at):
        self.acct._co(actor, company_id)
        t = _date(as_at, "as_at")
        today = datetime.date.fromisoformat(t)
        parties, totals = {}, {k: 0 for k in (*BUCKETS, "unapplied")}
        for inv in self.db.all(
            "SELECT * FROM sl_documents WHERE company_id=? AND ledger=? AND doc_type='INVOICE' AND date<=?",
            (company_id, ledger, t),
        ):
            out = self._outstanding(inv["id"], t)
            if out <= 0:
                continue
            late = (today - datetime.date.fromisoformat(inv["due_date"])).days
            b = (
                "current"
                if late <= 0
                else "d1_30"
                if late <= 30
                else "d31_60"
                if late <= 60
                else "d61_90"
                if late <= 90
                else "d90_plus"
            )
            row = parties.setdefault(
                inv["party_id"], {k: 0 for k in (*BUCKETS, "unapplied")}
            )
            row[b] += out
            totals[b] += out
        for s in self.db.all(
            "SELECT * FROM sl_documents WHERE company_id=? AND ledger=? AND doc_type<>'INVOICE' AND date<=?",
            (company_id, ledger, t),
        ):
            used = self.db.one(
                "SELECT COALESCE(SUM(amount_minor),0) u FROM sl_allocations WHERE settling_doc_id=?",
                (s["id"],),
            )["u"]
            if s["amount_minor"] - used > 0:
                row = parties.setdefault(
                    s["party_id"], {k: 0 for k in (*BUCKETS, "unapplied")}
                )
                row["unapplied"] += s["amount_minor"] - used
                totals["unapplied"] += s["amount_minor"] - used
        rows = []
        for pid, r in parties.items():
            r["party_id"] = pid
            r["party"] = self._party(company_id, ledger, pid)["name"]
            r["total_minor"] = sum(r[b] for b in BUCKETS) - r["unapplied"]
            rows.append(r)
        totals["total_minor"] = sum(totals[b] for b in BUCKETS) - totals["unapplied"]
        return {
            "as_at": t,
            "ledger": ledger,
            "rows": sorted(rows, key=lambda r: r["party"]),
            "totals": totals,
        }

    def reconcile_to_control(self, actor, company_id, ledger):
        """AX013: subledger total vs control account balance."""
        self.acct._co(actor, company_id)
        ctl = self.db.one(
            "SELECT id FROM accounts WHERE company_id=? AND control=?",
            (company_id, ledger),
        )
        if not ctl:
            raise NotFound("control account")
        g = self.db.one(
            "SELECT COALESCE(SUM(debit_minor),0) d, COALESCE(SUM(credit_minor),0) c FROM journal_lines WHERE account_id=?",
            (ctl["id"],),
        )
        ledger_bal = (g["d"] - g["c"]) if ledger == "AR" else (g["c"] - g["d"])
        sub = self.db.one(
            "SELECT COALESCE(SUM(CASE doc_type WHEN 'INVOICE' THEN amount_minor ELSE -amount_minor END),0) t FROM sl_documents"
            " WHERE company_id=? AND ledger=?",
            (company_id, ledger),
        )["t"]
        return {
            "control_balance_minor": ledger_bal,
            "subledger_total_minor": sub,
            "difference_minor": ledger_bal - sub,
            "reconciled": ledger_bal == sub,
        }

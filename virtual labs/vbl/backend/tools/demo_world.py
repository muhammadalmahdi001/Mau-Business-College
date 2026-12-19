"""Builds a populated demo institution + company so printable documents can be generated and smoke-tested.
Usage:  PYTHONPATH=. VBL_SECRET=x python3 tools/demo_world.py [outdir]   -> writes one sample PDF per document type."""

import os, sys

os.environ.setdefault("VBL_SECRET", "demo-secret-not-for-production")
from vbl.container import VBL
from vbl.security import Actor

PW = "Str0ngPassw0rd"


def build(seed=7):
    v = VBL()
    root = v.platform.bootstrap_platform_admin("root@demo.test", "Root", PW)
    inst = v.platform.create_institution(root, "DEMO", "Demo Institute")
    admin = Actor(
        v.platform.create_user(
            root, "admin@demo.test", "Admin", PW, "institution_admin", inst
        ),
        inst,
        "institution_admin",
    )
    mk = lambda email, role: Actor(
        v.platform.create_user(admin, email, email.split("@")[0], PW, role), inst, role
    )
    trainer, assessor, student = (
        mk("trainer@demo.test", "trainer"),
        mk("assessor@demo.test", "assessor"),
        mk("student@demo.test", "student"),
    )
    cid = v.company.generate_company(
        student, seed, employees=8, customers=4, suppliers=3, products=6
    )
    a = v.accounting
    a.seed_default_chart(student, cid)
    a.create_monthly_periods(student, cid, 2026)
    a.post_journal(
        student,
        cid,
        "2026-01-01",
        "Capital introduced",
        [
            {"account": "1000", "debit": 90_000_000},
            {"account": "3000", "credit": 90_000_000},
        ],
    )
    v.trade.generate_transaction_history(
        trainer, cid, seed, "2026-02-01", "2026-04-30", 6
    )
    return dict(
        v=v,
        root=root,
        inst=inst,
        admin=admin,
        trainer=trainer,
        assessor=assessor,
        student=student,
        cid=cid,
    )


if __name__ == "__main__":
    w = build()
    print("company", w["cid"])

"""Shared fixture for the EDU test modules: a world with a course, a trainer, learners, approved knowledge documents and the EDU model test double."""
from __future__ import annotations
from silas.api.app import create_wsgi
from tests.fixtures.edu_stub import EduStub
from tests.fixtures.stub_servers import default_responder
from tests.test_api import ApiBase, Client
from tests.helpers import make_user

DOC_ACCOUNTING = """# Accounting Basics

The accounting equation states that assets equal liabilities plus owner's equity in every business.

A trial balance lists all ledger account balances and checks that total debits equal total credits.

Break-even analysis finds the number of units where total revenue equals total costs, using fixed costs divided by the contribution margin per unit.

Depreciation spreads the cost of a non-current asset over its useful life, and it is a non-cash expense in the income statement.

Working capital is current assets minus current liabilities and shows short-term financial health.
"""

DOC_SYLLABUS = """Unit 1: Recording Transactions
Learning outcomes
- Define the accounting equation
- Prepare a trial balance from ledger balances
- Understand double entry bookkeeping

Unit 2: Costing and Decisions
Learners will be able to calculate the break-even point for a single product.
Learners will be able to evaluate the effect of depreciation on profit.
"""

CURRICULUM = {
    "code": "BUS101", "title": "Principles of Accounting", "subject": "accounting", "level": "certificate", "programme": "Business Management",
    "units": [
        {"title": "Recording Transactions", "hours": 12, "objectives": ["Define the accounting equation", "Prepare a trial balance from ledger balances"],
         "concepts": [{"name": "Accounting equation", "description": "Assets equal liabilities plus equity", "importance": 0.9},
                      {"name": "Trial balance", "description": "Checks that debits equal credits", "importance": 0.7, "prerequisites": ["Accounting equation"]}]},
        {"title": "Costing and Decisions", "hours": 12, "objectives": ["Calculate the break-even point for a single product", "Evaluate the effect of depreciation on profit"],
         "concepts": [{"name": "Break-even analysis", "description": "Units where revenue equals costs", "importance": 0.8, "prerequisites": ["Trial balance"]},
                      {"name": "Depreciation", "description": "Allocation of asset cost", "importance": 0.6, "prerequisites": ["Accounting equation"]}]}],
    "competencies": [{"code": "C1", "title": "Prepare financial records", "required": True,
                      "elements": [{"code": "1", "title": "Record transactions", "criteria": [{"code": "1.1", "text": "Post transactions to the correct ledger accounts"}, {"code": "1.2", "text": "Prepare a trial balance that balances"}]}]},
                     {"code": "C2", "title": "Analyse costs", "required": False, "elements": [{"code": "2", "title": "Break-even", "criteria": [{"code": "2.1", "text": "Calculate the break-even point"}]}]}]}


class EduBase(ApiBase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.stub = EduStub()
        cls.srv.state.responder = cls.stub

    @classmethod
    def tearDownClass(cls):
        cls.srv.state.responder = default_responder
        super().tearDownClass()

    def setUp(self):
        super().setUp()
        self.stub.reset()
        self.s2 = make_user(self.app, "student", "student2", name="Student Two")
        self.s3 = make_user(self.app, "student", "student3", name="Student Three")
        self.c["s2"], self.c["s3"] = (Client(self.wsgi, self.app.tokens.issue(p)) for p in (self.s2, self.s3))
        self.edu = self.app.edu
        self.p = {"student": self.users["student"], "trainer": self.users["trainer"], "staff": self.users["staff"], "registrar": self.users["registrar"], "admin": self.users["admin"], "s2": self.s2, "s3": self.s3}

    # ------------------------------------------------------------------ world builders
    def ok(self, r, status=200):
        self.assertEqual(r["status"], status, r["json"])
        return r["json"]["data"]

    def make_course(self, with_docs=True, enrol=True):
        d = self.ok(self.c["registrar"].post("/edu/curriculum/import", {"curriculum": CURRICULUM}), 201)
        self.cid = d["course"]["id"]
        if enrol:
            self.ok(self.c["registrar"].post(f"/edu/courses/{self.cid}/enrolments", {"user_id": self.p["trainer"].user_id, "role": "trainer"}), 201)
            for k in ("student", "s2", "s3"):
                self.ok(self.c["registrar"].post(f"/edu/courses/{self.cid}/enrolments", {"user_id": self.p[k].user_id}), 201)
        if with_docs:
            self.doc_ids = [self.ingest("Accounting Basics", DOC_ACCOUNTING, "accounting.md")]
            self.ok(self.c["registrar"].put(f"/edu/courses/{self.cid}/documents", {"document_ids": self.doc_ids}))
        return self.cid

    def ingest(self, title, text, filename):
        repo = self.app.knowledge.repo
        if not hasattr(self, "_src"):
            self._src = repo.register_source(self.p["admin"], "EDU test source", trust=0.9)["id"]
        r = repo.ingest(self.p["admin"], self._src, filename, text.encode(), title=title, auto_approve=True)
        return r.document_id

    def concept_ids(self):
        return {c["name"]: c["id"] for c in self.edu.curriculum.concepts(self.cid)}

    def record(self, who, concept, correct, n=1, **kw):
        cid = self.concept_ids()[concept]
        out = None
        for _ in range(n):
            out = self.ok(self.c[who].post(f"/edu/courses/{self.cid}/evidence", {"concept_id": cid, "correct": correct, **kw}), 201)
        return out

    def approve_items(self, count=4, kind="mcq", concept=None):
        d = self.ok(self.c["trainer"].post(f"/edu/courses/{self.cid}/items/generate", {"kind": kind, "count": count, **({"concept": concept} if concept else {})}))
        for it in d["items"]:
            self.ok(self.c["trainer"].put(f"/edu/items/{it['id']}/status", {"status": "approved"}))
        return d["items"]

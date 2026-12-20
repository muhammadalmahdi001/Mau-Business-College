"""Shared fixture for the DOC test modules: a world with users in several roles, helpers to upload documents and the AI model test double."""
from __future__ import annotations
import base64
import io

from tests.fixtures.ai_stub import AIStub
from tests.fixtures.stub_servers import default_responder
from tests.helpers import make_user
from tests.test_api import ApiBase, Client

FEES = """FEES POLICY

1. Purpose
This policy sets out the tuition fee payable by every student of MAU Business College each term. Fees must be paid before the examination period begins.

2. Fee structure
Tuition fee is KES 45,000 per term. The examination fee is KES 3,000 per term. Students who pay late are charged a penalty of 5% of the outstanding balance.

3. Payment methods
Payment can be made by M-Pesa paybill or by bank deposit. Keep the receipt as proof of payment.

Table 1: Fee schedule
| Item | Amount |
| --- | --- |
| Tuition | 45,000 |
| Examination | 3,000 |
| Total | 48,000 |

4. Refunds
Refunds are only given within 14 days of registration. The Registrar, Dr. Jane Wanjiru, approves all refunds.
"""
FEES_V2 = FEES.replace("KES 45,000", "KES 50,000").replace("| Tuition | 45,000 |", "| Tuition | 50,000 |").replace("| Total | 48,000 |", "| Total | 53,000 |")
EXAM = """EXAMINATION TIMETABLE

The end of term examinations start on 10 March 2026 and end on 21 March 2026. Candidates must carry their student card.

Venue: Main Hall, Thika campus. Late candidates will not be admitted after thirty minutes.
"""


class DocBase(ApiBase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.stub = AIStub()
        cls.srv.state.responder = cls.stub

    @classmethod
    def tearDownClass(cls):
        cls.srv.state.responder = default_responder
        super().tearDownClass()

    def setUp(self):
        super().setUp()
        self.stub.reset()
        self.s2 = make_user(self.app, "student", "student2", name="Student Two")
        self.c["s2"] = Client(self.wsgi, self.app.tokens.issue(self.s2))
        self.doc = self.app.doc

    def ok(self, r, status=200):
        self.assertEqual(r["status"], status, r["json"])
        return r["json"]["data"]

    def up(self, who="student", text=FEES, filename="fees.txt", **kw):
        body = {"filename": filename, "text": text, **kw}
        r = self.c[who].post("/doc/documents", body)
        self.assertIn(r["status"], (200, 201), r["json"])
        return r["json"]["data"]

    def up_bytes(self, who, filename, data: bytes, **kw):
        r = self.c[who].post("/doc/documents", {"filename": filename, "content_base64": base64.b64encode(data).decode(), **kw})
        self.assertIn(r["status"], (200, 201), r["json"])
        return r["json"]["data"]

    def docx_bytes(self, paragraphs, headings=(), table=None):
        import docx
        d = docx.Document()
        for h in headings:
            d.add_heading(h, 1)
        for p in paragraphs:
            d.add_paragraph(p)
        if table:
            t = d.add_table(rows=len(table), cols=len(table[0]))
            for i, row in enumerate(table):
                for j, c in enumerate(row):
                    t.cell(i, j).text = str(c)
        b = io.BytesIO()
        d.save(b)
        return b.getvalue()

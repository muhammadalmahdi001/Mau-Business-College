"""Batch 24: PDF engine for every printable document in the Lab.

`Doc` accumulates a document as plain structured content (title, key/value blocks, tables, paragraphs, signature
lines) and renders it with reportlab. The same structured content is hashed (`content_hash`) so a printed copy can
be verified later without depending on PDF byte-for-byte reproducibility (PDF metadata carries timestamps).
Money is always integer minor units and is formatted here only, never computed here.
"""

import hashlib
import io
import json
import datetime as _dt

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as _canvas
from reportlab.platypus import (
    BaseDocTemplate,
    Frame,
    KeepTogether,
    PageBreak,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.lib.enums import TA_RIGHT

INK = colors.HexColor("#1f2937")
ACCENT = colors.HexColor("#0f4c81")
GRID = colors.HexColor("#cbd5e1")
BAND = colors.HexColor("#f1f5f9")
_SS = getSampleStyleSheet()
BODY = ParagraphStyle(
    "body",
    parent=_SS["BodyText"],
    fontName="Helvetica",
    fontSize=9,
    leading=12,
    textColor=INK,
)
SMALL = ParagraphStyle("small", parent=BODY, fontSize=7.5, leading=9.5)
CELL = ParagraphStyle("cell", parent=BODY, fontSize=8, leading=10)
CELL_R = ParagraphStyle("cellr", parent=CELL, alignment=TA_RIGHT)
H1 = ParagraphStyle(
    "h1",
    parent=BODY,
    fontName="Helvetica-Bold",
    fontSize=15,
    leading=18,
    textColor=ACCENT,
)
H2 = ParagraphStyle(
    "h2",
    parent=BODY,
    fontName="Helvetica-Bold",
    fontSize=10.5,
    leading=13,
    textColor=ACCENT,
    spaceBefore=8,
    spaceAfter=3,
)


def fmt_money(minor, currency=""):
    """Integer minor units -> '1,234.50' (negatives in brackets, as accountants expect)."""
    if minor is None or minor == "":
        return ""
    if isinstance(minor, bool) or not isinstance(minor, int):
        return str(minor)
    s = f"{abs(minor) // 100:,}.{abs(minor) % 100:02d}"
    s = f"({s})" if minor < 0 else s
    return f"{currency} {s}".strip() if currency else s


def fmt_bp(bp):
    return "" if bp is None else f"{bp / 100:.2f}%"


def _esc(x):
    s = "" if x is None else str(x)
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


class _Numbered(_canvas.Canvas):
    """Two-pass canvas so the footer can say 'Page X of Y'."""

    def __init__(self, *a, **kw):
        super().__init__(*a, **kw)
        self._saved = []

    def showPage(self):
        self._saved.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        n = len(self._saved)
        for st in self._saved:
            self.__dict__.update(st)
            self._footer(n)
            super().showPage()
        super().save()

    def _footer(self, total):
        w, _ = self._pagesize
        self.setFont("Helvetica", 7)
        self.setFillColor(colors.HexColor("#64748b"))
        self.drawString(15 * mm, 9 * mm, self._footer_left)
        self.drawRightString(w - 15 * mm, 9 * mm, f"Page {self._pageNumber} of {total}")
        if self._watermark:
            self.saveState()
            self.setFont("Helvetica-Bold", 70)
            self.setFillColor(colors.Color(0.85, 0.2, 0.2, alpha=0.10))
            self.translate(w / 2, self._pagesize[1] / 2)
            self.rotate(40)
            self.drawCentredString(0, 0, self._watermark)
            self.restoreState()


class Doc:
    def __init__(
        self,
        title,
        company=None,
        number=None,
        subtitle=None,
        currency="",
        landscape_=False,
        watermark=None,
        generated_by=None,
    ):
        self.title, self.company, self.number, self.subtitle = (
            title,
            company,
            number,
            subtitle,
        )
        self.currency, self.landscape, self.watermark, self.generated_by = (
            currency,
            landscape_,
            watermark,
            generated_by,
        )
        self.items = []  # structured content (hashed)
        self._flow = []
        self.generated_at = None

    # ---- content ----------------------------------------------------------------------------------------------
    def money(self, minor):
        return fmt_money(minor, "")

    def meta(self, pairs, cols=2):
        pairs = [(k, "" if v is None else str(v)) for k, v in pairs if v is not None]
        self.items.append(["meta", pairs])
        if not pairs:
            return self
        cells = [Paragraph(f"<b>{_esc(k)}</b><br/>{_esc(v)}", CELL) for k, v in pairs]
        while len(cells) % cols:
            cells.append("")
        rows = [cells[i : i + cols] for i in range(0, len(cells), cols)]
        t = Table(rows, hAlign="LEFT")
        t.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("BOX", (0, 0), (-1, -1), 0.5, GRID),
                    ("INNERGRID", (0, 0), (-1, -1), 0.25, GRID),
                    ("BACKGROUND", (0, 0), (-1, -1), BAND),
                    ("TOPPADDING", (0, 0), (-1, -1), 3),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
                ]
            )
        )
        self._flow += [t, Spacer(1, 6)]
        return self

    def section(self, text):
        self.items.append(["section", text])
        self._flow.append(Paragraph(_esc(text), H2))
        return self

    def para(self, text, small=False):
        self.items.append(["para", text])
        self._flow.append(
            Paragraph(_esc(text).replace("\n", "<br/>"), SMALL if small else BODY)
        )
        self._flow.append(Spacer(1, 4))
        return self

    def bullets(self, lines):
        lines = [str(x) for x in lines]
        self.items.append(["bullets", lines])
        for ln in lines:
            self._flow.append(Paragraph("&bull; " + _esc(ln), BODY))
        self._flow.append(Spacer(1, 4))
        return self

    def table(
        self,
        headers,
        rows,
        money_cols=(),
        right_cols=(),
        totals=None,
        widths=None,
        empty="No records.",
    ):
        """rows: list of lists. money_cols: indexes holding integer minor units. totals: optional final row (same width)."""
        rows = [list(r) for r in rows]
        self.items.append(["table", headers, rows, list(money_cols), totals])
        if not headers:
            return self
        if not rows and not totals:
            self._flow.append(Paragraph(f"<i>{_esc(empty)}</i>", SMALL))
            self._flow.append(Spacer(1, 4))
            return self
        right = set(money_cols) | set(right_cols)

        def cell(i, v, bold=False):
            txt = fmt_money(v) if i in money_cols and isinstance(v, int) else _esc(v)
            if bold:
                txt = f"<b>{txt}</b>"
            return Paragraph(txt, CELL_R if i in right else CELL)

        data = [
            [
                Paragraph(
                    f"<font color='white'><b>{_esc(h)}</b></font>",
                    CELL_R if i in right else CELL,
                )
                for i, h in enumerate(headers)
            ]
        ]
        data += [[cell(i, v) for i, v in enumerate(r)] for r in rows]
        if totals:
            data.append([cell(i, v, True) for i, v in enumerate(totals)])
        t = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
        st = [
            ("BACKGROUND", (0, 0), (-1, 0), ACCENT),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LINEBELOW", (0, 1), (-1, -1), 0.25, GRID),
            ("TOPPADDING", (0, 0), (-1, -1), 2.5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
        ]
        for i in range(2, len(data), 2):
            st.append(("BACKGROUND", (0, i), (-1, i), BAND))
        if totals:
            st += [
                ("LINEABOVE", (0, -1), (-1, -1), 0.8, INK),
                ("BACKGROUND", (0, -1), (-1, -1), colors.white),
            ]
        t.setStyle(TableStyle(st))
        self._flow += [t, Spacer(1, 6)]
        return self

    def signatures(self, roles):
        roles = list(roles)
        self.items.append(["signatures", roles])
        cells = [
            [
                Paragraph(
                    f"<br/><br/>______________________________<br/><b>{_esc(r)}</b><br/>Name / Signature / Date",
                    CELL,
                )
                for r in roles[i : i + 3]
            ]
            for i in range(0, len(roles), 3)
        ]
        for row in cells:
            while len(row) < 3:
                row.append("")
        t = Table(cells, hAlign="LEFT")
        self._flow.append(KeepTogether([Spacer(1, 10), t]))
        return self

    # ---- generic structured data (used for analytical reports whose shape is a plain dict/list tree) ---------------
    _HIDE = (
        "id",
        "institution_id",
        "company_id",
        "created_by",
        "created_at",
        "updated_at",
        "version",
        "journal_id",
        "party_id",
    )

    @staticmethod
    def humanize(key):
        k = str(key)
        for suf in ("_minor", "_bp"):
            if k.endswith(suf):
                k = k[: -len(suf)]
        return k.replace("_", " ").strip().capitalize()

    def _val(self, key, v):
        if isinstance(v, bool):
            return "Yes" if v else "No"
        if isinstance(v, int) and str(key).endswith("_minor"):
            return fmt_money(v)
        if isinstance(v, int) and str(key).endswith("_bp"):
            return fmt_bp(v)
        if isinstance(v, (list, tuple)):
            return ", ".join(str(x) for x in v)
        if isinstance(v, dict):
            return ", ".join(f"{k}: {x}" for k, x in v.items())
        return "" if v is None else v

    @staticmethod
    def _flatten(row):
        out = {}
        for k, v in row.items():
            if isinstance(v, dict) and all(
                not isinstance(x, (dict, list)) for x in v.values()
            ):
                for k2, v2 in v.items():
                    out[f"{k}.{k2}"] = v2
            else:
                out[k] = v
        return out

    def data(self, obj, heading=None, depth=0, hide=()):
        """Render any JSON-like tree: scalars -> a key/value block, lists of dicts -> tables, nested dicts -> sections."""
        hide = set(self._HIDE) | set(hide)
        if isinstance(obj, dict):
            obj = {
                ("(none)" if k is None else str(k)): v for k, v in obj.items()
            }  # keys may be None / ints in analytic output
        if heading and depth:
            self.section(self.humanize(heading))
        if isinstance(obj, dict):
            scal = [
                (self.humanize(k), self._val(k, v))
                for k, v in obj.items()
                if k not in hide
                and not k.endswith("_id")
                and not isinstance(v, (dict, list))
                or (
                    isinstance(v, list)
                    and v
                    and not isinstance(v[0], (dict, list))
                    and k not in hide
                )
            ]
            if scal:
                self.meta(scal)
            for k, v in obj.items():
                if k in hide:
                    continue
                if isinstance(v, dict) and v:
                    self.data(v, k, depth + 1, hide)
                elif isinstance(v, list) and v and isinstance(v[0], dict):
                    self.data(v, k, depth + 1, hide)
        elif isinstance(obj, list):
            if obj and isinstance(obj[0], dict):
                flat = [self._flatten({str(k): v for k, v in r.items()}) for r in obj]
                cols = []
                for r in flat:
                    for k in r:
                        if (
                            k.split(".")[0] not in hide
                            and not k.endswith("_id")
                            and k not in cols
                            and not isinstance(r[k], (dict, list))
                        ):
                            cols.append(k)
                cols = cols[:9]
                if not cols:
                    self.bullets(
                        [", ".join(f"{k}={v}" for k, v in r.items()) for r in obj]
                    )
                    return self
                rows = [
                    [
                        r.get(c)
                        if (c.endswith("_minor") and isinstance(r.get(c), int))
                        else self._val(c, r.get(c))
                        for c in cols
                    ]
                    for r in flat
                ]
                money = tuple(i for i, c in enumerate(cols) if c.endswith("_minor"))
                self.table(
                    [self.humanize(c.replace(".", " ")) for c in cols],
                    rows,
                    money_cols=money,
                    right_cols=money,
                )
            elif obj:
                self.bullets(obj)
        return self

    def page_break(self):
        self._flow.append(PageBreak())
        return self

    # ---- output ------------------------------------------------------------------------------------------------
    def content_hash(self):
        payload = json.dumps(
            [
                self.title,
                self.company,
                self.number,
                self.subtitle,
                self.currency,
                self.items,
            ],
            sort_keys=True,
            default=str,
        )
        return hashlib.sha256(payload.encode()).hexdigest()

    def render(self, now=None):
        self.generated_at = now or _dt.datetime.now(_dt.timezone.utc).strftime(
            "%Y-%m-%d %H:%M UTC"
        )
        h = self.content_hash()
        self.verification = h[:12].upper()
        size = landscape(A4) if self.landscape else A4
        buf = io.BytesIO()
        left = (
            f"{self.company or 'Virtual Business Lab'}  |  {self.title}{' ' + self.number if self.number else ''}  |  Printed {self.generated_at}"
            f"{' by ' + self.generated_by if self.generated_by else ''}  |  Verify: {self.verification}"
        )
        doc = BaseDocTemplate(
            buf,
            pagesize=size,
            leftMargin=15 * mm,
            rightMargin=15 * mm,
            topMargin=16 * mm,
            bottomMargin=16 * mm,
            title=f"{self.title} {self.number or ''}".strip(),
            author="Virtual Business Lab",
            subject=self.subtitle or "",
            creator="Virtual Business Lab",
            invariant=True,
        )
        doc.addPageTemplates(
            [
                PageTemplate(
                    id="p",
                    frames=[
                        Frame(
                            doc.leftMargin,
                            doc.bottomMargin,
                            doc.width,
                            doc.height,
                            id="f",
                        )
                    ],
                )
            ]
        )
        head = [
            Paragraph(_esc(self.company or "Virtual Business Lab"), SMALL),
            Paragraph(
                _esc(self.title)
                + (
                    f" &nbsp;<font size=11>{_esc(self.number)}</font>"
                    if self.number
                    else ""
                ),
                H1,
            ),
        ]
        if self.subtitle:
            head.append(Paragraph(_esc(self.subtitle), SMALL))
        head.append(Spacer(1, 6))
        wm, fl = self.watermark, left

        class C(_Numbered):
            _footer_left, _watermark = fl, wm

        doc.build(head + self._flow, canvasmaker=C)
        return buf.getvalue()

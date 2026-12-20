"""DOC009 Document Table Extraction.

Finds tables in any document (Word/Excel/PowerPoint/CSV tables arrive as pipe tables; PDF and plain text use whitespace-aligned columns), attaches captions, decides
whether the first row is a header, infers column types (integer, decimal, money, percent, date, text), parses numbers, verifies "Total" rows against their columns and
exports to CSV, JSON or a real .xlsx file (written with the standard library, no Excel needed).
"""
from __future__ import annotations
import csv
import io
import re
import zipfile
from xml.sax.saxutils import escape

from ..ai.textkit import PATTERNS, parse_date, parse_money
from ..core.security import Principal
from ..errors import NotFound, ValidationError
from .structure import analyze

_NUM = re.compile(r"^\(?-?\s*[\d,]+(?:\.\d+)?\)?$")


def parse_number(cell: str) -> float | None:
    s = (cell or "").strip().replace("\u00a0", " ")
    if not s:
        return None
    neg = s.startswith("(") and s.endswith(")")
    s2 = re.sub(r"(?i)^(?:kes|ksh\.?|usd|us\$|\$|€|£)\s*", "", s.strip("()")).replace(",", "").replace(" ", "").rstrip("%")
    s2 = re.sub(r"(?i)(/=|shillings)$", "", s2)
    try:
        v = float(s2)
    except ValueError:
        return None
    return -v if neg else v


def cell_type(cell: str) -> str:
    c = (cell or "").strip()
    if not c:
        return "empty"
    if PATTERNS["percent"].fullmatch(c):
        return "percent"
    if PATTERNS["money_kes"].fullmatch(c) or PATTERNS["money_other"].fullmatch(c):
        return "money"
    if parse_date(c) and len(c) >= 6:
        return "date"
    if _NUM.match(c) or parse_number(c) is not None:
        return "integer" if re.fullmatch(r"\(?-?[\d,]+\)?", c) else "decimal"
    return "text"


def column_types(rows: list[list[str]], width: int) -> list[dict]:
    out = []
    for j in range(width):
        col = [r[j] for r in rows if j < len(r)]
        kinds = [cell_type(c) for c in col]
        nonempty = [k for k in kinds if k != "empty"]
        counts = {k: nonempty.count(k) for k in set(nonempty)}
        top = max(counts, key=counts.get) if counts else "empty"
        numeric_kinds = {"integer", "decimal", "money", "percent"}
        if counts and sum(v for k, v in counts.items() if k in numeric_kinds) / len(nonempty) >= 0.8:
            top = "decimal" if "decimal" in counts else (top if top in numeric_kinds else "integer")
        vals = [parse_number(c) for c in col] if top in numeric_kinds else []
        vals = [v for v in vals if v is not None]
        out.append({"type": top, "empty": kinds.count("empty"), "numeric": ({"n": len(vals), "sum": round(sum(vals), 6), "min": min(vals), "max": max(vals), "mean": round(sum(vals) / len(vals), 6)} if vals else None)})
    return out


def header_confidence(table: dict) -> float:
    hdr, rows = table["header"], table["rows"]
    if not rows:
        return 0.3
    h_types = [cell_type(c) for c in hdr]
    score = 0.4
    if all(t in ("text", "empty") for t in h_types):
        score += 0.25
    body_types = column_types(rows, table["columns"])
    numeric_cols = [j for j, c in enumerate(body_types) if c["type"] in ("integer", "decimal", "money", "percent", "date")]
    if numeric_cols and all(h_types[j] == "text" for j in numeric_cols):
        score += 0.25
    if len({c.strip().lower() for c in hdr if c.strip()}) == len([c for c in hdr if c.strip()]):
        score += 0.1
    return round(min(score, 1.0), 2)


def check_totals(table: dict, types: list[dict], tol: float = 0.01) -> list[dict]:
    out = []
    rows = table["rows"]
    for ri, r in enumerate(rows):
        label = " ".join(c for c in r[:1] if c).lower()
        if not re.search(r"\b(total|sum|grand total|subtotal)\b", label) or ri == 0:
            continue
        for j, t in enumerate(types):
            if t["type"] not in ("integer", "decimal", "money", "percent") or j >= len(r):
                continue
            claimed = parse_number(r[j])
            if claimed is None:
                continue
            body = [parse_number(x[j]) for k, x in enumerate(rows[:ri]) if j < len(x) and not re.search(r"\b(total|subtotal)\b", " ".join(x[:1]).lower())]
            body = [v for v in body if v is not None]
            if not body:
                continue
            calc = sum(body)
            out.append({"row": ri, "column": j, "header": table["header"][j] if j < len(table["header"]) else None, "claimed": claimed, "computed": round(calc, 6),
                        "ok": abs(claimed - calc) <= max(tol * abs(calc), 0.005)})
    return out


def tables_from_text(text: str, structure: dict | None = None) -> list[dict]:
    st = structure or analyze(text)
    caps = st.get("captions", [])
    out = []
    for i, t in enumerate(st.get("tables", [])):
        types = column_types(t["rows"], t["columns"])
        cap = next((c for c in caps if 0 <= t["start"] - c["end"] <= 200 or 0 <= c["start"] - t["end"] <= 120), None)
        out.append({"index": i, "start": t["start"], "end": t["end"], "kind": t["kind"], "caption": ({"label": f"{cap['kind'].title()} {cap['number']}", "title": cap["title"]} if cap else None),
                    "header": t["header"], "rows": t["rows"], "columns": t["columns"], "row_count": len(t["rows"]), "column_types": types, "header_confidence": header_confidence(t),
                    "total_checks": check_totals(t, types)})
    return out


# ------------------------------------------------------------------ exports
def to_csv(table: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(table["header"])
    w.writerows(table["rows"])
    return buf.getvalue()


def _col_letter(i: int) -> str:
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def to_xlsx(tables: list[dict]) -> bytes:
    """Minimal valid .xlsx writer: one sheet per table, numbers stored as numbers, header row bold, inline strings (no shared-string table needed)."""
    if not tables:
        raise ValidationError("no tables to export")
    names = []
    for i, t in enumerate(tables, 1):
        base = re.sub(r"[\[\]:*?/\\]", " ", (t.get("caption") or {}).get("title") or f"Table {i}")[:28].strip() or f"Table {i}"
        n, k = base, 2
        while n.lower() in [x.lower() for x in names]:
            n, k = f"{base[:25]} {k}", k + 1
        names.append(n)
    ct = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>']
    ct += [f'<Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' for i in range(1, len(tables) + 1)]
    ct.append("</Types>")
    wb = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>']
    wb += [f'<sheet name="{escape(n)}" sheetId="{i}" r:id="rId{i}"/>' for i, n in enumerate(names, 1)]
    wb.append("</sheets></workbook>")
    rels = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">']
    rels += [f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1, len(tables) + 1)]
    rels.append(f'<Relationship Id="rId{len(tables) + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'
              '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
              '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
              '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
              '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "".join(ct))
        z.writestr("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr("xl/workbook.xml", "".join(wb))
        z.writestr("xl/_rels/workbook.xml.rels", "".join(rels))
        z.writestr("xl/styles.xml", styles)
        for i, t in enumerate(tables, 1):
            rows_xml = []
            allrows = [t["header"]] + t["rows"]
            types = t.get("column_types") or column_types(t["rows"], t["columns"])
            for ri, r in enumerate(allrows, 1):
                cells = []
                for ci, c in enumerate(r):
                    ref = f"{_col_letter(ci)}{ri}"
                    numeric = ri > 1 and ci < len(types) and types[ci]["type"] in ("integer", "decimal", "money", "percent") and parse_number(c) is not None
                    if numeric:
                        v = parse_number(c)
                        cells.append(f'<c r="{ref}"><v>{v}</v></c>')
                    else:
                        cells.append(f'<c r="{ref}" t="inlineStr"{" s=\"1\"" if ri == 1 else ""}><is><t xml:space="preserve">{escape(str(c))}</t></is></c>')
                rows_xml.append(f'<row r="{ri}">{"".join(cells)}</row>')
            z.writestr(f"xl/worksheets/sheet{i}.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + "".join(rows_xml) + "</sheetData></worksheet>")
    return buf.getvalue()


class TableService:
    def __init__(self, app, reader):
        self.app, self.reader = app, reader

    def extract(self, p: Principal, file_id: str, *, min_rows: int = 1) -> dict:
        f = self.reader.load(p, file_id)
        tabs = [t for t in tables_from_text(f["text"], f["structure"]) if t["row_count"] >= min_rows]
        for t in tabs:
            st = f["structure"]
            t["page"] = next((x["page"] for x in st.get("pages", []) if x["start"] <= t["start"] <= x["end"]), None)
        bad = [c for t in tabs for c in t["total_checks"] if not c["ok"]]
        self.reader.history.record(p.tenant_id, file_id, "extract_tables", actor=p.user_id, result={"tables": len(tabs), "total_mismatches": len(bad)})
        return {"file_id": file_id, "count": len(tabs), "tables": tabs, "total_mismatches": len(bad)}

    def export(self, p: Principal, file_id: str, fmt: str, *, index: int | None = None) -> tuple[bytes, str, str]:
        if fmt not in ("csv", "json", "xlsx"):
            raise ValidationError("format must be csv, json or xlsx")
        ex = self.extract(p, file_id)
        tabs = ex["tables"] if index is None else [t for t in ex["tables"] if t["index"] == index]
        if not tabs:
            raise NotFound("table not found")
        import json
        self.reader.history.record(p.tenant_id, file_id, "export_tables", actor=p.user_id, params={"format": fmt, "index": index}, result={"tables": len(tabs)})
        if fmt == "xlsx":
            return to_xlsx(tabs), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "tables.xlsx"
        if fmt == "json":
            return json.dumps([{k: t[k] for k in ("index", "caption", "header", "rows", "column_types", "total_checks")} for t in tabs], ensure_ascii=False, indent=1).encode(), "application/json", "tables.json"
        return "\n".join(to_csv(t) for t in tabs).encode("utf-8"), "text/csv", "tables.csv"

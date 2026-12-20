"""ANA002 CSV analysis, ANA003 Excel analysis and ANA004 JSON analysis: readers that turn uploaded bytes into a typed ``Frame`` plus an honest read report.

Everything is stdlib: CSV via ``csv``, XLSX through a native reader (``zipfile`` + ``xml.etree``) so the ANA service runs without ``openpyxl``; JSON / JSON-lines
with record discovery, nested-object flattening and optional explosion of nested arrays.  Each reader reports what it did (encoding, delimiter, header row,
skipped title rows, summary rows, formulas, merged cells, ragged rows, depth limits) so a reviewer can see how the data was interpreted.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import math
import re
import zipfile
from collections import Counter
from dataclasses import dataclass, field
from xml.etree import ElementTree as ET

from ..errors import ValidationError
from .frame import MISSING_TOKENS, Frame, normalise_names, parse_number

DECIMAL_COMMA_RX = re.compile(r"^[+-]?\d{1,3}(\.\d{3})*,\d{1,2}$|^[+-]?\d+,\d{1,2}$")
MAX_BYTES = 40_000_000
MAX_ROWS = 500_000
MAX_JSON_DEPTH = 24
SUMMARY_LABELS = re.compile(r"^\s*(grand\s+)?(sub\s*)?total(s)?\b|^\s*(average|mean|sum|count|overall)\s*$", re.I)
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main", "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}
RELNS = "{http://schemas.openxmlformats.org/package/2006/relationships}"
BUILTIN_DATE_FMTS = {14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58}


# ============================================================================================================ shared grid -> frame
def _non_empty(row) -> int:
    return sum(1 for v in row if v is not None and not (isinstance(v, str) and v.strip() == ""))


def _is_textual(v) -> bool:
    if v is None or (isinstance(v, str) and not v.strip()):
        return False
    if isinstance(v, str):
        return parse_number(v)[0] is None
    return False


def detect_header(grid: list[list]) -> tuple[int, list[str]]:
    """Finds the header row.  Skips title/blank rows above the table: the header is the first row that is mostly filled, mostly textual and followed by data."""
    if not grid:
        return 0, []
    width = max(_non_empty(r) for r in grid[:50]) or 1
    for i, row in enumerate(grid[:50]):
        filled = _non_empty(row)
        if filled < max(2, int(0.6 * width)) and width > 1:
            continue
        textual = sum(1 for v in row if _is_textual(v))
        if textual >= max(1, int(0.6 * filled)):
            nxt = grid[i + 1] if i + 1 < len(grid) else []
            if width == 1 or _non_empty(nxt) >= 1 or i == len(grid) - 1:
                return i, [("" if v is None else str(v)) for v in row]
    return 0, [f"column_{j + 1}" for j in range(max(len(r) for r in grid))]


def grid_to_frame(grid: list[list], *, header: bool | int = True, dayfirst: bool = True, drop_summary: bool = True) -> tuple[Frame, dict]:
    grid = [list(r) for r in grid]
    while grid and _non_empty(grid[-1]) == 0:
        grid.pop()
    if not grid:
        raise ValidationError("the file contains no data")
    report: dict = {"skipped_title_rows": 0, "summary_rows_removed": [], "blank_rows_removed": 0, "ragged_rows": 0, "warnings": []}
    if header is False:
        hdr_idx, names_raw = -1, [f"column_{j + 1}" for j in range(max(len(r) for r in grid))]
    elif isinstance(header, int) and not isinstance(header, bool):
        hdr_idx = header
        if hdr_idx >= len(grid):
            raise ValidationError("header_row is beyond the end of the data")
        names_raw = [("" if v is None else str(v)) for v in grid[hdr_idx]]
    else:
        hdr_idx, names_raw = detect_header(grid)
    report["header_row"] = hdr_idx
    report["skipped_title_rows"] = max(hdr_idx, 0)
    width = len(names_raw)
    body = grid[hdr_idx + 1:]
    kept = []
    for r in body:
        if _non_empty(r) == 0:
            report["blank_rows_removed"] += 1
            continue
        if len(r) != width:
            report["ragged_rows"] += 1
            r = (r + [None] * width)[:width]
        kept.append(r)
    if drop_summary and kept:
        out = []
        for k, r in enumerate(kept):
            first = next((v for v in r[:2] if isinstance(v, str) and v.strip()), None)
            if first and SUMMARY_LABELS.match(first) and k >= len(kept) - 4 and k >= 1:
                report["summary_rows_removed"].append({"row": hdr_idx + 2 + k, "label": first.strip()})
                continue
            out.append(r)
        kept = out
    if len(kept) > MAX_ROWS:
        raise ValidationError(f"datasets are limited to {MAX_ROWS:,} rows")
    names = normalise_names(names_raw)
    if names != [n.strip() for n in names_raw]:
        renamed = [(a, b) for a, b in zip(names_raw, names) if a.strip() != b]
        if renamed:
            report["warnings"].append(f"{len(renamed)} column name(s) were blank or duplicated and were renamed (e.g. {renamed[0][0]!r} -> {renamed[0][1]!r})")
    if report["ragged_rows"]:
        report["warnings"].append(f"{report['ragged_rows']} row(s) had a different number of cells than the header; short rows were padded and extra cells dropped")
    fr = Frame.from_rows(names, kept, dayfirst=dayfirst)
    report["warnings"] += fr.notes
    report["rows"], report["columns"] = fr.nrows, fr.ncols
    return fr, report


# ============================================================================================================ ANA002 CSV
def decode_text(data: bytes) -> tuple[str, str]:
    if data.startswith(b"\xef\xbb\xbf"):
        return data[3:].decode("utf-8"), "utf-8-sig"
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16"), "utf-16"
    try:
        return data.decode("utf-8"), "utf-8"
    except UnicodeDecodeError:
        return data.decode("cp1252", errors="replace"), "cp1252"


def sniff_delimiter(sample: str) -> str:
    lines = [l for l in sample.splitlines() if l.strip()][:30]
    if not lines:
        return ","
    best, best_score = ",", -1.0
    for d in [",", ";", "\t", "|"]:
        counts = []
        for l in lines:
            try:
                counts.append(len(next(csv.reader([l], delimiter=d))) - 1)
            except csv.Error:
                counts.append(0)
        if not counts or max(counts) == 0:
            continue
        mode, freq = Counter(counts).most_common(1)[0]
        score = (freq / len(counts)) * (1 + math.log1p(mode)) if mode > 0 else 0
        if score > best_score:
            best, best_score = d, score
    return best


def read_csv(data: bytes, *, delimiter: str | None = None, header: bool | int = True, dayfirst: bool = True, drop_summary: bool = True) -> tuple[Frame, dict]:
    if len(data) > MAX_BYTES:
        raise ValidationError("file is too large", detail={"max_bytes": MAX_BYTES})
    text, enc = decode_text(data)
    if "\x00" in text[:4096]:
        raise ValidationError("this looks like a binary file, not CSV")
    delim = delimiter or sniff_delimiter(text[:20000])
    csv.field_size_limit(10_000_000)
    try:
        grid = list(csv.reader(io.StringIO(text), delimiter=delim))
    except csv.Error as exc:
        raise ValidationError(f"CSV could not be parsed: {exc}") from exc
    decimal_comma = 0
    if delim == ";":
        for row in grid:
            for j, v in enumerate(row):
                if DECIMAL_COMMA_RX.match(v.strip()):
                    row[j] = v.strip().replace(".", "").replace(",", "."); decimal_comma += 1
    fr, rep = grid_to_frame(grid, header=header, dayfirst=dayfirst, drop_summary=drop_summary)
    if decimal_comma:
        rep["warnings"].append(f"{decimal_comma} value(s) used a decimal comma (e.g. 45,5) and were converted to decimal points")
    rep.update({"format": "csv", "encoding": enc, "delimiter": {"\t": "tab"}.get(delim, delim), "delimiter_detected": delimiter is None})
    if enc == "cp1252":
        rep["warnings"].append("the file is not valid UTF-8; it was read as Windows-1252 (check accented characters)")
    return fr, rep


# ============================================================================================================ ANA003 Excel
@dataclass
class Sheet:
    name: str
    grid: list[list]
    formulas: dict = field(default_factory=dict)       # (row, col) 0-based -> formula text
    cached: dict = field(default_factory=dict)         # (row, col) -> cached value of formula cells
    merged: list = field(default_factory=list)
    hidden: bool = False
    errors: list = field(default_factory=list)         # (row, col, '#DIV/0!')
    comments: int = 0


@dataclass
class Workbook:
    sheets: list[Sheet]
    defined_names: dict = field(default_factory=dict)
    date1904: bool = False
    external_links: int = 0
    has_macros: bool = False


def col_to_index(ref: str) -> int:
    n = 0
    for ch in ref:
        if ch.isalpha():
            n = n * 26 + (ord(ch.upper()) - 64)
    return n - 1


def index_to_col(i: int) -> str:
    s = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s


def split_ref(ref: str) -> tuple[int, int]:
    m = re.match(r"^\$?([A-Za-z]+)\$?(\d+)$", ref)
    if not m:
        raise ValueError(ref)
    return int(m[2]) - 1, col_to_index(m[1])


def _is_date_format(code: str) -> bool:
    c = re.sub(r'"[^"]*"|\[[^\]]*\]|\\.|_.|\*.', "", code.lower())
    return bool(re.search(r"[ymdhs]", c)) and not re.search(r"^[#0?,.%$ ()-]+$", c)


def excel_serial(v: float, date1904: bool = False) -> dt.datetime:
    base = dt.datetime(1904, 1, 1) if date1904 else dt.datetime(1899, 12, 30)
    return base + dt.timedelta(days=v)


def read_workbook(data: bytes) -> Workbook:
    if len(data) > MAX_BYTES:
        raise ValidationError("file is too large", detail={"max_bytes": MAX_BYTES})
    if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        raise ValidationError("legacy .xls files are not supported; save the workbook as .xlsx or CSV and upload again")
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ValidationError("not a valid .xlsx file") from exc
    names = set(z.namelist())
    if "xl/workbook.xml" not in names:
        raise ValidationError("not an Excel workbook (xl/workbook.xml is missing)")
    if sum(i.file_size for i in z.infolist()) > 400_000_000:
        raise ValidationError("the workbook expands to an unreasonable size")

    def xml(path):
        try:
            return ET.fromstring(z.read(path))
        except KeyError:
            return None
    wb_xml = xml("xl/workbook.xml")
    wb = Workbook([], has_macros=any(n.endswith("vbaProject.bin") for n in names), external_links=sum(1 for n in names if n.startswith("xl/externalLinks/") and n.endswith(".xml")))
    pr = wb_xml.find("m:workbookPr", NS)
    wb.date1904 = bool(pr is not None and pr.get("date1904") in ("1", "true"))
    for dn in wb_xml.findall("m:definedNames/m:definedName", NS):
        wb.defined_names[dn.get("name")] = (dn.text or "").strip()
    rels = {}
    rx = xml("xl/_rels/workbook.xml.rels")
    if rx is not None:
        for r in rx.findall(f"{RELNS}Relationship"):
            rels[r.get("Id")] = r.get("Target")
    shared: list[str] = []
    sx = xml("xl/sharedStrings.xml")
    if sx is not None:
        for si in sx.findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
    date_xf: set[int] = set()
    st = xml("xl/styles.xml")
    if st is not None:
        custom = {int(n.get("numFmtId")): n.get("formatCode") or "" for n in st.findall("m:numFmts/m:numFmt", NS)}
        for i, xf in enumerate(st.findall("m:cellXfs/m:xf", NS)):
            fid = int(xf.get("numFmtId", "0"))
            if fid in BUILTIN_DATE_FMTS or (fid in custom and _is_date_format(custom[fid])):
                date_xf.add(i)
    for s in wb_xml.findall("m:sheets/m:sheet", NS):
        rid = s.get("{%s}id" % NS["r"])
        target = rels.get(rid, "")
        path = target.lstrip("/") if target.startswith("/") else "xl/" + target
        sh = xml(path)
        if sh is None:
            continue
        sheet = Sheet(s.get("name"), [], hidden=s.get("state") in ("hidden", "veryHidden"))
        _read_sheet(sh, sheet, shared, date_xf, wb.date1904)
        if f"xl/comments{len(wb.sheets) + 1}.xml" in names:
            c = xml(f"xl/comments{len(wb.sheets) + 1}.xml")
            sheet.comments = len(c.findall(".//m:comment", NS)) if c is not None else 0
        wb.sheets.append(sheet)
    if not wb.sheets:
        raise ValidationError("the workbook has no readable sheets")
    return wb


def _read_sheet(root, sheet: Sheet, shared: list[str], date_xf: set[int], date1904: bool) -> None:
    rows: dict[int, dict[int, object]] = {}
    maxc = 0
    for c in root.iter("{%s}c" % NS["m"]):
        ref = c.get("r")
        try:
            r, ci = split_ref(ref)
        except (ValueError, TypeError):
            continue
        t = c.get("t")
        v = c.find("m:v", NS)
        f = c.find("m:f", NS)
        val: object = None
        if t == "s" and v is not None:
            idx = int(v.text)
            val = shared[idx] if idx < len(shared) else None
        elif t == "inlineStr":
            val = "".join(x.text or "" for x in c.iter("{%s}t" % NS["m"]))
        elif t == "str" and v is not None:
            val = v.text or ""
        elif t == "b" and v is not None:
            val = v.text == "1"
        elif t == "e" and v is not None:
            sheet.errors.append((r, ci, v.text))
            val = None
        elif v is not None and v.text not in (None, ""):
            try:
                num = float(v.text)
            except ValueError:
                num = None
            if num is not None:
                if int(c.get("s", "0")) in date_xf:
                    val = excel_serial(num, date1904)
                    if val.hour == val.minute == val.second == 0:
                        val = val.date()
                else:
                    val = int(num) if num.is_integer() and abs(num) < 1e15 else num
        if f is not None:
            text = (f.text or "").strip()
            if text or f.get("t") == "shared":
                sheet.formulas[(r, ci)] = "=" + text if text else "=<shared>"
            sheet.cached[(r, ci)] = val
        rows.setdefault(r, {})[ci] = val
        maxc = max(maxc, ci + 1)
    for mc in root.findall("m:mergeCells/m:mergeCell", NS):
        ref = mc.get("ref", "")
        if ":" in ref:
            a, b = ref.split(":")
            try:
                sheet.merged.append((split_ref(a), split_ref(b)))
            except ValueError:
                pass
    if rows:
        top = max(rows)
        if top > MAX_ROWS + 1000:
            raise ValidationError(f"sheet '{sheet.name}' has more than {MAX_ROWS:,} rows")
        sheet.grid = [[rows.get(r, {}).get(c) for c in range(maxc)] for r in range(top + 1)]
    for (r0, c0), (r1, c1) in sheet.merged:           # fill merged cells with their top-left value so grouped headers survive
        if r0 < len(sheet.grid) and c0 < maxc:
            v = sheet.grid[r0][c0]
            for rr in range(r0, min(r1, len(sheet.grid) - 1) + 1):
                for cc in range(c0, min(c1 + 1, maxc)):
                    if sheet.grid[rr][cc] is None:
                        sheet.grid[rr][cc] = v


def read_excel(data: bytes, *, sheet: str | None = None, header: bool | int = True, dayfirst: bool = True, drop_summary: bool = True) -> tuple[Frame, dict]:
    wb = read_workbook(data)
    visible = [s for s in wb.sheets if not s.hidden and s.grid]
    if sheet:
        match = [s for s in wb.sheets if s.name == sheet or s.name.lower() == sheet.lower()]
        if not match:
            raise ValidationError(f"sheet '{sheet}' not found", detail={"sheets": [s.name for s in wb.sheets]})
        chosen = match[0]
    else:
        if not visible:
            raise ValidationError("the workbook has no visible sheet with data")
        chosen = max(visible, key=lambda s: sum(_non_empty(r) for r in s.grid))
    fr, rep = grid_to_frame(chosen.grid, header=header, dayfirst=False if any(isinstance(v, (dt.date, dt.datetime)) for r in chosen.grid for v in r) else dayfirst, drop_summary=drop_summary)
    rep.update({"format": "xlsx", "sheet": chosen.name, "sheets": [{"name": s.name, "rows": len(s.grid), "hidden": s.hidden, "formulas": len(s.formulas)} for s in wb.sheets],
                "formula_cells": len(chosen.formulas), "merged_ranges": len(chosen.merged), "error_cells": len(chosen.errors), "has_macros": wb.has_macros, "external_links": wb.external_links})
    if len(visible) > 1 and not sheet:
        rep["warnings"].append(f"the workbook has {len(visible)} sheets with data; '{chosen.name}' (the largest) was read - pass sheet= to choose another")
    if chosen.errors:
        rep["warnings"].append(f"{len(chosen.errors)} cell(s) contain Excel errors (e.g. {chosen.errors[0][2]}); they were read as missing")
    if wb.has_macros:
        rep["warnings"].append("the workbook contains macros; they were not read or run")
    if wb.external_links:
        rep["warnings"].append(f"the workbook links to {wb.external_links} external workbook(s); values are the cached ones")
    return fr, rep


# ============================================================================================================ ANA004 JSON
def _walk_depth(o, depth=0) -> int:
    if depth > MAX_JSON_DEPTH:
        raise ValidationError(f"JSON is nested deeper than {MAX_JSON_DEPTH} levels")
    if isinstance(o, dict):
        return max([_walk_depth(v, depth + 1) for v in o.values()] + [depth])
    if isinstance(o, list):
        return max([_walk_depth(v, depth + 1) for v in o[:2000]] + [depth])
    return depth


def flatten(o, prefix: str = "", sep: str = ".", out: dict | None = None, max_array_scalars: int = 25) -> dict:
    out = {} if out is None else out
    if isinstance(o, dict):
        if not o and prefix:
            out[prefix] = None
        for k, v in o.items():
            flatten(v, f"{prefix}{sep}{k}" if prefix else str(k), sep, out, max_array_scalars)
    elif isinstance(o, list):
        if all(not isinstance(x, (dict, list)) for x in o):
            out[prefix] = "|".join("" if x is None else str(x) for x in o[:max_array_scalars]) if o else None
        else:
            out[prefix] = json.dumps(o, ensure_ascii=False, separators=(",", ":"))[:2000]
    else:
        out[prefix] = o
    return out


def find_records(obj, path: str | None = None) -> tuple[list, str]:
    """Locates the list of records in a JSON document.  Returns (records, json_path)."""
    if path:
        cur = obj
        for part in [p for p in path.strip("$.").split(".") if p]:
            if isinstance(cur, dict) and part in cur:
                cur = cur[part]
            elif isinstance(cur, list) and part.isdigit() and int(part) < len(cur):
                cur = cur[int(part)]
            else:
                raise ValidationError(f"path '{path}' was not found in the JSON document")
        if isinstance(cur, dict):
            cur = [cur]
        if not isinstance(cur, list):
            raise ValidationError(f"path '{path}' does not point to a list of records")
        return cur, path
    if isinstance(obj, list):
        return obj, "$"
    if isinstance(obj, dict):
        lists = [(k, v) for k, v in obj.items() if isinstance(v, list) and v and all(isinstance(x, dict) for x in v[:50])]
        if lists:
            k, v = max(lists, key=lambda kv: len(kv[1]))
            return v, "$." + k
        if obj and all(isinstance(v, dict) for v in obj.values()):
            return [{"_key": k, **v} for k, v in obj.items()], "$ (object of objects)"
        for k, v in obj.items():
            if isinstance(v, dict):
                try:
                    return find_records(v)[0], f"$.{k}"
                except ValidationError:
                    continue
        return [obj], "$ (single object)"
    raise ValidationError("the JSON document is a bare value, not records")


def read_json(data: bytes, *, path: str | None = None, explode: str | None = None, sep: str = ".") -> tuple[Frame, dict]:
    if len(data) > MAX_BYTES:
        raise ValidationError("file is too large", detail={"max_bytes": MAX_BYTES})
    text, enc = decode_text(data)
    text = text.strip()
    jsonl = False
    try:
        obj = json.loads(text)
    except ValueError:
        lines = [l for l in text.splitlines() if l.strip()]
        try:
            obj = [json.loads(l) for l in lines]
            jsonl = True
        except ValueError as exc:
            raise ValidationError(f"not valid JSON or JSON-lines: {exc}") from exc
    depth = _walk_depth(obj)
    records, where = find_records(obj, path)
    if not records:
        raise ValidationError("the JSON document contains no records")
    if len(records) > MAX_ROWS:
        raise ValidationError(f"datasets are limited to {MAX_ROWS:,} rows")
    if all(isinstance(r, list) for r in records):
        fr, rep = grid_to_frame(records)
        rep.update({"format": "json", "shape": "array of arrays"})
        return fr, rep
    if not all(isinstance(r, dict) for r in records):
        records = [r if isinstance(r, dict) else {"value": r} for r in records]
    warnings = []
    if explode:
        exploded = []
        for r in records:
            child = r
            for part in explode.split("."):
                child = child.get(part) if isinstance(child, dict) else None
            base = {k: v for k, v in r.items() if k != explode.split(".")[0]}
            if isinstance(child, list) and child:
                for item in child:
                    row = flatten(base, sep=sep)
                    row.update(flatten(item if isinstance(item, dict) else {"value": item}, prefix=explode.replace(".", sep), sep=sep))
                    exploded.append(row)
            else:
                exploded.append(flatten(base, sep=sep))
        flat = exploded
        warnings.append(f"nested array '{explode}' was expanded: one output row per element ({len(records)} records -> {len(flat)} rows)")
    else:
        flat = [flatten(r, sep=sep) for r in records]
    cols: list[str] = []
    seen = set()
    for r in flat:
        for k in r:
            if k not in seen:
                seen.add(k); cols.append(k)
    nested_arrays = sorted({k for r in flat for k, v in r.items() if isinstance(v, str) and v[:1] in "[{" and v.endswith(("]", "}")) and ("," in v)})[:10]
    if nested_arrays:
        warnings.append(f"columns {nested_arrays} hold nested arrays of objects kept as JSON text; use explode= to expand one of them")
    fr = Frame.from_raw_columns(normalise_names(cols), [[r.get(k) for r in flat] for k in cols])
    schema = []
    for k, c in zip(cols, fr.cols):
        schema.append({"path": k, "present_in": sum(1 for r in flat if k in r), "nulls": sum(1 for v in c if v is None)})
    rep = {"format": "jsonl" if jsonl else "json", "encoding": enc, "records_path": where, "depth": depth, "records": len(records), "rows": fr.nrows, "columns": fr.ncols, "schema": schema[:200],
           "warnings": warnings + fr.notes, "ragged_keys": sum(1 for s in schema if s["present_in"] < len(flat))}
    if rep["ragged_keys"]:
        rep["warnings"].append(f"{rep['ragged_keys']} field(s) are missing from some records; the gaps are treated as missing values")
    return fr, rep


# ============================================================================================================ dispatch
def sniff_format(filename: str, data: bytes) -> str:
    n = (filename or "").lower()
    if n.endswith((".xlsx", ".xlsm")) or data[:2] == b"PK":
        return "xlsx"
    if n.endswith((".json", ".jsonl", ".ndjson")):
        return "json"
    if n.endswith((".csv", ".tsv", ".txt")):
        return "csv"
    head = data[:2000].lstrip()[:1]
    return "json" if head in (b"{", b"[") else "csv"


def read_any(filename: str, data: bytes, *, fmt: str | None = None, **opts) -> tuple[Frame, dict]:
    fmt = fmt or sniff_format(filename, data)
    if fmt == "csv":
        return read_csv(data, delimiter=opts.get("delimiter"), header=opts.get("header", True), dayfirst=opts.get("dayfirst", True), drop_summary=opts.get("drop_summary", True))
    if fmt == "xlsx":
        return read_excel(data, sheet=opts.get("sheet"), header=opts.get("header", True), dayfirst=opts.get("dayfirst", True), drop_summary=opts.get("drop_summary", True))
    if fmt == "json":
        return read_json(data, path=opts.get("path"), explode=opts.get("explode"))
    raise ValidationError(f"unsupported format '{fmt}' (csv, xlsx or json)")

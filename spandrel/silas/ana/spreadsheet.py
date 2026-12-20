"""ANA025 Spreadsheet Intelligence.

Audits an uploaded workbook the way a careful reviewer would: formula inventory per sheet, formulas that break the pattern of their neighbours (compared in relative R1C1 form so a copied
formula is consistent and a hand-typed value or edited formula is not), hard-coded numbers buried in formulas, ranges that stop one row short of the data, numbers stored as text, error cells,
circular references, volatile functions, hidden sheets/rows, external links, macros, merged cells inside the data block, mixed-type columns and totals that do not match their components.
Findings are ranked and each names the cell(s) so the owner can fix them.  The workbook is read, never executed; formulas are evaluated only by the built-in safe engine.
"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict

from ..errors import ValidationError
from . import formulas as fx
from .ingest import Sheet, Workbook, col_to_index, index_to_col, read_workbook, split_ref

VOLATILE = {"NOW", "TODAY", "RAND", "RANDBETWEEN", "OFFSET", "INDIRECT", "CELL", "INFO"}
CELL_RX = re.compile(r"(\$?)([A-Z]{1,3})(\$?)(\d+)")


def addr(r: int, c: int) -> str:
    return f"{index_to_col(c)}{r + 1}"


def to_r1c1(formula: str, r: int, c: int) -> str:
    """Rewrites A1 references relative to the formula's own cell so copied formulas look identical."""
    def sub(m):
        cabs, col, rabs, row = m.groups()
        ci, ri = col_to_index(col), int(row) - 1
        cs = f"C{ci + 1}" if cabs else f"C[{ci - c}]"
        rs = f"R{ri + 1}" if rabs else f"R[{ri - r}]"
        return rs + cs
    # protect string literals
    parts = re.split(r'("(?:[^"]|"")*")', formula)
    return "".join(p if p.startswith('"') else CELL_RX.sub(sub, p) for p in parts)


def _is_number_text(v) -> bool:
    return isinstance(v, str) and bool(re.match(r"^\s*[-+]?\(?[\d,]+(\.\d+)?\)?\s*%?\s*$", v)) and any(ch.isdigit() for ch in v)


def audit_sheet(sh: Sheet, wb: Workbook) -> dict:
    findings: list[dict] = []

    def add(sev, rule, msg, cells=None, fix=None):
        findings.append({"severity": sev, "rule": rule, "message": msg, "cells": (cells or [])[:12], "count": len(cells) if cells is not None else None, "fix": fix})
    grid = sh.grid
    nrows = len(grid)
    ncols = max((len(r) for r in grid), default=0)
    forms = sh.formulas
    # ---- error cells
    if sh.errors:
        cells = [addr(r, c) for r, c, _ in sh.errors]
        kinds = Counter(e for _, _, e in sh.errors)
        add("high", "error-values", f"{len(cells)} cell(s) show Excel errors ({', '.join(f'{k} x{v}' for k, v in kinds.items())})", cells, "trace each error to its source cell; wrap divisions in IFERROR only after fixing the cause")
    # ---- inconsistent formulas in columns / rows
    by_col: dict[int, list] = defaultdict(list)
    by_row: dict[int, list] = defaultdict(list)
    rel: dict[tuple, str] = {}
    for (r, c), f in forms.items():
        if f == "=<shared>":
            continue
        rel[(r, c)] = to_r1c1(f, r, c)
        by_col[c].append(r)
        by_row[r].append(c)
    incons = []
    total_row = lambda r: r < nrows and bool(grid[r]) and isinstance(grid[r][0], str) and re.match(r"^\s*(grand\s+)?(sub\s*)?total", grid[r][0], re.I) is not None
    for c, rows in by_col.items():
        rows = sorted(r for r in rows if not total_row(r))
        if len(rows) < 4:
            continue
        cnt = Counter(rel[(r, c)] for r in rows)
        top, k = cnt.most_common(1)[0]
        if k / len(rows) >= 0.6:
            for r in rows:
                if rel[(r, c)] != top:
                    incons.append((r, c, top))
        # constants in the middle of a formula column
        lo, hi = rows[0], rows[-1]
        for r in range(lo, hi + 1):
            if (r, c) not in forms and r < nrows and c < len(grid[r]) and isinstance(grid[r][c], (int, float)) and not isinstance(grid[r][c], bool):
                if k / len(rows) >= 0.6:
                    incons.append((r, c, "hard-coded value in a formula column"))
    if incons:
        cells = [addr(r, c) for r, c, _ in incons]
        hard = [x for x in incons if x[2] == "hard-coded value in a formula column"]
        add("high" if hard else "medium", "inconsistent-formula", f"{len(cells)} cell(s) break the pattern of the formulas around them" + (f" ({len(hard)} are typed-over numbers)" if hard else ""), cells, "compare with the neighbouring formula and fill it down again")
    # ---- hard-coded constants inside formulas
    magic = []
    for (r, c), f in forms.items():
        body = re.sub(r'"(?:[^"]|"")*"', "", f)
        body = CELL_RX.sub("", body)
        body = re.sub(r"\b[A-Z][A-Z0-9.]*\(", "(", body)
        for m in re.finditer(r"(?<![\w.])(\d+(?:\.\d+)?)(?![\w.])", body):
            v = float(m.group(1))
            if v not in (0, 1, 2, 100, 12, 365, 7, 24, 60, 1000) :
                magic.append((r, c, v))
                break
    if magic:
        add("medium", "hard-coded-constants", f"{len(magic)} formula(s) contain a typed-in number such as {magic[0][2]:g}; rates and thresholds belong in labelled input cells", [addr(r, c) for r, c, _ in magic], "move the number to an input cell and refer to it with an absolute reference ($B$1)")
    # ---- ranges stopping short of the data
    short = []
    for (r, c), f in forms.items():
        for m in re.finditer(r"\b(SUM|AVERAGE|COUNT|MIN|MAX)\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)", f):
            c1, r1, c2, r2 = col_to_index(m[2]), int(m[3]) - 1, col_to_index(m[4]), int(m[5]) - 1
            if c1 == c2 and r2 + 1 < nrows and r2 + 1 != r and r2 + 1 < len(grid):
                nxt = grid[r2 + 1][c1] if c1 < len(grid[r2 + 1]) else None
                if isinstance(nxt, (int, float)) and not isinstance(nxt, bool) and (r2 + 1, c1) not in forms and r > r2:
                    short.append((r, c, f"{m[0]} stops at row {r2 + 1} but row {r2 + 2} also holds a number"))
    if short:
        add("high", "range-too-short", f"{len(short)} total(s) may omit rows below the range they sum", [addr(r, c) for r, c, _ in short], "extend the range or use a table/structured reference")
    # ---- total check
    mism = []
    for (r, c), f in forms.items():
        m = re.fullmatch(r"=SUM\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)", f)
        if not m or col_to_index(m[1]) != col_to_index(m[3]):
            continue
        c1, r1, r2 = col_to_index(m[1]), int(m[2]) - 1, int(m[4]) - 1
        cached = sh.cached.get((r, c))
        comp = [grid[i][c1] for i in range(r1, min(r2 + 1, nrows)) if c1 < len(grid[i])]
        nums = [v for v in comp if isinstance(v, (int, float)) and not isinstance(v, bool)]
        if isinstance(cached, (int, float)) and nums and abs(cached - math.fsum(nums)) > 1e-6 * max(1.0, abs(cached)):
            mism.append((r, c))
    if mism:
        add("high", "stale-total", f"{len(mism)} total(s) do not equal the sum of their cells (the workbook may need recalculation or a value was overwritten)", [addr(r, c) for r, c in mism])
    # ---- numbers stored as text and mixed types
    as_text, mixed = [], []
    for c in range(ncols):
        col = [grid[r][c] if c < len(grid[r]) else None for r in range(nrows)]
        nums = sum(1 for v in col if isinstance(v, (int, float)) and not isinstance(v, bool))
        txt = [(r, v) for r, v in enumerate(col) if _is_number_text(v)]
        if txt and nums >= len(txt):
            as_text += [(r, c) for r, _ in txt]
        strs = sum(1 for v in col if isinstance(v, str) and not _is_number_text(v))
        if nums >= 5 and 0 < strs <= max(3, nums // 10):
            mixed.append(addr(0, c)[:-1])
    if as_text:
        add("medium", "numbers-as-text", f"{len(as_text)} number(s) are stored as text and are ignored by SUM/AVERAGE", [addr(r, c) for r, c in as_text], "convert to numbers (Data > Text to Columns, or VALUE())")
    if mixed:
        add("low", "mixed-types", f"column(s) {', '.join(mixed)} mix numbers with a few text entries (notes, 'N/A')", None, "keep notes in a separate column")
    # ---- circular / volatile
    circ = _circular(sh)
    if circ:
        add("high", "circular-reference", f"{len(circ)} cell(s) are part of a circular reference", [addr(r, c) for r, c in circ])
    vol = [(r, c) for (r, c), f in forms.items() if set(re.findall(r"\b([A-Z]+)\(", f)) & VOLATILE]
    if vol:
        names = sorted({n for rc in vol for n in re.findall(r"\b([A-Z]+)\(", forms[rc]) if n in VOLATILE})
        add("low", "volatile-functions", f"{len(vol)} formula(s) use volatile functions ({', '.join(names)}) that recalculate on every change and make results unreproducible", [addr(r, c) for r, c in vol])
    # ---- references to blank cells
    blank = []
    for (r, c), f in forms.items():
        for m in re.finditer(r"(?<![A-Z:$])\$?([A-Z]{1,3})\$?(\d+)(?![\d:(])", re.sub(r'"(?:[^"]|"")*"', "", f)):
            rr, cc = int(m[2]) - 1, col_to_index(m[1])
            if rr < nrows + 50 and (rr >= nrows or cc >= len(grid[rr]) or grid[rr][cc] is None) and (rr, cc) not in forms and not re.search(r"\b(IF|ISBLANK|COUNTBLANK)", f):
                blank.append((r, c))
                break
    if blank:
        add("medium", "refers-to-empty-cell", f"{len(blank)} formula(s) point at an empty cell", [addr(r, c) for r, c in blank], "check the reference; an empty cell counts as 0")
    if sh.merged:
        data_block = [m for m in sh.merged if m[0][0] >= 1]
        if data_block:
            add("low", "merged-cells", f"{len(data_block)} merged range(s) sit below the header row; merged cells break sorting, filtering and pivot tables", [addr(*m[0]) for m in data_block], "unmerge and repeat the value in each row")
    out = {"sheet": sh.name, "hidden": sh.hidden, "rows": nrows, "columns": ncols, "formulas": len(forms), "formula_functions": dict(Counter(n for f in forms.values() for n in re.findall(r"\b([A-Z][A-Z0-9.]*)\(", f)).most_common(15)),
           "constants": sum(1 for r in grid for v in r if isinstance(v, (int, float)) and not isinstance(v, bool)) - len(forms), "findings": findings, "comments": sh.comments}
    if sh.hidden:
        out["findings"].append({"severity": "low", "rule": "hidden-sheet", "message": f"sheet '{sh.name}' is hidden", "cells": [], "count": None, "fix": "confirm that the hidden content is intended to be shared"})
    return out


def _circular(sh: Sheet) -> list[tuple[int, int]]:
    graph: dict[tuple, set] = {}
    for (r, c), f in sh.formulas.items():
        deps = set()
        for m in re.finditer(r"\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?", re.sub(r'"(?:[^"]|"")*"', "", f)):
            if m[3]:
                c1, c2 = sorted((col_to_index(m[1]), col_to_index(m[3])))
                r1, r2 = sorted((int(m[2]) - 1, int(m[4]) - 1))
                if (r2 - r1 + 1) * (c2 - c1 + 1) <= 5000:
                    deps |= {(rr, cc) for rr in range(r1, r2 + 1) for cc in range(c1, c2 + 1) if (rr, cc) in sh.formulas}
            else:
                k = (int(m[2]) - 1, col_to_index(m[1]))
                if k in sh.formulas:
                    deps.add(k)
        graph[(r, c)] = deps
    state: dict = {}
    cyc: set = set()

    def dfs(n, stack):
        state[n] = 1
        stack.append(n)
        for d in graph.get(n, ()):
            if state.get(d) == 1:
                cyc.update(stack[stack.index(d):])
            elif d not in state:
                dfs(d, stack)
        stack.pop()
        state[n] = 2
    import sys
    sys.setrecursionlimit(max(sys.getrecursionlimit(), 5000))
    for n in list(graph):
        if n not in state:
            dfs(n, [])
    return sorted(cyc)


def audit_workbook(data: bytes) -> dict:
    wb = read_workbook(data)
    sheets = [audit_sheet(sh, wb) for sh in wb.sheets]
    findings = [f for s in sheets for f in s["findings"]]
    sev = Counter(f["severity"] for f in findings)
    wb_findings = []
    if wb.has_macros:
        wb_findings.append({"severity": "medium", "rule": "macros", "message": "the workbook contains VBA macros (not read or run); only open macro workbooks from trusted sources"})
    if wb.external_links:
        wb_findings.append({"severity": "medium", "rule": "external-links", "message": f"the workbook links to {wb.external_links} other workbook(s); figures depend on files that may be missing or changed"})
    if wb.defined_names:
        broken = [k for k, v in wb.defined_names.items() if "#REF!" in v]
        if broken:
            wb_findings.append({"severity": "medium", "rule": "broken-names", "message": f"defined name(s) {broken} point to deleted cells"})
    sev.update(f["severity"] for f in wb_findings)
    risk = "high" if sev["high"] else "medium" if sev["medium"] else "low" if sev["low"] else "clean"
    return {"sheets": sheets, "workbook_findings": wb_findings, "named_ranges": list(wb.defined_names)[:50], "summary": {"sheets": len(sheets), "formulas": sum(s["formulas"] for s in sheets), "high": sev["high"], "medium": sev["medium"], "low": sev["low"], "risk": risk},
            "note": "Rules flag spreadsheet risks; each needs a human decision. The workbook was only read - nothing was changed or executed."}

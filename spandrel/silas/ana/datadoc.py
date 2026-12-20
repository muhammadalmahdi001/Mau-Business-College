"""ANA027 Dataset Documentation.

Produces the documentation a dataset needs to be reused safely: a data dictionary (column, type, unit, meaning, allowed values or range, missing share, example values), a README in Markdown, a Frictionless-style
table schema (JSON), a personal-data screen, known issues from the quality checks and the lineage of the dataset (source file, read report, transformations).  Column meanings come from three places, in order of
trust: what the data owner wrote (``descriptions``), well-known college column names matched by pattern (marked ``inferred_from_name``), and - optionally - a Hugging Face model draft marked ``draft - verify``.
The model sees column names, types and a few example values only when ``allow_examples`` is true; it never changes the statistics, which always come from the data.

Personal data: the screen flags columns that look like names, e-mail addresses, phone numbers, national ID / passport / registration numbers, dates of birth, and location detail.  This is a prompt for the data
owner to apply the college's data-protection procedures (e.g. under Kenya's Data Protection Act, 2019); it is a screening aid, not a legal determination.
"""
from __future__ import annotations

import datetime as dt
import re
from collections import Counter

from ..errors import ValidationError
from . import describe as D
from . import quality as Q
from .common import AnaLLM
from .frame import Frame

NAME_HINTS = [
    (r"\b(reg(istration)?[\s_]*(no|number)?|adm(ission)?[\s_]*(no|number)?|student[\s_]*(id|no|number))\b", "Student registration/admission number: identifies one student", "identifier"),
    (r"\b(national[\s_]*id|id[\s_]*(no|number)|passport|kra[\s_]*pin|nhif|nssf|huduma)\b", "Government identification number", "identifier"),
    (r"\b(first[\s_]*name|last[\s_]*name|surname|full[\s_]*name|student[\s_]*name|name)\b", "Person's name", "personal"),
    (r"\b(e-?mail)\b", "E-mail address", "contact"),
    (r"\b(phone|mobile|msisdn|tel|whatsapp)\b", "Telephone number", "contact"),
    (r"\b(dob|date[\s_]*of[\s_]*birth|birth)\b", "Date of birth", "personal"),
    (r"\b(gender|sex)\b", "Gender of the student", "personal"),
    (r"\b(address|residence|village|estate|location|county|ward|town)\b", "Where the person lives or is based", "location"),
    (r"\b(campus|branch|centre|center|site)\b", "College campus or learning centre", None),
    (r"\b(programme|program|course|department|school|faculty|diploma|certificate)\b", "Programme or department the student belongs to", None),
    (r"\b(unit|module|subject)\b", "Course unit or subject", None),
    (r"\b(term|semester|trimester|intake|cohort|year[\s_]*of[\s_]*study|academic[\s_]*year)\b", "Academic period or intake", None),
    (r"\b(score|mark|marks|grade|result|cat|exam)\b", "Assessment result", None),
    (r"\b(gpa|cgpa)\b", "Grade point average", None),
    (r"\b(attend|attendance)\b", "Attendance", None),
    (r"\b(fee|fees|tuition|amount|paid|payment|balance|arrears|billed|invoice)\b", "Money amount related to fees", None),
    (r"\b(status|state)\b", "Current status", None),
    (r"\b(date|day|time|timestamp|created|updated|joined|enrolled)\b", "Date or time of an event", None),
    (r"\b(salary|wage|pay)\b", "Pay amount (sensitive)", "sensitive"),
    (r"\b(disab|health|medical|religion|tribe|ethnic)\b", "Special-category personal information", "sensitive"),
]
ID_RX = re.compile(r"^[A-Za-z]{1,4}\d{1,3}/\d{3,6}/\d{2}$")
KE_NID = re.compile(r"^\d{7,8}$")


def infer_meaning(name: str) -> tuple[str | None, str | None]:
    low = name.lower().replace("_", " ")
    for rx, meaning, tag in NAME_HINTS:
        if re.search(rx, low):
            return meaning, tag
    return None, None


def pii_screen(fr: Frame) -> dict:
    flags = []
    for n, d, c in zip(fr.names, fr.dtypes, fr.cols):
        _, tag = infer_meaning(n)
        vals = [str(v) for v in c if v is not None][:2000]
        reasons = []
        if tag in ("identifier", "personal", "contact", "sensitive", "location"):
            reasons.append(f"column name suggests {tag} data")
        if vals:
            if sum(1 for v in vals if Q.EMAIL_RX.match(v)) / len(vals) > 0.5:
                reasons.append("values look like e-mail addresses")
            if sum(1 for v in vals if Q.KE_PHONE_RX.match(re.sub(r"[\s\-()]", "", v))) / len(vals) > 0.6:
                reasons.append("values look like Kenyan phone numbers")
            if sum(1 for v in vals if ID_RX.match(v)) / len(vals) > 0.6:
                reasons.append("values look like student registration numbers")
            if d in ("id", "int") and sum(1 for v in vals if KE_NID.match(v)) / len(vals) > 0.8 and len(set(vals)) == len(vals) and re.search(r"id|national|passport|no\b", n.lower()):
                reasons.append("values look like national ID numbers")
        if reasons:
            level = "high" if tag in ("identifier", "contact", "sensitive") or any("look like" in r for r in reasons) else "medium"
            flags.append({"column": n, "level": level, "reasons": reasons, "suggestion": "remove or pseudonymise before sharing outside the team that holds the consent/legal basis" if level == "high" else "consider generalising (e.g. year of birth, county) before sharing"})
    quasi = [n for n, _, _ in [(n, 0, 0) for n in fr.names] if re.search(r"gender|campus|programme|program|age|dob|county|intake|cohort", n.lower())]
    risk = None
    if len(quasi) >= 3 and fr.nrows:
        keyspace = Counter(tuple(fr.col(q)[i] for q in quasi[:4]) for i in range(fr.nrows))
        unique = sum(1 for v in keyspace.values() if v == 1)
        risk = {"columns": quasi[:4], "rows_unique_on_these": unique, "share_unique": unique / fr.nrows, "reading": "rows that are unique on a few ordinary columns can be re-identified by someone who knows the person" if unique / fr.nrows > 0.05 else "few rows are unique on these columns"}
    return {"flags": flags, "reidentification": risk, "contains_personal_data": bool(flags), "note": "screening aid only; the data owner decides how the college's data-protection procedures apply"}


def dictionary(fr: Frame, *, descriptions: dict | None = None, units: dict | None = None, examples: int = 3, allowed: dict | None = None) -> list[dict]:
    desc = {k.lower(): v for k, v in (descriptions or {}).items()}
    un = {k.lower(): v for k, v in (units or {}).items()}
    out = []
    for n, d, c in zip(fr.names, fr.dtypes, fr.cols):
        present = [v for v in c if v is not None]
        s = D.describe_column(fr, n)
        meaning, tag = infer_meaning(n)
        row = {"column": n, "dtype": d, "description": desc.get(n.lower()) or meaning or None, "description_source": "provided by the data owner" if n.lower() in desc else ("inferred_from_name" if meaning else "missing"),
               "unit": un.get(n.lower()) or fr.units.get(n) or None, "missing": len(c) - len(present), "missing_pct": round(100 * (len(c) - len(present)) / len(c), 2) if c else 0, "distinct": len(set(present)),
               "examples": [(v.isoformat() if hasattr(v, "isoformat") else v) for v in list(dict.fromkeys(present))[:examples]], "tag": tag, "required": len(present) == len(c)}
        if d in ("int", "float"):
            row["range"] = [s.get("min"), s.get("max")]
            row["summary"] = {k: s.get(k) for k in ("mean", "median", "sd")}
        elif d in ("category", "bool"):
            row["allowed_values"] = [l["value"] for l in s.get("levels", [])][:30] if not allowed or n not in allowed else allowed[n]
        elif d in ("date", "datetime"):
            row["range"] = [s.get("min"), s.get("max")]
        elif d == "id":
            row["unique"] = len(set(present)) == len(present)
        out.append(row)
    return out


def table_schema(fr: Frame, dict_rows: list[dict]) -> dict:
    t = {"int": "integer", "float": "number", "bool": "boolean", "date": "date", "datetime": "datetime", "category": "string", "text": "string", "id": "string"}
    fields = []
    for r in dict_rows:
        f = {"name": r["column"], "type": t[r["dtype"]], "description": r["description"] or "", "constraints": {"required": r["required"]}}
        if r["dtype"] in ("category",) and r.get("allowed_values") and r["distinct"] <= 30:
            f["constraints"]["enum"] = r["allowed_values"]
        if r["dtype"] in ("int", "float") and r.get("range"):
            f["constraints"]["minimum"], f["constraints"]["maximum"] = r["range"]
        if r["dtype"] == "id" and r.get("unique"):
            f["constraints"]["unique"] = True
        fields.append(f)
    keys = [r["column"] for r in dict_rows if r["dtype"] == "id" and r.get("unique")]
    return {"profile": "tabular-data-resource", "fields": fields, "primaryKey": keys[:1] or None, "missingValues": ["", "NA", "n/a", "-"], "rows": fr.nrows}


def readme(name: str, fr: Frame, dict_rows: list[dict], *, quality: dict | None = None, pii: dict | None = None, lineage: list | None = None, owner: str | None = None, purpose: str | None = None,
           read_report: dict | None = None, notes: list[str] | None = None, today: dt.date | None = None) -> str:
    L = [f"# {name}", ""]
    if purpose:
        L += [f"**Purpose:** {purpose}", ""]
    L += [f"- **Rows:** {fr.nrows:,}  |  **Columns:** {fr.ncols}", f"- **Documented:** {(today or dt.date.today()).isoformat()}" + (f"  |  **Owner:** {owner}" if owner else ""),
          f"- **Fingerprint (SHA-256 of contents):** `{fr.fingerprint()[:16]}...`", ""]
    if quality:
        L += ["## Data quality", "", f"Overall score **{quality['overall_score']:.0f}/100 (grade {quality['grade']})**. " + quality["summary"], ""]
        for dim, v in quality["dimensions"].items():
            L.append(f"- {dim}: {v:.0f}")
        L.append("")
        high = [f for f in quality["findings"] if f["severity"] == "high"][:6]
        if high:
            L += ["### Known issues", ""] + [f"- **{f['column'] or 'dataset'}** - {f['rule']}: {f['detail']}" for f in high] + [""]
    L += ["## Data dictionary", "", "| Column | Type | Meaning | Missing | Example | Range / values |", "|---|---|---|---|---|---|"]
    for r in dict_rows:
        rng = f"{r['range'][0]} to {r['range'][1]}" if r.get("range") and r["range"][0] is not None else (", ".join(map(str, (r.get("allowed_values") or [])[:6])) if r.get("allowed_values") else "")
        meaning = (r["description"] or "_not documented_") + ("" if r["description_source"] == "provided by the data owner" else " *(inferred)*" if r["description_source"] == "inferred_from_name" else "")
        L.append(f"| {r['column']} | {r['dtype']}{' (' + r['unit'] + ')' if r.get('unit') else ''} | {meaning} | {r['missing_pct']}% | {', '.join(map(str, r['examples'][:2]))} | {rng} |")
    L.append("")
    if pii and pii["flags"]:
        L += ["## Personal data", "", "This dataset appears to contain personal data. Handle it under the college's data-protection procedures.", ""] + [f"- **{f['column']}** ({f['level']}): {'; '.join(f['reasons'])}. {f['suggestion']}." for f in pii["flags"]] + [""]
    if read_report:
        L += ["## How the file was read", ""] + [f"- {k}: {v}" for k, v in read_report.items() if k in ("format", "encoding", "delimiter", "sheet", "header_row", "skipped_title_rows", "records_path") and v is not None]
        for w in (read_report.get("warnings") or [])[:8]:
            L.append(f"- note: {w}")
        L.append("")
    if lineage:
        L += ["## Lineage", ""] + [f"{i + 1}. {l}" for i, l in enumerate(lineage)] + [""]
    if notes:
        L += ["## Notes", ""] + [f"- {n}" for n in notes] + [""]
    L += ["## Using this dataset", "", "- Cite the fingerprint above so others can confirm they have the same data.", "- Re-run the quality checks after any change.", "- Do not publish row-level data without removing the personal-data columns listed above.", ""]
    return "\n".join(L)


def draft_descriptions(app, p, fr: Frame, *, context: str = "", allow_examples: bool = False) -> dict:
    """Asks a Hugging Face model for short column descriptions for columns that have none.  The drafts are labelled and never overwrite owner text."""
    todo = [(n, d, c) for n, d, c in zip(fr.names, fr.dtypes, fr.cols) if not infer_meaning(n)[0]]
    if not todo:
        return {"drafts": {}, "note": "every column already has a described meaning"}
    lines = []
    for n, d, c in todo[:40]:
        ex = ""
        if allow_examples:
            ex = " e.g. " + ", ".join(str(v) for v in list(dict.fromkeys(x for x in c if x is not None))[:3])
        lines.append(f"- {n} ({d}){ex}")
    schema = {"type": "object", "properties": {"descriptions": {"type": "array", "items": {"type": "object", "properties": {"column": {"type": "string"}, "description": {"type": "string"}}, "required": ["column", "description"]}}}, "required": ["descriptions"]}
    names = {n for n, _, _ in todo}
    try:
        res = AnaLLM(app).structured(p, "column-descriptions", "Write one short sentence (max 20 words) describing what each column probably holds in a Kenyan college dataset. If you cannot tell from the name, say 'unclear from the name'.",
                                     schema, context=(f"DATASET CONTEXT: {context}\n" if context else "") + "COLUMNS:\n" + "\n".join(lines), soft=True, temperature=0.1, max_tokens=1200)
    except Exception as exc:
        return {"drafts": {}, "note": f"model unavailable ({type(exc).__name__}); only name-based meanings are shown"}
    drafts = {}
    for item in (res.data or {}).get("descriptions", []) if isinstance(res.data, dict) else []:
        if item.get("column") in names and isinstance(item.get("description"), str):
            drafts[item["column"]] = {"description": item["description"].strip()[:200], "status": "draft - verify"}
    return {"drafts": drafts, "model": res.model, "note": "model drafts are suggestions based on column names; confirm each with the data owner"}


def document(name: str, fr: Frame, *, descriptions: dict | None = None, units: dict | None = None, owner: str | None = None, purpose: str | None = None, lineage: list | None = None, read_report: dict | None = None,
             notes: list | None = None, with_quality: bool = True, today: dt.date | None = None) -> dict:
    rows = dictionary(fr, descriptions=descriptions, units=units)
    q = Q.assess_quality(fr, today=today) if with_quality and fr.nrows else None
    pii = pii_screen(fr)
    md = readme(name, fr, rows, quality=q, pii=pii, lineage=lineage, owner=owner, purpose=purpose, read_report=read_report, notes=notes, today=today)
    undocumented = [r["column"] for r in rows if not r["description"]]
    return {"dictionary": rows, "schema": table_schema(fr, rows), "readme_markdown": md, "pii": pii, "quality": q, "undocumented_columns": undocumented, "documentation_coverage_pct": round(100 * (1 - len(undocumented) / len(rows)), 1) if rows else 0.0,
            "fingerprint": fr.fingerprint()}

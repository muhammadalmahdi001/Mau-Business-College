"""DOC016 Document Conversion Integration.

Converts documents between Markdown, HTML, plain text, Word (.docx), PDF, PowerPoint (.pptx), Excel (.xlsx, tables), CSV (tables) and JSON.  The internal engine rebuilds the
document from its recognised structure (headings, paragraphs, lists, tables) using the platform's own writers (ReportLab for PDF when installed, a built-in PDF writer otherwise).
When LibreOffice or Pandoc are installed on the server they are offered as higher-fidelity *external engines*: the converter runs them in an isolated temporary directory with
a timeout, never through a shell, and reports clearly when an engine is not available.  Files can also be converted without being stored (``convert_upload``).
"""
from __future__ import annotations
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import zlib

from ..core.security import Principal
from ..edu.export import to_docx, to_html, to_markdown, to_pptx
from ..errors import NotFound, ValidationError
from ..knowledge.extract import IngestionEngine, sniff_mime
from .store import canonical
from .structure import LIST_ITEM, analyze, split_sections
from .tables import tables_from_text, to_csv, to_xlsx

TARGETS = {"md": ("text/markdown", ".md"), "html": ("text/html", ".html"), "txt": ("text/plain", ".txt"), "docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"),
           "pdf": ("application/pdf", ".pdf"), "pptx": ("application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"), "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"),
           "csv": ("text/csv", ".csv"), "json": ("application/json", ".json")}
EXTERNAL = {"libreoffice": {"binary": "soffice", "targets": {"pdf", "docx", "html", "txt", "xlsx", "pptx"}}, "pandoc": {"binary": "pandoc", "targets": {"docx", "html", "md", "txt", "pdf"}}}


def blocks_from_text(title: str, text: str, structure: dict) -> list:
    """Rebuilds exportable blocks (title, h1-h3, p, li, table) from text and recognised structure."""
    heads = {h["start"]: h for h in structure.get("headings", [])}
    tabs = {t["start"]: t for t in structure.get("tables", [])}
    out: list = [("title", title)]
    pos = 0
    lines = text.split("\n")
    i = 0
    para: list[str] = []

    def flush():
        if para:
            out.append(("p", " ".join(x.strip() for x in para)))
            para.clear()
    while i < len(lines):
        ln = lines[i]
        start = sum(len(x) + 1 for x in lines[:i]) if i < 400 else None
        i_start = pos
        pos += len(ln) + 1
        if i_start in tabs:
            flush()
            t = tabs[i_start]
            out.append(("table", {"header": t["header"], "rows": t["rows"]}))
            while pos <= t["end"] and i + 1 < len(lines):
                i += 1
                pos += len(lines[i]) + 1
            i += 1
            continue
        if i_start in heads:
            flush()
            h = heads[i_start]
            txt = re.sub(r"^#+\s*", "", ln.strip())
            out.append((f"h{min(3, max(1, h['level']))}", txt))
        elif not ln.strip():
            flush()
        elif LIST_ITEM.match(ln) and not para:
            out.append(("li", re.sub(r"^\s*(?:[-*\u2022\u25AA\u25CF]|\(?\w{1,3}[.)])\s+", "", ln).strip()))
        else:
            para.append(ln)
        i += 1
    flush()
    return out


def slides_from_blocks(title: str, blocks: list) -> list[dict]:
    slides, cur = [{"title": title, "bullets": []}], None
    for kind, val in blocks[1:]:
        if kind in ("h1", "h2", "h3"):
            cur = {"title": str(val)[:90], "bullets": []}
            slides.append(cur)
        elif cur is None:
            slides[0]["bullets"].append(str(val)[:160]) if kind in ("p", "li") and len(slides[0]["bullets"]) < 4 else None
        elif kind == "li":
            cur["bullets"].append(str(val)[:160])
        elif kind == "p":
            from ..edu.common import sentences
            cur["bullets"] += [s[:160] for s in sentences(str(val))[:2]]
        elif kind == "table":
            cur["bullets"] += [" | ".join(r)[:160] for r in val["rows"][:4]]
    return [s for s in slides if s["bullets"] or s is slides[0]]


def to_pdf(blocks: list, title: str = "Document") -> bytes:
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib import colors
        from reportlab.platypus import ListFlowable, ListItem, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
        from xml.sax.saxutils import escape
        buf = io.BytesIO()
        doc = SimpleDocTemplate(buf, pagesize=A4, title=title, author="SILAS", leftMargin=50, rightMargin=50, topMargin=50, bottomMargin=50)
        ss = getSampleStyleSheet()
        flow, items = [], []

        def flush():
            nonlocal items
            if items:
                flow.append(ListFlowable([ListItem(Paragraph(escape(x), ss["BodyText"])) for x in items], bulletType="bullet"))
                items = []
        for kind, val in blocks:
            if kind != "li":
                flush()
            if kind == "title":
                flow += [Paragraph(escape(str(val)), ss["Title"]), Spacer(1, 8)]
            elif kind in ("h1", "h2", "h3"):
                flow.append(Paragraph(escape(str(val)), ss["Heading" + kind[1]]))
            elif kind == "p":
                flow += [Paragraph(escape(str(val)), ss["BodyText"]), Spacer(1, 4)]
            elif kind == "li":
                items.append(str(val))
            elif kind == "quote":
                flow.append(Paragraph("<i>" + escape(str(val)) + "</i>", ss["BodyText"]))
            elif kind == "table":
                data = [[Paragraph(escape(str(c)), ss["BodyText"]) for c in r] for r in [val["header"]] + val["rows"]]
                t = Table(data, repeatRows=1)
                t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.grey), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e6ecf7")), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
                flow += [t, Spacer(1, 8)]
            elif kind == "pagebreak":
                from reportlab.platypus import PageBreak
                flow.append(PageBreak())
        flush()
        doc.build(flow)
        return buf.getvalue()
    except ImportError:
        return _plain_pdf(blocks, title)


def _plain_pdf(blocks: list, title: str) -> bytes:
    """Dependency-free PDF (Helvetica, A4, word-wrapped, paginated).  Latin-1 text only; other characters are replaced."""
    lines: list[tuple[str, int]] = []
    for kind, val in blocks:
        size = {"title": 18, "h1": 15, "h2": 13, "h3": 12}.get(kind, 10)
        if kind == "table":
            rows = [val["header"]] + val["rows"]
            lines += [("  ".join(str(c) for c in r), 9) for r in rows]
            continue
        text = ("• " if kind == "li" else "") + str(val)
        width = int(95 * 10 / size)
        words, cur = text.split(), ""
        for w in words:
            if len(cur) + len(w) + 1 > width:
                lines.append((cur, size)); cur = w
            else:
                cur = (cur + " " + w).strip()
        lines.append((cur, size))
        lines.append(("", 6))
    pages, y, cur_page = [], 800, []
    for text, size in lines:
        if y < 60:
            pages.append(cur_page); cur_page, y = [], 800
        cur_page.append((text, size, y)); y -= size + 4
    pages.append(cur_page)
    objs: list[bytes] = []

    def add(b: bytes) -> int:
        objs.append(b)
        return len(objs)
    add(b"<< /Type /Catalog /Pages 2 0 R >>")
    add(b"PAGES")
    font = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    kids = []
    for pg in pages:
        ops = []
        for text, size, y in pg:
            if text:
                esc = text.encode("cp1252", "replace").decode("cp1252").replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
                ops.append(f"BT /F1 {size} Tf 50 {y} Td ({esc}) Tj ET")
        stream = zlib.compress("\n".join(ops).encode("cp1252", "replace"))
        cid = add(b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(stream) + stream + b"\nendstream")
        pid = add(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 {font} 0 R >> >> /Contents {cid} 0 R >>".encode())
        kids.append(pid)
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {len(kids)} >>".encode()
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode() + o + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return out.getvalue()


def available_engines() -> dict:
    return {"internal": {"available": True, "targets": sorted(TARGETS)}, **{k: {"available": bool(shutil.which(v["binary"])), "targets": sorted(v["targets"])} for k, v in EXTERNAL.items()}}


def run_external(engine: str, filename: str, data: bytes, target: str, timeout: int = 90) -> bytes:
    spec = EXTERNAL.get(engine)
    if not spec:
        raise ValidationError("engine must be internal, libreoffice or pandoc")
    if target not in spec["targets"]:
        raise ValidationError(f"{engine} cannot produce {target}", detail={"targets": sorted(spec["targets"])})
    exe = shutil.which(spec["binary"])
    if not exe:
        raise ValidationError(f"{engine} is not installed on this server; use the internal engine")
    safe = re.sub(r"[^\w.\-]", "_", os.path.basename(filename)) or "input"
    with tempfile.TemporaryDirectory(prefix="silas-conv-") as td:
        src = os.path.join(td, safe)
        with open(src, "wb") as fh:
            fh.write(data)
        stem = os.path.splitext(safe)[0]
        out = os.path.join(td, "out." + target) if engine == "pandoc" else os.path.join(td, stem + "." + target)
        env = {"PATH": os.environ.get("PATH", ""), "HOME": td}
        if engine == "libreoffice":
            cmd = [exe, "--headless", "--norestore", f"-env:UserInstallation=file://{td}/profile", "--convert-to", target, "--outdir", td, src]
        else:
            cmd = [exe, src, "-o", out] + (["--standalone"] if target == "html" else [])
        try:
            r = subprocess.run(cmd, cwd=td, env=env, capture_output=True, timeout=timeout, check=False)
        except subprocess.TimeoutExpired:
            raise ValidationError(f"{engine} timed out after {timeout}s")
        if r.returncode != 0 or not os.path.exists(out):
            raise ValidationError(f"{engine} failed to convert this file", detail={"stderr": r.stderr.decode("utf-8", "replace")[-400:]})
        with open(out, "rb") as fh:
            return fh.read()


def build(title: str, text: str, structure: dict, target: str) -> bytes:
    if target not in TARGETS:
        raise ValidationError("target must be one of " + ", ".join(TARGETS))
    blocks = blocks_from_text(title, text, structure)
    if target == "md":
        return to_markdown(blocks).encode("utf-8")
    if target == "html":
        return to_html(blocks, title=title).encode("utf-8")
    if target == "txt":
        return text.encode("utf-8")
    if target == "docx":
        return to_docx(blocks, title=title)
    if target == "pdf":
        return to_pdf(blocks, title)
    if target == "pptx":
        return to_pptx(slides_from_blocks(title, blocks), title=title)
    tabs = tables_from_text(text, structure)
    if target in ("xlsx", "csv"):
        if not tabs:
            raise ValidationError("this document has no tables to convert")
        return to_xlsx(tabs) if target == "xlsx" else "\n".join(to_csv(t) for t in tabs).encode("utf-8")
    sections = [{"title": s["title"], "level": s["level"], "text": s["text"]} for s in split_sections(text, structure)]
    return json.dumps({"title": title, "sections": sections, "tables": [{k: t[k] for k in ("caption", "header", "rows")} for t in tabs]}, ensure_ascii=False, indent=1).encode("utf-8")


class ConvertService:
    def __init__(self, app, reader):
        self.app, self.reader = app, reader
        self.engine = IngestionEngine()

    def engines(self) -> dict:
        return available_engines()

    def convert(self, p: Principal, file_id: str, target: str, *, engine: str = "internal") -> tuple[bytes, str, str]:
        f = self.reader.load(p, file_id)
        base = re.sub(r"[^\w\-]+", "_", f["title"])[:60] or "document"
        if engine == "internal":
            data = build(f["title"], f["text"], f["structure"], target)
        else:
            orig, _ = self.reader.original(p, file_id)
            data = run_external(engine, f["filename"], orig, target)
        mime, ext = TARGETS[target]
        self.reader.history.record(p.tenant_id, file_id, "convert", actor=p.user_id, params={"target": target, "engine": engine}, result={"bytes": len(data)})
        self.app.metering.record("doc.conversions", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        return data, mime, base + ext

    def convert_upload(self, p: Principal, filename: str, data: bytes, target: str, *, engine: str = "internal") -> tuple[bytes, str, str]:
        p.require("doc.use")
        if len(data) > 25 * 1024 * 1024:
            raise ValidationError("file exceeds the 25 MB limit")
        mime = sniff_mime(filename, data)
        base = os.path.splitext(os.path.basename(filename))[0] or "document"
        if engine == "internal":
            ex = self.engine.extract(filename, data, mime=mime)
            text, hints, pages = canonical(ex)
            if not text.strip():
                raise ValidationError("no text could be extracted from this file")
            out = build(base, text, analyze(text, hints=hints, pages=pages), target)
        else:
            out = run_external(engine, filename, data, target)
        self.app.metering.record("doc.conversions", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        return out, TARGETS[target][0], base + TARGETS[target][1]

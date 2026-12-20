"""KNO004 Document Ingestion Engine (format router) + KNO005 PDF, KNO006 Word, KNO007 Excel, KNO008 PowerPoint extraction,
KNO009 Image OCR, KNO010 Scanned Document Processing.

DOCX / XLSX / PPTX are ZIP+XML formats and are parsed with the standard library (always available, fully testable).
PDF uses PyMuPDF (preferred) or pypdf, with a minimal built-in fallback for simple text PDFs.  OCR uses Tesseract (BLACK until
installed).  Every extractor returns structured `Extracted` objects with sections, tables and page numbers.
"""
from __future__ import annotations
import csv
import html
import importlib.util
import io
import json
import re
import zipfile
import zlib
from dataclasses import dataclass, field
from xml.etree import ElementTree as ET

from ..errors import DependencyMissing, ValidationError


def _has(pkg: str) -> bool:
    return importlib.util.find_spec(pkg) is not None


@dataclass
class Section:
    text: str
    heading: str | None = None
    level: int = 0
    page: int | None = None
    kind: str = "paragraph"      # paragraph | heading | table | slide | notes | sheet | list


@dataclass
class Extracted:
    mime: str
    sections: list[Section] = field(default_factory=list)
    metadata: dict = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    method: str = ""

    @property
    def text(self) -> str:
        return "\n\n".join(s.text for s in self.sections if s.text.strip())


MIME_BY_EXT = {".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
               ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
               ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".txt": "text/plain", ".md": "text/markdown",
               ".html": "text/html", ".htm": "text/html", ".csv": "text/csv", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
               ".jpeg": "image/jpeg", ".tif": "image/tiff", ".tiff": "image/tiff", ".bmp": "image/bmp"}
MAX_ZIP_RATIO = 200          # zip-bomb guard
MAX_UNZIPPED = 200 * 1024 * 1024


def sniff_mime(filename: str, data: bytes) -> str:
    head = data[:8]
    if head.startswith(b"%PDF"):
        return MIME_BY_EXT[".pdf"]
    if head.startswith(b"PK"):
        ext = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
        if ext in (".docx", ".xlsx", ".pptx"):
            return MIME_BY_EXT[ext]
        try:
            names = zipfile.ZipFile(io.BytesIO(data)).namelist()
            for marker, ext2 in (("word/document.xml", ".docx"), ("xl/workbook.xml", ".xlsx"), ("ppt/presentation.xml", ".pptx")):
                if marker in names:
                    return MIME_BY_EXT[ext2]
        except zipfile.BadZipFile:
            pass
    if head.startswith(b"\x89PNG"):
        return "image/png"
    if head[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if head[:4] in (b"II*\x00", b"MM\x00*"):
        return "image/tiff"
    ext = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
    return MIME_BY_EXT.get(ext, "text/plain")


def _safe_zip(data: bytes) -> zipfile.ZipFile:
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ValidationError("file is not a valid Office document (corrupt zip)") from exc
    total = sum(i.file_size for i in z.infolist())
    comp = sum(i.compress_size for i in z.infolist()) or 1
    if total > MAX_UNZIPPED or total / comp > MAX_ZIP_RATIO:
        raise ValidationError("document rejected: suspicious compression ratio (possible zip bomb)")
    if any(i.filename.startswith(("/", "..")) or ".." in i.filename.split("/") for i in z.infolist()):
        raise ValidationError("document rejected: unsafe path in archive")
    return z


def _ns(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _text_of(el: ET.Element) -> str:
    out = []
    for n in el.iter():
        t = _ns(n.tag)
        if t == "t" and n.text:
            out.append(n.text)
        elif t == "tab":
            out.append("\t")
        elif t in ("br", "cr"):
            out.append("\n")
    return "".join(out)


def _xml(z: zipfile.ZipFile, name: str) -> ET.Element | None:
    try:
        return ET.fromstring(z.read(name))
    except (KeyError, ET.ParseError):
        return None


# ------------------------------------------------------------------ KNO006 Word
def extract_docx(data: bytes) -> Extracted:
    z = _safe_zip(data)
    root = _xml(z, "word/document.xml")
    if root is None:
        raise ValidationError("not a valid .docx (word/document.xml missing)")
    styles: dict[str, str] = {}
    sroot = _xml(z, "word/styles.xml")
    if sroot is not None:
        for st in sroot.iter():
            if _ns(st.tag) == "style":
                sid = next((v for k, v in st.attrib.items() if k.endswith("styleId")), None)
                name_el = next((c for c in st if _ns(c.tag) == "name"), None)
                if sid and name_el is not None:
                    styles[sid] = next(iter(name_el.attrib.values()), "")
    out = Extracted(MIME_BY_EXT[".docx"], method="docx-xml")
    body = next((c for c in root if _ns(c.tag) == "body"), root)
    current_heading, in_list = None, False
    for el in body:
        tag = _ns(el.tag)
        if tag == "p":
            text = _text_of(el).strip()
            if not text:
                continue
            ppr = next((c for c in el if _ns(c.tag) == "pPr"), None)
            style = ""
            numbered = False
            if ppr is not None:
                for c in ppr:
                    if _ns(c.tag) == "pStyle":
                        style = styles.get(next(iter(c.attrib.values()), ""), next(iter(c.attrib.values()), ""))
                    if _ns(c.tag) == "numPr":
                        numbered = True
            m = re.match(r"(?i)(?:heading|title)\s*(\d)?", style)
            if m:
                level = int(m.group(1)) if m.group(1) else 0
                current_heading = text
                out.sections.append(Section(text, text, level or 1, kind="heading"))
            else:
                out.sections.append(Section(("• " + text) if numbered else text, current_heading, 0, kind="list" if numbered else "paragraph"))
        elif tag == "tbl":
            rows = []
            for tr in el.iter():
                if _ns(tr.tag) == "tr":
                    rows.append([_text_of(tc).strip().replace("\n", " ") for tc in tr if _ns(tc.tag) == "tc"])
            if rows:
                out.sections.append(Section(table_to_text(rows), current_heading, 0, kind="table"))
    core = _xml(z, "docProps/core.xml")
    if core is not None:
        for el in core:
            name = _ns(el.tag)
            if name in ("title", "creator", "subject", "created", "modified", "lastModifiedBy", "keywords", "description") and el.text:
                out.metadata[name] = el.text.strip()
    # headers/footers are often boilerplate: record presence only
    out.metadata["has_header_footer"] = any(n.startswith(("word/header", "word/footer")) for n in z.namelist())
    return out


def table_to_text(rows: list[list[str]]) -> str:
    """Markdown-style table text that stays readable for both embeddings and LLM prompts."""
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    norm = [r + [""] * (width - len(r)) for r in rows]
    lines = ["| " + " | ".join(norm[0]) + " |", "| " + " | ".join("---" for _ in range(width)) + " |"]
    lines += ["| " + " | ".join(r) + " |" for r in norm[1:]]
    return "\n".join(lines)


# ------------------------------------------------------------------ KNO007 Excel
def _col_index(ref: str) -> int:
    letters = re.match(r"[A-Z]+", ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


def extract_xlsx(data: bytes, *, max_rows_per_sheet: int = 5000) -> Extracted:
    z = _safe_zip(data)
    shared: list[str] = []
    sst = _xml(z, "xl/sharedStrings.xml")
    if sst is not None:
        for si in sst:
            shared.append(_text_of(si))
    wb = _xml(z, "xl/workbook.xml")
    if wb is None:
        raise ValidationError("not a valid .xlsx (workbook.xml missing)")
    rels = {}
    rel_root = _xml(z, "xl/_rels/workbook.xml.rels")
    if rel_root is not None:
        for r in rel_root:
            rels[r.attrib.get("Id")] = r.attrib.get("Target", "")
    out = Extracted(MIME_BY_EXT[".xlsx"], method="xlsx-xml")
    sheets = [s for s in wb.iter() if _ns(s.tag) == "sheet"]
    for idx, sh in enumerate(sheets, 1):
        name = sh.attrib.get("name", f"Sheet{idx}")
        rid = next((v for k, v in sh.attrib.items() if k.endswith("}id")), None)
        target = rels.get(rid, f"worksheets/sheet{idx}.xml").lstrip("/")
        path = target if target.startswith("xl/") else "xl/" + target
        root = _xml(z, path)
        if root is None:
            out.warnings.append(f"sheet '{name}' unreadable")
            continue
        rows: list[list[str]] = []
        for row in root.iter():
            if _ns(row.tag) != "row":
                continue
            if len(rows) >= max_rows_per_sheet:
                out.warnings.append(f"sheet '{name}' truncated at {max_rows_per_sheet} rows")
                break
            cells: dict[int, str] = {}
            for c in row:
                if _ns(c.tag) != "c":
                    continue
                t = c.attrib.get("t")
                v = next((x for x in c if _ns(x.tag) == "v"), None)
                val = ""
                if t == "s" and v is not None and v.text is not None:
                    val = shared[int(v.text)] if int(v.text) < len(shared) else ""
                elif t == "inlineStr":
                    val = _text_of(c)
                elif t == "b" and v is not None:
                    val = "TRUE" if v.text == "1" else "FALSE"
                elif v is not None and v.text is not None:
                    val = v.text
                    if re.fullmatch(r"-?\d+\.\d{10,}", val):
                        val = str(round(float(val), 6))
                if val != "":
                    cells[_col_index(c.attrib.get("r", "A1"))] = val
            if cells:
                width = max(cells) + 1
                rows.append([cells.get(i, "") for i in range(width)])
        if rows:
            out.sections.append(Section(f"Sheet: {name}\n" + table_to_text(rows), name, 1, kind="sheet"))
            out.metadata.setdefault("sheets", []).append({"name": name, "rows": len(rows)})
    return out


# ------------------------------------------------------------------ KNO008 PowerPoint
def extract_pptx(data: bytes) -> Extracted:
    z = _safe_zip(data)
    names = z.namelist()
    slides = sorted((n for n in names if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)), key=lambda n: int(re.search(r"(\d+)", n.rsplit("/", 1)[-1]).group(1)))
    if not slides:
        raise ValidationError("not a valid .pptx (no slides found)")
    out = Extracted(MIME_BY_EXT[".pptx"], method="pptx-xml")
    for i, name in enumerate(slides, 1):
        root = _xml(z, name)
        if root is None:
            out.warnings.append(f"slide {i} unreadable")
            continue
        title, paras = None, []
        for sp in root.iter():
            if _ns(sp.tag) != "sp":
                continue
            is_title = any(_ns(n.tag) == "ph" and n.attrib.get("type") in ("title", "ctrTitle") for n in sp.iter())
            texts = []
            for p in sp.iter():
                if _ns(p.tag) == "p":
                    t = _text_of(p).strip()
                    if t:
                        texts.append(t)
            if is_title and texts:
                title = " ".join(texts)
            else:
                paras.extend(texts)
        tables = []
        for tbl in root.iter():
            if _ns(tbl.tag) == "tbl":
                rows = [[_text_of(tc).strip() for tc in tr if _ns(tc.tag) == "tc"] for tr in tbl if _ns(tr.tag) == "tr"]
                if rows:
                    tables.append(table_to_text(rows))
        body = "\n".join(paras + tables)
        notes_path = f"ppt/notesSlides/notesSlide{i}.xml"
        notes = ""
        if notes_path in names:
            nroot = _xml(z, notes_path)
            if nroot is not None:
                notes = "\n".join(t for t in (_text_of(p).strip() for p in nroot.iter() if _ns(p.tag) == "p") if t and not t.isdigit())
        text = (f"Slide {i}: {title}\n" if title else f"Slide {i}\n") + body
        if text.strip() != f"Slide {i}":
            out.sections.append(Section(text, title, 1, page=i, kind="slide"))
        if notes:
            out.sections.append(Section(f"Speaker notes (slide {i}): {notes}", title, 2, page=i, kind="notes"))
    out.metadata["slides"] = len(slides)
    return out


# ------------------------------------------------------------------ KNO005 PDF
def _pdf_fallback(data: bytes) -> Extracted:
    """Minimal text-layer extraction for simple PDFs (Flate or uncompressed content streams, Tj/TJ operators).
    Does not handle custom font encodings - PyMuPDF/pypdf are used when installed."""
    out = Extracted("application/pdf", method="pdf-builtin-fallback")
    out.warnings.append("built-in PDF fallback used; install PyMuPDF or pypdf for full fidelity")
    pages = re.findall(rb"/Type\s*/Page[^s]", data)
    for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", data, re.S):
        raw = m.group(1)
        try:
            raw = zlib.decompress(raw)
        except zlib.error:
            pass
        if b"BT" not in raw:
            continue
        chunks = []
        for t in re.finditer(rb"\((.*?)(?<!\\)\)\s*Tj|\[(.*?)\]\s*TJ", raw, re.S):
            if t.group(1) is not None:
                chunks.append(_pdf_unescape(t.group(1)))
            else:
                chunks.append("".join(_pdf_unescape(s) for s in re.findall(rb"\((.*?)(?<!\\)\)", t.group(2), re.S)))
            if re.search(rb"T\*|Td|TD|'", raw[t.end():t.end() + 12]):
                chunks.append("\n")
        text = "".join(chunks).strip()
        if text:
            out.sections.append(Section(text, page=len(out.sections) + 1))
    out.metadata["pages_detected"] = len(pages)
    return out


def _pdf_unescape(b: bytes) -> str:
    s = b.decode("latin-1")
    s = re.sub(r"\\([nrtbf()\\])", lambda m: {"n": "\n", "r": "\r", "t": "\t", "b": "\b", "f": "\f"}.get(m.group(1), m.group(1)), s)
    return re.sub(r"\\(\d{1,3})", lambda m: chr(int(m.group(1), 8)), s)


def extract_pdf(data: bytes, *, ocr_if_scanned: bool = True, min_chars_per_page: int = 40, ocr_lang: str = "eng") -> Extracted:
    if _has("fitz"):
        import fitz  # PyMuPDF
        try:
            doc = fitz.open(stream=data, filetype="pdf")
        except Exception as exc:
            raise ValidationError(f"cannot open PDF: {exc}") from exc
        if doc.needs_pass:
            raise ValidationError("PDF is password protected")
        out = Extracted("application/pdf", method="pymupdf")
        out.metadata.update({k: v for k, v in (doc.metadata or {}).items() if v})
        scanned_pages = []
        for pno, page in enumerate(doc, 1):
            text = page.get_text("text").strip()
            if len(text) < min_chars_per_page:
                scanned_pages.append(pno)
            if text:
                out.sections.append(Section(text, page=pno))
        out.metadata["pages"] = doc.page_count
        if scanned_pages and ocr_if_scanned:
            try:
                out.warnings.append(f"{len(scanned_pages)} page(s) had little or no text layer; OCR applied")
                for pno in scanned_pages:
                    pix = doc[pno - 1].get_pixmap(dpi=200)
                    txt = ocr_image(pix.tobytes("png"), lang=ocr_lang).text
                    if txt.strip():
                        out.sections.append(Section(txt, page=pno))
                out.sections.sort(key=lambda s: s.page or 0)
                out.method += "+ocr"
            except DependencyMissing as exc:
                out.warnings.append(f"scanned pages could not be OCRed: {exc.message}")
        return out
    if _has("pypdf"):
        from pypdf import PdfReader
        try:
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                raise ValidationError("PDF is password protected")
        except ValidationError:
            raise
        except Exception:
            out = _pdf_fallback(data)       # damaged xref etc.: try the tolerant built-in text reader before giving up
            if out.sections:
                out.warnings.append("PDF structure damaged; text recovered with the built-in reader")
                return out
            raise ValidationError("cannot open PDF (damaged or unsupported)")
        out = Extracted("application/pdf", method="pypdf")
        for pno, page in enumerate(reader.pages, 1):
            text = (page.extract_text() or "").strip()
            if text:
                out.sections.append(Section(text, page=pno))
        out.metadata["pages"] = len(reader.pages)
        if not out.sections:
            out.warnings.append("no text layer found (scanned PDF?) - install PyMuPDF + Tesseract for OCR (KNO010)")
        return out
    out = _pdf_fallback(data)
    if not out.sections:
        out.warnings.append("no extractable text; install PyMuPDF (pip install pymupdf) and Tesseract for scanned PDFs")
    return out


# ------------------------------------------------------------------ KNO009 / KNO010 OCR
@dataclass
class OcrResult:
    text: str
    confidence: float | None
    engine: str


def ocr_image(data: bytes, *, lang: str = "eng", psm: int = 3) -> OcrResult:     # BLACK: needs Pillow + pytesseract + tesseract binary
    for pkg in ("PIL", "pytesseract"):
        if not _has(pkg):
            raise DependencyMissing("pillow" if pkg == "PIL" else pkg, "OCR (KNO009/KNO010)", hint="pip install pillow pytesseract && apt install tesseract-ocr tesseract-ocr-eng tesseract-ocr-swa")
    from PIL import Image, ImageOps
    import pytesseract
    try:
        try:
            img = Image.open(io.BytesIO(data))
            img = ImageOps.autocontrast(ImageOps.grayscale(img))
        except Exception as exc:
            raise ValidationError("cannot read image (corrupt or unsupported format)") from exc
        if max(img.size) < 1500:
            scale = 1500 / max(img.size)
            img = img.resize((int(img.width * scale), int(img.height * scale)))
        cfg = f"--psm {psm}"
        d = pytesseract.image_to_data(img, lang=lang, config=cfg, output_type=pytesseract.Output.DICT)
    except pytesseract.TesseractNotFoundError as exc:
        raise DependencyMissing("tesseract-ocr (system binary)", "OCR (KNO009/KNO010)", hint="apt install tesseract-ocr") from exc
    words, confs, lines = [], [], {}
    for i, w in enumerate(d["text"]):
        if not w.strip():
            continue
        c = float(d["conf"][i])
        if c >= 0:
            confs.append(c)
        key = (d["block_num"][i], d["par_num"][i], d["line_num"][i])
        lines.setdefault(key, []).append(w)
    text = "\n".join(" ".join(ws) for _, ws in sorted(lines.items()))
    return OcrResult(text, round(sum(confs) / len(confs) / 100, 3) if confs else None, "tesseract")


def extract_image(data: bytes, mime: str, *, lang: str = "eng") -> Extracted:
    res = ocr_image(data, lang=lang)
    out = Extracted(mime, [Section(res.text, kind="paragraph")] if res.text.strip() else [], {"ocr_confidence": res.confidence}, method="tesseract")
    if res.confidence is not None and res.confidence < 0.6:
        out.warnings.append(f"low OCR confidence ({res.confidence:.0%}); manual review recommended")
    if not res.text.strip():
        out.warnings.append("no text recognised in image")
    return out


# ------------------------------------------------------------------ text-ish formats
class _HTMLText:
    SKIP = {"script", "style", "noscript", "template", "svg"}

    def __init__(self):
        from html.parser import HTMLParser

        outer = self
        class P(HTMLParser):
            def __init__(s):
                super().__init__(convert_charrefs=True)
                s.skip = 0
                s.parts: list[tuple[str, str]] = []
                s.buf: list[str] = []
                s.heading: str | None = None
                s.title = ""
                s.in_title = False

            def handle_starttag(s, tag, attrs):
                if tag in outer.SKIP:
                    s.skip += 1
                if tag == "title":
                    s.in_title = True
                if tag in ("h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "tr", "br", "div", "section", "article", "table"):
                    s.flush()
                if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
                    s.heading = tag

            def handle_endtag(s, tag):
                if tag in outer.SKIP:
                    s.skip = max(0, s.skip - 1)
                if tag == "title":
                    s.in_title = False
                if tag in ("h1", "h2", "h3", "h4", "h5", "h6", "p", "li", "tr", "div", "section", "article"):
                    s.flush()
                    if tag.startswith("h"):
                        s.heading = None

            def handle_data(s, d):
                if s.in_title:
                    s.title += d
                elif not s.skip:
                    s.buf.append(d)

            def flush(s):
                t = " ".join("".join(s.buf).split())
                s.buf = []
                if t:
                    s.parts.append((s.heading or "p", t))
        self.p = P()


def extract_html(data: bytes) -> Extracted:
    text = data.decode("utf-8", "replace")
    h = _HTMLText()
    h.p.feed(text)
    h.p.flush()
    out = Extracted("text/html", method="html-parser")
    out.metadata["title"] = h.p.title.strip()
    heading = None
    for kind, t in h.p.parts:
        if kind.startswith("h") and len(kind) == 2:
            heading = t
            out.sections.append(Section(t, t, int(kind[1]), kind="heading"))
        else:
            out.sections.append(Section(t, heading))
    return out


def extract_markdown(text: str) -> Extracted:
    out = Extracted("text/markdown", method="markdown")
    heading, buf = None, []

    def flush():
        nonlocal buf
        t = "\n".join(buf).strip()
        buf = []
        if t:
            out.sections.append(Section(t, heading))
    for line in text.splitlines():
        m = re.match(r"^(#{1,6})\s+(.*)", line)
        if m:
            flush()
            heading = m.group(2).strip()
            out.sections.append(Section(heading, heading, len(m.group(1)), kind="heading"))
        elif not line.strip():
            flush()
        else:
            buf.append(line)
    flush()
    return out


def extract_plain(text: str) -> Extracted:
    out = Extracted("text/plain", method="plain")
    for para in re.split(r"\n\s*\n", text):
        t = para.strip()
        if not t:
            continue
        first = t.splitlines()[0]
        is_head = len(t.splitlines()) == 1 and len(first) < 90 and (first.isupper() or re.match(r"^(\d+(\.\d+)*[.)]?|section|article|chapter|part)\s+\S", first, re.I)) and not first.endswith(".")
        out.sections.append(Section(t, first if is_head else None, 1 if is_head else 0, kind="heading" if is_head else "paragraph"))
    return out


def extract_csv(data: bytes, *, max_rows: int = 5000) -> Extracted:
    text = data.decode("utf-8-sig", "replace")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = []
    for i, row in enumerate(csv.reader(io.StringIO(text), dialect)):
        if i >= max_rows:
            break
        rows.append([c.strip() for c in row])
    out = Extracted("text/csv", [Section(table_to_text(rows), kind="table")] if rows else [], {"rows": len(rows)}, method="csv")
    if len(rows) >= max_rows:
        out.warnings.append(f"truncated at {max_rows} rows")
    return out


def extract_json(data: bytes) -> Extracted:
    try:
        obj = json.loads(data.decode("utf-8-sig"))
    except ValueError as exc:
        raise ValidationError(f"invalid JSON: {exc}") from exc
    out = Extracted("application/json", method="json")
    def walk(node, path):
        if isinstance(node, dict):
            scalars = {k: v for k, v in node.items() if not isinstance(v, (dict, list))}
            if scalars:
                out.sections.append(Section("\n".join(f"{k}: {v}" for k, v in scalars.items()), path or None))
            for k, v in node.items():
                if isinstance(v, (dict, list)):
                    walk(v, f"{path}.{k}" if path else k)
        elif isinstance(node, list):
            for i, v in enumerate(node[:2000]):
                walk(v, f"{path}[{i}]")
        else:
            out.sections.append(Section(str(node), path or None))
    walk(obj, "")
    return out


# ------------------------------------------------------------------ KNO004 router
class IngestionEngine:
    MAX_BYTES = 100 * 1024 * 1024

    def extract(self, filename: str, data: bytes, *, mime: str | None = None, ocr_lang: str = "eng") -> Extracted:
        if not data:
            raise ValidationError("empty file")
        if len(data) > self.MAX_BYTES:
            raise ValidationError(f"file larger than {self.MAX_BYTES // (1024 * 1024)} MB")
        mime = mime or sniff_mime(filename, data)
        if mime == MIME_BY_EXT[".docx"]:
            ex = extract_docx(data)
        elif mime == MIME_BY_EXT[".xlsx"]:
            ex = extract_xlsx(data)
        elif mime == MIME_BY_EXT[".pptx"]:
            ex = extract_pptx(data)
        elif mime == "application/pdf":
            ex = extract_pdf(data, ocr_lang=ocr_lang)
        elif mime.startswith("image/"):
            ex = extract_image(data, mime, lang=ocr_lang)
        elif mime == "text/html":
            ex = extract_html(data)
        elif mime == "text/csv":
            ex = extract_csv(data)
        elif mime == "application/json":
            ex = extract_json(data)
        elif mime == "text/markdown":
            ex = extract_markdown(data.decode("utf-8", "replace"))
        elif mime.startswith("text/"):
            ex = extract_plain(data.decode("utf-8", "replace"))
        else:
            raise ValidationError(f"unsupported file type: {mime}")
        ex.mime = mime
        if not ex.text.strip():
            ex.warnings.append("no text could be extracted")
        return ex

    @staticmethod
    def supported() -> dict:
        return {"always": ["docx", "xlsx", "pptx", "html", "md", "txt", "csv", "json", "pdf (basic)"],
                "needs_packages": {"pdf (full)": ["pymupdf|pypdf"], "ocr / scanned": ["pillow", "pytesseract", "tesseract-ocr binary"]},
                "installed": {"pymupdf": _has("fitz"), "pypdf": _has("pypdf"), "ocr": _has("PIL") and _has("pytesseract")}}

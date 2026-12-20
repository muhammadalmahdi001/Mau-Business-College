"""A small, dependency-free .docx writer for the documents INS produces (reports, letters, memos, minutes).

It writes what those documents need - headings, paragraphs with bold/italic runs, bullet lines, simple tables, a header line and page numbers in the footer - as valid
WordprocessingML in an Open XML package.  Text is XML-escaped; control characters are removed; nothing is executed or fetched.
"""
from __future__ import annotations

import io
import re
import zipfile
from xml.sax.saxutils import escape

CT = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
      '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>'
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>')
RELS = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>')
DOC_RELS = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>')
STYLES = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
          '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
          '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
          '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>'
          '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>'
          '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>'
          '<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:i/><w:sz w:val="23"/></w:rPr></w:style>'
          '<w:style w:type="table" w:styleId="Grid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/>'
          '<w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr></w:style></w:styles>')
NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
_INLINE = re.compile(r"(\*\*.+?\*\*|_[^_\n]+?_)")


def _t(text: str) -> str:
    return escape(_CTRL.sub("", text))


def _runs(text: str, base: str = "") -> str:
    out = []
    for part in _INLINE.split(text):
        if not part:
            continue
        rpr = base
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            part, rpr = part[2:-2], base + "<w:b/>"
        elif part.startswith("_") and part.endswith("_") and len(part) > 2:
            part, rpr = part[1:-1], base + "<w:i/>"
        out.append(f'<w:r>{"<w:rPr>" + rpr + "</w:rPr>" if rpr else ""}<w:t xml:space="preserve">{_t(part)}</w:t></w:r>')
    return "".join(out)


def paragraph(text: str, style: str | None = None, *, align: str | None = None, bullet: bool = False, italic: bool = False) -> str:
    ppr = (f'<w:pStyle w:val="{style}"/>' if style else "") + (f'<w:jc w:val="{align}"/>' if align else "") + ('<w:ind w:left="360" w:hanging="260"/>' if bullet else "")
    lines = (("• " if bullet else "") + text).split("\n")
    body = "<w:r><w:br/></w:r>".join(_runs(l, "<w:i/>" if italic else "") for l in lines)
    return f'<w:p>{"<w:pPr>" + ppr + "</w:pPr>" if ppr else ""}{body}</w:p>'


def table(rows: list[list[str]], *, header: bool = True) -> str:
    if not rows:
        return ""
    cols = max(len(r) for r in rows)
    w = 9000 // cols
    out = [f'<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>' + "".join(f'<w:gridCol w:w="{w}"/>' for _ in range(cols)) + "</w:tblGrid>"]
    for i, r in enumerate(rows):
        cells = []
        for c in range(cols):
            txt = str(r[c]) if c < len(r) else ""
            shade = '<w:tcPr><w:shd w:val="clear" w:fill="E7EEF7"/></w:tcPr>' if header and i == 0 else ""
            cells.append(f'<w:tc>{shade}<w:p>{_runs(txt, "<w:b/>" if header and i == 0 else "")}</w:p></w:tc>')
        out.append("<w:tr>" + "".join(cells) + "</w:tr>")
    return "".join(out) + "</w:tbl><w:p/>"


def from_blocks(blocks: list[dict], *, title: str | None = None, footer: str = "") -> bytes:
    """blocks: {"type": "h1|h2|h3|p|bullet|table|pagebreak|note", "text": str, "rows": [[..]]}"""
    body = []
    if title:
        body.append(paragraph(title, "Title"))
    for b in blocks:
        t = b.get("type", "p")
        if t in ("h1", "h2", "h3"):
            body.append(paragraph(b["text"], {"h1": "Heading1", "h2": "Heading2", "h3": "Heading3"}[t]))
        elif t == "bullet":
            body.append(paragraph(b["text"], bullet=True))
        elif t == "note":
            body.append(paragraph(b["text"], italic=True))
        elif t == "table":
            body.append(table(b["rows"], header=b.get("header", True)))
        elif t == "pagebreak":
            body.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
        else:
            body.append(paragraph(b.get("text", ""), align=b.get("align")))
    sect = '<w:sectPr><w:footerReference w:type="default" r:id="rId2" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300"/></w:sectPr>'
    document = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {NS}><w:body>{"".join(body)}{sect}</w:body></w:document>'
    foot = (f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr {NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>{_runs(footer + "  " if footer else "")}'
            '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>')
    core = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">'
            f'<dc:title>{_t(title or "")}</dc:title><dc:creator>SILAS</dc:creator></cp:coreProperties>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CT)
        z.writestr("_rels/.rels", RELS)
        z.writestr("word/document.xml", document)
        z.writestr("word/_rels/document.xml.rels", DOC_RELS)
        z.writestr("word/styles.xml", STYLES)
        z.writestr("word/footer1.xml", foot)
        z.writestr("docProps/core.xml", core)
    return buf.getvalue()


def to_markdown(blocks: list[dict], title: str | None = None) -> str:
    out = [f"# {title}", ""] if title else []
    for b in blocks:
        t = b.get("type", "p")
        if t in ("h1", "h2", "h3"):
            out += ["#" * int(t[1]) + " " + b["text"], ""]
        elif t == "bullet":
            out.append("- " + b["text"])
        elif t == "note":
            out += [f"_{b['text']}_", ""]
        elif t == "table":
            rows = b["rows"]
            if rows:
                out.append("| " + " | ".join(map(str, rows[0])) + " |")
                out.append("|" + "---|" * len(rows[0]))
                out += ["| " + " | ".join(map(str, r)) + " |" for r in rows[1:]]
                out.append("")
        elif t == "pagebreak":
            out += ["---", ""]
        else:
            out += [b.get("text", ""), ""]
    return "\n".join(out).rstrip() + "\n"

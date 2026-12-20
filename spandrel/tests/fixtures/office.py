"""Builders that create real (minimal) OOXML files in memory so extractors are tested on genuine zip+XML input."""
import io
import zipfile
from xml.sax.saxutils import escape

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def make_docx(blocks, title="Doc"):
    """blocks: ('h1'|'h2'|'p'|'li', text) or ('table', [[cells]])"""
    body = []
    for kind, val in blocks:
        if kind in ("h1", "h2"):
            body.append(f'<w:p><w:pPr><w:pStyle w:val="Heading{kind[1]}"/></w:pPr><w:r><w:t>{escape(val)}</w:t></w:r></w:p>')
        elif kind == "p":
            body.append(f'<w:p><w:r><w:t xml:space="preserve">{escape(val)}</w:t></w:r></w:p>')
        elif kind == "li":
            body.append(f'<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>{escape(val)}</w:t></w:r></w:p>')
        elif kind == "table":
            rows = "".join("<w:tr>" + "".join(f"<w:tc><w:p><w:r><w:t>{escape(c)}</w:t></w:r></w:p></w:tc>" for c in r) + "</w:tr>" for r in val)
            body.append(f"<w:tbl>{rows}</w:tbl>")
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", f"<w:document {W}><w:body>{''.join(body)}</w:body></w:document>")
        z.writestr("word/styles.xml", f'<w:styles {W}><w:style w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Heading2"><w:name w:val="heading 2"/></w:style></w:styles>')
        z.writestr("docProps/core.xml", f'<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{escape(title)}</dc:title><dc:creator>Registrar</dc:creator></cp:coreProperties>')
    return b.getvalue()


def make_xlsx(sheets):
    """sheets: {name: [[cell,...],...]} - strings go to sharedStrings, numbers are numeric cells."""
    shared, sheet_xml = [], {}
    def col(i):
        s = ""
        i += 1
        while i:
            i, r = divmod(i - 1, 26)
            s = chr(65 + r) + s
        return s
    for name, rows in sheets.items():
        out = []
        for r, row in enumerate(rows, 1):
            cells = []
            for c, v in enumerate(row):
                ref = f"{col(c)}{r}"
                if isinstance(v, (int, float)):
                    cells.append(f'<c r="{ref}"><v>{v}</v></c>')
                elif v is None:
                    continue
                else:
                    shared.append(v)
                    cells.append(f'<c r="{ref}" t="s"><v>{len(shared) - 1}</v></c>')
            out.append(f'<row r="{r}">{"".join(cells)}</row>')
        sheet_xml[name] = f'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{"".join(out)}</sheetData></worksheet>'
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        names = list(sheets)
        z.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
                   + "".join(f'<sheet name="{escape(n)}" sheetId="{i}" r:id="rId{i}"/>' for i, n in enumerate(names, 1)) + "</sheets></workbook>")
        z.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   + "".join(f'<Relationship Id="rId{i}" Target="worksheets/sheet{i}.xml"/>' for i in range(1, len(names) + 1)) + "</Relationships>")
        z.writestr("xl/sharedStrings.xml", '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + "".join(f"<si><t>{escape(s)}</t></si>" for s in shared) + "</sst>")
        for i, n in enumerate(names, 1):
            z.writestr(f"xl/worksheets/sheet{i}.xml", sheet_xml[n])
    return b.getvalue()


def make_pptx(slides):
    """slides: [(title, [bullets], notes_or_None)]"""
    A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("ppt/presentation.xml", f"<p:presentation {A}/>")
        for i, (title, bullets, notes) in enumerate(slides, 1):
            shapes = f'<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>{escape(title)}</a:t></a:r></a:p></p:txBody></p:sp>'
            shapes += '<p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody>' + "".join(f"<a:p><a:r><a:t>{escape(x)}</a:t></a:r></a:p>" for x in bullets) + "</p:txBody></p:sp>"
            z.writestr(f"ppt/slides/slide{i}.xml", f"<p:sld {A}><p:cSld><p:spTree>{shapes}</p:spTree></p:cSld></p:sld>")
            if notes:
                z.writestr(f"ppt/notesSlides/notesSlide{i}.xml", f"<p:notes {A}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>{escape(notes)}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>")
    return b.getvalue()


def make_pdf(text_lines):
    """A real, valid, single-page text PDF (Flate-compressed content stream) for the built-in fallback extractor."""
    import zlib
    content = "BT /F1 12 Tf 72 720 Td " + " T* ".join(f"({l.replace('(', '[').replace(')', ']')}) Tj" for l in text_lines) + " ET"
    stream = zlib.compress(content.encode())
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(stream) + stream + b"\nendstream", b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out = b"%PDF-1.4\n"
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % off for off in offsets)
    return out + b"trailer << /Root 1 0 R /Size %d >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)


FEES_DOCX = lambda: make_docx([("h1", "Fees Policy 2026/27"), ("p", "Effective: 1 January 2026. Version 2.1."),
                               ("h2", "Payment deadlines"), ("p", "Tuition fees must be paid in full by the end of week 2 of each semester. Late payment attracts a penalty of 5 percent."),
                               ("h2", "Fee structure"), ("table", [["Programme", "Fee per semester (KES)"], ["Diploma in Business Management", "45000"], ["Certificate in Accounting", "30000"]]),
                               ("h2", "Refunds"), ("p", "Refund requests must be submitted to the Finance Office within 14 days of the start of the semester.")], title="Fees Policy")
EXAM_DOCX = lambda: make_docx([("h1", "Examination Regulations"), ("p", "Effective: 1 March 2026. Version 1.0."),
                               ("h2", "Pass mark"), ("p", "The minimum pass mark for every unit is 50 percent. Students scoring below the pass mark may sit a supplementary examination."),
                               ("h2", "Attendance"), ("p", "Students must attend at least 75 percent of scheduled classes to qualify for examinations."),
                               ("h2", "Misconduct"), ("p", "Possession of unauthorised material in an examination room is examination misconduct and may lead to disqualification.")], title="Exam Regulations")

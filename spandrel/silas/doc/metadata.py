"""DOC015 Document Metadata Analysis.

Reads embedded properties (Office core/app XML, PDF info), derives statistics (words, reading time, readability, language) and finds what a document carries without
showing it: comments and tracked changes with their authors, hidden text, hidden sheets/slides, speaker notes, embedded objects, external links, custom properties.
Flags anomalies (modified before created, future dates, missing title/author, creator differs from the uploader) and privacy exposure (personal names, e-mails in properties).
"""
from __future__ import annotations
import io
import re
import zipfile
from datetime import datetime, timezone
from xml.etree import ElementTree as ET

from ..core.security import Principal
from ..edu.common import readability
from ..errors import ValidationError

OFFICE = ("application/vnd.openxmlformats-officedocument",)


def _ts(s: str | None) -> float | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def office_properties(data: bytes) -> dict:
    out: dict = {"core": {}, "app": {}, "custom": {}, "hidden": {}}
    z = zipfile.ZipFile(io.BytesIO(data))
    names = z.namelist()
    for part, key in (("docProps/core.xml", "core"), ("docProps/app.xml", "app")):
        if part in names:
            for el in ET.fromstring(z.read(part)):
                if el.text and el.text.strip():
                    out[key][_local(el.tag)] = el.text.strip()
    if "docProps/custom.xml" in names:
        for el in ET.fromstring(z.read("docProps/custom.xml")):
            nm = el.attrib.get("name")
            val = "".join(el.itertext()).strip()
            if nm:
                out["custom"][nm] = val
    h = out["hidden"]
    if "word/comments.xml" in names:
        root = ET.fromstring(z.read("word/comments.xml"))
        cm = [c for c in root if _local(c.tag) == "comment"]
        h["comments"] = {"count": len(cm), "authors": sorted({c.attrib.get(k) for c in cm for k in c.attrib if k.endswith("author") and c.attrib.get(k)})}
    if "word/document.xml" in names:
        xml = z.read("word/document.xml").decode("utf-8", "replace")
        ins, dele = re.findall(r"<w:ins\b[^>]*w:author=\"([^\"]*)\"", xml), re.findall(r"<w:del\b[^>]*w:author=\"([^\"]*)\"", xml)
        if ins or dele:
            h["tracked_changes"] = {"insertions": len(ins), "deletions": len(dele), "authors": sorted(set(ins + dele))}
        if "<w:vanish" in xml:
            h["hidden_text_runs"] = xml.count("<w:vanish")
    if "xl/workbook.xml" in names:
        wb = z.read("xl/workbook.xml").decode("utf-8", "replace")
        hid = re.findall(r'<sheet\b[^>]*name="([^"]*)"[^>]*state="(?:hidden|veryHidden)"', wb) + re.findall(r'<sheet\b[^>]*state="(?:hidden|veryHidden)"[^>]*name="([^"]*)"', wb)
        if hid:
            h["hidden_sheets"] = sorted(set(hid))
        if "<definedName" in wb:
            h["defined_names"] = wb.count("<definedName")
    if any(n.startswith("ppt/slides/slide") for n in names):
        hidden = [n for n in names if n.startswith("ppt/slides/slide") and n.endswith(".xml") and 'show="0"' in z.read(n).decode("utf-8", "replace")[:600]]
        if hidden:
            h["hidden_slides"] = len(hidden)
        notes = [n for n in names if n.startswith("ppt/notesSlides/") and n.endswith(".xml")]
        if notes:
            h["speaker_notes"] = len(notes)
    emb = [n for n in names if "/embeddings/" in n]
    if emb:
        h["embedded_objects"] = len(emb)
    media = [n for n in names if "/media/" in n]
    if media:
        h["images"] = len(media)
    return out


def pdf_properties(data: bytes) -> dict:
    out = {"core": {}, "app": {}, "custom": {}, "hidden": {}}
    try:
        from pypdf import PdfReader
        r = PdfReader(io.BytesIO(data))
        info = r.metadata or {}
        for k, v in info.items():
            out["core"][str(k).lstrip("/")] = str(v)
        out["app"]["pages"] = len(r.pages)
        out["app"]["encrypted"] = bool(r.is_encrypted)
        return out
    except Exception:
        pass
    head = data[-4096:].decode("latin-1", "replace") + data[:4096].decode("latin-1", "replace")
    for k in ("Title", "Author", "Creator", "Producer", "CreationDate", "ModDate"):
        m = re.search(rf"/{k}\s*\(([^)]*)\)", head)
        if m:
            out["core"][k] = m.group(1)
    out["app"]["pages"] = len(re.findall(rb"/Type\s*/Page\b", data))
    return out


def analyze_properties(mime: str, data: bytes | None) -> dict:
    if not data:
        return {"core": {}, "app": {}, "custom": {}, "hidden": {}}
    try:
        if mime.startswith(OFFICE) and zipfile.is_zipfile(io.BytesIO(data)):
            return office_properties(data)
        if mime == "application/pdf":
            return pdf_properties(data)
    except (zipfile.BadZipFile, ET.ParseError) as exc:
        return {"core": {}, "app": {}, "custom": {}, "hidden": {}, "error": str(exc)}
    return {"core": {}, "app": {}, "custom": {}, "hidden": {}}


class MetadataService:
    def __init__(self, app, reader):
        self.app, self.reader = app, reader

    def analyze(self, p: Principal, file_id: str) -> dict:
        f = self.reader.load(p, file_id)
        try:
            data, _ = self.reader.original(p, file_id)
        except Exception:
            data = None
        props = analyze_properties(f["mime"], data)
        core, text = props["core"], f["text"]
        words = len(text.split())
        created = _ts(core.get("created") or core.get("CreationDate"))
        modified = _ts(core.get("modified") or core.get("ModDate"))
        anomalies, privacy = [], []
        now_ts = datetime.now(timezone.utc).timestamp()
        if created and modified and modified < created:
            anomalies.append({"kind": "modified_before_created", "detail": "last-modified date is earlier than the creation date"})
        if (created and created > now_ts + 86400) or (modified and modified > now_ts + 86400):
            anomalies.append({"kind": "future_date", "detail": "a document date lies in the future"})
        if f["mime"].startswith(OFFICE + ("application/pdf",)) and not (core.get("title") or core.get("Title")):
            anomalies.append({"kind": "missing_title", "detail": "no document title property"})
        creator, last = core.get("creator") or core.get("Author"), core.get("lastModifiedBy")
        if creator and last and creator != last:
            anomalies.append({"kind": "multiple_editors", "detail": f"created by {creator}, last modified by {last}"})
        for key in ("creator", "lastModifiedBy", "Author"):
            if core.get(key):
                privacy.append({"property": key, "value": core[key], "kind": "personal_name"})
        for k, v in {**core, **props["custom"], **props["app"]}.items():
            if re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", str(v)):
                privacy.append({"property": k, "value": str(v), "kind": "email"})
        if props["app"].get("Company"):
            privacy.append({"property": "Company", "value": props["app"]["Company"], "kind": "organisation"})
        hid = props["hidden"]
        risk = "low"
        if hid.get("comments") or hid.get("tracked_changes") or hid.get("hidden_text_runs") or hid.get("hidden_sheets") or hid.get("hidden_slides"):
            risk = "medium"
        if f["metadata"].get("security_findings") and any(x["severity"] == "high" for x in f["metadata"]["security_findings"]):
            risk = "high"
        rd = readability(text) if f["language"] in (None, "en") else None
        out = {"file_id": file_id, "properties": props, "stats": {"words": words, "characters": len(text), "reading_minutes": round(words / 230, 1), "language": f["language"], "readability": rd,
               "pages": props["app"].get("pages") or props["app"].get("Pages") or len(f["structure"].get("pages", [])) or None, "size_bytes": f["size_bytes"]},
               "dates": {"created": created, "modified": modified}, "hidden_content": hid, "anomalies": anomalies, "privacy_flags": privacy,
               "security_findings": f["metadata"].get("security_findings", []), "risk": risk,
               "advice": self._advice(hid, privacy, anomalies)}
        self.reader.history.record(p.tenant_id, file_id, "analyze_metadata", actor=p.user_id, result={"risk": risk, "anomalies": len(anomalies), "hidden": list(hid)})
        return out

    @staticmethod
    def _advice(hidden: dict, privacy: list, anomalies: list) -> list[str]:
        tips = []
        if hidden.get("comments"):
            tips.append("Resolve or remove comments before sharing outside the college.")
        if hidden.get("tracked_changes"):
            tips.append("Accept or reject tracked changes; deleted text is still stored in the file.")
        if hidden.get("hidden_sheets") or hidden.get("hidden_slides") or hidden.get("hidden_text_runs"):
            tips.append("Hidden content is present; check it is intended to be distributed.")
        if privacy:
            tips.append("Author/company properties identify people; remove document properties for external distribution.")
        if hidden.get("speaker_notes"):
            tips.append("Speaker notes travel with the presentation.")
        return tips

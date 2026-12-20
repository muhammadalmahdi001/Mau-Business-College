"""DOC001 Universal Document Reader.

Reads any supported file (DOCX, XLSX, PPTX, PDF, HTML, Markdown, plain text, CSV, JSON, images via OCR when installed) through the platform's ingestion engine,
builds the canonical text with page map and structure (DOC010), detects the language, scans for active content, stores the original bytes (content-addressed),
chunks the text with exact character offsets for retrieval and records everything in the processing history (DOC025).  Documents are private to their owner until
shared (DOC024).  Re-uploading into an existing document creates a new version, keeps a snapshot of the old one and re-anchors annotations (DOC019).
"""
from __future__ import annotations
import io
import os
import re
import zipfile

from ..ai.textkit import chunk_with_offsets, sha
from ..chat.intent import detect_language
from ..core.db import now
from ..core.security import Principal
from ..core.util import jdumps, jloads, new_id, sha256_hex
from ..errors import Conflict, NotFound, ValidationError
from ..knowledge.extract import IngestionEngine, sniff_mime
from .acl import AccessControl
from .common import CLASS_ORDER, ResultCache, need
from .history import HistoryLog
from .structure import analyze, section_at, split_sections

EXT_BY_MIME = {"application/pdf": ".pdf", "text/markdown": ".md", "text/plain": ".txt", "text/html": ".html", "text/csv": ".csv", "application/json": ".json"}


def scan_active_content(filename: str, data: bytes, mime: str) -> list[dict]:
    """Findings that matter before a document is opened by other people: macros, remote templates/links, embedded objects and executables, PDF actions/scripts."""
    out: list[dict] = []

    def add(sev, kind, detail):
        out.append({"severity": sev, "kind": kind, "detail": detail})
    if data[:2] == b"MZ" or data[:4] == b"\x7fELF":
        add("high", "executable", "file is a native executable")
    if mime.startswith("application/vnd.openxmlformats") and zipfile.is_zipfile(io.BytesIO(data)):
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
            names = z.namelist()
            if any(n.lower().endswith("vbaproject.bin") for n in names):
                add("high", "macros", "contains a VBA macro project")
            if any("activex" in n.lower() for n in names):
                add("high", "activex", "contains ActiveX controls")
            emb = [n for n in names if "/embeddings/" in n.lower()]
            if emb:
                add("medium", "embedded_objects", f"{len(emb)} embedded object(s): {', '.join(emb[:3])}")
            for n in names:
                if n.endswith(".rels"):
                    xml = z.read(n).decode("utf-8", "replace")
                    ext = re.findall(r'Target="([^"]+)"[^>]*TargetMode="External"', xml) + re.findall(r'TargetMode="External"[^>]*Target="([^"]+)"', xml)
                    bad = [t for t in ext if "attachedTemplate" in xml and t.startswith(("http", "file", "\\\\"))]
                    if bad:
                        add("high", "remote_template", f"document loads a remote template: {bad[0][:80]}")
                    links = [t for t in ext if t.startswith(("http://", "https://", "file:", "\\\\"))]
                    if links and not bad:
                        add("low", "external_links", f"{len(links)} external link(s), e.g. {links[0][:80]}")
        except zipfile.BadZipFile:
            add("medium", "corrupt_container", "OOXML container could not be read")
    if mime == "application/pdf":
        for tag, sev, why in ((b"/JavaScript", "high", "contains JavaScript"), (b"/JS", "high", "contains JavaScript"), (b"/Launch", "high", "can launch programs"),
                              (b"/OpenAction", "medium", "runs an action when opened"), (b"/EmbeddedFile", "medium", "contains embedded files"), (b"/AA", "low", "has additional actions")):
            if tag in data:
                add(sev, "pdf_" + tag[1:].decode().lower(), why)
    if mime == "text/html" and re.search(rb"(?i)<script\b|\bon\w+\s*=", data[:2_000_000]):
        add("medium", "html_script", "HTML contains script or event handlers (text is extracted, scripts are never run)")
    seen, uniq = set(), []
    for f in out:
        if (f["kind"], f["detail"]) not in seen:
            seen.add((f["kind"], f["detail"]))
            uniq.append(f)
    return uniq


def canonical(ex) -> tuple[str, list[dict], list[dict]]:
    """Joins extractor sections into the canonical text; returns (text, heading hints, pages)."""
    parts, hints, page_ranges, pos = [], [], {}, 0
    for s in ex.sections:
        t = (s.text or "").strip("\n")
        if not t.strip():
            continue
        start = pos
        parts.append(t)
        pos += len(t) + 2
        if s.kind == "heading":
            hints.append({"start": start, "end": start + len(t), "level": s.level or 1, "kind": "heading"})
        if s.page:
            lo, hi = page_ranges.get(s.page, (start, start + len(t)))
            page_ranges[s.page] = (min(lo, start), max(hi, start + len(t)))
    pages = [{"page": pg, "start": lo, "end": hi} for pg, (lo, hi) in sorted(page_ranges.items())]
    return "\n\n".join(parts), hints, pages


class DocumentReader:
    def __init__(self, app, acl: AccessControl, history: HistoryLog, cache: ResultCache):
        self.app, self.db, self.acl, self.history, self.cache = app, app.db, acl, history, cache
        self.engine = IngestionEngine()
        self.on_replace = []              # callbacks (p, file_id, old_text, new_text) - annotations re-anchor themselves

    # ---------------------------------------------------------------- helpers
    def _cfg(self, key, default):
        return self.app.config.get(key, default=default)

    def _store_bytes(self, tenant: str, digest: str, mime: str, filename: str, data: bytes) -> str:
        ext = os.path.splitext(filename)[1].lower() or EXT_BY_MIME.get(mime, ".bin")
        rel = os.path.join("doc", tenant, digest[:2], digest + ext)
        full = os.path.join(self.app.settings.document_dir, rel)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        if not os.path.exists(full):
            with open(full, "wb") as fh:
                fh.write(data)
        return rel

    def _chunk_rows(self, f_id: str, tenant: str, text: str, structure: dict) -> list[dict]:
        """Chunks never cross a heading, so every chunk carries the right section label; offsets are absolute in the canonical text."""
        pages = structure.get("pages") or []
        size, overlap = int(self._cfg("doc.chunk_chars", 900)), int(self._cfg("doc.chunk_overlap", 120))
        rows, ordinal = [], 0
        for sec in split_sections(text, structure) or [{"start": 0, "end": len(text), "title": ""}]:
            for sp in chunk_with_offsets(text[sec["start"]:sec["end"]], size, overlap):
                start, end = sec["start"] + sp.start, sec["start"] + sp.end
                pg = next((x["page"] for x in pages if x["start"] <= start <= x["end"]), None)
                rows.append({"id": new_id("dc"), "file_id": f_id, "tenant_id": tenant, "ordinal": ordinal, "start_char": start, "end_char": end,
                             "section": ("" if sec["title"] == "(preamble)" else sec["title"])[:200], "page": pg, "text": sp.text})
                ordinal += 1
        return rows

    def public(self, f: dict, *, structure: bool = False) -> dict:
        st = jloads(f["structure"], {})
        out = {k: f[k] for k in ("id", "title", "filename", "mime", "sha256", "size_bytes", "language", "classification", "label", "status", "version", "owner_id", "kno_document_id", "created_at", "updated_at")}
        out["chars"], out["words"] = len(f["text"]), len(f["text"].split())
        out["metadata"] = jloads(f["metadata"], {})
        out["structure_stats"] = st.get("stats", {})
        out["pages"] = len(st.get("pages", []))
        if structure:
            out["structure"] = st
        return out

    def load(self, p: Principal, file_id: str, need_perm: str = "view") -> dict:
        """Permission-checked row with parsed structure/metadata (internal use by the other DOC features)."""
        f = self.acl.file(p, file_id, need_perm)
        if f["status"] == "deleted":
            raise NotFound("document not found")
        f = dict(f)
        f["structure"] = jloads(f["structure"], {})
        f["metadata"] = jloads(f["metadata"], {})
        f["text_sha"] = sha(f["text"], 24)
        return f

    # ---------------------------------------------------------------- DOC001 ingest
    def ingest(self, p: Principal, filename: str, data: bytes, *, title: str | None = None, classification: str = "internal", language: str | None = None, allow_duplicate: bool = False,
               replace_id: str | None = None, origin: str = "upload", ocr_lang: str = "eng") -> dict:
        p.require("doc.use")
        if classification not in CLASS_ORDER:
            raise ValidationError("classification must be one of " + ", ".join(CLASS_ORDER))
        max_bytes = int(self._cfg("doc.max_bytes", 25 * 1024 * 1024))
        if len(data) > max_bytes:
            raise ValidationError(f"file exceeds the {max_bytes // (1024 * 1024)} MB limit")
        mime = sniff_mime(filename, data)
        findings = scan_active_content(filename, data, mime)
        if self._cfg("doc.block_high_risk", True) and any(x["severity"] == "high" for x in findings):
            self.app.audit.record("doc.blocked", actor=p.user_id, tenant_id=p.tenant_id, target=filename, outcome="denied", detail={"findings": findings})
            raise ValidationError("file blocked: it contains active content that SILAS does not open", detail={"findings": findings})
        ex = self.engine.extract(filename, data, mime=mime, ocr_lang=ocr_lang)
        text, hints, pages = canonical(ex)
        if not text.strip():
            raise ValidationError("no text could be extracted from this file", detail={"warnings": ex.warnings, "mime": mime})
        meta = {**ex.metadata, "extraction_method": ex.method, "warnings": ex.warnings, "security_findings": findings, "origin": origin}
        return self._store(p, filename=filename, mime=ex.mime, data=data, text=text, hints=hints, pages=pages, title=title, classification=classification, language=language,
                           allow_duplicate=allow_duplicate, replace_id=replace_id, metadata=meta)

    def from_text(self, p: Principal, title: str, text: str, *, classification: str = "internal", filename: str | None = None, mime: str = "text/markdown",
                  replace_id: str | None = None, origin: str = "generated", metadata: dict | None = None) -> dict:
        """Creates a document from text produced inside SILAS (translations, converted files, research exports)."""
        p.require("doc.use")
        if not text.strip():
            raise ValidationError("text is empty")
        data = text.encode("utf-8")
        return self._store(p, filename=filename or re.sub(r"[^\w.\-]+", "_", title)[:80] + EXT_BY_MIME.get(mime, ".txt"), mime=mime, data=data, text=text, hints=[], pages=[], title=title,
                           classification=classification, language=None, allow_duplicate=True, replace_id=replace_id, metadata={**(metadata or {}), "origin": origin, "security_findings": []})

    def import_knowledge(self, p: Principal, kno_document_id: str, *, classification: str | None = None) -> dict:
        """Opens an institutional knowledge-base document (permission-checked by KNO) as a working document."""
        k = getattr(self.app, "knowledge", None)
        if k is None:
            raise ValidationError("knowledge service is not available")
        d = k.repo.get_document(p, kno_document_id)
        text = k.repo.document_text(p, kno_document_id)
        existing = self.db.one("SELECT id FROM doc_files WHERE tenant_id=? AND owner_id=? AND kno_document_id=? AND status!='deleted'", [p.tenant_id, p.user_id, kno_document_id])
        if existing:
            return {**self.public(self.load(p, existing["id"])), "duplicate": True}
        cls = classification or d.get("classification") or "internal"
        res = self.from_text(p, d.get("title") or kno_document_id, text, classification=cls if cls in CLASS_ORDER else "internal", origin="knowledge-base", metadata={"kno_document_id": kno_document_id})
        self.db.update("doc_files", {"kno_document_id": kno_document_id}, "id=?", [res["id"]])
        self.db.insert("doc_links", {"id": new_id("dl"), "tenant_id": p.tenant_id, "src_file": res["id"], "dst_kind": "kno", "dst_id": kno_document_id, "relation": "imported_from", "score": 1.0,
                                     "evidence": jdumps({"title": d.get("title")}), "created_by": p.user_id, "created_at": now()}, ignore=True)
        res["kno_document_id"] = kno_document_id
        return res

    def _store(self, p, *, filename, mime, data, text, hints, pages, title, classification, language, allow_duplicate, replace_id, metadata) -> dict:
        digest = sha256_hex(data)
        structure = analyze(text, hints=hints, pages=pages)
        lang = language or detect_language(text[:6000]).code
        ts = now()
        title = (title or os.path.splitext(os.path.basename(filename))[0] or filename)[:200]
        if replace_id:
            old = self.load(p, replace_id, "edit")
            if old["sha256"] == digest:
                raise Conflict("the uploaded file is identical to the current version")
            self.cache.put(p.tenant_id, old["id"], "snapshot", {"version": old["version"]}, {"text": old["text"], "structure": old["structure"], "sha256": old["sha256"], "title": old["title"]}, user=p.user_id)
            rel = self._store_bytes(p.tenant_id, digest, mime, filename, data)
            self.db.update("doc_files", {"title": title if title else old["title"], "filename": filename, "mime": mime, "sha256": digest, "size_bytes": len(data), "path": rel, "text": text,
                                         "structure": jdumps(structure), "language": lang, "version": old["version"] + 1, "metadata": jdumps({**old["metadata"], **metadata, "previous_version": old["version"]}),
                                         "label": None, "updated_at": ts}, "id=?", [old["id"]])
            self.db.execute("DELETE FROM doc_chunks WHERE file_id=?", [old["id"]])
            self.db.execute("DELETE FROM doc_entities WHERE file_id=?", [old["id"]])
            self.db.execute("DELETE FROM doc_results WHERE file_id=? AND kind!='snapshot'", [old["id"]])
            for r in self._chunk_rows(old["id"], p.tenant_id, text, structure):
                self.db.insert("doc_chunks", r)
            for cb in self.on_replace:
                cb(p, old["id"], old["text"], text)
            self.history.record(p.tenant_id, old["id"], "new_version", actor=p.user_id, params={"filename": filename, "from_version": old["version"]}, result={"version": old["version"] + 1, "sha256": digest})
            return {**self.public(self.load(p, old["id"])), "replaced": True}
        if not allow_duplicate:
            dup = self.db.one("SELECT id FROM doc_files WHERE tenant_id=? AND owner_id=? AND sha256=? AND status!='deleted'", [p.tenant_id, p.user_id, digest])
            if dup:
                return {**self.public(self.load(p, dup["id"])), "duplicate": True}
        fid = new_id("doc")
        rel = self._store_bytes(p.tenant_id, digest, mime, filename, data)
        row = {"id": fid, "tenant_id": p.tenant_id, "owner_id": p.user_id, "title": title, "filename": filename, "mime": mime, "sha256": digest, "size_bytes": len(data), "path": rel,
               "text": text, "structure": jdumps(structure), "language": lang, "classification": classification, "label": None, "status": "ready", "version": 1, "parent_id": None,
               "kno_document_id": None, "metadata": jdumps(metadata), "created_at": ts, "updated_at": ts}
        with self.db.transaction():
            self.db.insert("doc_files", row)
            for r in self._chunk_rows(fid, p.tenant_id, text, structure):
                self.db.insert("doc_chunks", r)
        self.history.record(p.tenant_id, fid, "ingest", actor=p.user_id, params={"filename": filename, "mime": mime, "classification": classification},
                            result={"chars": len(text), "chunks": self.db.scalar("SELECT COUNT(*) FROM doc_chunks WHERE file_id=?", [fid], default=0), "language": lang, "sha256": digest,
                                    "findings": [f["kind"] for f in metadata.get("security_findings", [])]})
        self.app.metering.record("doc.ingested", 1, tenant_id=p.tenant_id, user_id=p.user_id)
        self.app.audit.record("doc.ingest", actor=p.user_id, tenant_id=p.tenant_id, target=fid, detail={"mime": mime, "size": len(data), "classification": classification})
        return self.public(self.load(p, fid))

    # ---------------------------------------------------------------- reading
    def get(self, p: Principal, file_id: str, *, structure: bool = False) -> dict:
        f = self.load(p, file_id)
        out = self.public({**f, "structure": jdumps(f["structure"]), "metadata": jdumps(f["metadata"])}, structure=structure)
        out["access"] = self.acl.effective(p, f)
        return out

    def read(self, p: Principal, file_id: str, *, offset: int = 0, limit: int = 8000, page: int | None = None, section: str | None = None) -> dict:
        f = self.load(p, file_id)
        text, st = f["text"], f["structure"]
        limit = max(200, min(limit, 60000))
        label = None
        if page is not None:
            pg = next((x for x in st.get("pages", []) if x["page"] == page), None)
            if not pg:
                raise NotFound(f"page {page} not found")
            offset, end, label = pg["start"], pg["end"], f"page {page}"
        elif section is not None:
            secs = split_sections(text, st)
            hit = next((s for s in secs if (s["number"] and s["number"] == section) or s["title"].lower() == section.lower() or section.lower() in s["title"].lower()), None)
            if not hit:
                raise NotFound(f"section '{section}' not found")
            offset, end, label = hit["start"], hit["end"], hit["title"]
        else:
            offset = max(0, min(offset, len(text)))
            end = min(len(text), offset + limit)
        end = min(end, offset + limit)
        self.history.record(p.tenant_id, file_id, "read", actor=p.user_id, params={"offset": offset, "page": page, "section": section}, result={"chars": end - offset})
        return {"id": file_id, "title": f["title"], "offset": offset, "end": end, "text": text[offset:end], "total_chars": len(text), "next_offset": end if end < len(text) else None, "label": label,
                "page": next((x["page"] for x in st.get("pages", []) if x["start"] <= offset <= x["end"]), None)}

    def list(self, p: Principal, *, query: str | None = None, label: str | None = None, classification: str | None = None, mine: bool = False, shared: bool = False,
             collection_id: str | None = None, limit: int = 50, offset: int = 0) -> dict:
        where, args = [], []
        if query:
            where.append("(lower(title) LIKE ? OR lower(filename) LIKE ?)"); args += [f"%{query.lower()}%"] * 2
        if label:
            where.append("label=?"); args.append(label)
        if classification:
            where.append("classification=?"); args.append(classification)
        if collection_id:
            where.append("id IN (SELECT file_id FROM doc_collection_items WHERE collection_id=?)"); args.append(collection_id)
        rows = self.acl.visible(p, owner=p.user_id if mine else None, where=" AND ".join(where), args=args, limit=5000)
        if shared:
            rows = [r for r in rows if r["owner_id"] != p.user_id]
        page = rows[offset:offset + min(limit, 200)]
        return {"total": len(rows), "items": [{**self.public(r), "access": self.acl.effective(p, r)} for r in page]}

    def original(self, p: Principal, file_id: str) -> tuple[bytes, dict]:
        f = self.load(p, file_id)
        if not f["path"]:
            raise NotFound("original file is not stored")
        full = os.path.join(self.app.settings.document_dir, f["path"])
        if not os.path.exists(full):
            raise NotFound("original file is missing from storage")
        with open(full, "rb") as fh:
            return fh.read(), f

    def snapshot(self, p: Principal, file_id: str, version: int) -> dict:
        f = self.load(p, file_id)
        if version == f["version"]:
            return {"version": version, "text": f["text"], "structure": f["structure"], "sha256": f["sha256"], "title": f["title"], "current": True}
        r = self.cache.get(file_id, "snapshot", {"version": version})
        if not r:
            raise NotFound(f"version {version} not found")
        return {"version": version, **{k: r[k] for k in ("text", "structure", "sha256", "title")}, "current": False}

    def versions(self, p: Principal, file_id: str) -> list[dict]:
        f = self.load(p, file_id)
        rows = self.db.query("SELECT params_hash, created_at, result FROM doc_results WHERE file_id=? AND kind='snapshot' ORDER BY created_at", [file_id])
        out = [{"version": jloads(r["result"], {}).get("sha256", "")[:12], "created_at": r["created_at"]} for r in rows]
        snaps = []
        for r in rows:
            d = jloads(r["result"], {})
            snaps.append({"sha256": d.get("sha256"), "title": d.get("title"), "chars": len(d.get("text", "")), "archived_at": r["created_at"]})
        for i, s in enumerate(snaps, 1):
            s["version"] = i
        return snaps + [{"version": f["version"], "sha256": f["sha256"], "title": f["title"], "chars": len(f["text"]), "archived_at": None, "current": True}]

    def delete(self, p: Principal, file_id: str) -> dict:
        f = self.load(p, file_id, "admin")
        with self.db.transaction():
            for t in ("doc_chunks", "doc_entities", "doc_acl", "doc_annotations", "doc_collection_items", "doc_results", "doc_labels"):
                self.db.execute(f"DELETE FROM {t} WHERE " + ("file_id" if t != "doc_labels" else "file_id") + "=?", [file_id])
            self.db.execute("DELETE FROM doc_links WHERE src_file=? OR (dst_kind='doc' AND dst_id=?)", [file_id, file_id])
            self.db.update("doc_files", {"status": "deleted", "text": "", "structure": "{}", "metadata": "{}", "path": None, "updated_at": now()}, "id=?", [file_id])
        if f["path"] and not self.db.scalar("SELECT COUNT(*) FROM doc_files WHERE path=? AND id!=?", [f["path"], file_id], default=0):
            try:
                os.remove(os.path.join(self.app.settings.document_dir, f["path"]))
            except OSError:
                pass
        self.history.record(p.tenant_id, file_id, "delete", actor=p.user_id, params={"title": f["title"]}, result={"purged": True})
        self.app.audit.record("doc.delete", actor=p.user_id, tenant_id=p.tenant_id, target=file_id)
        return {"deleted": True}

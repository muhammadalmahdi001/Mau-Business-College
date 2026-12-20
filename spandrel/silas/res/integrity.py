"""RES029 Research Integrity Assistance.

* similarity     - 5-word shingle overlap against the project's sources, the caller's other research documents and the knowledge base; matched spans with offsets, longest copied run,
                   quotation-and-citation awareness (a quoted, cited passage is not counted), close-paraphrase detection (high sentence similarity with low verbatim overlap), reference list excluded
* statcheck      - finds reported t, F, chi-square, r and z tests with their p-values and recomputes p from the statistic and degrees of freedom; flags inconsistencies and decision errors
* GRIM           - tests whether a reported mean is arithmetically possible for integer data and the stated sample size
* number forensics - first-digit (Benford) and terminal-digit uniformity screens for a column of values (screening only, with sample-size caveats)
* references     - syntax and plausibility checks on references and DOIs, and (when external lookup is enabled) comparison with Crossref's record
* report         - a combined integrity report including a generated, editable AI-use declaration
All findings are signals for a human reviewer; none is an accusation.
"""
from __future__ import annotations
import difflib
import math
import re
from collections import Counter
from datetime import date

from ..ai.dist import chi2_cdf, chi2_sf, f_sf, norm_cdf, t_sf2
from ..ai.textkit import cosine, nstems, tfidf_vectors
from ..core.security import Principal
from ..core.util import jloads
from ..edu.references import DOI_RE
from ..errors import ValidationError
from .citations import split_manuscript
from .common import Analyses, Projects, sentence_spans
from .sources import _http_json

SHINGLE = 5


def words_with_pos(text: str) -> list[tuple[str, int, int]]:
    return [(m.group(0).lower(), m.start(), m.end()) for m in re.finditer(r"[A-Za-z0-9][A-Za-z0-9'\-]*", text)]


def quoted_spans(text: str) -> list[tuple[int, int]]:
    """Spans inside quotation marks or block quotes that are followed by a citation."""
    out = []
    for m in re.finditer(r"[\"“]([^\"”]{15,}?)[\"”]\s*(?:\(|\[)[^)\]]{2,60}(?:\)|\])", text):
        out.append((m.start(1), m.end(1)))
    for m in re.finditer(r"(?m)^>\s?(.+)$", text):
        out.append((m.start(1), m.end(1)))
    return out


def similarity_report(text: str, corpus: dict[str, str], *, shingle: int = SHINGLE) -> dict:
    body, refs, off = split_manuscript(text)
    toks = words_with_pos(body)
    if len(toks) < shingle * 2:
        raise ValidationError("the text is too short for a similarity check (need at least 10 words)")
    qspans = quoted_spans(body)
    in_quote = lambda s, e: any(a <= s and e <= b for a, b in qspans)
    sh = {}
    for i in range(len(toks) - shingle + 1):
        sh.setdefault(tuple(t[0] for t in toks[i:i + shingle]), []).append(i)
    per_source, matched = {}, [None] * len(toks)
    for name, src in corpus.items():
        st = [t[0] for t in words_with_pos(src)]
        hits = set()
        for j in range(len(st) - shingle + 1):
            idxs = sh.get(tuple(st[j:j + shingle]))
            if idxs:
                for i in idxs:
                    hits.add(i)
                    for k in range(i, i + shingle):
                        if matched[k] is None:
                            matched[k] = name
        if hits:
            per_source[name] = hits
    spans, i = [], 0
    while i < len(toks):
        if matched[i] is None:
            i += 1
            continue
        j, name = i, matched[i]
        while j + 1 < len(toks) and matched[j + 1] == name:
            j += 1
        s, e = toks[i][1], toks[j][2]
        spans.append({"start": s, "end": e, "words": j - i + 1, "source": name, "quoted_and_cited": in_quote(s, e), "text": body[s:e][:300]})
        i = j + 1
    counted = [s for s in spans if not s["quoted_and_cited"]]
    covered = sum(s["words"] for s in counted)
    total = len(toks)
    by_src = Counter()
    for s in counted:
        by_src[s["source"]] += s["words"]
    # close paraphrase: sentences whose TF-IDF similarity to a corpus sentence is high but that are not already verbatim matches
    sent = [(a, b) for a, b in sentence_spans(body) if b - a > 60]
    para = []
    if sent and corpus:
        src_sents = [(n, t[a:b]) for n, t in corpus.items() for a, b in sentence_spans(t) if b - a > 60][:4000]
        if src_sents:
            vecs, _ = tfidf_vectors([body[a:b] for a, b in sent] + [s for _, s in src_sents])
            sv = vecs[len(sent):]
            for k, (a, b) in enumerate(sent):
                verbatim = sum(1 for sp in counted if sp["start"] < b and sp["end"] > a and sp["words"] >= shingle * 2)
                if verbatim:
                    continue
                best, bi = 0.0, -1
                for ii, v in enumerate(sv):
                    c = cosine(vecs[k], v)
                    if c > best:
                        best, bi = c, ii
                if best >= 0.8:
                    para.append({"start": a, "end": b, "similarity": round(best, 3), "source": src_sents[bi][0], "text": body[a:b][:240]})
    idx = round(100 * covered / total, 1)
    longest = max((s["words"] for s in counted), default=0)
    level = "high" if idx >= 25 or longest >= 40 else "moderate" if idx >= 10 or longest >= 20 else "low"
    return {"words": total, "similarity_index": idx, "level": level, "longest_copied_run_words": longest, "excluded_quoted_cited": sum(s["words"] for s in spans if s["quoted_and_cited"]), "reference_list_excluded": bool(refs.strip()),
            "by_source": [{"source": k, "words": v, "percent": round(100 * v / total, 1)} for k, v in by_src.most_common()], "spans": counted[:100], "close_paraphrases": para[:30],
            "note": "Overlap with sources in this project is expected where text is quoted or properly cited; review each span before drawing conclusions."}


# ------------------------------------------------------------------------------------------------ statcheck
TEST_RX = re.compile(r"(?P<stat>t|F|χ2|χ²|chi2|chi-square|r|z)\s*(?:\(\s*(?P<df>[\d.]+(?:\s*,\s*[\d.]+)?)\s*(?:,\s*N\s*=\s*\d+)?\s*\))?\s*=\s*(?P<val>-?\d*\.?\d+)\s*,\s*(?:p|P)\s*(?P<op>[<>=≤≥])\s*(?P<p>\.?\d*\.?\d+)")


def p_from(stat: str, val: float, df: str | None) -> float | None:
    s = stat.lower()
    try:
        d = [float(x) for x in (df or "").replace(" ", "").split(",") if x]
        if s == "t" and len(d) == 1:
            return t_sf2(val, d[0])
        if s == "f" and len(d) == 2:
            return f_sf(val, d[0], d[1])
        if s in ("χ2", "χ²", "chi2", "chi-square") and len(d) == 1:
            return chi2_sf(val, d[0])
        if s == "r" and len(d) == 1:
            t = val * math.sqrt(d[0] / (1 - val * val)) if abs(val) < 1 else float("inf")
            return t_sf2(t, d[0])
        if s == "z" and not d:
            return 2 * (1 - norm_cdf(abs(val)))
    except (ValueError, ZeroDivisionError):
        return None
    return None


def statcheck(text: str, alpha: float = 0.05) -> dict:
    results = []
    for m in TEST_RX.finditer(text):
        stat, val, op = m.group("stat"), float(m.group("val")), m.group("op")
        reported = float(m.group("p") if m.group("p").startswith(("0", ".")) or "." in m.group("p") else "0." + m.group("p"))
        dec = len(m.group("val").split(".")[1]) if "." in m.group("val") else 0
        lo_v, hi_v = val - 0.5 * 10 ** -dec, val + 0.5 * 10 ** -dec               # the statistic was rounded: allow its rounding interval
        ps = [x for x in (p_from(stat, v, m.group("df")) for v in (lo_v, val, hi_v)) if x is not None]
        if not ps:
            results.append({"text": m.group(0), "start": m.start(), "status": "not_checkable", "reason": "degrees of freedom missing or unsupported test"})
            continue
        pmin, pmax, p = min(ps), max(ps), ps[1]
        pdec = len(m.group("p").split(".")[1]) if "." in m.group("p") else 2
        tol = 0.5 * 10 ** -pdec
        if op == "=":
            ok = pmin - tol <= reported <= pmax + tol
        elif op in ("<", "≤"):
            ok = pmin < reported + tol
        else:
            ok = pmax > reported - tol
        sig_rep = (reported < alpha and op in ("<", "≤", "=")) or (reported <= alpha and op == "=")
        sig_calc = p < alpha
        decision_error = sig_rep != sig_calc and not (pmin < alpha <= pmax and ok)
        status = "ok" if ok else ("decision_error" if decision_error else "inconsistent")
        results.append({"text": m.group(0), "start": m.start(), "end": m.end(), "test": stat, "df": m.group("df"), "statistic": val, "reported_p": f"{op}{reported}", "recomputed_p": round(p, 5), "p_range": [round(pmin, 5), round(pmax, 5)], "status": status})
    bad = [r for r in results if r["status"] in ("inconsistent", "decision_error")]
    return {"tests_found": len(results), "checked": sum(1 for r in results if r["status"] != "not_checkable"), "inconsistent": len(bad), "decision_errors": sum(1 for r in results if r["status"] == "decision_error"), "results": results,
            "note": "Inconsistencies can come from typos, one-sided tests or rounding; a decision error (significance flips) deserves a look at the raw data."}


def grim(mean: float, n: int, *, decimals: int | None = None, items: int = 1) -> dict:
    """Is the reported mean possible for integer data from n participants (items = number of items averaged per participant)?"""
    if n < 1 or n * items > 100_000:
        raise ValidationError("n must be between 1 and 100000/items")
    dec = decimals if decimals is not None else max(0, len(str(mean).split(".")[1]) if "." in str(mean) else 0)
    N = n * items
    if 10 ** dec < N:
        return {"mean": mean, "n": n, "consistent": True, "applicable": False, "reason": f"with {dec} decimals and N={N} every mean is possible, so GRIM cannot detect problems"}
    total = round(mean * N)
    cands = [total - 1, total, total + 1]
    for s in cands:
        v = s / N
        if math.floor(v * 10 ** dec + 0.5) / 10 ** dec == round(mean, dec) or abs(round(v, dec) - round(mean, dec)) < 1e-9:
            return {"mean": mean, "n": n, "items": items, "consistent": True, "applicable": True, "possible_sum": s}
    nearest = sorted({round(s / N, dec) for s in cands})
    return {"mean": mean, "n": n, "items": items, "consistent": False, "applicable": True, "nearest_possible_means": nearest, "reason": f"no integer total of {n * items} responses gives a mean of {mean}"}


def grim_scan(text: str) -> list[dict]:
    out = []
    for m in re.finditer(r"(?:M|mean)\s*=\s*(\d+\.\d{2})[^.;]{0,60}?(?:\(|,)?\s*n\s*=\s*(\d{1,4})\b", text):
        r = grim(float(m.group(1)), int(m.group(2)))
        out.append({**r, "text": m.group(0)[:100], "start": m.start()})
    return out


def digit_screens(values: list[float]) -> dict:
    vals = [abs(float(v)) for v in values if v not in (None, "") and float(v) != 0]
    if len(vals) < 30:
        raise ValidationError("digit screens need at least 30 non-zero values (fewer gives no meaningful result)")
    first = Counter(int(re.sub(r"[^1-9]", "", f"{v:.10g}")[0]) for v in vals if re.sub(r"[^1-9]", "", f"{v:.10g}"))
    n = sum(first.values())
    ben = {d: math.log10(1 + 1 / d) for d in range(1, 10)}
    chi_b = sum((first.get(d, 0) - n * ben[d]) ** 2 / (n * ben[d]) for d in range(1, 10))
    p_b = chi2_sf(chi_b, 8)
    ints = [int(round(v)) for v in vals if abs(v - round(v)) < 1e-9 and v >= 10]
    term = None
    if len(ints) >= 30:
        last = Counter(i % 10 for i in ints)
        exp = len(ints) / 10
        chi_t = sum((last.get(d, 0) - exp) ** 2 / exp for d in range(10))
        term = {"n": len(ints), "chi2": round(chi_t, 3), "df": 9, "p": round(chi2_sf(chi_t, 9), 4), "digit_counts": dict(sorted(last.items())), "uniform": chi2_sf(chi_t, 9) >= 0.05}
    return {"n": n, "first_digit": {"observed": {d: first.get(d, 0) for d in range(1, 10)}, "expected": {d: round(n * ben[d], 1) for d in range(1, 10)}, "chi2": round(chi_b, 3), "df": 8, "p": round(p_b, 4), "conforms_to_benford": p_b >= 0.05},
            "terminal_digit": term, "caveat": "Benford's law applies to values spanning several orders of magnitude; bounded data such as Likert scores or ages should not follow it. A flag is a reason to look at the data collection, not proof of misconduct."}


class IntegrityService:
    def __init__(self, app, projects: Projects, analyses: Analyses, discovery):
        self.app, self.db, self.pr, self.an, self.disc = app, app.db, projects, analyses, discovery

    def _corpus(self, p: Principal, pid: str, *, include_kno: bool, exclude_doc: str | None, text: str) -> dict[str, str]:
        corpus = {f"source:{r['cite_key']}": r["text"] for r in self.db.query("SELECT cite_key, text FROM res_sources WHERE project_id=? AND length(text)>200", [pid])}
        for d in self.db.query("SELECT d.id, d.title, d.project_id FROM res_documents d WHERE d.tenant_id=? AND d.id!=?", [p.tenant_id, exclude_doc or ""]):
            if self.pr.role(p, d["project_id"]):
                head = self.db.one("SELECT b.content FROM res_doc_branches br JOIN res_doc_versions v ON v.id=br.head JOIN res_blobs b ON b.sha=v.content_sha WHERE br.document_id=? AND br.name='main'", [d["id"]])
                if head:
                    corpus[f"document:{d['title']}"] = head["content"]
        if include_kno and getattr(self.app, "knowledge", None) is not None:
            try:
                q = " ".join(text.split()[:40])
                seen = set()
                for h in self.app.knowledge.search.keyword(p, q, top_k=8):
                    dct = h.to_dict(with_text=True) if hasattr(h, "to_dict") else {}
                    did = dct.get("document_id")
                    if did and did not in seen:
                        seen.add(did)
                        corpus[f"knowledge:{dct.get('title') or did}"] = self.app.knowledge.repo.document_text(p, did)
            except Exception:
                pass
        return corpus

    def similarity(self, p: Principal, pid: str, text: str | None = None, *, document_id: str | None = None, include_knowledge: bool = True, extra_sources: dict[str, str] | None = None) -> dict:
        self.pr.project(p, pid)
        if document_id:
            d = self.db.one("SELECT * FROM res_documents WHERE id=? AND project_id=?", [document_id, pid])
            if not d:
                raise ValidationError("document not found in this project")
            head = self.db.one("SELECT b.content FROM res_doc_branches br JOIN res_doc_versions v ON v.id=br.head JOIN res_blobs b ON b.sha=v.content_sha WHERE br.document_id=? AND br.name='main'", [document_id])
            text = head["content"]
        if not text or not text.strip():
            raise ValidationError("provide text or a document_id")
        corpus = self._corpus(p, pid, include_kno=include_knowledge, exclude_doc=document_id, text=text)
        corpus.update({f"supplied:{k}": v for k, v in (extra_sources or {}).items()})
        if not corpus:
            raise ValidationError("there is nothing to compare against: add sources to the project or supply texts")
        rep = similarity_report(text, corpus)
        rep["compared_against"] = len(corpus)
        self.an.put(p, pid, "similarity", document_id, {k: rep[k] for k in ("similarity_index", "level", "longest_copied_run_words", "compared_against")})
        self.pr.log(p, pid, "integrity.similarity", document_id, {"index": rep["similarity_index"], "level": rep["level"]})
        return rep

    def stats(self, p: Principal, text: str, alpha: float = 0.05) -> dict:
        p.require("res.use")
        return {"statcheck": statcheck(text, alpha), "grim": grim_scan(text)}

    def grim(self, p: Principal, mean: float, n: int, decimals: int | None = None, items: int = 1) -> dict:
        p.require("res.use")
        return grim(mean, n, decimals=decimals, items=items)

    def digits(self, p: Principal, values: list[float]) -> dict:
        p.require("res.use")
        try:
            return digit_screens(values)
        except (TypeError, ValueError):
            raise ValidationError("values must be numbers")

    def check_references(self, p: Principal, pid: str, *, lookup: bool = False) -> dict:
        self.pr.project(p, pid)
        this = date.today().year
        findings, rows = [], self.db.query("SELECT cite_key, data FROM res_sources WHERE project_id=?", [pid])
        seen_title: dict[str, str] = {}
        for r in rows:
            d = jloads(r["data"], {})
            key, doi, title = r["cite_key"], d.get("doi"), d.get("title") or ""
            if doi and not DOI_RE.match(doi):
                findings.append({"source": key, "kind": "invalid_doi", "severity": "error", "detail": f"'{doi}' is not a valid DOI"})
            try:
                y = int(d.get("year"))
                if y > this + 1 or y < 1500:
                    findings.append({"source": key, "kind": "implausible_year", "severity": "error", "detail": f"year {y}"})
            except (TypeError, ValueError):
                findings.append({"source": key, "kind": "no_year", "severity": "info", "detail": "no publication year"})
            if d.get("pages") and re.match(r"^\d+\s*[-–]\s*\d+$", str(d["pages"])):
                a, b = [int(x) for x in re.split(r"\s*[-–]\s*", str(d["pages"]))]
                if b < a or b - a > 500:
                    findings.append({"source": key, "kind": "implausible_pages", "severity": "warning", "detail": f"pages {d['pages']}"})
            if not d.get("authors"):
                findings.append({"source": key, "kind": "no_authors", "severity": "warning", "detail": "no author named"})
            if d.get("type") == "journal" and not d.get("container"):
                findings.append({"source": key, "kind": "journal_without_container", "severity": "warning", "detail": "a journal article without a journal name"})
            tk = re.sub(r"\W+", " ", title.lower()).strip()
            if tk in seen_title and tk:
                findings.append({"source": key, "kind": "duplicate_title", "severity": "warning", "detail": f"same title as {seen_title[tk]}"})
            seen_title[tk] = key
            if lookup and doi and DOI_RE.match(doi):
                try:
                    base = self.app.config.get("res.crossref_url", default="https://api.crossref.org")
                    if not self.app.config.get("res.external_search", default=False):
                        raise ValueError("external lookup is disabled")
                    msg = _http_json(f"{base.rstrip('/')}/works/{doi}")["message"]
                    ct = (msg.get("title") or [""])[0]
                    sim = difflib.SequenceMatcher(None, ct.lower(), title.lower()).ratio()
                    findings.append({"source": key, "kind": "doi_matches" if sim >= 0.8 else "doi_title_mismatch", "severity": "info" if sim >= 0.8 else "error", "detail": f"Crossref title: '{ct[:100]}' (similarity {sim:.2f})"})
                except Exception as e:
                    findings.append({"source": key, "kind": "lookup_failed", "severity": "info", "detail": str(e)[:120]})
        sev = Counter(f["severity"] for f in findings)
        return {"sources": len(rows), "findings": findings, "errors": sev["error"], "warnings": sev["warning"], "lookup": lookup}

    def declaration(self, p: Principal, pid: str, *, uses: list[str] | None = None) -> dict:
        pr = self.pr.project(p, pid)
        acts = Counter(r["action"] for r in self.db.query("SELECT action FROM res_activity WHERE project_id=?", [pid]))
        feats = uses or sorted({a.split(".")[0] + ": " + a for a in acts if a.startswith(("evidence.", "literature.", "review.", "integrity.", "contradictions.", "proposal.", "report.", "assistant."))})
        text = (f"AI assistance declaration. During the preparation of '{pr['title']}' the author used SILAS, the AI platform of MAU Business College, for: " + ("; ".join(sorted({x.split(": ")[1].split(".")[0] for x in feats})) or "no recorded AI features") +
                ". Language-model output was treated as a draft; every citation, quotation and number was checked against the original sources, and the author takes full responsibility for the content.")
        return {"declaration": text, "recorded_ai_actions": dict(acts), "editable": True}

    def report(self, p: Principal, pid: str, *, document_id: str | None = None) -> dict:
        self.pr.project(p, pid)
        sim = self.an.get(pid, "similarity", document_id)
        text = None
        if document_id:
            h = self.db.one("SELECT b.content FROM res_doc_branches br JOIN res_doc_versions v ON v.id=br.head JOIN res_blobs b ON b.sha=v.content_sha WHERE br.document_id=? AND br.name='main'", [document_id])
            text = h["content"] if h else None
        stat = {"statcheck": statcheck(text), "grim": grim_scan(text)} if text else None
        refs = self.check_references(p, pid)
        flags = []
        if sim and sim["level"] != "low":
            flags.append(f"text similarity is {sim['level']} ({sim['similarity_index']}%)")
        if stat and (stat["statcheck"]["inconsistent"] or any(not g["consistent"] for g in stat["grim"])):
            flags.append(f"{stat['statcheck']['inconsistent']} inconsistent statistic(s) and {sum(1 for g in stat['grim'] if not g['consistent'])} GRIM failure(s)")
        if refs["errors"]:
            flags.append(f"{refs['errors']} reference error(s)")
        rep = {"document_id": document_id, "similarity": sim, "statistics": stat and {"inconsistent": stat["statcheck"]["inconsistent"], "decision_errors": stat["statcheck"]["decision_errors"], "grim_failures": sum(1 for g in stat["grim"] if not g["consistent"])},
               "references": {"errors": refs["errors"], "warnings": refs["warnings"]}, "flags": flags, "risk": "needs review" if flags else "no integrity signals found", "ai_declaration": self.declaration(p, pid)["declaration"],
               "disclaimer": "Signals for a reviewer, not findings of misconduct."}
        self.an.put(p, pid, "integrity", document_id, rep)
        return rep

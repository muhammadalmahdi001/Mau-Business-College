"""Deterministic text-mining toolkit shared by RES and DOC: BM25 ranking, RAKE key phrases, k-means topic clustering, multinomial Naive Bayes, three-way text merge,
verbatim quote location, fuzzy re-anchoring of spans, offset-preserving chunking and patterns for Kenyan identifiers.  No third-party packages."""
from __future__ import annotations
import difflib
import hashlib
import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass

from ..edu.common import STOP, content_terms, sentences, stem, stems, words   # noqa: F401  (re-exported)


def nstem(t: str) -> str:
    """Stem used for retrieval: the batch-2 suffix stripper plus plural folding for short words ('fees' -> 'fee')."""
    s = stem(t)
    if s == t and len(t) > 3 and t.endswith("s") and not t.endswith(("ss", "us", "is")):
        return t[:-1]
    return s


def nstems(text: str) -> list[str]:
    return [nstem(t) for t in content_terms(text)]


# ------------------------------------------------------------------------------------------------ BM25
class BM25:
    """Okapi BM25 over pre-tokenised documents (stemmed content terms).  `search` returns (index, score) best first."""

    def __init__(self, docs: list[str], k1: float = 1.4, b: float = 0.75):
        self.k1, self.b = k1, b
        self.tf = [Counter(nstems(d)) for d in docs]
        self.len = [sum(c.values()) for c in self.tf]
        self.avg = (sum(self.len) / len(self.len)) if self.len else 0.0
        df: Counter = Counter()
        for c in self.tf:
            df.update(c.keys())
        n = len(docs)
        self.idf = {t: math.log(1 + (n - f + 0.5) / (f + 0.5)) for t, f in df.items()}

    def score(self, i: int, q_terms: list[str]) -> float:
        tf, dl, s = self.tf[i], self.len[i], 0.0
        for t in q_terms:
            f = tf.get(t, 0)
            if f:
                s += self.idf.get(t, 0.0) * f * (self.k1 + 1) / (f + self.k1 * (1 - self.b + self.b * dl / (self.avg or 1)))
        return s

    def search(self, query: str, limit: int = 10, min_score: float = 0.0) -> list[tuple[int, float]]:
        q = list(dict.fromkeys(nstems(query)))
        if not q:
            return []
        scored = [(i, self.score(i, q)) for i in range(len(self.tf))]
        return sorted([x for x in scored if x[1] > min_score], key=lambda x: (-x[1], x[0]))[:limit]


# ------------------------------------------------------------------------------------------------ RAKE key phrases
_PHRASE_SPLIT = re.compile(r"[^A-Za-z0-9'\-]+")


def rake(text: str, top: int = 10, max_words: int = 4) -> list[tuple[str, float]]:
    """Rapid Automatic Keyword Extraction: phrases between stop words scored by degree/frequency."""
    phrases: list[list[str]] = []
    for sent in sentences(text) or [text]:
        cur: list[str] = []
        for tok in _PHRASE_SPLIT.split(sent.lower()):
            if not tok or tok in STOP or tok.isdigit() or len(tok) < 2:
                if cur:
                    phrases.append(cur)
                cur = []
            else:
                cur.append(tok)
        if cur:
            phrases.append(cur)
    phrases = [p for p in phrases if len(p) <= max_words]
    freq, deg = Counter(), Counter()
    for p in phrases:
        for w in p:
            freq[w] += 1
            deg[w] += len(p) - 1
    ws = {w: (deg[w] + freq[w]) / freq[w] for w in freq}
    scored: dict[str, float] = {}
    for p in phrases:
        scored[" ".join(p)] = sum(ws[w] for w in p)
    return sorted(scored.items(), key=lambda kv: (-kv[1], kv[0]))[:top]


# ------------------------------------------------------------------------------------------------ TF-IDF vectors and k-means
def tfidf_vectors(texts: list[str]) -> tuple[list[dict[str, float]], dict[str, float]]:
    docs = [Counter(nstems(t)) for t in texts]
    df: Counter = Counter()
    for d in docs:
        df.update(d.keys())
    n = len(docs)
    idf = {t: math.log((1 + n) / (1 + c)) + 1 for t, c in df.items()}
    vecs = []
    for d in docs:
        v = {t: (1 + math.log(f)) * idf[t] for t, f in d.items()}
        norm = math.sqrt(sum(x * x for x in v.values())) or 1.0
        vecs.append({t: x / norm for t, x in v.items()})
    return vecs, idf


def cosine(a: dict[str, float], b: dict[str, float]) -> float:
    if len(a) > len(b):
        a, b = b, a
    return sum(x * b.get(t, 0.0) for t, x in a.items())


def kmeans(vecs: list[dict[str, float]], k: int, iters: int = 30) -> list[int]:
    """Spherical k-means with deterministic farthest-first initialisation.  Returns a cluster label per vector."""
    n = len(vecs)
    if n == 0:
        return []
    k = max(1, min(k, n))
    centres = [vecs[0]]
    while len(centres) < k:
        far = max(range(n), key=lambda i: (1 - max(cosine(vecs[i], c) for c in centres), -i))
        centres.append(vecs[far])
    labels = [0] * n
    for _ in range(iters):
        new = [max(range(k), key=lambda j: (cosine(v, centres[j]), -j)) for v in vecs]
        if new == labels and _ > 0:
            break
        labels = new
        for j in range(k):
            members = [vecs[i] for i in range(n) if labels[i] == j]
            if not members:
                continue
            acc: dict[str, float] = defaultdict(float)
            for m in members:
                for t, x in m.items():
                    acc[t] += x
            norm = math.sqrt(sum(x * x for x in acc.values())) or 1.0
            centres[j] = {t: x / norm for t, x in acc.items()}
    return labels


def cluster_terms(texts: list[str], labels: list[int], top: int = 6) -> dict[int, list[str]]:
    """Most distinctive stems per cluster (cluster tf / global df)."""
    per: dict[int, Counter] = defaultdict(Counter)
    glob: Counter = Counter()
    for t, lab in zip(texts, labels):
        c = Counter(nstems(t))
        per[lab].update(c)
        glob.update(c)
    out = {}
    for lab, c in per.items():
        out[lab] = [t for t, _ in sorted(c.items(), key=lambda kv: (-(kv[1] / (1 + math.log(glob[kv[0]]))), kv[0]))[:top]]
    return out


# ------------------------------------------------------------------------------------------------ Naive Bayes
class NaiveBayes:
    """Multinomial Naive Bayes with Laplace smoothing over stemmed terms (DOC007 learned classifier)."""

    def __init__(self, alpha: float = 0.5):
        self.alpha, self.classes, self.prior, self.counts, self.totals, self.vocab = alpha, [], {}, {}, {}, set()

    def fit(self, texts: list[str], labels: list[str]) -> "NaiveBayes":
        by: dict[str, Counter] = defaultdict(Counter)
        n: Counter = Counter(labels)
        for t, lab in zip(texts, labels):
            by[lab].update(nstems(t))
        self.classes = sorted(by)
        self.vocab = set().union(*[set(c) for c in by.values()]) if by else set()
        total = sum(n.values()) or 1
        self.prior = {c: math.log(n[c] / total) for c in self.classes}
        self.counts, self.totals = by, {c: sum(by[c].values()) for c in self.classes}
        return self

    def predict_proba(self, text: str) -> dict[str, float]:
        toks = [t for t in nstems(text) if t in self.vocab]
        if not self.classes:
            return {}
        v = len(self.vocab) or 1
        logp = {c: self.prior[c] + sum(math.log((self.counts[c].get(t, 0) + self.alpha) / (self.totals[c] + self.alpha * v)) for t in toks) for c in self.classes}
        m = max(logp.values())
        exps = {c: math.exp(x - m) for c, x in logp.items()}
        z = sum(exps.values())
        return {c: round(e / z, 4) for c, e in sorted(exps.items(), key=lambda kv: -kv[1])}

    def to_dict(self) -> dict:
        return {"alpha": self.alpha, "classes": self.classes, "prior": self.prior, "counts": {c: dict(v) for c, v in self.counts.items()}, "totals": self.totals}

    @classmethod
    def from_dict(cls, d: dict) -> "NaiveBayes":
        nb = cls(d["alpha"])
        nb.classes, nb.prior, nb.totals = d["classes"], d["prior"], d["totals"]
        nb.counts = {c: Counter(v) for c, v in d["counts"].items()}
        nb.vocab = set().union(*[set(v) for v in nb.counts.values()]) if nb.counts else set()
        return nb


# ------------------------------------------------------------------------------------------------ verbatim quotes and anchoring
def _norm_ws(s: str) -> tuple[str, list[int]]:
    """Collapses whitespace runs; returns the normalised string and, per normalised char, the index in the original."""
    out, idx, prev_space = [], [], False
    for i, ch in enumerate(s):
        if ch.isspace():
            if not prev_space and out:
                out.append(" "); idx.append(i)
            prev_space = True
        else:
            out.append(ch); idx.append(i); prev_space = False
    return "".join(out), idx


def find_quote(text: str, quote: str, *, start: int = 0) -> tuple[int, int] | None:
    """Locates `quote` in `text` ignoring whitespace differences and case; returns original (start, end) offsets or None.  Used to prove model quotes are verbatim."""
    q = " ".join((quote or "").split()).strip(" \"'“”‘’")
    if len(q) < 3:
        return None
    nt, idx = _norm_ws(text)
    pos = nt.lower().find(q.lower(), 0 if start == 0 else _norm_pos(idx, start))
    if pos < 0:
        return None
    end = pos + len(q) - 1
    return idx[pos], idx[end] + 1


def _norm_pos(idx: list[int], orig: int) -> int:
    for n, o in enumerate(idx):
        if o >= orig:
            return n
    return len(idx)


def reanchor(old_text: str, new_text: str, start: int, end: int, *, context: int = 40, min_ratio: float = 0.75) -> dict:
    """Moves a span annotated on `old_text` to `new_text` after an edit: exact match first, then context-aware fuzzy match, else reports it as orphaned."""
    quote = old_text[start:end]
    exact = [m.start() for m in re.finditer(re.escape(quote), new_text)] if quote else []
    if len(exact) == 1:
        return {"status": "exact", "start": exact[0], "end": exact[0] + len(quote), "score": 1.0}
    if len(exact) > 1:                              # disambiguate by surrounding context
        pre, post = old_text[max(0, start - context):start], old_text[end:end + context]
        def ctx_score(p):
            a = difflib.SequenceMatcher(None, pre, new_text[max(0, p - context):p]).ratio()
            b = difflib.SequenceMatcher(None, post, new_text[p + len(quote):p + len(quote) + context]).ratio()
            return a + b
        best = max(exact, key=ctx_score)
        return {"status": "exact", "start": best, "end": best + len(quote), "score": round(min(1.0, ctx_score(best) / 2 + 0.5), 3)}
    if not quote.strip():
        return {"status": "orphaned", "start": None, "end": None, "score": 0.0}
    best, best_r, win = None, 0.0, len(quote)
    step = max(1, win // 8)
    for p in range(0, max(1, len(new_text) - win + 1), step):
        r = difflib.SequenceMatcher(None, quote, new_text[p:p + win]).ratio()
        if r > best_r:
            best, best_r = p, r
    if best is not None and best_r >= min_ratio:
        lo = max(0, best - step)
        for p in range(lo, min(len(new_text), best + step) + 1):               # refine around the coarse hit
            r = difflib.SequenceMatcher(None, quote, new_text[p:p + win]).ratio()
            if r > best_r:
                best, best_r = p, r
        return {"status": "fuzzy", "start": best, "end": best + win, "score": round(best_r, 3)}
    return {"status": "orphaned", "start": None, "end": None, "score": round(best_r, 3)}


# ------------------------------------------------------------------------------------------------ chunking with offsets
@dataclass
class Span:
    text: str
    start: int
    end: int
    section: str = ""
    page: int | None = None


def chunk_with_offsets(text: str, max_chars: int = 900, overlap: int = 120) -> list[Span]:
    """Paragraph-aligned chunks that remember their character offsets in `text` (so answers can point at exact places)."""
    out: list[Span] = []
    pos, cur_start, cur_end = 0, None, 0
    paras = [(m.start(), m.end()) for m in re.finditer(r"\S[^\n]*(?:\n(?!\s*\n)[^\n]*)*", text)]
    for s, e in paras:
        if cur_start is None:
            cur_start, cur_end = s, e
        elif e - cur_start <= max_chars:
            cur_end = e
        else:
            out.append(Span(text[cur_start:cur_end], cur_start, cur_end))
            cur_start, cur_end = s, e
        while cur_end - cur_start > max_chars * 1.6:                    # oversize paragraph: cut on a sentence/space boundary
            cut = text.rfind(". ", cur_start, cur_start + max_chars)
            cut = cut + 1 if cut > cur_start + max_chars // 3 else text.rfind(" ", cur_start, cur_start + max_chars)
            cut = cut if cut > cur_start else cur_start + max_chars
            out.append(Span(text[cur_start:cut], cur_start, cut))
            cur_start = max(cut - overlap, cur_start + 1) if overlap and cut - overlap > cur_start else cut
            while cur_start < len(text) and text[cur_start].isspace():
                cur_start += 1
    if cur_start is not None and cur_end > cur_start:
        out.append(Span(text[cur_start:cur_end], cur_start, cur_end))
    return [s for s in out if s.text.strip()]


# ------------------------------------------------------------------------------------------------ three-way merge (diff3)
def _lcs_pairs(a: list[str], b: list[str]) -> list[tuple[int, int]]:
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    pairs = []
    for blk in sm.get_matching_blocks():
        pairs += [(blk.a + i, blk.b + i) for i in range(blk.size)]
    return pairs


def merge3(base: str, ours: str, theirs: str, *, labels: tuple[str, str] = ("ours", "theirs")) -> dict:
    """Line-based three-way merge.  Non-overlapping edits merge cleanly; overlapping, differing edits become conflict hunks (git-style markers)."""
    b, o, t = base.splitlines(), ours.splitlines(), theirs.splitlines()
    mo, mt = dict(_lcs_pairs(b, o)), dict(_lcs_pairs(b, t))
    stable = [i for i in range(len(b)) if i in mo and i in mt]                  # base lines unchanged on both sides = synchronisation points
    out: list[str] = []
    conflicts = 0
    bi = oi = ti = 0
    for s in stable + [None]:
        if s is None:
            b_end, o_end, t_end = len(b), len(o), len(t)
        else:
            b_end, o_end, t_end = s, mo[s], mt[s]
        bb, oo, tt = b[bi:b_end], o[oi:o_end], t[ti:t_end]
        if oo == tt:
            out += oo
        elif oo == bb:
            out += tt
        elif tt == bb:
            out += oo
        else:
            conflicts += 1
            out += [f"<<<<<<< {labels[0]}"] + oo + ["======="] + tt + [f">>>>>>> {labels[1]}"]
        if s is not None:
            out.append(b[s])
            bi, oi, ti = s + 1, mo[s] + 1, mt[s] + 1
    text = "\n".join(out) + ("\n" if (ours.endswith("\n") or theirs.endswith("\n")) and out else "")
    return {"text": text, "conflicts": conflicts, "clean": conflicts == 0}


def unified_diff(a: str, b: str, *, a_name: str = "a", b_name: str = "b", context: int = 2) -> str:
    return "".join(difflib.unified_diff(a.splitlines(True), b.splitlines(True), a_name, b_name, n=context))


def diff_stats(a: str, b: str) -> dict:
    al, bl = a.splitlines(), b.splitlines()
    sm = difflib.SequenceMatcher(None, al, bl, autojunk=False)
    add = dele = 0
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag in ("replace", "delete"):
            dele += i2 - i1
        if tag in ("replace", "insert"):
            add += j2 - j1
    return {"added": add, "removed": dele, "ratio": round(sm.ratio(), 4)}


def word_diff(a: str, b: str) -> list[dict]:
    aw, bw = re.findall(r"\S+", a), re.findall(r"\S+", b)
    out = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, aw, bw, autojunk=False).get_opcodes():
        if tag == "equal":
            out.append({"op": "equal", "text": " ".join(aw[i1:i2])})
        else:
            if i2 > i1:
                out.append({"op": "delete", "text": " ".join(aw[i1:i2])})
            if j2 > j1:
                out.append({"op": "insert", "text": " ".join(bw[j1:j2])})
    return out


# ------------------------------------------------------------------------------------------------ patterns for Kenyan and generic identifiers
PATTERNS = {
    "email": re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    "phone_ke": re.compile(r"(?<!\d)(?:\+?254|0)[17]\d{8}(?!\d)"),
    "kra_pin": re.compile(r"\b[AP]\d{9}[A-Z]\b"),
    "national_id": re.compile(r"(?i)\b(?:id|national id|id no\.?|id number)[:\s#]*\d{7,8}\b"),
    "url": re.compile(r"https?://[^\s<>\"')\]]+"),
    "money_kes": re.compile(r"(?i)\b(?:KES|KSh\.?|Ksh\.?)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|m|bn|billion|k))?\b|\b\d[\d,]*(?:\.\d+)?\s?(?:/=|shillings)"),
    "money_other": re.compile(r"(?i)(?:USD|US\$|\$|EUR|€|GBP|£)\s?\d[\d,]*(?:\.\d+)?"),
    "percent": re.compile(r"(?<![\w.])\d+(?:\.\d+)?\s?%"),
    "date_iso": re.compile(r"\b(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b"),
    "date_text": re.compile(r"(?i)\b(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?(?:19|20)\d{2}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b"),
    "date_slash": re.compile(r"\b\d{1,2}[/.]\d{1,2}[/.](?:19|20)?\d{2}\b"),
    "doi": re.compile(r"\b10\.\d{4,9}/[-._;()/:A-Za-z0-9<>]+[A-Za-z0-9]"),
}
MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def parse_date(s: str) -> str | None:
    """Best-effort ISO date from the formats in PATTERNS (day-first for numeric dates, as is usual in Kenya)."""
    s = s.strip()
    m = re.match(r"^((?:19|20)\d{2})-(\d{2})-(\d{2})$", s)
    if m:
        return s
    m = re.match(r"^(\d{1,2})[/.](\d{1,2})[/.]((?:19|20)?\d{2})$", s)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), m.group(3)
        y = int(y) + (2000 if len(y) == 2 else 0)
        return f"{y:04d}-{mo:02d}-{d:02d}" if 1 <= mo <= 12 and 1 <= d <= 31 else None
    low = s.lower().replace(",", " ").replace(" of ", " ")
    m = re.match(r"^(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?([a-z]{3})[a-z]*\.?\s+(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?((?:19|20)\d{2})$", low)
    if m and m.group(2) in MONTHS:
        day = m.group(1) or m.group(3) or "1"
        return f"{int(m.group(4)):04d}-{MONTHS[m.group(2)]:02d}-{int(day):02d}"
    return None


def parse_money(s: str) -> float | None:
    m = re.search(r"(\d[\d,]*(?:\.\d+)?)\s*(million|m|bn|billion|k)?", s, re.I)
    if not m:
        return None
    v = float(m.group(1).replace(",", ""))
    mult = {"million": 1e6, "m": 1e6, "bn": 1e9, "billion": 1e9, "k": 1e3}.get((m.group(2) or "").lower(), 1)
    return v * mult


def sha(text: str, n: int = 16) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:n]

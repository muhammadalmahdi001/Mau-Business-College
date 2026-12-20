"""WEB003 Search Result Processing, WEB004 Search Result Ranking, WEB005 Search Result Deduplication.

Raw provider hits are inconsistent (tracking parameters, HTML in snippets, AMP and mobile copies, dates in a dozen formats, the same story from four providers).  This module
normalises them into ``Result`` records, merges duplicates, and ranks what is left with an explainable score:

    score = relevance (BM25-style over title/snippet + phrase and coverage bonuses)
          + rank fusion across providers (reciprocal rank)
          + source authority prior + freshness (when the query asks for recent information)
          + result quality - penalties (URL shorteners, plain http, spam-prone domains, off-topic content kinds)
    followed by a diversity pass that stops one domain from filling the first page.
"""
from __future__ import annotations

import datetime as dt
import html
import math
import re
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from .assess import domain_profile
from .common import (URL_SHORTENERS, UnsafeUrl, canonicalize_url, clamp, dedup_key, hamming, is_ip_literal, jaccard, parse_url, registrable_domain, shingles, simhash, tokens)
from .dates import age_days, parse_date
from .providers import SearchHit

WEIGHTS = {"relevance": 0.45, "fusion": 0.15, "authority": 0.2, "freshness": 0.1, "quality": 0.1}
KIND_BY_EXT = {"pdf": "pdf", "doc": "document", "docx": "document", "xls": "spreadsheet", "xlsx": "spreadsheet", "ppt": "presentation", "pptx": "presentation", "csv": "data", "json": "data", "xml": "data"}
SOCIAL_HOSTS = ("facebook.", "twitter.", "x.com", "instagram.", "tiktok.", "reddit.", "quora.", "linkedin.", "t.me", "pinterest.")
VIDEO_HOSTS = ("youtube.", "youtu.be", "vimeo.", "dailymotion.")
AMP_RX = re.compile(r"(?:^|\.)amp\.|/amp/?$|[?&]amp=1|/amp/")


@dataclass
class Result:
    url: str
    canonical_url: str
    domain: str
    host: str
    title: str
    snippet: str = ""
    providers: list[str] = field(default_factory=list)
    provider_ranks: dict = field(default_factory=dict)
    published_at: str | None = None
    kind: str = "web"
    flags: list[str] = field(default_factory=list)
    score: float = 0.0
    score_parts: dict = field(default_factory=dict)
    duplicates: list[str] = field(default_factory=list)
    extra: dict = field(default_factory=dict)
    _dedup: str = ""

    def to_dict(self) -> dict:
        d = {k: v for k, v in self.__dict__.items() if not k.startswith("_")}
        d["score"] = round(self.score, 4)
        return d


def _clean_snippet(s: str) -> str:
    s = html.unescape(re.sub(r"<[^>]+>", " ", s or ""))
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"^\w{3} \d{1,2}, \d{4}\s*[-—–]\s*", "", s)           # "Mar 5, 2024 — " date prefixes added by engines
    return s[:500]


def _clean_title(t: str) -> str:
    t = html.unescape(re.sub(r"<[^>]+>", "", t or ""))
    return re.sub(r"\s+", " ", t).strip()[:220]


def _kind(url: str, host: str) -> str:
    ext = re.search(r"\.([a-z0-9]{2,5})(?:$|\?)", urlsplit(url).path.lower() + "?")
    if ext and ext.group(1) in KIND_BY_EXT:
        return KIND_BY_EXT[ext.group(1)]
    if any(h in host for h in VIDEO_HOSTS):
        return "video"
    if any(h in host for h in SOCIAL_HOSTS):
        return "social"
    if host.endswith("wikipedia.org"):
        return "reference"
    return "web"


def normalise_hit(h: SearchHit, today: dt.date | None = None) -> Result | None:
    """Returns None for hits that cannot be used (no parseable http(s) URL, empty title)."""
    if h.url.startswith("silas://knowledge/"):
        return Result(h.url, h.url, "silas-knowledge", "silas-knowledge", _clean_title(h.title), _clean_snippet(h.snippet), [h.provider], {h.provider: h.rank}, None, "institutional", ["institutional-source"],
                      extra=h.extra, _dedup=h.url)
    try:
        scheme, host, port, path, query, _ = parse_url(h.url)
        canon = canonicalize_url(h.url)
    except UnsafeUrl:
        return None
    title = _clean_title(h.title)
    if not title:
        return None
    flags = []
    if canon != h.url.split("#")[0].rstrip("/") and "?" in h.url and any(k in h.url.lower() for k in ("utm_", "fbclid", "gclid")):
        flags.append("tracking-removed")
    if AMP_RX.search(h.url.lower()):
        canon = re.sub(r"/amp/?$", "", re.sub(r"://amp\.", "://", canon))
        flags.append("amp-normalised")
    if host in URL_SHORTENERS:
        flags.append("url-shortener")
    if is_ip_literal(host):
        flags.append("ip-host")
    if host.startswith("xn--") or ".xn--" in host:
        flags.append("punycode-host")
    if scheme == "http":
        flags.append("no-https")
    if len(h.url) > 300:
        flags.append("very-long-url")
    pub = parse_date(h.published_at, today=today) if h.published_at else None
    return Result(h.url, canon, registrable_domain(host), host, title, _clean_snippet(h.snippet), [h.provider], {h.provider: h.rank}, pub[0] if pub else None, _kind(canon, host), flags,
                  extra=h.extra, _dedup=re.sub(r"^www\d?\.", "", re.sub(r"^https?://", "", canon)))


# --------------------------------------------------------------------------- deduplication (WEB005)
def _same_story(a: Result, b: Result) -> bool:
    ta, tb = shingles(a.title, 2), shingles(b.title, 2)
    if a.host.removeprefix("www.") == b.host.removeprefix("www."):
        same_stem = urlsplit(a.canonical_url).path.rsplit("/", 1)[-1][:25] == urlsplit(b.canonical_url).path.rsplit("/", 1)[-1][:25]
        same_text = len(a.snippet) > 80 and len(b.snippet) > 80 and hamming(simhash(a.snippet), simhash(b.snippet)) <= 2
        return jaccard(ta, tb) >= 0.85 and (same_stem or same_text)
    if len(a.snippet) > 80 and len(b.snippet) > 80 and hamming(simhash(a.snippet), simhash(b.snippet)) <= 3 and jaccard(ta, tb) >= 0.6:
        return True
    return False


def deduplicate(results: list[Result]) -> tuple[list[Result], list[dict]]:
    """Exact (canonical URL), mirror (AMP/mobile/www/http) and near-duplicate (same title+path stem on one site; syndicated copies with matching snippet fingerprints) merging.
    The surviving record keeps the union of providers, the best rank per provider, the longest snippet and the earliest date; it lists the URLs merged into it."""
    kept: list[Result] = []
    log: list[dict] = []
    by_key: dict[str, Result] = {}
    for r in results:
        key = re.sub(r"^m\.", "", r._dedup)
        hit = by_key.get(key)
        why = "same-url"
        if hit is None:
            for k in kept:
                if _same_story(k, r):
                    hit, why = k, "near-duplicate"
                    break
        if hit is None:
            kept.append(r)
            by_key[key] = r
            continue
        _merge(hit, r)
        log.append({"kept": hit.canonical_url, "merged": r.canonical_url, "reason": why})
    return kept, log


def _merge(keep: Result, other: Result) -> None:
    for p in other.providers:
        if p not in keep.providers:
            keep.providers.append(p)
    for p, rk in other.provider_ranks.items():
        keep.provider_ranks[p] = min(rk, keep.provider_ranks.get(p, rk))
    if len(other.snippet) > len(keep.snippet):
        keep.snippet = other.snippet
    if other.published_at and (not keep.published_at or other.published_at < keep.published_at):
        keep.published_at = other.published_at
    if other.canonical_url != keep.canonical_url:
        keep.duplicates.append(other.canonical_url)
    keep.flags = sorted(set(keep.flags) | {f for f in other.flags if f not in ("no-https",)} | ({"no-https"} if "no-https" in keep.flags and "no-https" in other.flags else set()))


# --------------------------------------------------------------------------- ranking (WEB004)
def _bm25(q_tokens: list[str], doc_tokens: list[str], avg_len: float, df: dict, n: int, k1: float = 1.4, b: float = 0.75) -> float:
    if not doc_tokens:
        return 0.0
    tf: dict[str, int] = {}
    for t in doc_tokens:
        tf[t] = tf.get(t, 0) + 1
    s = 0.0
    for t in set(q_tokens):
        if t in tf:
            idf = math.log(1 + (n - df.get(t, 0) + 0.5) / (df.get(t, 0) + 0.5))
            s += idf * tf[t] * (k1 + 1) / (tf[t] + k1 * (1 - b + b * len(doc_tokens) / max(avg_len, 1)))
    return s


def rank(results: list[Result], query: str, *, weights: dict | None = None, wants_recent: bool = False, wants_document: bool = False, domain_overrides: dict | None = None,
         max_per_domain: int = 3, today: dt.date | None = None, institutional_boost: float = 0.1) -> list[Result]:
    w = {**WEIGHTS, **(weights or {})}
    today = today or dt.date.today()
    q = tokens(query)
    q_set = set(q)
    if not results:
        return []
    docs = [(tokens(r.title) * 2, tokens(r.snippet)) for r in results]          # a title match counts double
    flat = [t + s for t, s in docs]
    avg = sum(len(d) for d in flat) / len(flat)
    df: dict[str, int] = {}
    for d in flat:
        for t in set(d):
            df[t] = df.get(t, 0) + 1
    raw = [_bm25(q, d, avg, df, len(flat)) for d in flat]
    top = max(raw) or 1.0
    phrase = " ".join(q)
    for i, r in enumerate(results):
        rel = raw[i] / top
        title_t, snip_t = set(tokens(r.title)), set(tokens(r.snippet))
        coverage = len(q_set & (title_t | snip_t)) / len(q_set) if q_set else 0.0
        if phrase and len(q) > 1 and phrase in " ".join(tokens(r.title + " " + r.snippet)):
            rel = min(1.0, rel + 0.15)
        relevance = clamp(0.65 * rel + 0.35 * coverage)
        fusion = clamp(sum(1.0 / (60 + rk) for rk in r.provider_ranks.values()) * 60 / max(1, len(r.provider_ranks)) * (1 + 0.25 * (len(r.provider_ranks) - 1)) / 1.0)
        prof = domain_profile(r.host, domain_overrides)
        authority = prof["prior"]
        a = age_days(r.published_at, today)
        if a is None:
            freshness = 0.4
        else:
            freshness = 0.5 ** (a / (120 if wants_recent else 1200))
        quality = 0.5
        quality += 0.15 if len(r.snippet) > 80 else -0.1 if len(r.snippet) < 30 else 0
        quality += 0.1 if r.published_at else 0
        quality += 0.05 if len(r.title) > 12 else -0.1
        if wants_document and r.kind in ("pdf", "document"):
            quality += 0.2
        if not wants_document and r.kind in ("pdf",):
            quality -= 0.02
        quality = clamp(quality)
        pen = 0.0
        for f, v in (("url-shortener", 0.15), ("ip-host", 0.2), ("punycode-host", 0.1), ("no-https", 0.05), ("very-long-url", 0.03)):
            if f in r.flags:
                pen += v
        if r.kind in ("social", "video") and not re.search(r"(?i)\b(?:video|youtube|tutorial|social|post|tweet)\b", query):
            pen += 0.08
        if prof["class"] == "low-reputation-tld":
            pen += 0.1
        if wants_recent:
            w_f, w_r = w["freshness"] * 2.0, w["relevance"] * 0.85
        else:
            w_f, w_r = w["freshness"], w["relevance"]
        score = w_r * relevance + w["fusion"] * clamp(fusion) + w["authority"] * authority + w_f * freshness + w["quality"] * quality - pen
        if r.kind == "institutional":
            score += institutional_boost
        r.score = max(0.0, score)
        r.score_parts = {"relevance": round(relevance, 3), "fusion": round(clamp(fusion), 3), "authority": round(authority, 3), "freshness": round(freshness, 3), "quality": round(quality, 3),
                         "penalty": round(pen, 3), "domain_class": prof["class"]}
    ordered = sorted(results, key=lambda r: (-r.score, r.canonical_url))
    out, counts, deferred = [], {}, []
    for r in ordered:
        c = counts.get(r.domain, 0)
        if c >= max_per_domain:
            deferred.append(r)
            r.score_parts["diversity"] = "demoted: domain already has %d results" % c
            continue
        counts[r.domain] = c + 1
        out.append(r)
    return out + deferred


def process_pipeline(hits: list[SearchHit], query: str, **rank_kw) -> tuple[list[Result], dict]:
    """normalise -> deduplicate -> rank.  Returns the ordered results and a report of what was dropped or merged."""
    norm, invalid = [], 0
    for h in hits:
        r = normalise_hit(h, rank_kw.get("today"))
        if r is None:
            invalid += 1
        else:
            norm.append(r)
    unique, merged = deduplicate(norm)
    ranked = rank(unique, query, **rank_kw)
    return ranked, {"received": len(hits), "invalid": invalid, "unique": len(unique), "merged": merged}

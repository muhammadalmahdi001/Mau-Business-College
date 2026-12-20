"""Shared helpers for the WEB module: URL canonicalisation, SSRF-safe address checks, text utilities, fingerprints.

Nothing in here performs network access; the one function that resolves names (``resolve_host``) is injectable so tests and
air-gapped deployments can supply their own resolver.
"""
from __future__ import annotations

import hashlib
import ipaddress
import re
import socket
import unicodedata
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from ..errors import Forbidden, ValidationError

TRACKING_PARAMS = {
    "fbclid", "gclid", "dclid", "msclkid", "mc_cid", "mc_eid", "igshid", "yclid", "ref", "ref_src", "ref_url", "source", "spm", "cmpid",
    "_hsenc", "_hsmi", "mkt_tok", "oly_enc_id", "vero_id", "trk", "trkid", "share", "feature", "campaign", "cid",
}
TRACKING_PREFIXES = ("utm_", "pk_", "mtm_", "hsa_", "icid_", "wt.")
MULTIPART_SUFFIXES = {
    "co.ke", "ac.ke", "go.ke", "or.ke", "ne.ke", "sc.ke", "me.ke", "info.ke", "mobi.ke", "co.uk", "ac.uk", "gov.uk", "org.uk", "co.za", "ac.za", "gov.za", "org.za",
    "com.au", "edu.au", "gov.au", "co.tz", "ac.tz", "go.tz", "co.ug", "ac.ug", "go.ug", "co.rw", "ac.rw", "gov.rw", "com.ng", "edu.ng", "gov.ng", "co.in", "ac.in", "gov.in",
}
URL_SHORTENERS = {"bit.ly", "t.co", "tinyurl.com", "goo.gl", "ow.ly", "is.gd", "buff.ly", "rebrand.ly", "cutt.ly", "shorturl.at", "rb.gy", "tiny.cc", "lnkd.in", "wa.me"}
STOPWORDS_EN = frozenset("""a an and are as at be been but by can could did do does for from had has have how i if in into is it its may might must no not of on or our shall should so than that the their
them then there these they this those to was we were what when where which who whom why will with would you your about please find show tell me give looking need want""".split())
STOPWORDS_SW = frozenset("na ya wa kwa ni la za katika kuhusu je nini gani ambayo hii huu hizi hao ile yake yao wake pia au lakini kama sana".split())
STOPWORDS = STOPWORDS_EN | STOPWORDS_SW
_WORD = re.compile(r"[^\W_]+(?:['’-][^\W_]+)*", re.UNICODE)
_SENT_SPLIT = re.compile(r"(?<=[.!?])[\"')\]]*\s+(?=[A-Z0-9\"'(\[])|\n{2,}|\n(?=[-*•]\s)")
_ABBREV = re.compile(r"\b(?:Dr|Mr|Mrs|Ms|Prof|Inc|Ltd|vs|etc|Fig|No|Vol|St|Sr|Jr|approx|ca|e\.g|i\.e|cf)\.$", re.I)


class UnsafeUrl(ValidationError):
    code = "unsafe_url"


class DomainBlocked(Forbidden):
    code = "domain_blocked"


def tokens(text: str, *, keep_stop: bool = False, min_len: int = 2) -> list[str]:
    out = [w.lower() for w in _WORD.findall(unicodedata.normalize("NFKC", text or ""))]
    return [w for w in out if len(w) >= min_len and (keep_stop or w not in STOPWORDS)]


def clean_text(text: str, max_len: int | None = None) -> str:
    t = unicodedata.normalize("NFKC", text or "")
    t = re.sub(r"[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]", "", t)
    t = re.sub(r"[ \t\r\f\v]+", " ", t)
    t = re.sub(r"\n\s*\n\s*\n+", "\n\n", t).strip()
    if max_len and len(t) > max_len:
        t = t[:max_len].rsplit(" ", 1)[0] + "…"
    return t


def split_sentences(text: str, min_len: int = 25) -> list[str]:
    parts, out = _SENT_SPLIT.split(clean_text(text)), []
    buf = ""
    for p in parts:
        p = (p or "").strip()
        if not p:
            continue
        buf = f"{buf} {p}".strip() if buf else p
        if _ABBREV.search(buf):
            continue
        if len(buf) >= min_len:
            out.append(buf)
            buf = ""
    if buf and (len(buf) >= min_len or not out):
        out.append(buf)
    elif buf:
        out[-1] += " " + buf
    return out


# ------------------------------------------------------------------ URLs
def parse_url(url: str) -> tuple[str, str, int | None, str, str, str]:
    """Returns scheme, host, port, path, query, fragment; raises UnsafeUrl for anything that is not a plain http(s) URL."""
    if not isinstance(url, str) or not url.strip():
        raise UnsafeUrl("a URL is required")
    url = url.strip()
    if len(url) > 2048:
        raise UnsafeUrl("URL is longer than 2048 characters")
    if re.search(r"[\x00-\x20\x7f]", url):
        raise UnsafeUrl("URL contains whitespace or control characters")
    sp = urlsplit(url)
    if sp.scheme.lower() not in ("http", "https"):
        raise UnsafeUrl("only http and https URLs are allowed", detail={"scheme": sp.scheme})
    if not sp.hostname:
        raise UnsafeUrl("URL has no host")
    if sp.username or sp.password:
        raise UnsafeUrl("URLs with embedded credentials are refused")
    try:
        port = sp.port
    except ValueError as exc:
        raise UnsafeUrl("URL has an invalid port") from exc
    host = sp.hostname.lower().rstrip(".")
    try:
        host = host.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise UnsafeUrl("host name cannot be encoded") from exc
    return sp.scheme.lower(), host, port, sp.path or "/", sp.query, sp.fragment


def canonicalize_url(url: str) -> str:
    """Stable form used for storage and duplicate detection: lower-case host, default ports and fragments removed, tracking parameters dropped, query sorted."""
    scheme, host, port, path, query, _ = parse_url(url)
    if port and not ((scheme == "http" and port == 80) or (scheme == "https" and port == 443)):
        host = f"{host}:{port}"
    path = re.sub(r"/{2,}", "/", path)
    path = re.sub(r"/(?:index|default)\.(?:html?|php|aspx?)$", "/", path, flags=re.I)
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]
    q = [(k, v) for k, v in parse_qsl(query, keep_blank_values=False) if k.lower() not in TRACKING_PARAMS and not k.lower().startswith(TRACKING_PREFIXES)]
    q.sort()
    return urlunsplit((scheme, host, path, urlencode(q), ""))


def dedup_key(url: str) -> str:
    """Canonical URL with the scheme and a leading ``www.`` removed, so http/https and www/non-www variants of a page compare equal."""
    c = canonicalize_url(url)
    c = re.sub(r"^https?://", "", c)
    return re.sub(r"^www\d?\.", "", c)


def host_of(url: str) -> str:
    return parse_url(url)[1]


def registrable_domain(host: str) -> str:
    host = host.lower().rstrip(".")
    if is_ip_literal(host):
        return host
    parts = host.split(".")
    if len(parts) <= 2:
        return host
    return ".".join(parts[-3:]) if ".".join(parts[-2:]) in MULTIPART_SUFFIXES else ".".join(parts[-2:])


def is_ip_literal(host: str) -> bool:
    try:
        ipaddress.ip_address(host.strip("[]"))
        return True
    except ValueError:
        return False


def ip_is_blocked(ip: str) -> str | None:
    """Reason an address must never be fetched on behalf of a user (SSRF defence), or None when it is a public address."""
    try:
        a = ipaddress.ip_address(ip.strip("[]"))
    except ValueError:
        return "not an IP address"
    if isinstance(a, ipaddress.IPv6Address) and a.ipv4_mapped:
        a = a.ipv4_mapped
    if a.is_loopback:
        return "loopback address"
    if a.is_link_local:
        return "link-local address (cloud metadata range)"
    if a.is_private:
        return "private network address"
    if a.is_multicast or a.is_reserved or a.is_unspecified:
        return "reserved address"
    if isinstance(a, ipaddress.IPv4Address) and a in ipaddress.ip_network("100.64.0.0/10"):
        return "carrier-grade NAT address"
    return None


def resolve_host(host: str, port: int = 443) -> list[str]:
    if is_ip_literal(host):
        return [host.strip("[]")]
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise UnsafeUrl(f"host '{host}' cannot be resolved", detail={"host": host}) from exc
    return sorted({i[4][0] for i in infos})


def guard_address(url: str, resolver=resolve_host, allow_private_hosts: tuple[str, ...] = ()) -> list[str]:
    """Resolves the host of ``url`` and refuses it unless every address is public.  ``allow_private_hosts`` is an administrator-set exception list (internal portals)."""
    _, host, port, _, _, _ = parse_url(url)
    if host in allow_private_hosts:
        return resolver(host, port or 443)
    if host in ("localhost",) or host.endswith((".localhost", ".local", ".internal", ".lan", ".intranet", ".corp", ".home.arpa")):
        raise UnsafeUrl("internal host names are not reachable from web research", detail={"host": host})
    addrs = resolver(host, port or (443 if url.lower().startswith("https") else 80))
    for a in addrs:
        why = ip_is_blocked(a)
        if why:
            raise UnsafeUrl(f"'{host}' resolves to a {why}; fetching it is refused", detail={"host": host, "address": a})
    if not addrs:
        raise UnsafeUrl(f"host '{host}' has no address")
    return addrs


# ------------------------------------------------------------------ fingerprints
def sha(data: bytes | str) -> str:
    return hashlib.sha256(data.encode("utf-8") if isinstance(data, str) else data).hexdigest()


def _h64(s: str) -> int:
    return int.from_bytes(hashlib.blake2b(s.encode("utf-8"), digest_size=8).digest(), "big")


def simhash(text: str, ngram: int = 2) -> int:
    toks = tokens(text, keep_stop=True)
    if not toks:
        return 0
    grams = [" ".join(toks[i:i + ngram]) for i in range(max(1, len(toks) - ngram + 1))]
    v = [0] * 64
    for g in grams:
        h = _h64(g)
        for b in range(64):
            v[b] += 1 if (h >> b) & 1 else -1
    return sum(1 << b for b in range(64) if v[b] > 0)


def hamming(a: int, b: int) -> int:
    return bin(a ^ b).count("1")


def jaccard(a: set, b: set) -> float:
    if not a and not b:
        return 1.0
    return len(a & b) / len(a | b) if a | b else 0.0


def shingles(text: str, k: int = 3) -> set[str]:
    t = tokens(text, keep_stop=True)
    return {" ".join(t[i:i + k]) for i in range(max(1, len(t) - k + 1))} if t else set()


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))

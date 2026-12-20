"""WEB006 Website Content Extraction - turns fetched bytes into clean main-content text with structure and metadata.

HTML goes through a small DOM builder and a Readability-style scorer: boilerplate containers (navigation, footers, cookie banners, share bars, comment threads, adverts) are dropped,
the densest block of prose is chosen as the article body (``<article>``/``<main>`` win when present), and headings, tables, outbound links and metadata (Open Graph, JSON-LD,
``<meta>``) are collected.  PDF reuses the knowledge module's extractor; JSON, XML/RSS, CSV and plain text are handled directly.
"""
from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

from .common import clean_text, registrable_domain, tokens

BLOCK = {"p", "div", "section", "article", "main", "li", "ul", "ol", "tr", "table", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "br", "header", "footer", "aside", "nav", "figure",
         "figcaption", "dd", "dt", "dl", "form", "fieldset", "details", "summary", "thead", "tbody", "td", "th"}
VOID = {"br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr", "param"}
DROP_TAGS = {"script", "style", "noscript", "template", "svg", "iframe", "canvas", "object", "embed", "head", "select", "option", "button", "nav", "form", "dialog", "audio", "video"}
BOILER = re.compile(r"(?:^|[\s_-])(?:nav|navbar|navigation|menu|footer|sidebar|side-bar|widget|comment|comments|respond|cookie|consent|banner|advert|ads?|sponsor|promo|share|sharing|social|related|"
                    r"recommended|subscribe|newsletter|breadcrumbs?|popup|modal|overlay|toolbar|skip|pagination|pager|tags?-list|author-box|masthead|disclaimer-banner)(?:$|[\s_-])", re.I)
CONTENT_HINT = re.compile(r"(?:^|[\s_-])(?:article|post|entry|content|main|story|body|text|page-content|post-content|article-body|entry-content)(?:$|[\s_-])", re.I)
AUTO_CLOSE = {"p": {"p"}, "li": {"li"}, "tr": {"tr", "td", "th"}, "td": {"td", "th"}, "th": {"td", "th"}, "dt": {"dt", "dd"}, "dd": {"dt", "dd"}, "option": {"option"}}
CLOSES_P = {"div", "ul", "ol", "table", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "section", "article", "aside", "header", "footer", "form", "hr", "dl", "figure"}


class Node:
    __slots__ = ("tag", "attrs", "children", "parent", "text")

    def __init__(self, tag: str, attrs: dict | None = None, parent: "Node | None" = None):
        self.tag, self.attrs, self.parent = tag, attrs or {}, parent
        self.children: list[Node] = []
        self.text = ""

    def cls_id(self) -> str:
        return f"{self.attrs.get('class', '')} {self.attrs.get('id', '')} {self.attrs.get('role', '')}".strip()

    def iter(self):
        yield self
        for c in self.children:
            yield from c.iter()

    def text_content(self, sep: str = " ") -> str:
        if self.tag == "#text":
            return self.text
        if self.tag in DROP_TAGS:
            return ""
        parts = [c.text_content(sep) for c in self.children]
        s = sep.join(p for p in parts if p)
        return re.sub(r"\s+", " ", s).strip()

    def link_text_len(self) -> int:
        return sum(len(n.text_content()) for n in self.iter() if n.tag == "a")


class _Builder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root")
        self.cur = self.root
        self.title = ""
        self.in_title = False
        self.metas: list[dict] = []
        self.links: list[dict] = []
        self.jsonld: list[str] = []
        self._ld = False
        self.depth = 0

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "title":
            self.in_title = True
        elif tag == "meta":
            self.metas.append(a)
        elif tag == "link":
            self.links.append(a)
        elif tag == "script" and "ld+json" in a.get("type", "").lower():
            self._ld = True
        closers = AUTO_CLOSE.get(tag)
        if closers and self.cur.tag in closers and self.cur is not self.root:
            self.cur = self.cur.parent or self.root
        if tag in CLOSES_P and self.cur.tag == "p":
            self.cur = self.cur.parent or self.root
        n = Node(tag, a, self.cur)
        self.cur.children.append(n)
        if tag not in VOID:
            self.cur = n
            self.depth += 1
            if self.depth > 400:           # pathological nesting: stop descending, keep parsing flat
                self.cur = self.root

    def handle_startendtag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            self.metas.append(a)
        elif tag == "link":
            self.links.append(a)
        self.cur.children.append(Node(tag, a, self.cur))

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        if tag == "script":
            self._ld = False
        n = self.cur
        while n is not self.root and n.tag != tag:
            n = n.parent or self.root
        if n is not self.root:
            self.cur = n.parent or self.root
            self.depth = max(0, self.depth - 1)

    def handle_data(self, data):
        if self.in_title:
            self.title += data
            return
        if self._ld:
            self.jsonld.append(data)
            return
        if data.strip():
            t = Node("#text", parent=self.cur)
            t.text = data
            self.cur.children.append(t)


@dataclass
class ExtractedPage:
    url: str = ""
    title: str = ""
    text: str = ""
    description: str = ""
    language: str | None = None
    authors: list[str] = field(default_factory=list)
    site_name: str = ""
    canonical_url: str | None = None
    headings: list[dict] = field(default_factory=list)
    links: list[dict] = field(default_factory=list)
    tables: list[list[list[str]]] = field(default_factory=list)
    meta: dict = field(default_factory=dict)
    jsonld: list[dict] = field(default_factory=list)
    word_count: int = 0
    method: str = "html"
    content_type: str = "text/html"
    warnings: list[str] = field(default_factory=list)
    dom_stats: dict = field(default_factory=dict)

    def to_dict(self, with_text: bool = True) -> dict:
        d = {k: v for k, v in self.__dict__.items() if k != "text"}
        if with_text:
            d["text"] = self.text
        return d


def _meta_map(metas: list[dict]) -> dict:
    out: dict[str, str] = {}
    for m in metas:
        key = (m.get("property") or m.get("name") or m.get("itemprop") or m.get("http-equiv") or "").lower().strip()
        val = (m.get("content") or "").strip()
        if key and val and key not in out:
            out[key] = val
    return out


def _flatten_jsonld(blocks: list[str]) -> list[dict]:
    out: list[dict] = []

    def walk(o):
        if isinstance(o, list):
            for x in o:
                walk(x)
        elif isinstance(o, dict):
            if "@graph" in o:
                walk(o["@graph"])
            if "@type" in o:
                out.append(o)
    for b in blocks:
        try:
            walk(json.loads(b.strip()))
        except ValueError:
            continue
    return out


def _ld_authors(ld: list[dict]) -> list[str]:
    names: list[str] = []
    for o in ld:
        a = o.get("author") or o.get("creator")
        for x in (a if isinstance(a, list) else [a]):
            if isinstance(x, dict) and x.get("name"):
                names.append(str(x["name"]))
            elif isinstance(x, str):
                names.append(x)
    return names


def _score_candidates(root: Node) -> Node | None:
    cands: dict[int, list] = {}
    for n in root.iter():
        if n.tag not in ("p", "pre", "blockquote", "td", "li") or any(a.tag in DROP_TAGS or BOILER.search(a.cls_id() or "x") for a in _ancestors(n)):
            continue
        txt = n.text_content()
        if len(txt) < 25:
            continue
        score = 1 + txt.count(",") + txt.count(".") + min(len(txt) // 100, 3)
        score *= 1 - min(0.9, n.link_text_len() / max(1, len(txt)))
        for depth, anc in enumerate(_ancestors(n)[:3]):
            if anc.tag in ("body", "html", "#root"):
                break
            e = cands.setdefault(id(anc), [anc, 0.0])
            e[1] += score / (1 if depth == 0 else 2 if depth == 1 else 3)
            if CONTENT_HINT.search(anc.cls_id() or "x"):
                e[1] += 1
    if not cands:
        return None
    best = max(cands.values(), key=lambda e: e[1] * (1 - min(0.8, e[0].link_text_len() / max(1, len(e[0].text_content())))))
    return best[0]


def _ancestors(n: Node) -> list[Node]:
    out, p = [], n.parent
    while p is not None:
        out.append(p)
        p = p.parent
    return out


def _walk_blocks(node: Node, out: list[tuple[str, str]], tables: list, links: list, base: str, in_main: bool = True) -> None:
    if node.tag in DROP_TAGS or (node.tag not in ("body", "html", "#root") and BOILER.search(node.cls_id() or "x") and not CONTENT_HINT.search(node.cls_id())):
        return
    if node.attrs.get("aria-hidden") == "true" or "hidden" in node.attrs:
        return
    t = node.tag
    if t in ("h1", "h2", "h3", "h4", "h5", "h6"):
        txt = node.text_content()
        if txt:
            out.append((t, txt))
        return
    if t == "table":
        rows = []
        for tr in (n for n in node.iter() if n.tag == "tr"):
            cells = [c.text_content() for c in tr.children if c.tag in ("td", "th")]
            if any(cells):
                rows.append(cells)
        if rows:
            tables.append(rows[:200])
            out.append(("table", "\n".join(" | ".join(r) for r in rows[:60])))
        return
    if t in ("p", "pre", "blockquote", "figcaption", "summary"):
        txt = node.text_content() if t != "pre" else "\n".join(x.text for x in node.iter() if x.tag == "#text")
        if txt.strip():
            out.append(("pre" if t == "pre" else "p", txt.strip()))
        for a in (n for n in node.iter() if n.tag == "a" and n.attrs.get("href")):
            _add_link(a, links, base)
        return
    if t == "li":
        kids_blocks = any(c.tag in ("ul", "ol", "p", "div") for c in node.children)
        if not kids_blocks:
            txt = node.text_content()
            if txt and len(txt) > 3 and node.link_text_len() < 0.8 * len(txt):
                out.append(("li", txt))
            for a in (n for n in node.iter() if n.tag == "a" and n.attrs.get("href")):
                _add_link(a, links, base)
            return
    if t == "#text":
        if node.text.strip() and node.parent is not None and node.parent.tag in ("div", "section", "article", "main", "body", "td", "span"):
            out.append(("p", re.sub(r"\s+", " ", node.text).strip()))
        return
    for c in node.children:
        _walk_blocks(c, out, tables, links, base, in_main)


def _add_link(a: Node, links: list[dict], base: str) -> None:
    href = a.attrs.get("href", "").strip()
    if not href or href.startswith(("#", "javascript:", "mailto:", "tel:", "data:")):
        return
    try:
        full = urljoin(base, href) if base else href
    except ValueError:
        return
    txt = a.text_content()
    if full.startswith(("http://", "https://")):
        links.append({"url": full, "text": txt[:160], "rel": a.attrs.get("rel", "")})


def extract_html(html: str, url: str = "") -> ExtractedPage:
    b = _Builder()
    try:
        b.feed(html)
        b.close()
    except Exception:  # noqa: BLE001 - tolerate hostile markup; what was parsed so far is still used
        pass
    root = b.root
    page = ExtractedPage(url=url, content_type="text/html")
    meta = _meta_map(b.metas)
    ld = _flatten_jsonld(b.jsonld)
    page.jsonld = ld[:10]
    html_node = next((n for n in root.iter() if n.tag == "html"), None)
    lang = (html_node.attrs.get("lang") if html_node else None) or meta.get("og:locale") or meta.get("content-language") or meta.get("language")
    page.language = lang.replace("_", "-").split("-")[0].lower() if lang else None
    h1 = next((n.text_content() for n in root.iter() if n.tag == "h1" and n.text_content()), "")
    page.title = clean_text(meta.get("og:title") or meta.get("twitter:title") or re.sub(r"\s+", " ", b.title).strip() or h1)
    if h1 and page.title and len(page.title) > len(h1) + 12 and h1.lower() in page.title.lower():
        page.title = h1
    page.description = clean_text(meta.get("og:description") or meta.get("description") or meta.get("twitter:description") or "", 400)
    page.site_name = meta.get("og:site_name") or meta.get("application-name") or ""
    canon = next((l.get("href") for l in b.links if "canonical" in l.get("rel", "").lower().split()), None)
    page.canonical_url = urljoin(url, canon) if canon and url else canon
    authors = [a for a in [meta.get("author"), meta.get("article:author"), meta.get("dc.creator"), meta.get("twitter:creator")] if a and not a.startswith("http")] + _ld_authors(ld)
    for n in root.iter():
        if n.tag in ("a", "span", "p", "div") and (n.attrs.get("rel") == "author" or "byline" in (n.attrs.get("class", "") + n.attrs.get("itemprop", "")).lower() or n.attrs.get("itemprop") == "author"):
            t = re.sub(r"^\s*by\s+", "", n.text_content(), flags=re.I).strip()
            if 2 < len(t) < 80:
                authors.append(t)
    seen, uniq = set(), []
    for a in authors:
        k = re.sub(r"\W+", "", a.lower())
        if k and k not in seen:
            seen.add(k)
            uniq.append(a.strip())
    page.authors = uniq[:6]
    page.meta = {k: v for k, v in meta.items() if k.startswith(("og:", "article:", "dc.", "twitter:", "citation_", "date", "pubdate", "last-modified", "robots", "keywords", "generator", "itemprop"))
                 or k in ("author", "description", "published_time", "modified_time", "datepublished", "datemodified")}
    body = next((n for n in root.iter() if n.tag == "body"), root)
    main = next((n for n in body.iter() if n.tag == "article" and len(n.text_content()) > 200), None) or next((n for n in body.iter() if n.tag == "main" or n.attrs.get("role") == "main"), None)
    method = "semantic"
    if main is None or len(main.text_content()) < 200:
        cand = _score_candidates(body)
        main, method = (cand, "scored") if cand is not None and len(cand.text_content()) >= 120 else (body, "body-fallback")
    blocks: list[tuple[str, str]] = []
    tables: list = []
    links: list[dict] = []
    _walk_blocks(main, blocks, tables, links, url)
    if main is not body and sum(len(t) for k, t in blocks if k == "p") < 150:
        blocks, tables, links = [], [], []
        _walk_blocks(body, blocks, tables, links, url)
        method = "body-fallback"
    lines, last, seen_blocks = [], None, set()
    for kind, txt in blocks:
        key = txt[:120].lower()
        if key in seen_blocks and kind != "table":
            continue
        seen_blocks.add(key)
        if kind.startswith("h"):
            page.headings.append({"level": int(kind[1]), "text": txt})
            lines.append(("#" * int(kind[1])) + " " + txt)
        elif kind == "li":
            lines.append("- " + txt)
        else:
            lines.append(txt)
        last = kind
    page.text = clean_text("\n\n".join(lines))
    uniq_links, seen_l = [], set()
    for l in links:
        if l["url"] not in seen_l:
            seen_l.add(l["url"])
            uniq_links.append(l)
    page.links = uniq_links[:200]
    page.tables = tables[:20]
    page.word_count = len(re.findall(r"\w+", page.text))
    page.method = "html-" + method
    total_text = len(body.text_content()) or 1
    page.dom_stats = {"extracted_ratio": round(len(page.text) / total_text, 3), "links_total": sum(1 for n in body.iter() if n.tag == "a"), "paragraphs": sum(1 for k, _ in blocks if k == "p")}
    if page.word_count < 40:
        page.warnings.append("very little text was extracted; the page may be script-rendered, a login wall, or mostly images")
    return page


def extract_feed(xml_text: str, url: str = "") -> ExtractedPage:
    page = ExtractedPage(url=url, content_type="application/xml", method="feed")
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        page.warnings.append("XML could not be parsed")
        page.text = clean_text(re.sub(r"<[^>]+>", " ", xml_text))
        page.word_count = len(page.text.split())
        return page
    strip = lambda t: t.split("}", 1)[-1]
    items = [e for e in root.iter() if strip(e.tag) in ("item", "entry")]
    chan_title = next((e.text for e in root.iter() if strip(e.tag) == "title" and e.text), "")
    page.title = (chan_title or "").strip()
    lines = []
    for it in items[:60]:
        d = {strip(c.tag): (c.text or c.attrib.get("href") or "").strip() for c in it}
        head = d.get("title", "")
        body = re.sub(r"<[^>]+>", " ", d.get("description") or d.get("summary") or d.get("content") or "")
        when = d.get("pubDate") or d.get("published") or d.get("updated") or ""
        lines.append(f"## {head}\n{when}\n{clean_text(body, 500)}".strip())
        if d.get("link"):
            page.links.append({"url": d["link"], "text": head, "rel": ""})
    page.text = "\n\n".join(lines)
    if not items:
        page.text = clean_text(" ".join(t.strip() for t in root.itertext() if t.strip()))
    page.word_count = len(page.text.split())
    return page


def extract_json_doc(text: str, url: str = "") -> ExtractedPage:
    page = ExtractedPage(url=url, content_type="application/json", method="json")
    try:
        data = json.loads(text)
    except ValueError:
        page.warnings.append("not valid JSON")
        page.text = clean_text(text, 20000)
        page.word_count = len(page.text.split())
        return page
    lines: list[str] = []

    def walk(o, path=""):
        if len(lines) > 400:
            return
        if isinstance(o, dict):
            for k, v in o.items():
                walk(v, f"{path}.{k}" if path else str(k))
        elif isinstance(o, list):
            for i, v in enumerate(o[:50]):
                walk(v, f"{path}[{i}]")
        elif o is not None and str(o).strip():
            lines.append(f"{path}: {o}")
    walk(data)
    page.text = "\n".join(lines)
    page.title = str(data.get("title") or data.get("name") or "") if isinstance(data, dict) else ""
    page.word_count = len(page.text.split())
    return page


def extract_plain(text: str, url: str = "", content_type: str = "text/plain") -> ExtractedPage:
    page = ExtractedPage(url=url, content_type=content_type, method="text")
    page.text = clean_text(text)
    first = next((l.strip() for l in page.text.splitlines() if l.strip()), "")
    page.title = first[:120].lstrip("# ").strip()
    page.headings = [{"level": len(m.group(1)), "text": m.group(2).strip()} for m in re.finditer(r"^(#{1,6})\s+(.+)$", page.text, re.M)]
    page.links = [{"url": u, "text": "", "rel": ""} for u in dict.fromkeys(re.findall(r"https?://[^\s)>\]\"']+", page.text))][:100]
    page.word_count = len(re.findall(r"\w+", page.text))
    return page


def extract_pdf_doc(data: bytes, url: str = "") -> ExtractedPage:
    from ..knowledge.extract import extract_pdf
    ex = extract_pdf(data, ocr_if_scanned=False)
    page = ExtractedPage(url=url, content_type="application/pdf", method="pdf-" + (ex.method or "text"))
    page.text = clean_text(ex.text)
    page.title = str(ex.metadata.get("title") or "") or next((s.text[:120] for s in ex.sections if s.text.strip()), "")
    page.authors = [a.strip() for a in re.split(r"[;,]", str(ex.metadata.get("author") or "")) if a.strip()][:6]
    page.meta = {k: str(v) for k, v in ex.metadata.items() if k in ("creationdate", "moddate", "pages", "author", "title", "subject")}
    page.word_count = len(re.findall(r"\w+", page.text))
    page.warnings = list(ex.warnings)
    if page.word_count < 30:
        page.warnings.append("the PDF has no extractable text layer (scanned); OCR is not applied to external documents")
    return page


def extract_content(body: bytes, content_type: str, url: str = "", *, charset_hint: str = "") -> ExtractedPage:
    from .fetch import decode_body
    ct = (content_type or "").split(";")[0].strip().lower()
    if ct == "application/pdf" or body[:5] == b"%PDF-":
        return extract_pdf_doc(body, url)
    text = decode_body(body, content_type or charset_hint)
    if ct in ("text/html", "application/xhtml+xml") or (not ct and re.search(r"(?i)<html|<body|<!doctype html", text[:1500])):
        return extract_html(text, url)
    if ct in ("application/rss+xml", "application/atom+xml", "application/xml", "text/xml"):
        return extract_feed(text, url)
    if ct in ("application/json", "application/ld+json"):
        return extract_json_doc(text, url)
    return extract_plain(text, url, ct or "text/plain")


def link_graph_summary(page: ExtractedPage, own_url: str) -> dict:
    own = registrable_domain(urlsplit(own_url).hostname or "") if own_url else ""
    internal = [l for l in page.links if registrable_domain(urlsplit(l["url"]).hostname or "") == own]
    ext = [l for l in page.links if l not in internal]
    domains = sorted({registrable_domain(urlsplit(l["url"]).hostname or "") for l in ext})
    return {"internal": len(internal), "external": len(ext), "external_domains": domains[:40]}


def keywords(text: str, n: int = 10) -> list[str]:
    from collections import Counter
    c = Counter(t for t in tokens(text) if len(t) > 3 and not t.isdigit())
    return [w for w, _ in c.most_common(n)]

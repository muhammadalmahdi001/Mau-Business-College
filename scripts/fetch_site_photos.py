#!/usr/bin/env python3
"""
Download real, open-licence photographs for the public website, then let a person choose the ones to keep.

Why a "choose" step? No search engine can tell whether a photo shows Black Kenyan people, or whether it is an
AI image. The script narrows the field (licence, size, no AI-tagged results, Kenya/Africa keywords) and a human
makes the final call from a contact sheet. Nothing is published until you `pick` it.

Sources
  wikimedia  Wikimedia Commons. No API key. Only CC0 / public domain / CC BY / CC BY-SA files are kept.
  unsplash   needs UNSPLASH_ACCESS_KEY  (free: https://unsplash.com/developers)
  pexels     needs PEXELS_API_KEY       (free: https://www.pexels.com/api/)
  pixabay    needs PIXABAY_API_KEY      (free: https://pixabay.com/api/docs/). OFF by default: it hosts a lot of AI art.

Usage (run from the repository root; needs `pip install requests pillow`)
  python scripts/fetch_site_photos.py status
  python scripts/fetch_site_photos.py search                    # every slot, every source you have keys for
  python scripts/fetch_site_photos.py search --slot hero --sources wikimedia,unsplash
  open frontend/public/images/_candidates/review.html           # look at them, note the file name you like
  python scripts/fetch_site_photos.py pick hero 02-unsplash-AbC123.jpg
  python scripts/fetch_site_photos.py pick-all picks.txt        # optional: lines like  hero 02-unsplash-AbC123.jpg

`pick` copies the file to frontend/public/images/<slot>.jpg and records the photographer and licence in
frontend/public/images/credits.json, which the website footer shows as "Photo credits".
"""
from __future__ import annotations

import argparse
import html
import io
import json
import os
import re
import shutil
import sys
import time
from pathlib import Path

try:
    import requests
    from PIL import Image, ImageOps
except ImportError:  # pragma: no cover
    sys.exit("Please run:  pip install requests pillow")

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "frontend" / "public" / "images"
CAND_DIR = IMG_DIR / "_candidates"
CREDITS = IMG_DIR / "credits.json"
UA = "MAU-Business-College-site-photos/1.0 (admissions@mau.ac.ke) python-requests"

# slot -> what the photo should show, how big, and what to search for.
#   w: width in pixels the saved file is limited to.   shape: "landscape" or "portrait"
SLOTS: dict[str, dict] = {
    "hero": dict(w=2000, shape="landscape", what="Wide shot of Black Kenyan students on a campus or outdoors, laptops/notebooks, space on the left for text",
                 stock=["african students campus laptop", "black university students walking campus", "kenyan students studying outdoors"],
                 commons=["Kenyan university students", "students Kenya campus", "Kenya students laptop"]),
    "about": dict(w=2000, shape="landscape", what="A Black trainer/lecturer with learners in a classroom or training room",
                  stock=["african teacher classroom students", "black lecturer teaching class", "african training workshop"],
                  commons=["classroom Kenya", "teacher Kenya students", "training workshop Kenya"]),
    "study-phone": dict(w=1400, shape="landscape", what="A Black learner studying on a smartphone and/or laptop",
                        stock=["african student smartphone studying", "black woman studying laptop phone", "african man online learning"],
                        commons=["student using smartphone Kenya", "online learning Kenya", "student laptop Nairobi"]),
    "trainer": dict(w=1400, shape="landscape", what="A Black trainer helping one learner at a desk",
                    stock=["african teacher helping student", "black mentor coaching young woman", "african tutor student desk"],
                    commons=["teacher helping student Kenya", "mentoring Kenya", "tutor Kenya"]),
    "group-study": dict(w=2000, shape="landscape", what="A group of Black students studying together",
                        stock=["african students group study", "black students studying together library", "kenyan students group"],
                        commons=["students group study Kenya", "Kenyan students library", "university students Nairobi"]),
    "cta": dict(w=2000, shape="landscape", what="Black graduates celebrating (gowns/caps), joyful, space for text",
                stock=["african graduates celebrating", "black graduation caps gowns", "kenyan graduation"],
                commons=["graduation ceremony Kenya", "graduates Kenya university", "graduation Nairobi"]),
    "login": dict(w=1400, shape="portrait", what="Portrait-orientation photo of a Black student or young professional at a laptop",
                  stock=["african student laptop portrait", "black young professional laptop", "african woman laptop cafe"],
                  commons=["student laptop Kenya", "young professional Nairobi", "woman laptop Kenya"]),
    "prog-business": dict(w=1000, shape="landscape", what="A Black Kenyan small-business owner at work (shop, stall, workshop)",
                          stock=["african small business owner shop", "black entrepreneur kenya", "african market trader"],
                          commons=["small business Kenya", "shopkeeper Kenya", "entrepreneur Nairobi"]),
    "prog-marketing": dict(w=1000, shape="landscape", what="A young Black professional working on social media / digital marketing",
                           stock=["african social media marketer laptop", "black woman digital marketing", "african creative laptop office"],
                           commons=["digital marketing Kenya", "young professional laptop Nairobi", "creative office Nairobi"]),
    "prog-accounting": dict(w=1000, shape="landscape", what="A Black accountant or bookkeeper with ledgers/calculator/spreadsheet",
                            stock=["african accountant calculator", "black woman accounting documents", "african bookkeeper office"],
                            commons=["accountant Kenya", "office worker Kenya documents", "bank teller Kenya"]),
    "prog-office": dict(w=1000, shape="landscape", what="A Black learner using office software on a computer (computer lab or office)",
                        stock=["african student computer lab", "black office worker computer", "african woman computer training"],
                        commons=["computer lab Kenya", "computer class Kenya", "ICT training Kenya"]),
    "banner-admissions": dict(w=2000, shape="landscape", what="A young Black person applying online (phone/laptop), hopeful, space for text",
                              stock=["african young woman phone smiling", "black student applying online laptop", "african man laptop home"],
                              commons=["young woman smartphone Kenya", "student phone Kenya", "youth laptop Kenya"]),
    "banner-support": dict(w=2000, shape="landscape", what="A Black college staff member helping a student (helpdesk, office)",
                           stock=["african customer support office", "black woman helpdesk", "african administrator helping student"],
                           commons=["help desk Kenya", "office staff Kenya", "registrar office Kenya"]),
}

OK_LICENCES = re.compile(r"^(cc0|public domain|pd\b|cc[- ]by(?![- ]n[cd])(?:[- ]sa)?\b)", re.I)
BAD_WORDS = re.compile(r"ai[- ]generated|generated (by|with|using)|midjourney|dall[- ]?e|stable diffusion|artificial intelligence|\bai art\b|neural|synthetic|render(ed)?\b|illustration|vector|cartoon|logo", re.I)
KEEP_WORDS = re.compile(r"kenya|nairobi|mombasa|kisumu|nakuru|eldoret|african|africa|black", re.I)


# ----------------------------------------------------------------------------------------------------------------- http
class Http:
    def __init__(self) -> None:
        self.s = requests.Session()
        self.s.headers["User-Agent"] = UA

    def get(self, url: str, *, tries: int = 3, **kw):
        for i in range(tries):
            try:
                r = self.s.get(url, timeout=40, **kw)
                if r.status_code == 429:
                    time.sleep(3 * (i + 1))
                    continue
                r.raise_for_status()
                return r
            except requests.RequestException as e:
                if i == tries - 1:
                    print(f"    ! {url[:80]}… {e}")
                    return None
                time.sleep(1.5 * (i + 1))
        return None


# --------------------------------------------------------------------------------------------------------- candidates
def _cand(source, pid, title, author, licence, page, image_url, w, h, desc="", extra=None):
    return dict(source=source, id=str(pid), title=title, author=author, licence=licence, page=page,
                image_url=image_url, width=w, height=h, desc=desc, extra=extra or {})


def search_wikimedia(http: Http, q: str, cfg: dict, n: int):
    r = http.get("https://commons.wikimedia.org/w/api.php", params=dict(
        action="query", format="json", generator="search", gsrnamespace=6, gsrlimit=n * 3, gsrsearch=f"{q} filetype:bitmap",
        prop="imageinfo|categories", cllimit="max", iiprop="url|size|mime|extmetadata", iiurlwidth=cfg["w"]))
    if not r:
        return []
    out = []
    for p in (r.json().get("query", {}).get("pages", {}) or {}).values():
        ii = (p.get("imageinfo") or [{}])[0]
        md = ii.get("extmetadata", {})
        lic = (md.get("LicenseShortName", {}).get("value") or "").strip()
        if not OK_LICENCES.match(lic) or ii.get("mime") not in ("image/jpeg", "image/png"):
            continue
        author = re.sub(r"<[^>]+>", "", md.get("Artist", {}).get("value", "") or "Unknown").strip() or "Unknown"
        desc = re.sub(r"<[^>]+>", "", md.get("ImageDescription", {}).get("value", "") or "")
        cats = " ".join(c["title"] for c in p.get("categories", []))
        blob = f"{p.get('title','')} {desc} {cats}"
        if BAD_WORDS.search(blob) or not KEEP_WORDS.search(blob):
            continue
        out.append(_cand("wikimedia", p["pageid"], p["title"].removeprefix("File:"), author, lic,
                         ii.get("descriptionurl"), ii.get("thumburl") or ii["url"], ii.get("thumbwidth") or ii["width"],
                         ii.get("thumbheight") or ii["height"], desc[:200]))
    return out[:n]


def search_unsplash(http: Http, q: str, cfg: dict, n: int):
    key = os.environ.get("UNSPLASH_ACCESS_KEY")
    if not key:
        return []
    r = http.get("https://api.unsplash.com/search/photos", params=dict(query=q, per_page=n, orientation=cfg["shape"], content_filter="high"),
                 headers={"Authorization": f"Client-ID {key}", "Accept-Version": "v1"})
    out = []
    for p in (r.json().get("results", []) if r else []):
        blob = f"{p.get('description') or ''} {p.get('alt_description') or ''} {' '.join(t.get('title','') for t in p.get('tags', []))}"
        if BAD_WORDS.search(blob):
            continue
        out.append(_cand("unsplash", p["id"], (p.get("description") or p.get("alt_description") or p["id"])[:90],
                         p["user"]["name"], "Unsplash License", p["links"]["html"] + "?utm_source=mau_business_college&utm_medium=referral",
                         f"{p['urls']['raw']}&w={cfg['w']}&q=80&fm=jpg", p["width"], p["height"], blob[:200],
                         dict(download_location=p["links"].get("download_location"))))
    return out


def search_pexels(http: Http, q: str, cfg: dict, n: int):
    key = os.environ.get("PEXELS_API_KEY")
    if not key:
        return []
    r = http.get("https://api.pexels.com/v1/search", params=dict(query=q, per_page=n, orientation=cfg["shape"]), headers={"Authorization": key})
    out = []
    for p in (r.json().get("photos", []) if r else []):
        if BAD_WORDS.search(p.get("alt") or ""):
            continue
        out.append(_cand("pexels", p["id"], (p.get("alt") or str(p["id"]))[:90], p["photographer"], "Pexels License", p["url"],
                         p["src"].get("large2x") or p["src"]["original"], p["width"], p["height"], p.get("alt") or ""))
    return out


def search_pixabay(http: Http, q: str, cfg: dict, n: int):
    key = os.environ.get("PIXABAY_API_KEY")
    if not key:
        return []
    r = http.get("https://pixabay.com/api/", params=dict(key=key, q=q, image_type="photo", orientation="horizontal" if cfg["shape"] == "landscape" else "vertical",
                                                          per_page=max(n, 3), safesearch="true", editors_choice="false"))
    out = []
    for p in (r.json().get("hits", []) if r else []):
        tags = p.get("tags", "")
        if BAD_WORDS.search(tags) or re.search(r"\bai\b", tags, re.I):
            continue
        out.append(_cand("pixabay", p["id"], tags[:90], p["user"], "Pixabay Content License", p["pageURL"],
                         p.get("largeImageURL") or p["webformatURL"], p["imageWidth"], p["imageHeight"], tags))
    return out


SOURCES = {"wikimedia": search_wikimedia, "unsplash": search_unsplash, "pexels": search_pexels, "pixabay": search_pixabay}
DEFAULT_SOURCES = ["wikimedia", "unsplash", "pexels"]


# ------------------------------------------------------------------------------------------------------------ actions
def save_resized(raw: bytes, dest: Path, max_w: int) -> tuple[int, int]:
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")  # also drops EXIF/location data
    if im.width > max_w:
        im = im.resize((max_w, round(im.height * max_w / im.width)), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, "JPEG", quality=82, optimize=True, progressive=True)
    return im.size


def cmd_search(a) -> None:
    http = Http()
    sources = [s.strip() for s in a.sources.split(",") if s.strip()]
    for s in sources:
        if s not in SOURCES:
            sys.exit(f"Unknown source {s!r}. Choose from {', '.join(SOURCES)}")
    for s, env in (("unsplash", "UNSPLASH_ACCESS_KEY"), ("pexels", "PEXELS_API_KEY"), ("pixabay", "PIXABAY_API_KEY")):
        if s in sources and not os.environ.get(env):
            print(f"note: {env} is not set, skipping {s}")
    slots = [a.slot] if a.slot else list(SLOTS)
    for slot in slots:
        if slot not in SLOTS:
            sys.exit(f"Unknown slot {slot!r}. Slots: {', '.join(SLOTS)}")
    meta_all: dict[str, list] = {}
    for slot in slots:
        cfg = SLOTS[slot]
        print(f"\n== {slot}: {cfg['what']}")
        seen, kept = set(), []
        for src in sources:
            for q in (cfg["commons"] if src == "wikimedia" else cfg["stock"]):
                for c in SOURCES[src](http, q, cfg, a.per_query):
                    key = (c["source"], c["id"])
                    if key in seen:
                        continue
                    seen.add(key)
                    if c["width"] < min(1200, cfg["w"] * 0.6):
                        continue  # too small to look sharp full-width
                    if (c["width"] >= c["height"]) != (cfg["shape"] == "landscape"):
                        continue
                    kept.append(c)
                time.sleep(0.4)
        for i, c in enumerate(kept[: a.max], 1):
            fn = f"{i:02d}-{c['source']}-{re.sub(r'[^A-Za-z0-9_-]', '', c['id'])[:24]}.jpg"
            dest = CAND_DIR / slot / fn
            if a.dry_run:
                print(f"  [dry] {fn}  {c['licence']}  {c['author']}  {c['title']}")
                continue
            if c["extra"].get("download_location"):  # Unsplash API guideline: register the download
                http.get(c["extra"]["download_location"], headers={"Authorization": f"Client-ID {os.environ['UNSPLASH_ACCESS_KEY']}"})
            r = http.get(c["image_url"])
            if not r:
                continue
            try:
                w, h = save_resized(r.content, dest, cfg["w"])
            except Exception as e:  # corrupt download
                print(f"    ! {fn}: {e}")
                continue
            c["file"], c["saved_size"] = fn, [w, h]
            meta_all.setdefault(slot, []).append(c)
            (dest.with_suffix(".json")).write_text(json.dumps(c, indent=2))
            print(f"  saved {fn}  ({c['licence']}, {c['author']})")
        if not kept:
            print("  nothing usable found for this slot; try another source or add keys")
    if not a.dry_run:
        write_review_sheet()


def write_review_sheet() -> None:
    rows = []
    for slot in SLOTS:
        metas = sorted((CAND_DIR / slot).glob("*.json")) if (CAND_DIR / slot).exists() else []
        cells = []
        for m in metas:
            c = json.loads(m.read_text())
            cells.append(
                f"<figure><img src='{slot}/{html.escape(c['file'])}' loading='lazy'>"
                f"<figcaption><b>{html.escape(c['file'])}</b><br>{html.escape(c['title'])}<br>"
                f"{html.escape(c['author'])} · {html.escape(c['licence'])} · <a href='{html.escape(c['page'] or '#')}' target='_blank'>source page</a><br>"
                f"<code>python scripts/fetch_site_photos.py pick {slot} {html.escape(c['file'])}</code></figcaption></figure>")
        rows.append(f"<h2>{slot}</h2><p>{html.escape(SLOTS[slot]['what'])}</p><div class='g'>{''.join(cells) or '<i>no candidates</i>'}</div>")
    CAND_DIR.mkdir(parents=True, exist_ok=True)
    (CAND_DIR / "review.html").write_text(
        "<meta charset='utf-8'><title>Photo review</title><style>body{font:14px system-ui;margin:24px;max-width:1300px}"
        ".g{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px}figure{margin:0}img{width:100%;height:200px;object-fit:cover;background:#ddd}"
        "figcaption{font-size:12px;color:#444}h2{margin-top:36px;border-bottom:1px solid #ccc}</style>"
        "<h1>Choose one photo per slot</h1><p><b>Check each one:</b> real photograph (not AI), the people are Black, "
        "no visible brand logos, nobody who would be embarrassed to appear on a college site.</p>" + "".join(rows))
    print(f"\nReview sheet: {CAND_DIR / 'review.html'}")


def cmd_pick(a) -> None:
    pick(a.slot, a.file)


def pick(slot: str, fn: str) -> None:
    if slot not in SLOTS:
        sys.exit(f"Unknown slot {slot!r}")
    src = CAND_DIR / slot / fn
    if not src.exists():
        sys.exit(f"{src} not found. Run `search` first.")
    c = json.loads(src.with_suffix(".json").read_text())
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, IMG_DIR / f"{slot}.jpg")
    credits = json.loads(CREDITS.read_text()) if CREDITS.exists() else []
    credits = [x for x in credits if x["slot"] != slot]
    credits.append(dict(slot=slot, title=c["title"], author=c["author"], licence=c["licence"], source=c["source"].capitalize(), url=c["page"]))
    credits.sort(key=lambda x: list(SLOTS).index(x["slot"]))
    CREDITS.write_text(json.dumps(credits, indent=2))
    print(f"{slot}.jpg  <-  {fn}  ({c['author']}, {c['licence']})")


def cmd_pick_all(a) -> None:
    for line in Path(a.file).read_text().splitlines():
        if line.strip() and not line.startswith("#"):
            slot, fn = line.split()[:2]
            pick(slot, fn)


def cmd_status(_a) -> None:
    for slot, cfg in SLOTS.items():
        have = (IMG_DIR / f"{slot}.jpg").exists()
        print(f"{'OK  ' if have else 'MISSING'}  {slot:18s} {cfg['what']}")


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("search", help="download candidate photos for review")
    s.add_argument("--slot", help="only this slot")
    s.add_argument("--sources", default=",".join(DEFAULT_SOURCES), help="comma list: wikimedia,unsplash,pexels,pixabay")
    s.add_argument("--per-query", type=int, default=10)
    s.add_argument("--max", type=int, default=12, help="max candidates kept per slot")
    s.add_argument("--dry-run", action="store_true")
    s.set_defaults(fn=cmd_search)
    p = sub.add_parser("pick", help="use a candidate for a slot")
    p.add_argument("slot")
    p.add_argument("file")
    p.set_defaults(fn=cmd_pick)
    pa = sub.add_parser("pick-all", help="pick from a text file of 'slot filename' lines")
    pa.add_argument("file")
    pa.set_defaults(fn=cmd_pick_all)
    st = sub.add_parser("status", help="which slots have a photo")
    st.set_defaults(fn=cmd_status)
    a = ap.parse_args(argv)
    a.fn(a)


if __name__ == "__main__":
    main()

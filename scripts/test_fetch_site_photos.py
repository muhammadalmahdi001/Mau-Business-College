"""Offline test for fetch_site_photos.py (no network, no keys). Run: python scripts/test_fetch_site_photos.py"""
import io, json, os, sys, tempfile
from pathlib import Path
from PIL import Image
sys.path.insert(0, str(Path(__file__).parent))
import fetch_site_photos as f

def jpg(w, h):
    b = io.BytesIO(); Image.new("RGB", (w, h), (120, 80, 40)).save(b, "JPEG"); return b.getvalue()

class R:
    def __init__(self, data=None, content=b""): self._d, self.content = data, content
    def json(self): return self._d

def page(i, title, lic, desc="Students in Nairobi", w=3000, h=2000, cat="Category:Education in Kenya"):
    return dict(pageid=i, title=f"File:{title}.jpg", categories=[{"title": cat}],
                imageinfo=[dict(url="u", thumburl=f"https://x/{i}.jpg", descriptionurl=f"https://commons/{i}", thumbwidth=w, thumbheight=h, width=w, height=h,
                                mime="image/jpeg", extmetadata=dict(LicenseShortName=dict(value=lic), Artist=dict(value="<a>Jane Doe</a>"), ImageDescription=dict(value=desc)))])

def fake_get(self, url, **kw):
    if "commons.wikimedia.org" in url:
        pages = {"1": page(1, "Kenyan students", "CC BY-SA 4.0"), "2": page(2, "Nope NC", "CC BY-NC 4.0"),
                 "3": page(3, "AI-generated Kenyan students", "CC0"), "4": page(4, "Tiny", "CC BY 4.0", w=500, h=300),
                 "5": page(5, "Random cat", "CC0", desc="a cat", cat="Category:Cats")}
        return R({"query": {"pages": pages}})
    if "api.unsplash.com/search" in url:
        return R({"results": [dict(id="Ab1", description="African students", alt_description=None, tags=[], user={"name": "Joe"},
                  links={"html": "https://unsplash.com/p/Ab1", "download_location": "https://api.unsplash.com/photos/Ab1/download"},
                  urls={"raw": "https://img/raw?x=1"}, width=4000, height=2600)]})
    if "download" in url:
        return R({})
    return R(content=jpg(3000, 2000))

f.Http.get = fake_get
tmp = Path(tempfile.mkdtemp())
f.IMG_DIR, f.CAND_DIR, f.CREDITS = tmp / "images", tmp / "images/_candidates", tmp / "images/credits.json"
os.environ["UNSPLASH_ACCESS_KEY"] = "k"

f.main(["search", "--slot", "hero", "--sources", "wikimedia,unsplash"])
files = sorted(p.name for p in (f.CAND_DIR / "hero").glob("*.jpg"))
assert files, "no candidates saved"
assert any("wikimedia-1" in n for n in files) and any("unsplash" in n for n in files), files
assert not any("wikimedia-2" in n or "wikimedia-3" in n or "wikimedia-4" in n or "wikimedia-5" in n for n in files), files  # NC, AI, tiny, off-topic all rejected
assert Image.open(f.CAND_DIR / "hero" / files[0]).width <= 2000
assert (f.CAND_DIR / "review.html").exists()
f.main(["pick", "hero", files[0]])
credits = json.loads(f.CREDITS.read_text())
assert credits[0]["slot"] == "hero" and credits[0]["author"] and credits[0]["licence"], credits
assert (f.IMG_DIR / "hero.jpg").exists()
f.main(["status"])
print("\nALL OK:", files)

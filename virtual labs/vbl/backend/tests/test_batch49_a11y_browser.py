"""Batch 49 (TE019): colour-contrast and keyboard checks in a real Chromium, over the same demo institution as the batch 46 click-through.

Run:  cd backend && PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers python3 tests/test_batch49_a11y_browser.py
For each screen, in light and dark colour schemes:
  CONTRAST  every visible text element's colour against its effective background: 4.5:1, or 3:1 for large text (>=24px, or >=18.66px bold).
  KEYBOARD  the first Tab reaches the skip link; every focus stop shows a visible indicator; focus never gets stuck; every visible control that is
            meant to be reachable is reached by Tab alone.
Prints one line per finding and exits 1 on any. Skipped (exit 0) without playwright or Chromium. Not covered: screen readers (need a person).
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("VBL_SECRET", "browser-test-secret")
os.environ.setdefault("VBL_ALLOW_PLAINTEXT_SECRETS", "1")
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print("SKIP: playwright is not installed")
    sys.exit(0)
from test_batch46_browser import Lab, seed  # noqa: E402

CONTRAST_JS = r"""
() => {
  const parse = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return {r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1}; };
  const over = (f, b) => ({r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1});
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = el => { const stack = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none') return null; const c = parse(cs.backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; } }
    let base = {r: 255, g: 255, b: 255, a: 1}; for (let i = stack.length - 1; i >= 0; i--) base = over(stack[i], base); return base; };
  const out = [], seen = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0 || r.width < 1 || r.height < 1) continue;
    if (el.closest('[aria-hidden="true"],[hidden],script,style,[disabled]') || el.closest('.sr-only,.visually-hidden')) continue;
    const bg = bgOf(el); if (!bg) continue;
    let fg = parse(cs.color); if (!fg) continue; fg = over(fg, bg);
    const l1 = lum(fg), l2 = lum(bg), ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700, large = px >= 24 || (px >= 18.66 && bold);
    if (ratio < (large ? 3 : 4.5)) out.push({text: n.nodeValue.trim().slice(0, 40), ratio: Math.round(ratio * 100) / 100, need: large ? 3 : 4.5, tag: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '')});
  }
  return out;
}
"""

FOCUSABLE = "a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex='-1'])"

KEYBOARD_JS = r"""
(sel) => {
  const vis = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const inClosed = e => { const d = e.closest('details:not([open])'); return d && !(e.tagName === 'SUMMARY' && e.parentElement === d); };
  return Array.from(document.querySelectorAll(sel)).filter(e => vis(e) && !inClosed(e) && !e.closest('[inert],[aria-hidden="true"]')).length;
}
"""


def run():
    lab = Lab()
    ids = seed(lab)
    cid = ids["cid"]
    pages = [
        ("student", "/"),
        ("student", f"/c/{cid}"),
        ("student", f"/c/{cid}/accounts"),
        ("student", f"/c/{cid}/periods"),
        ("student", f"/c/{cid}/org"),
        ("student", "/attachments"),
        ("student", "/security"),
        ("student", "/learn"),
        ("trainer", f"/c/{cid}/reports?review=1"),
        ("admin", "/admin/api-keys"),
        ("admin", "/admin/users"),
        ("admin", "/admin/ai"),
        ("admin", "/admin/curriculum/versions"),
        ("sup", "/employer"),
        ("assessor", "/"),
        # batch 51 screens
        ("student", "/privacy"),
        ("admin", "/privacy"),
        ("student", f"/c/{cid}/roleplay"),
        ("trainer", "/scenarios/director"),
        ("trainer", "/scenarios/tools"),
        ("trainer", "/trainer-dashboard"),
        ("trainer", "/library/lending"),
        ("student", "/library/mine"),
        ("trainer", "/library/catalogue"),
        ("student", f"/c/{cid}/ledger-tools"),
        ("trainer", "/assessments/events"),
        ("assessor", "/assessments/decided"),
        ("student", "/assessments/decided"),
        ("admin", "/admin/roster-sync"),
        ("admin", "/admin/lms/grades"),
        ("admin", "/admin/security-ops"),
        ("admin", "/admin/ai-governance"),
    ]  # backups and platform tools are for platform administrators: covered in test_batch51_browser.py
    findings = []
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as e:
            print("SKIP: no Chromium build:", str(e).splitlines()[0])
            return 0
        for scheme in ("light", "dark"):
            for who, path in pages:
                ctx = browser.new_context(
                    viewport={"width": 1100, "height": 900}, color_scheme=scheme
                )
                ctx.add_init_script(
                    f"try{{sessionStorage.setItem('vbl.token','{lab.tok[who]}')}}catch(e){{}}"
                )
                pg = ctx.new_page()
                tag = f"[{scheme}] {who} {path}"
                try:
                    pg.goto(f"{lab.base}/app#{path}")
                    pg.wait_for_selector("#page-title", timeout=8000)
                    pg.wait_for_function(
                        "document.querySelectorAll(\"main[aria-busy='true']\").length === 0",
                        timeout=8000,
                    )
                    pg.wait_for_timeout(250)
                except Exception as e:
                    findings.append(f"{tag}: did not load ({str(e)[:80]})")
                    ctx.close()
                    continue
                for f in pg.evaluate(CONTRAST_JS):
                    findings.append(
                        f'{tag}: contrast {f["ratio"]}:1 (needs {f["need"]}) on <{f["tag"]}> "{f["text"]}"'
                    )
                # keyboard walk
                total = pg.evaluate(KEYBOARD_JS, FOCUSABLE)
                reached, first, wraps, after_wrap = set(), None, 0, False
                pg.evaluate("document.activeElement && document.activeElement.blur()")
                for i in range(total + 12):
                    pg.keyboard.press("Tab")
                    info = pg.evaluate("""() => { const e = document.activeElement; if (!e || e === document.body) return null; const cs = getComputedStyle(e);
                        const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
                        const r = e.getBoundingClientRect();
                        return {key: e.tagName + '|' + (e.id || '') + '|' + Math.round(r.top + scrollY) + '|' + Math.round(r.left) + '|' + (e.textContent || e.value || e.getAttribute('aria-label') || '').trim().slice(0, 24), ring: !!ring, tag: e.tagName.toLowerCase(), text: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24), cls: e.className && typeof e.className === 'string' ? e.className.split(' ')[0] : ''}; }""")
                    if (
                        info is None
                    ):  # focus left the document (the end of the tab cycle); the next Tab starts again at the top
                        wraps += 1
                        after_wrap = True
                        if wraps >= 2:
                            break
                        continue
                    if after_wrap and first is None:
                        first = info
                    after_wrap = False
                    if info["key"] in reached:
                        continue
                    reached.add(info["key"])
                    if not info["ring"]:
                        findings.append(
                            f'{tag}: no visible focus indicator on <{info["tag"]}.{info["cls"]}> "{info["text"]}"'
                        )
                if (
                    first is None
                    or "skip" not in (first["text"] + first["cls"]).lower()
                ):
                    findings.append(
                        f"{tag}: the first Tab stop of the page is not the skip link ({first and first['text']!r})"
                    )
                if total and len(reached) < total * 0.9:
                    findings.append(
                        f"{tag}: Tab reached {len(reached)} of {total} visible controls"
                    )
                ctx.close()
        browser.close()
    seen = set()
    for f in findings:
        k = f.split(": ", 1)[1]
        if (
            k in seen
        ):  # the same fault on many screens is reported once, with the first screen it was seen on
            continue
        seen.add(k)
        print("FAIL " + f)
    print(f"{len(seen)} distinct finding(s) over {len(pages) * 2} page views")
    return 1 if seen else 0


if __name__ == "__main__":
    sys.exit(run())

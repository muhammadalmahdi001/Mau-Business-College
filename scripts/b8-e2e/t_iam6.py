import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ICT_ADMIN"); visit(pg,"/admin/ict-security-desk"); pg.get_by_role("tab",name="Unused accounts").click(); pg.wait_for_timeout(1200)
    calls=[]; pg.on("response",lambda r: calls.append(f"{r.status} {r.request.method} {r.url.split('/api')[-1][-40:]} {r.text()[:120] if r.status>=400 else ''}") if r.request.method!="GET" and "/api/" in r.url else None)
    pg.locator("main").get_by_role("button",name="Run the sweep").first.click(); pg.wait_for_timeout(1000)
    print("btns:",[b.inner_text()[:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-6:])
    for nm in ("Yes, run it","Yes","Confirm"):
        c=pg.locator("main").get_by_role("button",name=re.compile("^"+nm))
        if c.count(): c.first.click(); pg.wait_for_timeout(3500); break
    print("calls:",calls)
    m=pg.locator("main").inner_text(); i=m.find("SWP-2026-0002"); print(m[i:i+260].replace("\n"," | "))

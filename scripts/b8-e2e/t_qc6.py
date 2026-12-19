import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER"); visit(pg,"/admin/quality-compliance-desk"); pg.get_by_role("tab",name="Quality objectives").click(); pg.wait_for_timeout(1500)
    calls=[]; pg.on("response",lambda r: calls.append(f"{r.status} {r.request.method} {r.url.split('/api')[-1][-36:]} {r.text()[:90] if r.status>=400 else ''}") if r.request.method!="GET" and "/api/" in r.url else None)
    card=pg.locator("main div").filter(has_text="QO-2026-0003").filter(has=pg.get_by_role("button",name="Approve")).last
    card.get_by_role("button",name="Approve").first.click(); pg.wait_for_timeout(2500); print("calls:",calls)
    m=pg.locator("main").inner_text(); i=m.find("QO-2026-0003"); print(m[i:i+260].replace("\n"," | "))

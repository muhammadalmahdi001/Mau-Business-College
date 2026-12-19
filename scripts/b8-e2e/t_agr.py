import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,tab):
    visit(pg,"/admin/attachment-agreements-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(1200)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ATTACHMENT_OFFICER")
    go(pg,"Agreements"); print("agreements:",pg.locator("main").inner_text()[180:560].replace("\n"," | "))
    pg.locator("main").get_by_role("button",name="Edit terms").first.click(); pg.wait_for_timeout(600); print("terms labels:",[l.inner_text()[:28] for l in pg.locator("main label").all() if l.is_visible()],[b.inner_text()[:22] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-5:])
    rep("ATT-005 save terms",act(pg,"Save",tick=False,wait=2500))
    go(pg,"Logbook review"); rep("ATT-008 remind all",act(pg,"Remind all who are behind",fill=False,tick=False))
    rep("ATT-008 remind one",act(pg,"Send reminder",fill=False,tick=False))
    go(pg,"Outcomes"); calls=[]; pg.on("response",lambda r: calls.append(f"{r.status} {r.url.split('/api')[-1][-50:]}") if "/api/" in r.url and "outcome" in r.url.lower() else None)
    pg.get_by_label("Placements starting from").fill("2023-01-01"); pg.wait_for_timeout(1800); print("ATT-016 filter calls:",calls[-1:], pg.locator("main").inner_text()[220:520].replace("\n"," | "))
    with pg.expect_download(timeout=8000) as d: pg.locator("main").get_by_role("button",name="Download CSV").click()
    print("  csv:",d.value.suggested_filename)

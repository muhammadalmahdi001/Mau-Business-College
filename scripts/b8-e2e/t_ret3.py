import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/retention-desk")
    pg.get_by_role("tab",name="Past retention").click(); pg.wait_for_timeout(1200)
    print(pg.locator("main").inner_text()[180:620].replace("\n"," | "))
    cb=pg.locator("main input[type=checkbox]:visible"); print("checkboxes:",cb.count())
    if cb.count(): cb.first.check()
    pg.get_by_label("Why").fill("Closed more than 84 months ago and no complaint or claim is open; the retention period has ended.")
    rep("DPR-033/CNL-012 propose",act(pg,"Send for approval",fill=False,tick=False))
    pg.get_by_role("tab",name="Proposals").click(); pg.wait_for_timeout(1000); print("  proposals:",pg.locator("main").inner_text()[180:520].replace("\n"," | "))
    print("  btns:",[b.inner_text()[:24] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()][:8])

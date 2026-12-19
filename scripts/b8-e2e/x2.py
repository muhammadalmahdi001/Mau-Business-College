import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER")
    visit(pg,"/admin/quality-assurance-desk")
    pg.get_by_role("tab",name="Policy reviews").click(); pg.wait_for_timeout(1800)
    pg.get_by_label("Show").select_option(label="All policies"); pg.wait_for_timeout(1500)
    m=pg.locator("main").inner_text()
    i=m.find("Policy reviews",200); print(m[i:i+2600])
    print([b.inner_text()[:40] for b in pg.get_by_role("button").all() if b.is_visible()][-14:])

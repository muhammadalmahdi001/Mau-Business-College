import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER"); visit(pg,"/admin/quality-compliance-desk"); pg.get_by_role("tab",name="Quality objectives").click(); pg.wait_for_timeout(1500)
    m=pg.locator("main").inner_text(); i=m.find("Quality objectives",150); print(m[i:i+900].replace("\n"," | "))
    print([b.inner_text()[:26] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-8:])

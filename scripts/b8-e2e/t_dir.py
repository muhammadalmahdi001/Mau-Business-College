import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("PRINCIPAL"); visit(pg,"/admin/exec-department-spend"); pg.wait_for_timeout(1500)
    print("DIR-007:",pg.locator("main").inner_text()[120:900].replace("\n"," | "), pg.bad)
    print(" labels:",[l.inner_text()[:26] for l in pg.locator("main label").all() if l.is_visible()],[b.inner_text()[:24] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][:8])
    pg=s.ctx("QA_OFFICER"); visit(pg,"/admin/root-cause-analysis"); pg.wait_for_timeout(1200)
    print("QMS-018:",pg.locator("main").inner_text()[100:700].replace("\n"," | "), pg.bad)

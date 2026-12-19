import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("CAREER_OFFICER"); visit(pg,"/admin/data-sharing-desk"); pg.wait_for_timeout(1000)
    print("placements:",pg.locator("main").inner_text()[200:700].replace("\n"," | "))
    pg.locator("main").get_by_role("button",name="Student One").first.click(); pg.wait_for_timeout(1200)
    print("labels:",[l.inner_text()[:30] for l in pg.locator("main label").all() if l.is_visible()],[b.inner_text()[:26] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-8:])
    print(pg.locator("main").inner_text()[-600:].replace("\n"," | "))

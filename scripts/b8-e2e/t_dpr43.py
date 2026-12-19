import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("PRINCIPAL"); visit(pg,"/admin/breach-notification-assessment"); pg.wait_for_timeout(1200)
    m=pg.locator("main").inner_text(); i=m.find("OPEN ASSESSMENTS"); print(m[i:i+700].replace("\n"," | "))
    print([b.inner_text()[:26] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-8:])

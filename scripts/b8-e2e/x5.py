import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    S=Sess(p); pg=S.ctx("alumnus2@b4.test"); t=visit(pg,"/student/courses"); print(pg.url, pg.bad); print(pg.locator("main").inner_text()[:700].replace("\n"," | "))
    print([b.inner_text()[:40] for b in pg.locator("main").get_by_role("button").all()][:10])

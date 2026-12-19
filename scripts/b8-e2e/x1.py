import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER")
    visit(pg,"/admin/quality-assurance-desk")
    for tab in ["Policy reviews","Audit closure","Evidence register"]:
        pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(1500)
        main=pg.locator("main").inner_text() if pg.locator("main").count() else pg.inner_text("body")
        print("=====",tab,"\n",main[:1400].replace("\n\n","\n"))
        print("buttons:",[b.inner_text()[:40] for b in pg.get_by_role("button").all() if b.is_visible()][-14:])

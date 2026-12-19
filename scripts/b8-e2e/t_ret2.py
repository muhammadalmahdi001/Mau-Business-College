import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/retention-desk")
    pg.get_by_role("tab",name="Close cases").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Close case").first.click(); pg.wait_for_timeout(600)
    print("labels:",[l.inner_text()[:40] for l in pg.locator("main label").all() if l.is_visible()])
    rep("CNL-012 confirm",act(pg,"Yes, close and tell the student",tick=False))
    print(pg.locator("main").inner_text()[200:520].replace("\n"," | "))

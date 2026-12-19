import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/placement-completion-review")
    pg.get_by_role("tab",name="To review").click(); pg.wait_for_timeout(1200)
    m=pg.locator("main").inner_text(); print(m[m.find("To review"):][:700].replace("\n"," | "))
    print("btns:",[b.inner_text()[:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()])
    print("labels:",[l.inner_text()[:30] for l in pg.locator("main label").all() if l.is_visible()])

import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def bt(pg): return [b.inner_text().split("\n")[0][:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("PRINCIPAL"); visit(pg,"/admin/inspection-findings"); pg.get_by_role("tab",name="Needs a college response").click(); pg.wait_for_timeout(1200)
    print("principal btns:",bt(pg)[-6:]); pg.locator("main").get_by_role("button",name=re.compile("INSP-2026-001")).first.click(); pg.wait_for_timeout(1200)
    print("labels:",[l.inner_text()[:34] for l in pg.locator("main label").all() if l.is_visible()],bt(pg)[-6:])
    rep("RIN-011 respond",act(pg,re.compile("Submit|Send"),tick=False,wait=3000))
    pg=s.ctx("ICT_ADMIN"); visit(pg,"/admin/command-injection-review"); pg.wait_for_timeout(800)
    print("scan items btns:",bt(pg)[-6:])
    pg.locator("main").get_by_role("button",name=re.compile("Review|Open|Details|Decide")).first.click(); pg.wait_for_timeout(1000)
    print("review labels:",[l.inner_text()[:34] for l in pg.locator("main label").all() if l.is_visible()],bt(pg)[-6:])

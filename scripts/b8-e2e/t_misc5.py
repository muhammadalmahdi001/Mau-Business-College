import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def bt(pg): return [b.inner_text().split("\n")[0][:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p)
    ins=s.ctx("REGULATORY_INSPECTOR"); visit(ins,"/admin/inspection-findings"); ins.wait_for_timeout(800)
    m=ins.locator("main").inner_text(); i=m.find("INSP-2026-001"); print("finding row:",m[i:i+200].replace("\n"," | "))
    pg=s.ctx("ICT_ADMIN"); visit(pg,"/admin/command-injection-review"); pg.wait_for_timeout(3000)
    print("btns:",bt(pg)[:8])
    pg.locator("main button.underline").first.click(); pg.wait_for_timeout(1000)
    print("review labels:",[l.inner_text()[:34] for l in pg.locator("main label").all() if l.is_visible()],bt(pg)[-6:])

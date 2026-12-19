import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def lab(pg): return [l.inner_text().split("\n")[0][:26] for l in pg.locator("main label").all() if l.is_visible()]
def bt(pg): return [b.inner_text().split("\n")[0][:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-8:]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); visit(pg,"/admin/data-protection-desk")
    for opener,sub in [("Assess a supplier","Save"),("Propose a subprocessor","Send"),("Record an agreement","Save")]:
        visit(pg,"/admin/data-protection-desk"); pg.get_by_role("tab",name="Suppliers").click(); pg.wait_for_timeout(900)
        pg.locator("main").get_by_role("button",name=opener).click(); pg.wait_for_timeout(500)
        print("##",opener,lab(pg),bt(pg))

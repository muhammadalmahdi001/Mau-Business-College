import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def labels(pg): return [l.inner_text().split("\n")[0][:28] for l in pg.locator("main label").all() if l.is_visible()]
def btns(pg): return [b.inner_text().split("\n")[0][:30] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-9:]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); visit(pg,"/admin/data-protection-desk")
    pg.get_by_role("tab",name="Lawful basis").click(); pg.wait_for_timeout(1000)
    pg.locator("main").get_by_role("button",name="Register an activity").click(); pg.wait_for_timeout(600); print("register form:",labels(pg),btns(pg))
    rep("DPR-004 register",act(pg,"Save",tick=False)) if pg.locator("main").get_by_role("button",name=re.compile("^Save")).count() else print("no Save")
    visit(pg,"/admin/data-protection-desk"); pg.get_by_role("tab",name="Lawful basis").click(); pg.wait_for_timeout(900)
    rep("DPR-004 remind",act(pg,"Remind owners of reviews",fill=False,tick=False))
    pg.locator("main").get_by_role("button",name="Check whether a purpose is all").click(); pg.wait_for_timeout(600); print("purpose form:",labels(pg),btns(pg))

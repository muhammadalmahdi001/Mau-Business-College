import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def lab(pg): return [l.inner_text().split("\n")[0][:26] for l in pg.locator("main label").all() if l.is_visible()]
def bt(pg): return [b.inner_text().split("\n")[0][:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-8:]
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER")
    for tab,op in [("Quality objectives","Set an objective"),("Regulatory calendar","Add an obligation"),("Online service incidents","Log an incident")]:
        visit(pg,"/admin/quality-compliance-desk"); pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(900)
        pg.locator("main").get_by_role("button",name=op).first.click(); pg.wait_for_timeout(500); print("##",tab,lab(pg),bt(pg))

import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER"); visit(pg,"/admin/quality-compliance-desk"); pg.get_by_role("tab",name="Quality objectives").click(); pg.wait_for_timeout(900)
    pg.locator("main").get_by_role("button",name="Set an objective").first.click(); pg.wait_for_timeout(500)
    pg.wait_for_timeout(2500); o=pg.get_by_label("Owner",exact=True); print("owner options:",o.locator("option").all_inner_texts()[:8])
    print("other selects:",[ (e.evaluate("e=>Array.from(e.options).map(o=>o.text).slice(0,4).join('/')")) for e in pg.locator("main select:visible").all()])

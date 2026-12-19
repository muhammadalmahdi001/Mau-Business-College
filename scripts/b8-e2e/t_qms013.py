import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("QA_OFFICER")
    t=visit(pg,"/admin/quality-assurance-desk")
    print("tabs:",[x.inner_text() for x in pg.get_by_role("tab").all()][:20])
    pg.get_by_role("tab",name=re.compile("results",re.I)).first.click(); pg.wait_for_timeout(1200)
    sel=pg.get_by_label(re.compile("Assessment to check"))
    opts=sel.locator("option").all_inner_texts(); print("options:",opts[:6])
    sel.select_option(index=1); pg.wait_for_timeout(1500)
    btn=pg.get_by_role("button",name="Run the checks now"); print("run button visible:",btn.count())
    btn.click(); pg.wait_for_timeout(2500)
    body=pg.inner_text("body"); print("finished msg:", "Check finished" in body, "| latest:", "(latest)" in body, "| bad:",pg.bad, "| errs:",pg.errs)
    pg.screenshot(path="/home/claude/shots/qms013.png")

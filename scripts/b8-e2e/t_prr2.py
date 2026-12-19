import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); fo=s.ctx("FINANCE_OFFICER"); visit(fo,"/admin/programme-resource-requests"); fo.get_by_role("tab",name="Needs my action").click(); fo.wait_for_timeout(1200)
    fo.locator("main").get_by_role("button",name="PR-2026-0001").click(); fo.wait_for_timeout(1200)
    print("labels:",[l.inner_text()[:30] for l in fo.locator("main label").all() if l.is_visible()]); print("btns:",[b.inner_text()[:28] for b in fo.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()][-8:])
    rep("finance decide",act(fo,"Endorse (Finance)",tick=False,wait=3000))
    m=fo.locator("main").inner_text(); i=m.find("PR-2026-0001"); print(m[i:i+300].replace("\n"," | "))

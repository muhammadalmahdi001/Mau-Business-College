import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pa=s.ctx("PRINCIPAL"); visit(pa,"/admin/retention-desk")
    pa.get_by_role("tab",name="Counselling proposals").click(); pa.wait_for_timeout(1200)
    rep("DPR-033 approve",act(pa,"Approve disposal",fill=False,tick=False,wait=3000))
    rep("DPR-033 confirm",act(pa,"Yes, approve",fill=False,tick=False,wait=3000))
    print("  after:",pa.locator("main").inner_text()[300:700].replace("\n"," | "))
    print("  btns:",[b.inner_text()[:26] for b in pa.locator("main").get_by_role("button").all() if b.is_visible()][:6])

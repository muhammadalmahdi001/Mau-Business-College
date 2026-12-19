import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def bt(pg): return [b.inner_text().split("\n")[0][:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p); fo=s.ctx("FINANCE_OFFICER"); visit(fo,"/admin/scholarship-committee"); fo.get_by_role("tab",name="Applications").click(); fo.wait_for_timeout(1000)
    fo.get_by_label("Opportunity").select_option(index=1); fo.wait_for_timeout(1500)
    fo.locator("main").get_by_role("button",name="Student One").first.click(); fo.wait_for_timeout(1000)
    print("labels:",[l.inner_text()[:34] for l in fo.locator("main label").all() if l.is_visible()],bt(fo)[-6:])
    fo.get_by_label("Decision note").fill("B8 browser test: household need is highest in this group and attendance is good.")
    fo.get_by_label(re.compile("Amount to award")).fill("20000")
    rep("STD-017 shortlist",act(fo,"Shortlist",fill=False,tick=False,wait=2500))
    fo.locator("main").get_by_role("button",name="Student One").first.click(); fo.wait_for_timeout(800)
    fo.get_by_label("Decision note").fill("B8 browser test: household need is highest in this group and attendance is good.")
    fo.get_by_label(re.compile("Amount to award")).fill("20000")
    rep("STD-017 award",act(fo,"Award",fill=False,tick=False,exact=True,wait=3000))
    m=fo.locator("main").inner_text(); i=m.find("Rank"); print(m[i:i+260].replace("\n"," | "))

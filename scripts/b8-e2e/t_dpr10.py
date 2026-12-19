import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); visit(pg,"/admin/data-protection-desk"); pg.get_by_role("tab",name="Retention and deletion").click(); pg.wait_for_timeout(1000)
    pg.locator("main").get_by_role("button",name="Do this review").first.click(); pg.wait_for_timeout(500)
    rep("DPR-031 review",act(pg,"Complete review",over={"What you checked":"Checked the retention rule against current records; nothing is held past the period."},tick=False,wait=2500))
    print(" msg:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("completed|recorded|review",l,re.I)][:4])

import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def bt(pg): return [b.inner_text().split("\n")[0][:28] for b in pg.locator("main").get_by_role("button").all() if b.is_visible() and b.inner_text().strip()]
with sync_playwright() as p:
    s=Sess(p)
    ins=s.ctx("REGULATORY_INSPECTOR"); visit(ins,"/admin/inspection-findings"); ins.get_by_role("tab",name="Needs the inspector").click(); ins.wait_for_timeout(1200)
    ins.locator("main").get_by_role("button",name=re.compile("INSP-2026-001")).first.click(); ins.wait_for_timeout(1000)
    rep("RIN accept",act(ins,"Accept the response",tick=False,wait=3000))
    ins.get_by_role("tab",name="All findings").click(); ins.wait_for_timeout(1000); print("  status:",[l for l in ins.locator("main").inner_text().split("\n") if "INSP-2026-001" in l or re.search("ACCEPTED|CLOSED|RESPONSE",l)][:3])
    pg=s.ctx("ICT_ADMIN"); visit(pg,"/admin/command-injection-review"); pg.wait_for_timeout(3000)
    pg.locator("main").get_by_role("button",name=re.compile("^lib/")).first.click(); pg.wait_for_timeout(1000)
    print("review labels:",[l.inner_text()[:34] for l in pg.locator("main label").all() if l.is_visible()],bt(pg)[-6:])

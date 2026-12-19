import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/attachment-assurance-desk")
    pg.on("response",lambda r: print("RESP",r.status,r.text()[:120]) if r.request.method=="POST" and "/assessments" in r.url else None)
    pg.get_by_role("tab",name="Workplace assessments").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Schedule an assessment").click(); pg.wait_for_timeout(500)
    autofill(pg,over={"Type":"Observation","Date":(date.today()+timedelta(days=6)).isoformat()}); submit(pg,"Schedule",wait=2500)
    pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/counselling-casework-desk")
    pg.get_by_role("tab",name="Closing cases").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Record contact or close").first.click(); pg.wait_for_timeout(500)
    autofill(pg); [c.check() for c in pg.locator("main input[type=checkbox]:visible").all()]
    print("CNL-008 close:",submit(pg,"Close the case",wait=2800))
    t=pg.locator("main").inner_text(); print("  ",[l for l in t.split("\n") if re.search("closed|verif|second|different",l,re.I)][:5])

    pg.get_by_role("tab",name="Closing cases").click(); pg.wait_for_timeout(800)

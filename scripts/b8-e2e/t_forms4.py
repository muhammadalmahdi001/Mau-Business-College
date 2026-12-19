import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/attachment-assurance-desk")
    pg.get_by_role("tab",name="Workplace assessments").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Schedule an assessment").click(); pg.wait_for_timeout(500)
    print("types:",pg.get_by_label("Type",exact=True).locator("option").all_inner_texts())
    autofill(pg,over={"Type":"Mid","Date":(date.today()+timedelta(days=6)).isoformat()})
    print("ATT-014",submit(pg,"Schedule",wait=3000)); t=pg.locator("main").inner_text(); print("  scheduled shown:",bool(re.search("SCHEDULED|Scheduled",t)), "| mid shown:",bool(re.search("Mid",t)))
    # trainer page
    pg=s.ctx("TRAINER"); visit(pg,"/trainer/workplace-assessments"); print("trainer page text:",pg.locator("main").inner_text()[:300].replace("\n"," | "), pg.bad)
    # CNL-008
    pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/counselling-casework-desk")
    pg.get_by_role("tab",name="Closing cases").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Record contact or close").first.click(); pg.wait_for_timeout(500)
    autofill(pg); r=submit(pg,"Close the case",wait=2800); print("CNL-008 close:",r)
    t=pg.locator("main").inner_text(); print("  ",[l for l in t.split("\n") if re.search("clos|verif|second|different|waiting",l,re.I)][:5])

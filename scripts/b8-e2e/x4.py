import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def dump(pg,title):
    lb=[]
    for l in pg.locator("main label").all():
        if l.is_visible():
            lb.append(l.inner_text()[:32].replace("\n"," "))
    bt=[b.inner_text()[:34] for b in pg.locator("main").get_by_role("button").all() if b.is_visible()]
    print(f"[{title}] labels={lb}\n    buttons={bt}")
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/attachment-assurance-desk")
    pg.get_by_role("tab",name="Follow-ups").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Add a follow-up").click(); pg.wait_for_timeout(600); dump(pg,"ATT-011 add follow-up")
    pg.get_by_role("tab",name="Workplace assessments").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Schedule an assessment").click(); pg.wait_for_timeout(600); dump(pg,"ATT-014 schedule")
    pg=s.ctx("EXAMINATION_OFFICER"); visit(pg,"/admin/assessment-bodies-desk")
    pg.get_by_role("button",name="Register a candidate").click(); pg.wait_for_timeout(600); dump(pg,"TVC-017 candidate")
    pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/counselling-casework-desk")
    pg.get_by_role("tab",name="Closing cases").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Record contact or close").first.click(); pg.wait_for_timeout(600); dump(pg,"CNL-008 close")
    pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/wellbeing-reporting-desk")
    dump(pg,"CNL-009 stats"); print(pg.locator("main").inner_text()[:700].replace("\n"," | "))
    pg.get_by_role("tab",name="Report pack").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Prepare a report").click(); pg.wait_for_timeout(600); dump(pg,"CNL-010 report")

import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR"); visit(pg,"/admin/breach-notification-assessment"); pg.get_by_role("tab",name="Assess an incident").click(); pg.wait_for_timeout(1500)
    print("fields:",[ (e.evaluate("e=>e.tagName+':'+(e.type||'')"), (e.get_attribute('aria-label') or e.get_attribute('placeholder') or '')[:20]) for e in pg.locator("main input:visible, main select:visible, main textarea:visible").all()][:16])
    autofill(pg,over={"Title":"B8 mis-sent results email","What happened":"A results email with names and marks was sent to the wrong class list for about ten minutes.","Discovered at":(date.today()-timedelta(days=1)).isoformat()+"T09:00","Contact":"dpo@college.example"}); blind_fill(pg)
    pg.locator("main input[placeholder^='Applicants']").fill("Students")
    for n in pg.locator("main input[type=number]:visible").all(): n.fill("120")
    rep("DPR-042 score",act(pg,"Score and save",fill=False,tick=True,wait=3000))
    pg.get_by_role("tab",name="Assessments").click(); pg.wait_for_timeout(1200); print("  list:",pg.locator("main").inner_text()[160:640].replace("\n"," | "))

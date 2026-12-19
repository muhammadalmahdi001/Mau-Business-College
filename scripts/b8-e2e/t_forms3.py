import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/attachment-assurance-desk")
    def cap(r):
        if r.request.method=="POST" and "/assessments" in r.url:
            print("REQ",r.request.post_data,"\nRESP",r.status,r.text()[:300])
    pg.on("response",cap)
    pg.get_by_role("tab",name="Workplace assessments").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Schedule an assessment").click(); pg.wait_for_timeout(500)
    print(autofill(pg,over={"Date":(date.today()+timedelta(days=5)).isoformat()}))
    print(submit(pg,"Schedule",wait=2500))
    print("TEXT:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("must|cannot|choose|already|date|past",l,re.I)][:5])
    pg=s.ctx("EXAMINATION_OFFICER"); visit(pg,"/admin/assessment-bodies-desk")
    pg.get_by_role("button",name="Register a candidate").click(); pg.wait_for_timeout(500)
    autofill(pg,over={"Registration number":"B8-REG-"+str(int(time.time()))[-6:],"Level":"5"})
    print("TVC-017",submit(pg,"Register",wait=3000)); print("   listed:","B8-REG-" in pg.inner_text("main"))

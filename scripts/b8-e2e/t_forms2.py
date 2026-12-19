import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def tail(pg,key,n=420):
    m=pg.locator("main").inner_text(); i=m.rfind(key); return m[max(0,i-60):i+n].replace("\n"," | ")
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/attachment-assurance-desk")
    pg.get_by_role("tab",name="Workplace assessments").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Schedule an assessment").click(); pg.wait_for_timeout(500)
    autofill(pg,over={"Date":(date.today()+timedelta(days=5)).isoformat(),"Where":"On site"})
    r=submit(pg,"Schedule",wait=3000); print("ATT-014",r); print("  msg:",tail(pg,"Minutes",500))
    pg=s.ctx("EXAMINATION_OFFICER"); visit(pg,"/admin/assessment-bodies-desk")
    pg.get_by_role("button",name="Register a candidate").click(); pg.wait_for_timeout(500)
    print("TVC-017 labels:",[l.inner_text()[:30] for l in pg.locator("main label").all() if l.is_visible()])
    f=autofill(pg,over={"Registration number":"B8-REG-"+str(int(time.time()))[-6:]}); print(f)
    print("  vals:",[ (x.get_attribute("type"), x.input_value()[:25]) for x in pg.locator("main input:visible").all()])
    print("  hint:",tail(pg,"Register",300))
    pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/wellbeing-reporting-desk")
    pg.get_by_role("tab",name="Report pack").click(); pg.wait_for_timeout(1000)
    pg.get_by_role("button",name="Prepare a report").click(); pg.wait_for_timeout(500)
    ops=pg.get_by_label("Period (must be finished)").locator("option").all_inner_texts(); print("periods:",ops)
    for i in range(1,len(ops)):
        pg.get_by_label("Period (must be finished)").select_option(index=i)
        pg.get_by_label("Summary for leadership").fill("B8 browser test summary: demand steady, wait times within target, no resourcing gaps this period.")
        r=submit(pg,"Create the report",wait=2500); print("CNL-010 period",ops[i],r)
        if "409" not in str(r) and "DISABLED" not in str(r): break
    print("  body:",[l for l in pg.inner_text("main").split("\n") if re.search("already|prepared|awaiting|approve",l,re.I)][:4])

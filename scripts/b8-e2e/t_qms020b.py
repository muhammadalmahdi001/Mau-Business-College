import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
res={}
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("AUDITOR")
    visit(pg,"/admin/quality-assurance-desk")
    pg.get_by_role("tab",name="Policy reviews").click(); pg.wait_for_timeout(1500)
    pg.get_by_label("Show").select_option(label="All policies"); pg.wait_for_timeout(1200)
    pg.get_by_label("Outcome").select_option(index=[i for i,o in enumerate(pg.get_by_label("Outcome").locator("option").all_inner_texts()) if "keep" in o][0])
    pg.get_by_label(re.compile("What you checked and found")).fill("Read the full policy against TVETS 05:2023 and the current discipline cases; wording still matches practice.")
    pg.get_by_label("Trainers").check()
    btn=pg.get_by_role("button",name="Complete review"); print("disabled:",btn.is_disabled())
    m=pg.inner_text("main"); i=m.find("Complete review"); print("HINT:",m[i-250:i+160].replace("\n"," | "))
    print("outcome val:",pg.get_by_label("Outcome").input_value(), "| trainers checked:",pg.get_by_label("Trainers").is_checked())
    btn.click(); pg.wait_for_timeout(2200)
    b=pg.inner_text("main"); print(b[b.find("B7 Student")-50:b.find("B7 Student")+700])
    res["QMS-020 review completed"]=bool(re.search("Review recorded|completed|Review complete",b)); print(res,pg.bad,pg.errs)

import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/data-sharing-desk"); pg.wait_for_timeout(1000)
    pg.locator("main").get_by_role("button",name=re.compile("Student One")).nth(1).click(); pg.wait_for_timeout(1000)
    end="2027-03-25"
    pg.get_by_label(re.compile("Sharing ends on")).fill(end)
    rep("EMP-011 authorise",act(pg,"Authorise sharing",fill=False,tick=True,wait=3000))
    print("  desk now:",[l for l in pg.locator("main").inner_text().split("\n") if re.search("SHARING SOMETHING|Contact|authoris",l,re.I)][:3])
    pe=s.ctx("EMPLOYER"); visit(pe,"/employer/trainees"); print("employer trainees:",pe.locator("main").inner_text()[160:700].replace("\n"," | "), pe.bad)

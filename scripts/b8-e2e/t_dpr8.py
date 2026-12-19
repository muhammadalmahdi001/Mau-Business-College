import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
def go(pg,opener):
    visit(pg,"/admin/data-protection-desk"); pg.get_by_role("tab",name="Suppliers").click(); pg.wait_for_timeout(900)
    pg.locator("main").get_by_role("button",name=opener).first.click(); pg.wait_for_timeout(500)
with sync_playwright() as p:
    s=Sess(p); pg=s.ctx("REGISTRAR")
    go(pg,"Assess a supplier"); rep("DPR-045 assess",act(pg,"Save assessment",over={"Name":"B8 Cloud Backup Ltd","What they do":"Offsite backups of the student register","Country":"Ireland"},wait=3000))
    print("  list:",[l for l in pg.locator("main").inner_text().split("\n") if "B8 Cloud" in l or "RISK" in l][:3])
    go(pg,"Propose a subprocessor"); rep("DPR-047 propose",act(pg,"Propose",over={"Name":"B8 Mail Relay","What it does":"Sends system emails","Country":"Kenya"},wait=3000))
    go(pg,"Record an agreement"); rep("DPR-046 agreement",act(pg,"Save agreement",over={"Breach notice hours":"48"},wait=3000))
    m=pg.locator("main").inner_text(); print("  after:",m[m.find("Suppliers")+10:][:500].replace("\n"," | "))

import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
out=[]
def tryclick(pg,row,btn,why=""):
    before=set(pg.inner_text("main").split("\n")); pg.bad.clear()
    try:
        btn.click(timeout=5000); pg.wait_for_timeout(2200)
    except Exception as e:
        out.append((row,why,"CLICK FAIL",str(e)[:80])); return
    after=[l for l in pg.inner_text("main").split("\n") if l not in before and l.strip()]
    out.append((row,why,"bad="+str(pg.bad[:2]),"new:"+" | ".join(after[:3])[:160]))
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("ATTACHMENT_OFFICER"); visit(pg,"/admin/attachment-assurance-desk")
    pg.get_by_role("tab",name="Employer verification").click(); pg.wait_for_timeout(1200)
    tryclick(pg,"ATT-003",pg.get_by_role("button",name="Run the checks").first,"run checks on employer")
    tryclick(pg,"ATT-003",pg.get_by_role("button",name="Check for expiries now"),"expiry sweep")
    pg.get_by_role("tab",name="Supervisor reports").click(); pg.wait_for_timeout(1200)
    tryclick(pg,"ATT-010",pg.get_by_role("button",name="Remind every late supervisor"),"chase all")
    tryclick(pg,"ATT-010",pg.get_by_role("button",name="Remind supervisor").first,"chase one")
    pg.get_by_role("tab",name="Follow-ups").click(); pg.wait_for_timeout(1200)
    tryclick(pg,"ATT-011",pg.get_by_role("button",name="Pull in open visit and incident actions"),"pull actions")
    tryclick(pg,"ATT-012",pg.get_by_role("button",name="Escalate what is overdue"),"escalate")
    pg.get_by_role("tab",name="Workplace assessments").click(); pg.wait_for_timeout(1200)
    tryclick(pg,"ATT-014",pg.get_by_role("button",name="Mark past sessions with no result as missed"),"mark missed")
    pg.get_by_role("tab",name="Expiry watch").click(); pg.wait_for_timeout(1200)
    tryclick(pg,"ATT-003",pg.get_by_role("button",name="Send the list to attachment officers"),"send expiry list")
    pg=s.ctx("EXAMINATION_OFFICER"); visit(pg,"/admin/assessment-bodies-desk")
    pg.get_by_role("tab",name="Licence watch").click(); pg.wait_for_timeout(1200)
    tryclick(pg,"TVC-017",pg.get_by_role("button",name="Remind assessors"),"remind assessors")
    pg=s.ctx("REGISTRAR"); visit(pg,"/admin/odel-standards-desk")
    pg.get_by_role("tab",name="Standards mapping").click(); pg.wait_for_timeout(1200)
    tryclick(pg,"TVC-030",pg.get_by_role("button",name="History").first,"standard history")
    pg.get_by_role("tab",name="ODeL monitoring").click(); pg.wait_for_timeout(1500)
    per=pg.get_by_label("Period"); opts=per.locator("option").all_inner_texts(); print("periods:",opts[:5])
    if len(opts)>1: per.select_option(index=len(opts)-1); pg.wait_for_timeout(1800)
    m=pg.locator("main").inner_text(); out.append(("TVC-028","period changed","bad="+str(pg.bad[:2]),m[m.find("Period"):][:300].replace("\n"," | ")))
    pg=s.ctx("COUNSELLOR"); visit(pg,"/admin/wellbeing-reporting-desk")
    m=pg.locator("main").inner_text(); out.append(("CNL-009","stats default","bad="+str(pg.bad[:2]),m[m.find("From")-300:m.find("From")+400].replace("\n"," | ")))
for o in out: print(o)

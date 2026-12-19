import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
with sync_playwright() as p:
    s=Sess(p)
    pg=s.ctx("AUDITOR"); visit(pg,"/admin/control-testing"); pg.get_by_role("tab",name="Plan a test").click(); pg.wait_for_timeout(1200)
    rep("AUD-011 plan",act(pg,"Plan the test",over={"Control being tested":"B8 fee receipts are matched to bank deposits","Population":"400","Sample size":"40","Tolerable exceptions":"1","Period from":(date.today()-timedelta(days=120)).isoformat(),"Period to":(date.today()-timedelta(days=30)).isoformat()},tick=False,wait=3000))
    pg.get_by_role("tab",name="Tests").click(); pg.wait_for_timeout(1200); print("  tests:",pg.locator("main").inner_text()[160:520].replace("\n"," | "))
    pg=s.ctx("REGULATORY_INSPECTOR"); visit(pg,"/admin/inspection-findings"); pg.get_by_role("tab",name="Issue a finding").click(); pg.wait_for_timeout(1200)
    rep("RIN-010 issue",act(pg,"Issue the finding",over={"Inspection reference":"B8-INSP-2026-01","Title":"B8 assessment records not signed","Response due":(date.today()+timedelta(days=30)).isoformat()},tick=False,wait=3000))
    pg.get_by_role("tab",name="All findings").click(); pg.wait_for_timeout(1200); print("  findings:",pg.locator("main").inner_text()[160:520].replace("\n"," | "))
    pg=s.ctx("ICT_ADMIN"); visit(pg,"/admin/command-injection-review"); rep("SCR-010 scan",act(pg,"Run the first scan",fill=False,tick=False,wait=9000))
    print("  scan:",pg.locator("main").inner_text()[150:520].replace("\n"," | "))

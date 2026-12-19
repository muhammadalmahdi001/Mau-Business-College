import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
pages=[("COUNSELLOR","/admin/counselling-casework-desk"),("COUNSELLOR","/admin/wellbeing-reporting-desk"),("ATTACHMENT_OFFICER","/admin/attachment-assurance-desk"),("TRAINER","/trainer/workplace-assessments"),("EXAMINATION_OFFICER","/admin/assessment-bodies-desk"),("REGISTRAR","/admin/odel-standards-desk"),("PRINCIPAL","/admin/finance-access-desk")]
SKIP=re.compile(r"^(Sign out|All devices|🌙|🔔|$)|\n")
with sync_playwright() as p:
    s=Sess(p)
    for role,path in pages:
        pg=s.ctx(role); t=visit(pg,path)
        print("\n#####",role,path,"->",pg.url.replace(BASE,""),"bad",pg.bad[:2])
        tabs=[x.inner_text() for x in pg.get_by_role("tab").all()]; print("tabs:",tabs)
        for tab in (tabs or [None]):
            if tab: pg.get_by_role("tab",name=tab).click(); pg.wait_for_timeout(1300)
            bt=[b.inner_text() for b in pg.locator("main").get_by_role("button").all() if b.is_visible()]
            lb=[l.inner_text()[:28] for l in pg.locator("main label").all() if l.is_visible()]
            print(" [",tab,"] buttons:",bt[:8],"| labels:",lb[:7],"| bad:",pg.bad[:2])

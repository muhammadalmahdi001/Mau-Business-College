import sys; sys.path.insert(0,'/home/claude/e2e')
from h import *
pages=[("QA_OFFICER","/admin/quality-assurance-desk"),("QA_OFFICER","/admin/counselling-casework-desk"),("ATTACHMENT_OFFICER","/admin/attachment-assurance-desk"),("ATTACHMENT_OFFICER","/trainer/workplace-assessments"),("EXAMINATION_OFFICER","/admin/assessment-bodies-desk"),("EXAMINATION_OFFICER","/admin/odel-standards-desk"),("PRINCIPAL","/admin/finance-access-desk"),("QA_OFFICER","/admin/wellbeing-reporting-desk")]
with sync_playwright() as p:
    s=Sess(p)
    for role,path in pages:
        pg=s.ctx(role); t=visit(pg,path,path.strip('/').replace('/','_')+"_"+role)
        print(role,path,"| len",len(t),"| url",pg.url.replace(BASE,""),"| bad",pg.bad[:3],"| errs",pg.errs[:2]); print("   ",t[:160].replace("\n"," / "))

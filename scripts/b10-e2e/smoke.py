import sys; import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from h import *
with sync_playwright() as p:
    s=Sess(p)
    for role in ["REGISTRAR","DEPARTMENT_HEAD","PROGRAMME_COORDINATOR","TRAINER","EMPLOYER"]:
        pg=s.ctx(role)
        print(role, "login ok")
    pg=s.ctx("REGISTRAR")
    t=visit(pg,"/admin/records",name="smoke")
    print(t[:200].replace("\n"," | "), pg.errs[:2], pg.bad[:2])

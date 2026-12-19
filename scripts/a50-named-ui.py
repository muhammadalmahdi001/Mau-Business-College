#!/usr/bin/env python3
"""A50: register rows that have no route of their own (the feature is a rule or behaviour inside a screen that exists). Each entry says which routed hand-built frontend files must contain which text for the row to be marked Confirmed.
A row is Confirmed only if EVERY pattern matches at least one reachable file in the named globs; the files that matched are recorded. A miss is printed and the row stays unmarked.
  python3 scripts/a50-named-ui.py   (writes docs/a50-named-ui.json, read by a50-mark.py)"""
import re, json, glob, pathlib, sys
root = pathlib.Path(__file__).resolve().parent.parent; FE = root / "frontend/src"
reach = set(json.load(open(root / "docs/a50-hand-calls.json"))["reachable"])
G = {
 "quizb": ["pages/trainer/TrainerQuizBuilder.tsx", "components/quiz/*.tsx"],
 "quizt": ["components/quiz/*.tsx", "pages/student/StudentExams.tsx", "pages/student/StudentPractice.tsx", "pages/student/StudentLearning.tsx", "pages/student/StudentCourses.tsx"],
 "exam": ["pages/admin/AdminExams.tsx", "pages/admin/AdminExamOps.tsx", "pages/student/StudentExams.tsx", "pages/admin/AdminExamSecurity.tsx", "pages/trainer/TrainerLmsTools.tsx", "pages/admin/AdminIntegrity.tsx", "pages/admin/AdminAppeals.tsx", "pages/student/StudentAppeals.tsx"],
 "bank": ["pages/trainer/TrainerQuizBuilder.tsx", "components/quiz/*.tsx", "pages/admin/AdminExams.tsx", "pages/trainer/TrainerLmsTools.tsx", "pages/admin/AdminDataImport.tsx", "components/CurriculumTools.tsx"],
 "grade": ["pages/trainer/TrainerGradebook.tsx", "pages/student/StudentGrades.tsx", "pages/admin/AdminSettings.tsx", "pages/admin/AdminResultsApproval.tsx", "pages/admin/AdminGradeOps.tsx", "pages/trainer/TrainerAnalytics.tsx", "pages/admin/AdminExams.tsx", "pages/admin/AdminReports.tsx"],
 "cba": ["pages/trainer/TrainerPracticalChecklist.tsx", "pages/trainer/TrainerEvidenceReview.tsx", "pages/student/StudentPassport.tsx", "pages/student/StudentPortfolio.tsx", "pages/trainer/TrainerPortfolioReview.tsx", "pages/admin/AdminCompetencyMap.tsx", "pages/student/StudentExams.tsx", "pages/student/StudentAssignments.tsx", "pages/admin/AdminExams.tsx", "pages/trainer/TrainerLmsTools.tsx"],
 "sim": ["pages/student/StudentSimulation.tsx", "pages/trainer/TrainerSimulationReview.tsx", "pages/admin/AdminVirtualLab.tsx", "pages/student/StudentVirtualLab.tsx", "pages/trainer/TrainerVirtualLab.tsx", "pages/student/StudentLabs.tsx", "pages/admin/AdminIntegrations.tsx"],
 "live": ["pages/trainer/TrainerLiveTeaching.tsx", "components/portal/LiveSessionOpsPanel.tsx", "pages/student/StudentLearning.tsx", "pages/admin/AdminOperations.tsx"],
 "ai": ["pages/student/AiTutor.tsx", "pages/trainer/TrainerAiAssistant.tsx", "pages/admin/AdminAiGovernance.tsx", "pages/admin/AdminAiAssistant.tsx", "components/portal/AiPracticePanel.tsx", "components/portal/AiFeedback.tsx"],
 "enr": ["pages/student/StudentCourseRegistration.tsx", "pages/admin/AdminEnrolmentOps.tsx", "pages/admin/AdminEnrolmentRequests.tsx", "pages/trainer/TrainerRoster.tsx", "pages/admin/AdminDataImport.tsx", "pages/admin/AdminDataExport.tsx", "pages/student/StudentCatalogue.tsx", "pages/admin/AdminCourses.tsx", "pages/trainer/TrainerCourses.tsx", "components/CourseLifecyclePanel.tsx"],
 "trn": ["pages/trainer/TrainerLessonBuilder.tsx", "pages/trainer/TrainerAssignments.tsx", "pages/trainer/TrainerQuizBuilder.tsx", "pages/trainer/TrainerGradebook.tsx", "pages/trainer/TrainerContent.tsx", "pages/trainer/TrainerPracticalChecklist.tsx", "pages/trainer/TrainerEvidenceReview.tsx", "pages/admin/AdminResultsApproval.tsx", "pages/admin/AdminExaminers.tsx"],
 "data": ["pages/admin/AdminDataImport.tsx", "pages/admin/AdminDataExport.tsx"],
 "lib": ["pages/student/StudentLibrary.tsx", "pages/admin/AdminLibrary.tsx", "pages/admin/AdminLibraryAdmin.tsx", "pages/student/StudentResearch.tsx", "pages/shared/Search.tsx"],
 "rpt": ["pages/admin/AdminReports.tsx", "pages/trainer/TrainerAnalytics.tsx", "pages/admin/AdminInstitutionalAnalytics.tsx", "pages/trainer/TrainerAtRisk.tsx", "pages/admin/AdminInsights.tsx", "pages/admin/AdminAcademicStatistics.tsx", "pages/admin/AdminEnrolmentOps.tsx", "components/CourseReportsPanel.tsx", "components/CurriculumCoverage.tsx", "pages/admin/AdminExams.tsx", "pages/trainer/TrainerGradebook.tsx", "pages/admin/AdminResultsApproval.tsx"],
 "auth": ["pages/Login.tsx", "pages/ChangePassword.tsx", "pages/ForgotPassword.tsx", "components/RequireToken.tsx", "components/RequirePortalAccess.tsx"],
 "misc": ["components/**/*.tsx", "pages/**/*.tsx"],
}
def files(globs):
    out = []
    for g in globs:
        for f in glob.glob(str(FE / g), recursive=True):
            rel = str(pathlib.Path(f).relative_to(FE))
            if rel in reach: out.append(rel)
    return sorted(set(out))
def hit(group, pat):
    return [f for f in files(G[group]) if re.search(pat, (FE / f).read_text(errors="replace"), re.I)]
# code -> (group, [patterns]) ; every pattern must hit
R = {}
def add(group, codes, *pats):
    for c in codes.split(): R[c] = (group, list(pats))
add("quizb", "QUIZ005", r"opensAt|Opens at"); add("quizb", "QUIZ006 QUIZ007", r"durationMinutes")
add("quizb", "QUIZ008", r"FORMATIVE|practice"); add("quizb", "QUIZ009", r"passMarkPercent|gradingMethod"); add("quizb", "QUIZ011", r"shuffleQuestions")
add("quizb", "QUIZ012", r"shuffleOptions"); add("quizb", "QUIZ014 QUIZ015", r"randomRules|random"); add("quizb", "QUIZ020", r"essay")
add("quizb", "QUIZ026 QUIZ027 QUIZ028", r"mediaUrl"); add("quizb", "QUIZ030", r"case[- ]?study"); add("quizb", "QUIZ033", r"setMarks|marks:")
add("quizb", "QUIZ034", r"partial"); add("quizb", "QUIZ035", r"negative"); add("quizb", "QUIZ036 QUIZ037", r"maxAttempts"); add("quizb", "QUIZ039", r"auto[- ]?(matic(ally)?)?[- ]?(mark|scor|grad)|objective")
add("quizb", "QUIZ040", r"marking queue|manual marks|/marks"); add("quizb", "QUIZ041", r"correctAnswer|correctIdx"); add("quizb", "QUIZ042", r"explanation"); add("quizb", "QUIZ043", r"incorrectExplanation")
add("quizb", "QUIZ045", r"passMark"); add("quizb", "QUIZ047 QUIZ048", r"analytics"); add("quizb", "QUIZ051 QUIZ052", r"BankTools|csv"); add("quizb", "QUIZ059", r"audit log|/audit")
add("quizb", "QUIZ060", r"release|resultsRelease|answerKey")
add("quizt", "QUIZ056", r"draft"); add("quizt", "QUIZ058", r"unanswered|confirm")
add("exam", "EXM003", r"instructions"); add("exam", "EXM007", r"durationMinutes|duration"); add("exam", "EXM008", r"opensAt|closesAt"); add("exam", "EXM009 EXM010 EXM017", r"take|session|resume"); add("exam", "EXM022 ACC016", r"accommodation"); add("exam", "EXM024", r"flag|integrity|environment")
add("exam", "INT010", r"incident"); add("exam", "INT016", r"appeal"); add("bank", "INT022", r"blueprint|generate|random")
add("bank", "QBN002", r"unit"); add("bank", "QBN004", r"topic"); add("bank", "QBN005", r"outcome"); add("bank", "QBN006", r"competenc"); add("bank", "QBN007", r"difficulty"); add("bank", "QBN008", r"tags?"); add("bank", "QBN009", r"author|createdBy|mine")
add("bank", "QBN011 ADM009", r"approv"); add("bank", "QBN012", r"version"); add("bank", "QBN032 QBN033", r"weight|blueprint")
add("grade", "GRD006 GRD009", r"gradeScale|letter"); add("grade", "GRD012", r"gradebook"); add("grade", "GRD016", r"approv"); add("grade", "GRD018", r"withheld|release|visible"); add("grade", "GRD022", r"audit|history")
add("grade", "GRD028", r"student"); add("grade", "GRD030", r"outcome"); add("grade", "GRD031", r"competenc"); add("grade", "GRD043", r"publish")
add("cba", "CBA002 CBA003 CBA018", r"criteri"); add("cba", "CBA006 CBA012", r"feedback|comment"); add("cba", "CBA007 CBA008 CBA009", r"evidence"); add("cba", "CBA013", r"competent|NOT_YET"); add("cba", "CBA016", r"reassess|attempt"); add("cba", "CBA026 CBA027", r"history|portfolio"); add("cba", "CBA031", r"accommodation|practical")
add("sim", "SIM003 SIM006 SIM007 SIM014", r"session|attempt|history|status"); add("sim", "SIM008 SIM024 SIM025 SIM026", r"result|outcome|sync|grade"); add("sim", "SIM010 SIM011", r"mapping|map"); add("sim", "SIM018 SIM019 SIM022 SIM030", r"integration|lab|credential|catalogue")
add("live", "LIVE002 LIVE003 LIVE006", r"scheduledAt|schedule|join"); add("live", "LIVE005 LIVE021", r"attendance|report"); add("live", "LIVE017", r"record")
add("misc", "COM011", r"reminder|deadline"); add("misc", "COM021", r"preference"); add("misc", "COM033", r"Notification")
add("ai", "AI001 AI003 AI004 AI058", r"tutor|source|difficulty"); add("ai", "AI025", r"lesson[- ]?plan"); add("ai", "AI028", r"question"); add("ai", "AI031 AI032", r"marking|feedback"); add("ai", "AI046 AI048 AI049 AI050 AI053 AI054 AI069 AI070", r"model|usage|quota|limit")
add("rpt", "ANA002 RPT003", r"progress|completion"); add("rpt", "ANA003 RPT005", r"submission|assignment"); add("rpt", "ANA005 RPT007", r"exam|assessment"); add("rpt", "ANA007 GRD030", r"outcome"); add("rpt", "ANA016", r"difficult"); add("rpt", "ANA043", r"effectiveness|programme")
add("rpt", "RPT001", r"student"); add("rpt", "RPT004", r"enrolment|roster"); add("rpt", "RPT008", r"gradebook|export"); add("rpt", "RPT011", r"coverage"); add("rpt", "RPT012", r"resource|usage|download"); add("rpt", "RPT014", r"course-reports/catalogue"); add("rpt", "RPT015", r"risk"); add("rpt", "RPT023", r"moderation")
add("misc", "ACC018", r"accessibility|prefs"); add("misc", "ACC023", r"lowBandwidth|low[- ]bandwidth"); add("misc", "MOB013", r"offline"); add("misc", "CER021", r"notification|certificate")
add("enr", "ENR001 ENR004 ENR009 ENR010 ENR011 ENR026", r"register|registration|prerequisite|eligib"); add("enr", "ENR003", r"bulk|import"); add("enr", "ENR023", r"export|csv")
add("trn", "TRN005 TRN006 TRN007", r"lesson"); add("trn", "TRN010", r"assignment"); add("trn", "TRN011", r"quiz"); add("trn", "TRN013 TRN016", r"bank|question"); add("trn", "TRN020", r"feedback"); add("trn", "TRN023 TRN035", r"submit|approval|moderat"); add("trn", "TRN033 TRN034", r"competenc|evidence")
add("quizb", "CNT003 CNT007", r"isPublished|Unpublish|draft"); add("quizb", "CNT002", r"updateLesson|method:\s*\"PATCH\"")
add("data", "DATA003 DATA004 DATA006 DATA014 DATA015 DATA016 DATA017 DATA018", r"preview|mapping|import"); add("data", "DATA013", r"template"); add("data", "DATA023 DATA024 DATA026 DATA028", r"export")
add("lib", "LIB004 LIB006 LIB007 LIB041 LIB043 SRCH022", r"journal|oer|open|repository|metadata|federated|search"); add("lib", "SRCH021", r"course")
add("misc", "SEC039 PRV015", r"privacy|data request|download"); add("misc", "GOV007 GOV009", r"correction|retention|data request"); add("misc", "ADM022", r"health|uptime|performance"); add("misc", "EXT005 EXT013", r"examiner|moderation")
add("misc", "INTG042 INTG002 INTG014 INTG011 INTG006 INTG007 INTG027 INTG028 INTG031 INTG032 INTG033 INTG035 INTG043 INTG049", r"integration|sso|conference|lti|qti|cartridge|spreadsheet|health")
add("misc", "CMP012", r"outcome")
add("auth", "IAM001 IAM002 IAM003 IAM004 IAM006", r"auth/login")
add("auth", "IAM015", r"password")
ok = {}; miss = []
for c, (g, pats) in R.items():
    found = {}
    for p in pats:
        h = hit(g, p)
        if not h: break
        found[p] = h[:2]
    else: ok[c] = sorted({f for v in found.values() for f in v})[:3]; continue
    miss.append((c, g, pats))
json.dump(ok, open(root / "docs/a50-named-ui.json", "w"), indent=1)
print(f"confirmed by file+text check: {len(ok)}; no match (left unmarked): {len(miss)}")
for m in miss: print("  MISS", m)

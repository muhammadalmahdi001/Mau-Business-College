# A61 — hand-built screens (frontend only)

11,785 lines. tsc, vitest (327) and vite build green. Not browser-tested against a live backend.

Shared kit: `components/portal/ui61.tsx` (unit/assessment/course pickers, AutoTable, FactList, YesNoList checklists, TextFile, postDownload).

| Screen | Route(s) | Registry | Folder |
|---|---|---|---|
| Question bank desk | /trainer|admin/question-bank | registry-qbn | portal/qbank |
| Quiz studio | /trainer/quiz-studio | registry-quiz | portal/quizstudio |
| Quality desk | /trainer|admin/quality-desk | registry-qa | portal/qa |
| Exam office | /trainer|admin/exam-office | registry-exams, registry-exam-ops | portal/examoffice |
| Security desk | /admin/security-desk, /trainer/report-incident | registry-sec, sec36, sec37 | portal/security61 |

Response shapes for several GETs were read defensively (rowsIn/AutoTable/FactList) because the backend returns loosely typed records; tighten once a live backend is available.

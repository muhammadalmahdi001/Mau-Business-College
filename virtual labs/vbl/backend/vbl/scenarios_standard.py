"""Batch 27 - the standard scenario library content: TX013 (tax audit) and BM054 (HR scenario engine).

Each entry is a complete scenario definition in the Scenario Engine's own format (variables drawn from the run's seed, stages with seeded events,
choices with scores and effects on variables, conditional `next`). `competencies` are competency CODES: an institution maps them to its own
competencies when it imports a scenario (codes it lacks are reported, never invented). All amounts are plain numbers in the scenario's story,
not ledger postings: these scenarios assess judgement, evidence and process, and capture the run as SCENARIO_ACTIVITY evidence on completion.
"""


def ch(id_, text, score, goto, **fx):
    c = {"id": id_, "text": text, "score": score, "goto": goto}
    if fx:
        c["effects"] = [{"var": k, "delta": v} for k, v in fx.items()]
    return c


def stage(
    id_, title, narrative, choices=None, events=None, nxt=None, end=False, minutes=None
):
    s = {"id": id_, "title": title, "narrative": narrative}
    if choices:
        s["choices"] = choices
    if events:
        s["events"] = events
    if nxt:
        s["next"] = nxt
    if end:
        s["end"] = True
    if minutes:
        s["time_limit_minutes"] = minutes
    return s


def ev(text, var=None, op="LT", value=0, probability=None):
    e = {"text": text}
    if var:
        e["when"] = {"var": var, "op": op, "value": value}
    if probability is not None:
        e["probability"] = probability
    return e


def cond(var, op, value, goto):
    return {"if": {"var": var, "op": op, "value": value}, "goto": goto}


STANDARD = [
    dict(
        key="TAX-VAT-AUDIT",
        title="VAT audit: unreconciled returns",
        domain="AUDIT",
        difficulty="MEDIUM",
        description="The tax authority opens a VAT audit on your company's last four returns. Decide how to compile records, reconcile the VAT control account and respond to any assessment.",
        definition=dict(
            competencies=["TAX-VAT"],
            evidence_requirements=["VAT control account reconciliation"],
            team_mode=False,
            variables={
                "record_quality": {"choices": [1, 2, 3]},
                "variance": {"min": 20000, "max": 90000},
            },
            stages=[
                stage(
                    "notice",
                    "Audit notice",
                    "The authority gives 14 days to produce invoices, returns and the VAT control account for four periods.",
                    [
                        ch("rush", "Submit whatever is on file now", 0, "review"),
                        ch(
                            "extend",
                            "Ask for an extension and compile records",
                            2,
                            "compile",
                            record_quality=1,
                        ),
                        ch(
                            "adviser",
                            "Engage a tax adviser and compile records",
                            4,
                            "compile",
                            record_quality=1,
                        ),
                    ],
                    events=[
                        ev(
                            "Several purchase invoices cannot be found.",
                            "record_quality",
                            "LT",
                            2,
                        ),
                        ev("A supplier invoice carries the wrong PIN.", probability=40),
                    ],
                    minutes=20,
                ),
                stage(
                    "compile",
                    "Compile and reconcile",
                    "Reconcile output and input VAT per the returns to the control account and explain the difference.",
                    [
                        ch(
                            "reconcile",
                            "Reconcile line by line and document the difference",
                            5,
                            "review",
                            record_quality=1,
                        ),
                        ch("estimate", "Estimate the missing amounts", 0, "review"),
                        ch(
                            "adjust",
                            "Post a balancing journal to hide the difference",
                            -6,
                            "review",
                        ),
                    ],
                    minutes=30,
                ),
                stage(
                    "review",
                    "Authority review",
                    "The auditor compares your pack with the returns.",
                    nxt=[
                        cond("record_quality", "LT", 2, "assessment"),
                        cond("variance", "GT", 70000, "assessment"),
                        {"goto": "closure"},
                    ],
                ),
                stage(
                    "assessment",
                    "Additional assessment issued",
                    "An assessment is raised for under-declared VAT with penalties and interest.",
                    [
                        ch(
                            "object",
                            "Lodge a reasoned objection with evidence inside the deadline",
                            4,
                            "closure",
                        ),
                        ch(
                            "pay",
                            "Pay under protest and keep the right to object",
                            2,
                            "closure",
                        ),
                        ch("ignore", "Do nothing", -5, "closure"),
                    ],
                    minutes=15,
                ),
                stage("closure", "Audit closed", "The audit is concluded.", end=True),
            ],
        ),
    ),
    dict(
        key="TAX-PAYE-AUDIT",
        title="PAYE audit: late remittance and misclassified staff",
        domain="AUDIT",
        difficulty="HARD",
        description="An audit of payroll taxes finds late remittances and staff paid as contractors. Respond to the findings, correct the records and manage the penalty.",
        definition=dict(
            competencies=["TAX-PAYE"],
            evidence_requirements=["Payroll tax reconciliation"],
            team_mode=True,
            variables={
                "late_months": {"min": 1, "max": 6},
                "contractors": {"min": 2, "max": 8},
            },
            stages=[
                stage(
                    "findings",
                    "Preliminary findings",
                    "The auditor lists late PAYE remittances and individuals treated as contractors who look like employees.",
                    [
                        ch("deny", "Deny everything", -3, "penalty"),
                        ch(
                            "review",
                            "Review contracts and payroll before replying",
                            4,
                            "correct",
                        ),
                        ch(
                            "voluntary",
                            "Make a voluntary disclosure now",
                            3,
                            "correct",
                            late_months=-1,
                        ),
                    ],
                    events=[
                        ev(
                            "The auditor asks for six months of bank statements.",
                            "late_months",
                            "GT",
                            3,
                        ),
                        ev(
                            "More than five individuals are in scope.",
                            "contractors",
                            "GT",
                            5,
                        ),
                    ],
                    minutes=20,
                ),
                stage(
                    "correct",
                    "Correct the records",
                    "Reclassify the affected staff and compute the tax due.",
                    [
                        ch(
                            "full",
                            "Reclassify, recompute and file corrections",
                            5,
                            "settle",
                        ),
                        ch("partial", "Correct only the largest cases", 1, "penalty"),
                    ],
                    minutes=30,
                ),
                stage(
                    "penalty",
                    "Penalty assessed",
                    "A penalty is assessed on the unpaid amounts.",
                    nxt=[cond("late_months", "GT", 4, "settle"), {"goto": "outcome"}],
                ),
                stage(
                    "settle",
                    "Settlement",
                    "Negotiate a payment plan for tax, penalty and interest.",
                    [
                        ch(
                            "plan", "Propose a documented instalment plan", 4, "outcome"
                        ),
                        ch(
                            "waiver",
                            "Request a penalty waiver citing first offence",
                            2,
                            "outcome",
                        ),
                        ch("delay", "Delay and wait", -4, "outcome"),
                    ],
                ),
                stage("outcome", "Outcome", "The audit is closed.", end=True),
            ],
        ),
    ),
    dict(
        key="HR-PAYROLL-DISPUTE",
        title="Payroll dispute: an employee underpaid",
        domain="HR",
        difficulty="MEDIUM",
        description="An employee says overtime was left out of last month's pay. Investigate, correct payroll and communicate.",
        definition=dict(
            competencies=["HR-PAYROLL"],
            evidence_requirements=["Payroll correction record"],
            team_mode=False,
            variables={
                "overtime_hours": {"min": 4, "max": 30},
                "records_complete": {"choices": [0, 1]},
            },
            stages=[
                stage(
                    "complaint",
                    "Complaint received",
                    "An employee reports unpaid overtime. The line manager says the hours were approved.",
                    [
                        ch(
                            "dismiss",
                            "Tell the employee to wait for next month",
                            -3,
                            "escalation",
                        ),
                        ch(
                            "investigate",
                            "Open an investigation and ask for time sheets",
                            4,
                            "investigate",
                        ),
                        ch(
                            "pay",
                            "Pay the claimed amount immediately without checking",
                            0,
                            "close",
                        ),
                    ],
                    events=[
                        ev(
                            "The time sheet for the week is missing.",
                            "records_complete",
                            "EQ",
                            0,
                        )
                    ],
                    minutes=15,
                ),
                stage(
                    "investigate",
                    "Investigate",
                    "Compare time sheets, approvals and the payroll run.",
                    nxt=[
                        cond("records_complete", "EQ", 0, "reconstruct"),
                        cond("overtime_hours", "GT", 20, "approval"),
                        {"goto": "correction"},
                    ],
                ),
                stage(
                    "reconstruct",
                    "Reconstruct missing records",
                    "Time sheets are incomplete. Decide how to establish the hours worked.",
                    [
                        ch(
                            "evidence",
                            "Use access logs and manager statements, and document the basis",
                            4,
                            "correction",
                        ),
                        ch(
                            "guess",
                            "Use the employee's figure without support",
                            -2,
                            "correction",
                        ),
                    ],
                ),
                stage(
                    "approval",
                    "Large overtime claim",
                    "The claim exceeds the approval limit.",
                    [
                        ch(
                            "seek",
                            "Get the required approval before paying",
                            3,
                            "correction",
                        ),
                        ch("skip", "Pay anyway", -3, "correction"),
                    ],
                ),
                stage(
                    "correction",
                    "Correct payroll",
                    "Process the supplementary pay and statutory deductions.",
                    [
                        ch(
                            "supplement",
                            "Run a supplementary payroll with PAYE and deductions",
                            5,
                            "close",
                        ),
                        ch("cash", "Pay cash outside payroll", -6, "close"),
                    ],
                    minutes=20,
                ),
                stage(
                    "escalation",
                    "Employee escalates",
                    "The employee goes to the labour officer.",
                    [
                        ch("remedy", "Engage and remedy the underpayment", 2, "close"),
                        ch("resist", "Resist the claim", -4, "close"),
                    ],
                ),
                stage("close", "Resolved", "The case is closed.", end=True),
            ],
        ),
    ),
    dict(
        key="HR-DISCIPLINARY",
        title="Disciplinary process: repeated lateness",
        domain="HR",
        difficulty="HARD",
        description="A long-serving employee is repeatedly late. Follow a fair process: investigate, warn, hear the employee, decide.",
        definition=dict(
            competencies=["HR-EMPLOYEE-RELATIONS"],
            evidence_requirements=["Disciplinary file"],
            team_mode=False,
            variables={
                "prior_warnings": {"min": 0, "max": 2},
                "mitigating": {"choices": [0, 1]},
            },
            stages=[
                stage(
                    "report",
                    "Supervisor report",
                    "The supervisor reports 11 late arrivals in two months and asks for dismissal.",
                    [
                        ch("dismiss", "Dismiss with immediate effect", -6, "tribunal"),
                        ch(
                            "facts",
                            "Establish the facts and review the policy",
                            4,
                            "hearing",
                        ),
                        ch("ignore", "Take no action", -2, "close"),
                    ],
                    events=[
                        ev(
                            "The employee says a family illness explains the lateness.",
                            "mitigating",
                            "EQ",
                            1,
                        )
                    ],
                    minutes=15,
                ),
                stage(
                    "hearing",
                    "Disciplinary hearing",
                    "Hold a hearing with notice, the right to be accompanied and a chance to respond.",
                    [
                        ch(
                            "fair",
                            "Follow the full procedure and record it",
                            5,
                            "decision",
                        ),
                        ch(
                            "short",
                            "Skip the notice period to save time",
                            -3,
                            "decision",
                        ),
                    ],
                    minutes=25,
                ),
                stage(
                    "decision",
                    "Decision",
                    "Choose the sanction.",
                    nxt=[
                        cond("mitigating", "EQ", 1, "support"),
                        cond("prior_warnings", "GT", 1, "final"),
                        {"goto": "written"},
                    ],
                ),
                stage(
                    "support",
                    "Mitigating circumstances",
                    "Consider flexible hours or support.",
                    [
                        ch(
                            "adjust",
                            "Agree flexible hours with a review date",
                            4,
                            "close",
                        ),
                        ch("warn", "Issue a written warning anyway", 1, "close"),
                    ],
                ),
                stage(
                    "written",
                    "Written warning",
                    "Issue a first written warning with expectations and a review.",
                    [
                        ch(
                            "issue",
                            "Issue the warning and set a review date",
                            3,
                            "close",
                        )
                    ],
                ),
                stage(
                    "final",
                    "Final written warning",
                    "Prior warnings are on file.",
                    [
                        ch(
                            "final",
                            "Issue a final written warning, explaining the next step",
                            3,
                            "close",
                        ),
                        ch(
                            "dismiss2",
                            "Dismiss without a further hearing",
                            -5,
                            "tribunal",
                        ),
                    ],
                ),
                stage(
                    "tribunal",
                    "Unfair dismissal claim",
                    "The employee claims unfair dismissal.",
                    [
                        ch("settle", "Settle early and fix the procedure", 0, "close"),
                        ch("fight", "Contest it without a file", -3, "close"),
                    ],
                ),
                stage("close", "Closed", "The matter is closed.", end=True),
            ],
        ),
    ),
    dict(
        key="HR-LEAVE-OVERTIME",
        title="Leave and overtime compliance check",
        domain="HR",
        difficulty="EASY",
        description="A new HR officer reviews leave balances and overtime against policy and fixes the exceptions.",
        definition=dict(
            competencies=["HR-COMPLIANCE"],
            evidence_requirements=[],
            team_mode=False,
            variables={"exceptions": {"min": 2, "max": 9}},
            stages=[
                stage(
                    "review",
                    "Review exceptions",
                    "The system lists leave balances below zero and overtime above the weekly cap.",
                    [
                        ch("all", "Check every exception against the policy", 4, "fix"),
                        ch("sample", "Check a sample only", 2, "fix"),
                        ch("ignore", "Ignore until the audit", -2, "fix"),
                    ],
                    events=[
                        ev(
                            "More than six exceptions need review.",
                            "exceptions",
                            "GT",
                            6,
                        )
                    ],
                    minutes=15,
                ),
                stage(
                    "fix",
                    "Fix the exceptions",
                    "Adjust balances and approvals.",
                    [
                        ch("correct", "Correct with approvals and notes", 4, "report"),
                        ch("bulk", "Bulk-edit balances without notes", -1, "report"),
                    ],
                ),
                stage(
                    "report",
                    "Report to management",
                    "Summarise what you found and changed.",
                    [
                        ch("clear", "Send a clear summary with actions", 3, "done"),
                        ch("silent", "Say nothing", -1, "done"),
                    ],
                ),
                stage("done", "Done", "Review complete.", end=True),
            ],
        ),
    ),
]

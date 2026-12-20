"""AGT data in the privacy hub: what agents, workflows, runs, memories, messages and approvals hold about a person.

Runs record the goal, inputs, outputs and every step the person's agents took, so they are exported in full and erased.  Approvals are also evidence for the people who decided them, so the
decision (who, when, outcome) is kept and the text of what was asked is anonymised.  Agents, workflows and teams the person *owns* are institutional assets other people may use; they are exported
but not deleted - the owner is asked to hand them over first.
"""
from __future__ import annotations

from ..core.privacy_hub import DataSet, Provider
from ..core.security import Principal
from ..core.db import Database

TERMINAL = ("succeeded", "failed", "cancelled", "timed_out", "limit_exceeded")


def agt_provider(app) -> Provider:
    def datasets(p: Principal) -> list[DataSet]:
        u, t = p.user_id, p.tenant_id
        mine_runs = "run_id IN (SELECT id FROM agt_runs WHERE tenant_id=? AND user_id=?)"
        return [
            DataSet("runs", "agt_runs", "tenant_id=? AND user_id=?", [t, u], json_cols=("input", "output", "usage", "error")),
            DataSet("run_steps", "agt_steps", mine_runs, [t, u], json_cols=("input", "output", "flags")),
            DataSet("approvals_requested", "agt_approvals", "tenant_id=? AND requested_by=?", [t, u], json_cols=("payload",), erase="anonymise", anonymise={"summary": "[erased at the person's request]", "payload": "{}"},
                    keep_reason="the decision (who decided, when, outcome) is evidence for the person who decided and is kept; the text is anonymised"),
            DataSet("memories", "agt_memory", "tenant_id=? AND user_id=?", [t, u], drop_cols=("tokens",)),
            DataSet("messages", "agt_messages", "tenant_id=? AND (sender=? OR recipient=?)", [t, f"user:{u}", f"user:{u}"], json_cols=("body",)),
            DataSet("schedules", "agt_schedules", "tenant_id=? AND owner_id=?", [t, u], json_cols=("spec", "input")),
            DataSet("agents_owned", "agt_agents", "tenant_id=? AND owner_id=?", [t, u], json_cols=("config",), erase="keep", keep_reason="agents are shared institutional assets; ask an administrator to reassign them"),
            DataSet("workflows_owned", "agt_workflows", "tenant_id=? AND owner_id=?", [t, u], erase="keep", keep_reason="workflows are shared institutional assets; ask an administrator to reassign them"),
            DataSet("teams_owned", "agt_teams", "tenant_id=? AND owner_id=?", [t, u], json_cols=("config",), erase="keep", keep_reason="teams are shared institutional assets; ask an administrator to reassign them"),
        ]

    def blockers(db: Database, p: Principal) -> list[str]:
        n = db.scalar("SELECT COUNT(*) FROM agt_runs WHERE tenant_id=? AND user_id=? AND status NOT IN (%s)" % ",".join("?" * len(TERMINAL)), [p.tenant_id, p.user_id, *TERMINAL], default=0)
        return [f"{n} agent run(s) are still running or waiting for approval; cancel or finish them first"] if n else []

    return Provider("agents", "Agents and workflows", "Runs, steps, memories, messages, schedules and approvals created through the agent platform.", datasets, blockers,
                    notes=["Agent and workflow definitions you own are exported but belong to the institution.", "Agent messages sent to you by other people are included; their authors' personal data is not."],
                    retention="Runs are kept for the period set in the agent settings, then purged.")

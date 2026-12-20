"""WEB data in the privacy hub: searches, saved pages, research sessions and fact-checks a person ran.

Search *results* are public web data and are exported with the search that produced them.  The usage ledger holds no content - only provider, units and cost - and is kept for accounting with the
person's identifier replaced.  The shared page cache holds public pages for everyone and is not personal data.
"""
from __future__ import annotations

from ..core.privacy_hub import DataSet, Provider
from ..core.security import Principal


def web_provider(app) -> Provider:
    def datasets(p: Principal) -> list[DataSet]:
        u, t = p.user_id, p.tenant_id
        return [
            DataSet("searches", "web_searches", "tenant_id=? AND user_id=?", [t, u], json_cols=("providers", "attempts")),
            DataSet("search_results", "web_search_results", "search_id IN (SELECT id FROM web_searches WHERE tenant_id=? AND user_id=?)", [t, u], json_cols=("meta",)),
            DataSet("pages_read", "web_pages", "tenant_id=? AND user_id=?", [t, u], json_cols=("meta", "security"), text_limit=20000),
            DataSet("research_sessions", "web_research", "tenant_id=? AND user_id=?", [t, u], json_cols=("plan", "result", "budget")),
            DataSet("fact_checks", "web_verifications", "tenant_id=? AND user_id=?", [t, u], json_cols=("evidence",)),
            DataSet("usage_ledger", "web_usage", "tenant_id=? AND user_id=?", [t, u], erase="anonymise", anonymise={"user_id": "erased"}, keep_reason="cost accounting; contains no content, only provider, units and cost, and your identifier is replaced"),
        ]
    return Provider("web", "Web research", "Searches you ran, pages you read or saved, research sessions and fact-checks.", datasets,
                    notes=["The shared page cache holds public pages for everyone and is not personal data, so it is not exported."], retention="Searches and pages are purged after the retention period in the web settings.")

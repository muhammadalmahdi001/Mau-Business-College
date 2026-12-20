"""RES - Research intelligence (batch 3, RES001-RES030), served by the ``res`` microservice.

SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL: research projects belong to portal users (SSO), collaborators are portal users with roles, every source,
claim and statistic is traceable to text the user supplied, and nothing is stored or shared outside the college.  Language-model steps (topic phrasing, question drafting,
literature synthesis, discussion drafts, fact-check judgement) use Hugging Face models downloaded once and run offline through ``ModelService``; every model output is
validated against the project's own sources (cite keys must exist, quotes must be verbatim, numbers must come from the evidence).  Statistics, citations, scheduling,
version control, integrity screening and archiving are deterministic and need no model.
"""

"""DOC - Document intelligence (batch 3, DOC001-DOC025), served by the ``doc`` microservice.

SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL: documents are owned by portal users (SSO), shared with portal roles, and every
operation is permission-checked and audited.  Generation (summaries, answers, translation, rewriting) uses Hugging Face models downloaded and run
offline through ``ModelService``; everything else (structure, tables, entities, comparison, consistency, search, access control, history) is deterministic.
"""

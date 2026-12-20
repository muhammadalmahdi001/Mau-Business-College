"""Shared AI helpers for the RES and DOC microservices (batch 3): schema-validated model calls, retrieval, classification, merging and statistics.

SILAS WILL BE FULLY INTEGRATED INTO THE MAU BUSINESS COLLEGE PORTAL and uses Hugging Face models that are downloaded once and run offline.
Everything here that is not a model call is deterministic and unit-tested; model calls always go through ``ModelService`` (routing, data policy, metering).
"""

// Persistence primitives (atomic JSON collections, hash-chained audit log, per-learner quota-aware store) now live in
// _common/store.mjs so every lab shares one implementation. Re-exported here for the existing AILAB imports.
export { validId, writeAtomic, Collection, AuditLog, LabStore } from "../_common/store.mjs";

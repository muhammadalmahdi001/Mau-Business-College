# Batch A3 report
Scope: the five "Gap found" rows from A2 (LMS002, 003, 006, 008, 031).
Blue (verified, static trace + fixes): LMS002, LMS003, LMS006, LMS008. LMS031 stays green (error shape fixed; importers not yet traced row by row).
Tests: backend/tests/lms-a3-*.test.ts, 8 pass (tsx --test). Calendar helpers checked in Nairobi, Los Angeles, Auckland time zones.
NOT run: backend build, prisma validate, migration, existing suite, frontend build (no dependencies/network). Run `npm ci && npm run build && npm test` and `prisma migrate deploy` before relying on blue.
Migration: 20261015120000_department_programmes (adds nullable Programme.departmentId, index, FK).
Open: results slip hard-codes 50% pass mark vs academic.rules passMarkPercent 40; /api/media/library has no UI.

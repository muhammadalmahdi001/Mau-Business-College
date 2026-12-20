# Real-user testing, role by role

Give each person a staging copy with real (not demo) accounts and their own sample portfolio. They do the tasks below on their own, and write down anything that surprised them. Automated runs only prove that each task runs with sample values; these checks prove it works for the person who does it.

Some tasks only work when a portfolio is in a certain state. A refusal that explains why (for example "only a verified portfolio can be closed") is correct behaviour, not a fault.

| Role | Do this | Needs |
|---|---|---|
| Learner | Add a photo and a short video as evidence; see it in the portfolio; sign the declaration; submit; read feedback | B2 configured; a mapped unit |
| Trainer | Record an observation; comment on a reflection; look at your learners' progress | a learner who has submitted |
| Assessor | Get a portfolio assigned; review evidence; accept one item and return one; recommend an outcome; record a not-yet-competent outcome | a submitted portfolio |
| Verifier | Draw a sample; open a sampled portfolio; record a finding; record moderation minutes | assessed portfolios |
| Coordinator | Assign assessors; check workload; close a verified portfolio; export results | verified portfolios |
| Administrator | Set quotas and retention (Tools); place and release a legal hold; run a backup; check notifications | none |

Tasks that refused on sample data and need a real state to confirm: accept evidence (all four quality checks must pass), check nothing changed after submission (needs a submitted portfolio), comment on a reflection (needs a submitted reflection), change a mapping (needs an open mapping), record an appeal outcome (needs an assigned independent reviewer), check a package against its manifest (needs a downloaded package). Request more evidence, return part of a portfolio, close a portfolio and check authenticity are covered by automated tests in the right state (`tests/f9/roles.test.ts`).

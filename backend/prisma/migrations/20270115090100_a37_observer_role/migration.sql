-- A37 IAM009: guest / observer accounts. Added in its own migration because a new enum value cannot be used in the transaction that adds it.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'OBSERVER';

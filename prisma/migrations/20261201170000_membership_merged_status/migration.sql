-- Duplicate review (plan increment DR1; DEC-123): a membership merged into
-- another record of the same person ends as MERGED, and the record it was
-- merged into notes the merge in its history. Added on their own because a
-- new enum value cannot be used in the transaction that adds it.
ALTER TYPE "MembershipStatus" ADD VALUE 'MERGED';
ALTER TYPE "MembershipHistoryEvent" ADD VALUE 'MERGED';

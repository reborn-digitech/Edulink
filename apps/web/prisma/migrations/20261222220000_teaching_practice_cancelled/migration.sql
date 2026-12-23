-- A teaching-practice posting that fell through can be cancelled with a reason (the owner's decision of 22 December 2026):
-- when, by whom and why. The row stays as history and counts for nothing. Every column starts empty, so no posting changes.

-- AlterTable
ALTER TABLE "TeachingPracticePosting" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledByUserId" TEXT;

-- The day a school's paid year starts, which a commission partner's share now counts from: a partner's share covers only the
-- year a school has paid for. The owner approved this change on 26 November 2026 at 05:32:55 IST, in their words "Yes,
-- approve", to the question "Approve one new date on the school record, the day a paid year starts?": one new nullable date
-- on the school record, written when a payment is recorded, and filled once for the schools that exist, from the payments
-- already on record; nothing else is rewritten.
--
-- The column is `prisma migrate diff` from the live datasource to the schema (the house way; never a shadow database).
-- Existing rows are filled by the next migration, 20261126090100_school_paid_from_day_fill, in a transaction of its own, so
-- that this one's lock on School is let go before the fill reads the operator's log.

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "subscriptionPaidFromAt" TIMESTAMP(3);

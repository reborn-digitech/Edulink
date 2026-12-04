-- The fill of the day a school's paid year starts (the column of 20261126090000_school_paid_from_day), for the schools that
-- exist. The owner approved the column and its fill on 26 November 2026 at 05:32:55 IST, in their words "Yes, approve", to
-- the question "Approve one new date on the school record, the day a paid year starts?".
--
-- Existing rows are filled: a school with a paid day on record whose operator's log holds a payment gets the day set by the
-- newest of that log's rows that sets one, by the rule recordPayment follows (paidFromOnPayment in
-- packages/contracts/src/v1/school-offer.ts): a payment with no status or no renewal before it sets its paid-on day; a
-- payment made while Active and before its renewal keeps the day as it was; any other payment sets the renewal before it; a
-- correction that cleared the paid day clears it. Every other school stays null, a paid day typed on the corrections card
-- included. The fill writes this one column, and only where it is still null, so running it again changes nothing.
--
-- How it reads the log. This action's rows are read first (the MATERIALIZED step), so no other row's meta is ever read as
-- JSON. In theirs, an escaped NUL or a lone surrogate escape, valid in the text column and refused by jsonb, is first
-- replaced by the escape of a question mark (\u003f), a character every database encoding holds; such escapes come only from
-- free text the fill does not read (a reason, a reference), and none can fail the migration. The pattern and its replacement
-- are escape strings (E''), read the same whatever standard_conforming_strings says: each four backslashes there are two in
-- the string, which the regular expression and its replacement read as one literal backslash. A row's day is its time on
-- the school's clock: the school's timezone where Postgres knows it, matched in any case as the app's safeTimeZone takes it,
-- and Asia/Kolkata otherwise; matched so, a school still joins at most one zone, since no two zone names differ only by case,
-- which holds for IANA names. That day can still differ from the one recordPayment reckoned:
-- the row's createdAt stands in for the moment recordPayment read the clock, a little earlier, and a zone the app knows but
-- Postgres does not falls back to Asia/Kolkata here. The newest row that sets a day wins, by createdAt, which is how the
-- writers' compare-and-set orders one school's rows; the id after it breaks no real tie, being a random id, and only makes
-- the order total.
--
-- School and AuditLog are under FORCE ROW LEVEL SECURITY, so a role that is neither a superuser nor BYPASSRLS would see no
-- row here and fill nothing while the migration was recorded as applied: refused.
DO $$
BEGIN
  IF NOT COALESCE((SELECT r.rolsuper OR r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user), false) THEN
    RAISE EXCEPTION 'the migrating role % cannot read School and AuditLog past their row-level security; run the migration as the owner (npm run db:migrate here, npm run db:release on the host)', current_user;
  END IF;
END $$;

-- The fill: one statement whose WHERE has no top-level OR, which tests/api-v1-operator-subscriptions.test.ts runs scoped to
-- one ZZ school at a time (its WHERE in parentheses, the school's id added after it).
UPDATE "School"
SET "subscriptionPaidFromAt" = "replay"."day"::timestamp(3)
FROM (
  WITH "rows" AS MATERIALIZED (
    SELECT a."id", a."targetId", a."createdAt", a."meta"
    FROM "AuditLog" a
    WHERE a."action" = 'superuser.school.subscription' AND a."schoolId" IS NULL AND a."targetType" = 'School'
  ), "parsed" AS (
    SELECT r."id", r."targetId", r."createdAt", regexp_replace(r."meta", E'\\\\u(0000|[dD][89a-fA-F][0-9a-fA-F]{2})', E'\\\\u003f', 'g')::jsonb AS "m"
    FROM "rows" r
  ), "dated" AS (
    SELECT p.*, ((p."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE COALESCE(tz."name", 'Asia/Kolkata'))::date AS "onDay"
    FROM "parsed" p
    JOIN "School" s ON s."id" = p."targetId"
    LEFT JOIN pg_timezone_names tz ON lower(tz."name") = lower(s."timezone")
  ), "setting" AS (
    SELECT d."targetId" AS "schoolId", d."createdAt", d."id",
      CASE
        WHEN d."m" ->> 'kind' = 'payment' AND (d."m" ->> 'statusBefore' IS NULL OR d."m" ->> 'renewalBefore' IS NULL) THEN (d."m" ->> 'paidOn')::date
        WHEN d."m" ->> 'kind' = 'payment' THEN (d."m" ->> 'renewalBefore')::date
        ELSE NULL
      END AS "day"
    FROM "dated" d
    WHERE (d."m" ->> 'kind' = 'payment' AND NOT ((d."m" ->> 'statusBefore') IS NOT DISTINCT FROM 'ACTIVE' AND d."m" ->> 'renewalBefore' IS NOT NULL AND d."onDay" < (d."m" ->> 'renewalBefore')::date))
       OR (d."m" ->> 'kind' IS DISTINCT FROM 'payment' AND d."m" -> 'paidAt' = 'null'::jsonb)
  )
  SELECT DISTINCT ON ("schoolId") "schoolId", "day" FROM "setting" ORDER BY "schoolId", "createdAt" DESC, "id" DESC
) AS "replay"
WHERE "School"."id" = "replay"."schoolId" AND "School"."subscriptionPaidAt" IS NOT NULL AND "School"."subscriptionPaidFromAt" IS NULL AND "replay"."day" IS NOT NULL;

-- Premium by enrolment (decision 0012), every column its three releases need, in this one migration: on the school,
-- who may enroll there (a Students and a Teachers switch), a discount or its own prices for each of the two plans, and
-- when its office and head were told; on the platform's settings row, the first day people could buy, the day the
-- sale for a child under eighteen opened, and the plans' own SAC and GST rate; and on each purchase, how it was priced
-- (the school it was priced at, our price, the school's discount or own price, and the features the checkout showed).
-- With one change: our offer's premium price gets a default, so that the offer's first save, an insert, still passes
-- once a later release stops writing it. The owner approved this change on 26 November 2026 at 14:44:51 IST, in their
-- words "Yes, approve", to the question "Approve the database additions for premium by enrolment?", on the option "the
-- additions and the one change, with both extras". Existing rows are not rewritten: every new column is null or false,
-- so no school's access, figure, notice or bill changes, and a purchase made before this release passes both its
-- CHECKs.
--
-- The columns and the default are `prisma migrate diff` from the live datasource to the schema (the house way; never a
-- shadow database). The CHECKs below are written by hand: Prisma's schema cannot say them. No lock_timeout is set, as
-- in every migration before this one.

-- AlterTable
ALTER TABLE "GigSettings" ADD COLUMN     "minorSaleOpenedAt" TIMESTAMP(3),
ADD COLUMN     "passGstPercent" INTEGER,
ADD COLUMN     "passSacCode" TEXT,
ADD COLUMN     "plansFirstOnSaleAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PassOrder" ADD COLUMN     "featuresShown" JSONB,
ADD COLUMN     "listPricePaise" INTEGER,
ADD COLUMN     "pricedAtSchoolId" TEXT,
ADD COLUMN     "schoolDiscountBps" INTEGER,
ADD COLUMN     "schoolOwnPricePaise" INTEGER;

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "minorSaleToldAt" TIMESTAMP(3),
ADD COLUMN     "plansOpenToldAt" TIMESTAMP(3),
ADD COLUMN     "studentPlanDiscountBps" INTEGER,
ADD COLUMN     "studentPlanMonthPaise" INTEGER,
ADD COLUMN     "studentPlanOpen" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "studentPlanYearPaise" INTEGER,
ADD COLUMN     "teacherPlanDiscountBps" INTEGER,
ADD COLUMN     "teacherPlanMonthPaise" INTEGER,
ADD COLUMN     "teacherPlanOpen" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "teacherPlanYearPaise" INTEGER;

-- AlterTable
ALTER TABLE "SchoolOffer" ALTER COLUMN "premiumPricePaise" SET DEFAULT 5000;


-- A school's price for each plan: a discount or own prices, never both; own prices a monthly and a yearly figure
-- together; a discount a whole percent from 1 to 99 (0 is refused, since null already says our price, and so is
-- 100 %); own prices whole rupees from ₹1 to ₹1,00,000. All three null is our price. That an own price is never above
-- ours, and that a discount never leaves under ₹1 once rounded, compare two tables and rest on the one writer.
ALTER TABLE "School" ADD CONSTRAINT "School_student_plan_price_check" CHECK (
      ("studentPlanDiscountBps" IS NULL OR ("studentPlanMonthPaise" IS NULL AND "studentPlanYearPaise" IS NULL))
  AND (("studentPlanMonthPaise" IS NULL) = ("studentPlanYearPaise" IS NULL))
  AND ("studentPlanDiscountBps" IS NULL OR ("studentPlanDiscountBps" BETWEEN 100 AND 9900 AND "studentPlanDiscountBps" % 100 = 0))
  AND ("studentPlanMonthPaise" IS NULL OR ("studentPlanMonthPaise" BETWEEN 100 AND 10000000 AND "studentPlanMonthPaise" % 100 = 0))
  AND ("studentPlanYearPaise" IS NULL OR ("studentPlanYearPaise" BETWEEN 100 AND 10000000 AND "studentPlanYearPaise" % 100 = 0)));

ALTER TABLE "School" ADD CONSTRAINT "School_teacher_plan_price_check" CHECK (
      ("teacherPlanDiscountBps" IS NULL OR ("teacherPlanMonthPaise" IS NULL AND "teacherPlanYearPaise" IS NULL))
  AND (("teacherPlanMonthPaise" IS NULL) = ("teacherPlanYearPaise" IS NULL))
  AND ("teacherPlanDiscountBps" IS NULL OR ("teacherPlanDiscountBps" BETWEEN 100 AND 9900 AND "teacherPlanDiscountBps" % 100 = 0))
  AND ("teacherPlanMonthPaise" IS NULL OR ("teacherPlanMonthPaise" BETWEEN 100 AND 10000000 AND "teacherPlanMonthPaise" % 100 = 0))
  AND ("teacherPlanYearPaise" IS NULL OR ("teacherPlanYearPaise" BETWEEN 100 AND 10000000 AND "teacherPlanYearPaise" % 100 = 0)));

-- A purchase made before this release has none of the four figures; a new one has our price.
ALTER TABLE "PassOrder" ADD CONSTRAINT "PassOrder_legacy_check" CHECK (
  "listPricePaise" IS NOT NULL OR ("pricedAtSchoolId" IS NULL AND "schoolDiscountBps" IS NULL AND "schoolOwnPricePaise" IS NULL));

-- A new purchase: our price from ₹1 to ₹1,00,000; a Student or Teacher purchase names the school it was priced at and
-- an Expert one none; a discount or an own price, never both; and the price paid is ours, our price after the
-- school's discount rounded half up to the whole rupee as paysPaise rounds, or the school's own price, never above
-- ours. The bigint: ₹1,00,000 in paise times 9,900 overflows a 4-byte integer. A plain CHECK, not NOT VALID, which
-- Postgres would check on every later UPDATE of an older row; the older rows pass on their null price instead.
ALTER TABLE "PassOrder" ADD CONSTRAINT "PassOrder_pricing_check" CHECK ("listPricePaise" IS NULL OR (
      "listPricePaise" BETWEEN 100 AND 10000000
  AND (("planCode" = 'EXPERT') = ("pricedAtSchoolId" IS NULL))
  AND ("schoolDiscountBps" IS NULL OR "schoolOwnPricePaise" IS NULL)
  AND (CASE
        WHEN "schoolDiscountBps" IS NOT NULL THEN "schoolDiscountBps" BETWEEN 100 AND 9900 AND "schoolDiscountBps" % 100 = 0
             AND "amountPaise" = (("listPricePaise"::bigint * (10000 - "schoolDiscountBps") + 500000) / 1000000) * 100
        WHEN "schoolOwnPricePaise" IS NOT NULL THEN "schoolOwnPricePaise" % 100 = 0
             AND "schoolOwnPricePaise" BETWEEN 100 AND "listPricePaise" AND "amountPaise" = "schoolOwnPricePaise"
        ELSE "amountPaise" = "listPricePaise" END)));

-- What a college's returns, admissions, pay desk and placement cell cannot say today (23 December 2026): the kind of
-- seat beside the student's own social category (the owner's "Two separate facts", 22 December 2026), a round's seat
-- plan and refund rule, the student's own phone and email, the last day of an agreement and the activity done under it,
-- a person's own starting time, "professional tax not due" with no reason, whether an offer is a job or an internship,
-- whether a shortage bars one subject or the whole form, and the operator's table of council dates that have moved.
-- Every column starts empty, so no row changes its meaning; nothing is dropped, renamed or made compulsory.
-- The columns are `prisma migrate diff` from the live datasource (never a shadow database); the step at the end is by hand.

-- AlterTable
ALTER TABLE "AcademicsSettings" ADD COLUMN     "shortageBars" TEXT;

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN     "agreementId" TEXT;

-- AlterTable
ALTER TABLE "AdmissionRound" ADD COLUMN     "refundRulesJson" TEXT,
ADD COLUMN     "seatPlanJson" TEXT;

-- AlterTable
ALTER TABLE "CapAllotment" ADD COLUMN     "gender" TEXT,
ADD COLUMN     "rawCategory" TEXT,
ADD COLUMN     "rawSeatType" TEXT,
ADD COLUMN     "seatKind" TEXT,
ADD COLUMN     "seatShare" TEXT,
ADD COLUMN     "socialCategory" TEXT;

-- AlterTable
ALTER TABLE "CollegeApplication" ADD COLUMN     "seatKind" TEXT,
ADD COLUMN     "seatShare" TEXT,
ADD COLUMN     "socialCategory" TEXT,
ADD COLUMN     "studentPhone" TEXT;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "kind" TEXT;

-- AlterTable
ALTER TABLE "ProgrammeEnrolment" ADD COLUMN     "placedAt" TIMESTAMP(3),
ADD COLUMN     "seatKind" TEXT,
ADD COLUMN     "seatShare" TEXT;

-- AlterTable
ALTER TABLE "PupilRecord" ADD COLUMN     "studentEmail" TEXT,
ADD COLUMN     "studentPhone" TEXT;

-- AlterTable
ALTER TABLE "ResearchItem" ADD COLUMN     "endsOn" TEXT;

-- AlterTable
ALTER TABLE "StaffRecord" ADD COLUMN     "checkInMinute" INTEGER;

-- AlterTable
ALTER TABLE "StaffSalary" ADD COLUMN     "ptNotDue" BOOLEAN;

-- CreateTable
CREATE TABLE "RegulatorNotice" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "opensOn" TEXT NOT NULL,
    "closesOn" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatorNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RegulatorNotice_code_year_key" ON "RegulatorNotice"("code", "year");

-- CreateIndex
CREATE INDEX "Activity_agreementId_idx" ON "Activity"("agreementId");

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "ResearchItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The data step (by hand). The three tables are under FORCE ROW LEVEL SECURITY, so a role that is neither a superuser nor
-- BYPASSRLS would see no row here and fill nothing while the migration was recorded as applied: refused.
DO $$
BEGIN
  IF NOT COALESCE((SELECT r.rolsuper OR r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user), false) THEN
    RAISE EXCEPTION 'the migrating role % cannot read ProgrammeEnrolment, CollegeApplication and PupilRecord past their row-level security; run the migration as the owner (npm run db:migrate here, npm run db:release on the host)', current_user;
  END IF;
END $$;

-- Only what is certain. A management, institute or NRI category was never a social group: it is the kind of seat.
UPDATE "ProgrammeEnrolment" SET "seatKind" = "category"
 WHERE "seatKind" IS NULL AND "category" IN ('MANAGEMENT', 'INSTITUTE', 'NRI') AND "quota" IN ("category", 'CAP');
UPDATE "ProgrammeEnrolment" SET "seatKind" = "quota"
 WHERE "seatKind" IS NULL AND "category" NOT IN ('MANAGEMENT', 'INSTITUTE', 'NRI') AND "quota" IN ('MANAGEMENT', 'NRI', 'MINORITY', 'TFWS');
UPDATE "CollegeApplication" SET "seatKind" = "category"
 WHERE "seatKind" IS NULL AND "category" IN ('MANAGEMENT', 'INSTITUTE', 'NRI') AND "quota" IN ("category", 'CAP');
UPDATE "CollegeApplication" SET "seatKind" = "quota"
 WHERE "seatKind" IS NULL AND "category" NOT IN ('MANAGEMENT', 'INSTITUTE', 'NRI') AND "quota" IN ('MANAGEMENT', 'NRI', 'MINORITY', 'TFWS');

-- The student's own category, where the record has none and every enrolment gives the same one of the three codes that meant one group only.
UPDATE "PupilRecord" r SET "category" = x.c
  FROM (SELECT "studentMembershipId" m, MIN("category") c FROM "ProgrammeEnrolment" GROUP BY 1 HAVING COUNT(DISTINCT "category") = 1) x
 WHERE r."studentMembershipId" = x.m AND x.c IN ('SC', 'ST', 'SBC') AND COALESCE(TRIM(r."category"), '') = '';

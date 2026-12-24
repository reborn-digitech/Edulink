-- The ground under the first wave of the college work (25 December 2026), laid once so that its builders start together:
-- results held back from a run and the papers a student was not entered for; a locked internal mark put right on another
-- person's word; the hall's own attendance and answer books; an unfair-means case with its number and dated steps; a
-- student's registration with the university; earlier accreditations; and what a programme, an activity, a research
-- entry, an internship, a visit and an imported mark could not yet say of themselves.
-- Every new column starts empty and reads as today; no row changes, and nothing is dropped, renamed or made compulsory.
-- The five new tables carry the school and its row-level security (scripts/gen-rls.ts writes the policies).
-- The tables and columns are `prisma migrate diff` from the live datasource (never a shadow database); the two partial
-- unique indexes at the end are by hand, as Prisma has no word for them.

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN     "detailJson" TEXT,
ADD COLUMN     "endsOn" TEXT;

-- AlterTable
ALTER TABLE "Backlog" ADD COLUMN     "missedJson" TEXT;

-- AlterTable
ALTER TABLE "CourseOffering" ADD COLUMN     "teachersBeforeJson" TEXT;

-- AlterTable
ALTER TABLE "ExamMark" ADD COLUMN     "universityGrade" TEXT,
ADD COLUMN     "universityTotalMilli" INTEGER;

-- AlterTable
ALTER TABLE "ExamRoom" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedByUserId" TEXT;

-- AlterTable
ALTER TABLE "ExamSchedule" ADD COLUMN     "booksJson" TEXT;

-- AlterTable
ALTER TABLE "ExamSession" ADD COLUMN     "lateResultReason" TEXT;

-- AlterTable
ALTER TABLE "FacultyRecord" ADD COLUMN     "researcherIdsJson" TEXT;

-- AlterTable
ALTER TABLE "HallTicket" ADD COLUMN     "universitySeatNo" TEXT;

-- AlterTable
ALTER TABLE "Internship" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledByUserId" TEXT,
ADD COLUMN     "cancelledReason" TEXT,
ADD COLUMN     "certificateFileId" TEXT,
ADD COLUMN     "daysConfirmed" INTEGER,
ADD COLUMN     "detailJson" TEXT,
ADD COLUMN     "itemMarksJson" TEXT,
ADD COLUMN     "stipendPaise" INTEGER,
ADD COLUMN     "visitsJson" TEXT;

-- AlterTable
ALTER TABLE "Lecture" ADD COLUMN     "facultyMembershipId" TEXT;

-- AlterTable
ALTER TABLE "Malpractice" ADD COLUMN     "holdCode" TEXT,
ADD COLUMN     "number" TEXT,
ADD COLUMN     "offenceCode" TEXT,
ADD COLUMN     "squadVisitId" TEXT;

-- AlterTable
ALTER TABLE "PeerTeamVisit" ADD COLUMN     "cancelledReason" TEXT;

-- AlterTable
ALTER TABLE "Programme" ADD COLUMN     "admissionBasis" TEXT,
ADD COLUMN     "examSystem" TEXT,
ADD COLUMN     "languagesJson" TEXT,
ADD COLUMN     "mode" TEXT,
ADD COLUMN     "months" INTEGER,
ADD COLUMN     "startYear" INTEGER;

-- AlterTable
ALTER TABLE "PupilRecord" ADD COLUMN     "otherProgrammeJson" TEXT;

-- AlterTable
ALTER TABLE "ResearchItem" ADD COLUMN     "checkedAt" TIMESTAMP(3),
ADD COLUMN     "checkedByUserId" TEXT,
ADD COLUMN     "detailJson" TEXT,
ADD COLUMN     "facultyIdsJson" TEXT,
ADD COLUMN     "retractedOn" TEXT;

-- AlterTable
ALTER TABLE "Seating" ADD COLUMN     "answerBook" TEXT,
ADD COLUMN     "markedAt" TIMESTAMP(3),
ADD COLUMN     "markedByUserId" TEXT,
ADD COLUMN     "present" BOOLEAN,
ADD COLUMN     "supplementsJson" TEXT;

-- CreateTable
CREATE TABLE "UniversityRegistration" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "sentOn" TEXT,
    "reference" TEXT,
    "objectionsJson" TEXT NOT NULL DEFAULT '[]',
    "result" TEXT,
    "resultOn" TEXT,
    "updatedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UniversityRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InternalCorrection" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "componentId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "fromTenths" INTEGER,
    "toTenths" INTEGER,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "askedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "InternalCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MalpracticeStep" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "malpracticeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "onDay" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "decision" TEXT,
    "membersJson" TEXT NOT NULL DEFAULT '[]',
    "fileId" TEXT,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "struckAt" TIMESTAMP(3),
    "struckByUserId" TEXT,
    "struckReason" TEXT,

    CONSTRAINT "MalpracticeStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamWithheld" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "reasonCode" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedByUserId" TEXT,

    CONSTRAINT "ExamWithheld_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccreditationRecord" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "cycleNumber" INTEGER NOT NULL DEFAULT 1,
    "reassessment" BOOLEAN NOT NULL DEFAULT false,
    "grade" TEXT,
    "cgpa" DOUBLE PRECISION,
    "fromOn" TEXT,
    "toOn" TEXT,
    "fileId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccreditationRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UniversityRegistration_studentMembershipId_key" ON "UniversityRegistration"("studentMembershipId");

-- CreateIndex
CREATE INDEX "UniversityRegistration_schoolId_sentOn_idx" ON "UniversityRegistration"("schoolId", "sentOn");

-- CreateIndex
CREATE INDEX "InternalCorrection_schoolId_status_idx" ON "InternalCorrection"("schoolId", "status");

-- CreateIndex
CREATE INDEX "InternalCorrection_offeringId_idx" ON "InternalCorrection"("offeringId");

-- CreateIndex
CREATE INDEX "InternalCorrection_componentId_idx" ON "InternalCorrection"("componentId");

-- CreateIndex
CREATE INDEX "InternalCorrection_studentMembershipId_idx" ON "InternalCorrection"("studentMembershipId");

-- CreateIndex
CREATE INDEX "MalpracticeStep_schoolId_idx" ON "MalpracticeStep"("schoolId");

-- CreateIndex
CREATE INDEX "MalpracticeStep_malpracticeId_onDay_idx" ON "MalpracticeStep"("malpracticeId", "onDay");

-- CreateIndex
CREATE INDEX "MalpracticeStep_fileId_idx" ON "MalpracticeStep"("fileId");

-- CreateIndex
CREATE INDEX "ExamWithheld_schoolId_studentMembershipId_idx" ON "ExamWithheld"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE INDEX "ExamWithheld_sessionId_idx" ON "ExamWithheld"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "AccreditationRecord_schoolId_body_title_cycleNumber_reasses_key" ON "AccreditationRecord"("schoolId", "body", "title", "cycleNumber", "reassessment");

-- CreateIndex
CREATE UNIQUE INDEX "HallTicket_sessionId_universitySeatNo_key" ON "HallTicket"("sessionId", "universitySeatNo");

-- CreateIndex
CREATE INDEX "Lecture_facultyMembershipId_idx" ON "Lecture"("facultyMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "Malpractice_schoolId_number_key" ON "Malpractice"("schoolId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Malpractice_squadVisitId_studentMembershipId_key" ON "Malpractice"("squadVisitId", "studentMembershipId");

-- AddForeignKey
ALTER TABLE "UniversityRegistration" ADD CONSTRAINT "UniversityRegistration_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UniversityRegistration" ADD CONSTRAINT "UniversityRegistration_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalCorrection" ADD CONSTRAINT "InternalCorrection_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalCorrection" ADD CONSTRAINT "InternalCorrection_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalCorrection" ADD CONSTRAINT "InternalCorrection_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "InternalComponent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InternalCorrection" ADD CONSTRAINT "InternalCorrection_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Malpractice" ADD CONSTRAINT "Malpractice_squadVisitId_fkey" FOREIGN KEY ("squadVisitId") REFERENCES "ExamSquadVisit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MalpracticeStep" ADD CONSTRAINT "MalpracticeStep_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MalpracticeStep" ADD CONSTRAINT "MalpracticeStep_malpracticeId_fkey" FOREIGN KEY ("malpracticeId") REFERENCES "Malpractice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamWithheld" ADD CONSTRAINT "ExamWithheld_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamWithheld" ADD CONSTRAINT "ExamWithheld_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ExamSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExamWithheld" ADD CONSTRAINT "ExamWithheld_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccreditationRecord" ADD CONSTRAINT "AccreditationRecord_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One standing hold per student and session: a repeated press adds nothing, and a student released may be held back again.
CREATE UNIQUE INDEX "ExamWithheld_one_standing" ON "ExamWithheld"("sessionId", "studentMembershipId") WHERE "releasedAt" IS NULL;

-- One waiting request per test and student; a refused, agreed or withdrawn one stays beside it.
CREATE UNIQUE INDEX "InternalCorrection_one_pending" ON "InternalCorrection"("componentId", "studentMembershipId") WHERE "status" = 'PENDING';

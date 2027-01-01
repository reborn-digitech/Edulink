-- The ground under the courses' part of the second wave of the college work (26 December 2026), laid once so that its
-- builders start together: exact credits, prescribed hours, credit heads and a course to be passed first; open electives
-- and the day a course may be given up; minors, honours and the research year; activity points; a lecture's topic and why
-- one was not held; two laboratory batches at one hour, each with its teacher; what a room is; the college's own dates, its
-- goals and an audit's findings; practice set to a course; the induction programme and the steps against ragging; the
-- number, the last day and the appeals of a certificate request; the papers of a bundle; and file layouts by name.
-- Every new column starts empty and reads as today; no row changes, no table or column is dropped, renamed or made compulsory.
-- Two rules are loosened, neither touching a row: a course's hour is unique with its batch and no longer by the hour alone,
-- as two batches may work at once (one whole-class hour alone is kept under the offering's row lock), and a practice set
-- names a class or an offering, so its class may be empty.
-- The eight new tables carry the school and its row-level security (scripts/gen-rls.ts writes the policies).
-- All of it is `prisma migrate diff` from the live datasource (never a shadow database).

-- DropIndex
DROP INDEX "OfferingSlot_offeringId_weekday_periodId_key";

-- AlterTable
ALTER TABLE "AcademicTerm" ADD COLUMN     "withdrawBy" TEXT;

-- AlterTable
ALTER TABLE "AcademicsSettings" ADD COLUMN     "dutyCounts" TEXT,
ADD COLUMN     "examinerEnters" BOOLEAN;

-- AlterTable
ALTER TABLE "AssessmentAllocation" ADD COLUMN     "papersJson" TEXT;

-- AlterTable
ALTER TABLE "CertificateRequest" ADD COLUMN     "appealsJson" TEXT,
ADD COLUMN     "dueOn" TEXT,
ADD COLUMN     "number" TEXT;

-- AlterTable
ALTER TABLE "CollegeOfficeSettings" ADD COLUMN     "serviceLimitsJson" TEXT;

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "creditHead" TEXT,
ADD COLUMN     "creditsTenths" INTEGER,
ADD COLUMN     "hoursJson" TEXT,
ADD COLUMN     "neededCourseId" TEXT;

-- AlterTable
ALTER TABLE "CourseOffering" ADD COLUMN     "openToJson" TEXT,
ADD COLUMN     "practicalRecordMax" INTEGER;

-- AlterTable
ALTER TABLE "CourseRegistration" ADD COLUMN     "creditHead" TEXT,
ADD COLUMN     "trackId" TEXT,
ADD COLUMN     "withdrawnAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Lecture" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "topic" TEXT;

-- AlterTable
ALTER TABLE "OfferingSlot" ADD COLUMN     "facultyMembershipId" TEXT,
ADD COLUMN     "teachersBeforeJson" TEXT;

-- AlterTable
ALTER TABLE "PracticeAssignment" ADD COLUMN     "offeringId" TEXT,
ADD COLUMN     "questions" INTEGER,
ALTER COLUMN "classId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "RegulatorNotice" ADD COLUMN     "lateUntil" TEXT;

-- AlterTable
ALTER TABLE "Room" ADD COLUMN     "areaSqm" DOUBLE PRECISION,
ADD COLUMN     "building" TEXT,
ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "floor" TEXT,
ADD COLUMN     "photoFileId" TEXT,
ADD COLUMN     "projector" BOOLEAN;

-- CreateTable
CREATE TABLE "FileLayout" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "columnsJson" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FileLayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentTrack" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fromSemester" INTEGER NOT NULL,
    "creditsTenths" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "finishedOn" TEXT,
    "guideMembershipId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentTrack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityPoint" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "onDay" TEXT NOT NULL,
    "hours" INTEGER,
    "asked" INTEGER NOT NULL,
    "given" INTEGER,
    "fileId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CLAIMED',
    "teacherMembershipId" TEXT,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActivityPoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InductionPlan" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "programmesJson" TEXT NOT NULL DEFAULT '[]',
    "sessionsJson" TEXT NOT NULL DEFAULT '[]',
    "minPercent" INTEGER,
    "closedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InductionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InductionMark" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "sessionKey" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "present" BOOLEAN NOT NULL,
    "markedByUserId" TEXT NOT NULL,
    "markedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InductionMark_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpeningStep" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "dueOn" TEXT,
    "ownerMembershipId" TEXT,
    "doneOn" TEXT,
    "byUserId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OpeningStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityAction" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "activityId" TEXT,
    "year" INTEGER,
    "departmentId" TEXT,
    "title" TEXT NOT NULL,
    "targetsJson" TEXT,
    "ownerMembershipId" TEXT,
    "dueOn" TEXT,
    "action" TEXT NOT NULL DEFAULT '',
    "closedOn" TEXT,
    "fileId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QualityAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeDate" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "dueOn" TEXT NOT NULL,
    "ownerMembershipId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "doneOn" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollegeDate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FileLayout_schoolId_purpose_name_key" ON "FileLayout"("schoolId", "purpose", "name");

-- CreateIndex
CREATE INDEX "StudentTrack_schoolId_status_idx" ON "StudentTrack"("schoolId", "status");

-- CreateIndex
CREATE INDEX "StudentTrack_programmeId_idx" ON "StudentTrack"("programmeId");

-- CreateIndex
CREATE INDEX "StudentTrack_guideMembershipId_idx" ON "StudentTrack"("guideMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentTrack_studentMembershipId_programmeId_kind_name_key" ON "StudentTrack"("studentMembershipId", "programmeId", "kind", "name");

-- CreateIndex
CREATE INDEX "ActivityPoint_schoolId_status_idx" ON "ActivityPoint"("schoolId", "status");

-- CreateIndex
CREATE INDEX "ActivityPoint_programmeId_idx" ON "ActivityPoint"("programmeId");

-- CreateIndex
CREATE INDEX "ActivityPoint_teacherMembershipId_status_idx" ON "ActivityPoint"("teacherMembershipId", "status");

-- CreateIndex
CREATE INDEX "ActivityPoint_fileId_idx" ON "ActivityPoint"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "ActivityPoint_studentMembershipId_kind_onDay_title_key" ON "ActivityPoint"("studentMembershipId", "kind", "onDay", "title");

-- CreateIndex
CREATE UNIQUE INDEX "InductionPlan_schoolId_year_name_key" ON "InductionPlan"("schoolId", "year", "name");

-- CreateIndex
CREATE INDEX "InductionMark_schoolId_studentMembershipId_idx" ON "InductionMark"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE INDEX "InductionMark_studentMembershipId_idx" ON "InductionMark"("studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "InductionMark_planId_sessionKey_studentMembershipId_key" ON "InductionMark"("planId", "sessionKey", "studentMembershipId");

-- CreateIndex
CREATE INDEX "OpeningStep_ownerMembershipId_idx" ON "OpeningStep"("ownerMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "OpeningStep_schoolId_year_code_key" ON "OpeningStep"("schoolId", "year", "code");

-- CreateIndex
CREATE INDEX "QualityAction_schoolId_source_closedOn_idx" ON "QualityAction"("schoolId", "source", "closedOn");

-- CreateIndex
CREATE INDEX "QualityAction_activityId_idx" ON "QualityAction"("activityId");

-- CreateIndex
CREATE INDEX "QualityAction_ownerMembershipId_idx" ON "QualityAction"("ownerMembershipId");

-- CreateIndex
CREATE INDEX "CollegeDate_schoolId_dueOn_idx" ON "CollegeDate"("schoolId", "dueOn");

-- CreateIndex
CREATE INDEX "CollegeDate_ownerMembershipId_idx" ON "CollegeDate"("ownerMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeDate_schoolId_title_dueOn_key" ON "CollegeDate"("schoolId", "title", "dueOn");

-- CreateIndex
CREATE UNIQUE INDEX "CertificateRequest_schoolId_number_key" ON "CertificateRequest"("schoolId", "number");

-- CreateIndex
CREATE INDEX "Course_neededCourseId_idx" ON "Course"("neededCourseId");

-- CreateIndex
CREATE INDEX "CourseRegistration_trackId_idx" ON "CourseRegistration"("trackId");

-- CreateIndex
CREATE INDEX "OfferingSlot_facultyMembershipId_idx" ON "OfferingSlot"("facultyMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "OfferingSlot_offeringId_weekday_periodId_labBatchId_key" ON "OfferingSlot"("offeringId", "weekday", "periodId", "labBatchId");

-- CreateIndex
CREATE INDEX "PracticeAssignment_offeringId_idx" ON "PracticeAssignment"("offeringId");

-- CreateIndex
CREATE INDEX "Room_departmentId_idx" ON "Room"("departmentId");

-- AddForeignKey
ALTER TABLE "PracticeAssignment" ADD CONSTRAINT "PracticeAssignment_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FileLayout" ADD CONSTRAINT "FileLayout_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Course" ADD CONSTRAINT "Course_neededCourseId_fkey" FOREIGN KEY ("neededCourseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentTrack" ADD CONSTRAINT "StudentTrack_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentTrack" ADD CONSTRAINT "StudentTrack_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentTrack" ADD CONSTRAINT "StudentTrack_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "Programme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentTrack" ADD CONSTRAINT "StudentTrack_guideMembershipId_fkey" FOREIGN KEY ("guideMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityPoint" ADD CONSTRAINT "ActivityPoint_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityPoint" ADD CONSTRAINT "ActivityPoint_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityPoint" ADD CONSTRAINT "ActivityPoint_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "Programme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityPoint" ADD CONSTRAINT "ActivityPoint_teacherMembershipId_fkey" FOREIGN KEY ("teacherMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseRegistration" ADD CONSTRAINT "CourseRegistration_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "StudentTrack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InductionPlan" ADD CONSTRAINT "InductionPlan_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InductionMark" ADD CONSTRAINT "InductionMark_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InductionMark" ADD CONSTRAINT "InductionMark_planId_fkey" FOREIGN KEY ("planId") REFERENCES "InductionPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InductionMark" ADD CONSTRAINT "InductionMark_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpeningStep" ADD CONSTRAINT "OpeningStep_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpeningStep" ADD CONSTRAINT "OpeningStep_ownerMembershipId_fkey" FOREIGN KEY ("ownerMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityAction" ADD CONSTRAINT "QualityAction_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityAction" ADD CONSTRAINT "QualityAction_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "Activity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityAction" ADD CONSTRAINT "QualityAction_ownerMembershipId_fkey" FOREIGN KEY ("ownerMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeDate" ADD CONSTRAINT "CollegeDate_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeDate" ADD CONSTRAINT "CollegeDate_ownerMembershipId_fkey" FOREIGN KEY ("ownerMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;


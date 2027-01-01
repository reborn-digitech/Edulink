-- The ground under the second wave of the college work, the area of quality, placement, welfare and the office's papers
-- (26 December 2026), laid once so that the builders of its seven lanes start together: proof kept with an accreditation
-- metric; the alumni association, and what came through it; an offer taken back, a job found outside a drive and a batch's
-- figures typed by the college; a funded project's money by financial year, a student project's particulars, and field work
-- with agencies; students' examinations and awards by name, and a cadet's number; what a programme's award asked for;
-- accident insurance and the named counsellor; the office's letters, court cases and information requests; a bus's papers
-- and a trip called off; the main gate and the cameras.
-- Nothing is laid for a student's death or for a student's own request to see the counsellor: both wait for the owner.
-- Every new column on an old table starts empty and reads as today; no row changes, and nothing is dropped, renamed or
-- made compulsory. The new tables carry the school and its row-level security (scripts/gen-rls.ts writes the policies).
-- The tables and columns are `prisma migrate diff` from the live datasource (never a shadow database); the two partial
-- unique indexes at the end are by hand, as Prisma has no word for them.

-- AlterTable
ALTER TABLE "AlumniGift" ADD COLUMN     "throughAssociation" BOOLEAN;

-- AlterTable
ALTER TABLE "AlumniMeet" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledReason" TEXT,
ADD COLUMN     "minutesFileId" TEXT;

-- AlterTable
ALTER TABLE "AlumniMeetRegistration" ADD COLUMN     "attended" BOOLEAN;

-- AlterTable
ALTER TABLE "AlumniReferral" ADD COLUMN     "state" TEXT;

-- AlterTable
ALTER TABLE "Bus" ADD COLUMN     "fitnessTo" TEXT,
ADD COLUMN     "insuranceTo" TEXT,
ADD COLUMN     "permitTo" TEXT,
ADD COLUMN     "pollutionTo" TEXT,
ADD COLUMN     "taxTo" TEXT;

-- AlterTable
ALTER TABLE "CollegeApproval" ADD COLUMN     "declaredAt" TIMESTAMP(3),
ADD COLUMN     "declaredByMembershipId" TEXT,
ADD COLUMN     "feesJson" TEXT;

-- AlterTable
ALTER TABLE "CollegeApprovalPoint" ADD COLUMN     "actionOn" TEXT,
ADD COLUMN     "criterion" TEXT,
ADD COLUMN     "grade" TEXT,
ADD COLUMN     "programmeId" TEXT;

-- AlterTable
ALTER TABLE "CorpsEnrolment" ADD COLUMN     "detailJson" TEXT,
ADD COLUMN     "enrolmentNumber" TEXT;

-- AlterTable
ALTER TABLE "Drive" ADD COLUMN     "vacancies" INTEGER;

-- AlterTable
ALTER TABLE "IqacFile" ADD COLUMN     "place" TEXT,
ADD COLUMN     "takenOn" TEXT;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "joiningProofFileId" TEXT,
ADD COLUMN     "notJoinedOn" TEXT,
ADD COLUMN     "place" TEXT,
ADD COLUMN     "role" TEXT,
ADD COLUMN     "withdrawnAt" TIMESTAMP(3),
ADD COLUMN     "withdrawnByUserId" TEXT,
ADD COLUMN     "withdrawnReason" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "approvedOn" TEXT,
ADD COLUMN     "courseId" TEXT,
ADD COLUMN     "detailJson" TEXT,
ADD COLUMN     "dueOn" TEXT,
ADD COLUMN     "itemMarksJson" TEXT,
ADD COLUMN     "kind" TEXT,
ADD COLUMN     "reportFileId" TEXT,
ADD COLUMN     "submittedOn" TEXT;

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "alumniAssociationJson" TEXT;

-- AlterTable
ALTER TABLE "StaffRecord" ADD COLUMN     "licenceTo" TEXT;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "addedByUserId" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledByUserId" TEXT,
ADD COLUMN     "cancelledReason" TEXT,
ADD COLUMN     "driverMembershipId" TEXT;

-- CreateTable
CREATE TABLE "InsuranceCover" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "insurer" TEXT NOT NULL,
    "policyNumber" TEXT NOT NULL,
    "fromOn" TEXT NOT NULL,
    "toOn" TEXT NOT NULL,
    "coversJson" TEXT NOT NULL DEFAULT '{}',
    "fileId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsuranceCover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsuranceClaim" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "coverId" TEXT NOT NULL,
    "incidentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "toldOn" TEXT,
    "claimedOn" TEXT,
    "settledOn" TEXT,
    "claimNumber" TEXT NOT NULL DEFAULT '',
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsuranceClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Counsellor" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "membershipId" TEXT,
    "outsideName" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "qualification" TEXT NOT NULL,
    "sinceDay" TEXT NOT NULL,
    "endedDay" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Counsellor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GateEntry" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "passNumber" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "toSee" TEXT NOT NULL DEFAULT '',
    "vehicle" TEXT NOT NULL DEFAULT '',
    "goods" TEXT NOT NULL DEFAULT '',
    "inAt" TIMESTAMP(3),
    "outAt" TIMESTAMP(3),
    "byUserId" TEXT NOT NULL,

    CONSTRAINT "GateEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Camera" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "keepsDays" INTEGER,
    "inChargeMembershipId" TEXT,
    "faultSince" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Camera_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Letter" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "onDay" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "theirNumber" TEXT NOT NULL DEFAULT '',
    "deskMembershipId" TEXT,
    "replyBy" TEXT,
    "closedOn" TEXT,
    "answersId" TEXT,
    "courtCaseId" TEXT,
    "informationRequestId" TEXT,
    "fileId" TEXT,
    "cancelledReason" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Letter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourtCase" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "court" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "lawyer" TEXT NOT NULL DEFAULT '',
    "nextOn" TEXT,
    "hearingsJson" TEXT NOT NULL DEFAULT '[]',
    "closedOn" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CourtCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InformationRequest" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "receivedOn" TEXT NOT NULL,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "applicant" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "feePaise" INTEGER,
    "furtherFeePaise" INTEGER,
    "feeAskedOn" TEXT,
    "feePaidOn" TEXT,
    "transferredOn" TEXT,
    "transferredTo" TEXT NOT NULL DEFAULT '',
    "answeredOn" TEXT,
    "answer" TEXT,
    "refusedUnderJson" TEXT,
    "appealOn" TEXT,
    "appealOrderOn" TEXT,
    "appealResult" TEXT,
    "secondAppealOn" TEXT,
    "secondOrderOn" TEXT,
    "secondResult" TEXT,
    "closedOn" TEXT,
    "cancelledReason" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InformationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutsideJob" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "employer" TEXT NOT NULL,
    "employerContact" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL DEFAULT '',
    "place" TEXT NOT NULL DEFAULT '',
    "packageRupees" INTEGER,
    "joinedOn" TEXT,
    "source" TEXT NOT NULL,
    "proofFileId" TEXT,
    "recordedByUserId" TEXT NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutsideJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldAgency" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL DEFAULT '',
    "contact" TEXT NOT NULL DEFAULT '',
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FieldAgency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldPlacement" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "teacherMembershipId" TEXT,
    "supervisorRole" TEXT NOT NULL DEFAULT '',
    "fromKey" TEXT NOT NULL,
    "toKey" TEXT NOT NULL,
    "daysJson" TEXT NOT NULL DEFAULT '[]',
    "hoursAsked" INTEGER,
    "certificateFileId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FieldPlacement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FieldWeek" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "placementId" TEXT NOT NULL,
    "weekOf" TEXT NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "report" TEXT NOT NULL DEFAULT '',
    "meetingOn" TEXT,
    "meetingNote" TEXT NOT NULL DEFAULT '',
    "hoursConfirmed" DOUBLE PRECISION,
    "confirmedByUserId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "returnedNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FieldWeek_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlacementBatchTotal" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "batchYear" INTEGER NOT NULL,
    "admitted" INTEGER,
    "outgoing" INTEGER NOT NULL,
    "placed" INTEGER NOT NULL,
    "higherStudies" INTEGER NOT NULL,
    "entrepreneurs" INTEGER,
    "medianRupees" INTEGER,
    "proofFileId" TEXT NOT NULL,
    "enteredByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlacementBatchTotal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetricProof" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "framework" TEXT NOT NULL,
    "metricCode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "fileId" TEXT,
    "link" TEXT,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,

    CONSTRAINT "MetricProof_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchMoney" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "researchItemId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "onDay" TEXT NOT NULL DEFAULT '',
    "amountPaise" BIGINT NOT NULL,
    "teacherSharePaise" BIGINT,
    "reference" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchMoney_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentAchievement" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "event" TEXT NOT NULL DEFAULT '',
    "level" TEXT,
    "year" INTEGER NOT NULL,
    "onDay" TEXT,
    "teamKey" TEXT,
    "detailJson" TEXT,
    "fileId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentAchievement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InsuranceCover_schoolId_policyNumber_fromOn_key" ON "InsuranceCover"("schoolId", "policyNumber", "fromOn");

-- CreateIndex
CREATE INDEX "InsuranceClaim_schoolId_status_idx" ON "InsuranceClaim"("schoolId", "status");

-- CreateIndex
CREATE INDEX "InsuranceClaim_coverId_idx" ON "InsuranceClaim"("coverId");

-- CreateIndex
CREATE UNIQUE INDEX "InsuranceClaim_incidentId_coverId_key" ON "InsuranceClaim"("incidentId", "coverId");

-- CreateIndex
CREATE INDEX "Counsellor_schoolId_endedDay_idx" ON "Counsellor"("schoolId", "endedDay");

-- CreateIndex
CREATE UNIQUE INDEX "GateEntry_schoolId_dayKey_passNumber_key" ON "GateEntry"("schoolId", "dayKey", "passNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Camera_schoolId_place_key" ON "Camera"("schoolId", "place");

-- CreateIndex
CREATE INDEX "Letter_schoolId_replyBy_idx" ON "Letter"("schoolId", "replyBy");

-- CreateIndex
CREATE INDEX "Letter_deskMembershipId_idx" ON "Letter"("deskMembershipId");

-- CreateIndex
CREATE INDEX "Letter_answersId_idx" ON "Letter"("answersId");

-- CreateIndex
CREATE INDEX "Letter_courtCaseId_idx" ON "Letter"("courtCaseId");

-- CreateIndex
CREATE INDEX "Letter_informationRequestId_idx" ON "Letter"("informationRequestId");

-- CreateIndex
CREATE INDEX "Letter_fileId_idx" ON "Letter"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "Letter_schoolId_direction_year_number_key" ON "Letter"("schoolId", "direction", "year", "number");

-- CreateIndex
CREATE INDEX "CourtCase_schoolId_nextOn_idx" ON "CourtCase"("schoolId", "nextOn");

-- CreateIndex
CREATE UNIQUE INDEX "CourtCase_schoolId_court_number_key" ON "CourtCase"("schoolId", "court", "number");

-- CreateIndex
CREATE UNIQUE INDEX "InformationRequest_schoolId_year_number_key" ON "InformationRequest"("schoolId", "year", "number");

-- CreateIndex
CREATE INDEX "OutsideJob_schoolId_idx" ON "OutsideJob"("schoolId");

-- CreateIndex
CREATE INDEX "OutsideJob_proofFileId_idx" ON "OutsideJob"("proofFileId");

-- CreateIndex
CREATE UNIQUE INDEX "OutsideJob_studentMembershipId_employer_role_key" ON "OutsideJob"("studentMembershipId", "employer", "role");

-- CreateIndex
CREATE UNIQUE INDEX "FieldAgency_schoolId_name_city_key" ON "FieldAgency"("schoolId", "name", "city");

-- CreateIndex
CREATE INDEX "FieldPlacement_schoolId_fromKey_idx" ON "FieldPlacement"("schoolId", "fromKey");

-- CreateIndex
CREATE INDEX "FieldPlacement_studentMembershipId_idx" ON "FieldPlacement"("studentMembershipId");

-- CreateIndex
CREATE INDEX "FieldPlacement_agencyId_idx" ON "FieldPlacement"("agencyId");

-- CreateIndex
CREATE INDEX "FieldPlacement_teacherMembershipId_idx" ON "FieldPlacement"("teacherMembershipId");

-- CreateIndex
CREATE INDEX "FieldPlacement_certificateFileId_idx" ON "FieldPlacement"("certificateFileId");

-- CreateIndex
CREATE UNIQUE INDEX "FieldPlacement_offeringId_studentMembershipId_agencyId_from_key" ON "FieldPlacement"("offeringId", "studentMembershipId", "agencyId", "fromKey");

-- CreateIndex
CREATE INDEX "FieldWeek_schoolId_weekOf_idx" ON "FieldWeek"("schoolId", "weekOf");

-- CreateIndex
CREATE UNIQUE INDEX "FieldWeek_placementId_weekOf_key" ON "FieldWeek"("placementId", "weekOf");

-- CreateIndex
CREATE INDEX "PlacementBatchTotal_schoolId_batchYear_idx" ON "PlacementBatchTotal"("schoolId", "batchYear");

-- CreateIndex
CREATE UNIQUE INDEX "PlacementBatchTotal_programmeId_batchYear_key" ON "PlacementBatchTotal"("programmeId", "batchYear");

-- CreateIndex
CREATE INDEX "MetricProof_schoolId_idx" ON "MetricProof"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "MetricProof_cycleId_framework_metricCode_fileId_key" ON "MetricProof"("cycleId", "framework", "metricCode", "fileId");

-- CreateIndex
CREATE UNIQUE INDEX "MetricProof_cycleId_framework_metricCode_link_key" ON "MetricProof"("cycleId", "framework", "metricCode", "link");

-- CreateIndex
CREATE INDEX "ResearchMoney_schoolId_year_idx" ON "ResearchMoney"("schoolId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "ResearchMoney_researchItemId_kind_year_onDay_reference_amou_key" ON "ResearchMoney"("researchItemId", "kind", "year", "onDay", "reference", "amountPaise");

-- CreateIndex
CREATE INDEX "StudentAchievement_schoolId_kind_year_idx" ON "StudentAchievement"("schoolId", "kind", "year");

-- CreateIndex
CREATE INDEX "StudentAchievement_fileId_idx" ON "StudentAchievement"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentAchievement_studentMembershipId_kind_code_title_even_key" ON "StudentAchievement"("studentMembershipId", "kind", "code", "title", "event", "year");

-- CreateIndex
CREATE INDEX "CollegeApprovalPoint_programmeId_idx" ON "CollegeApprovalPoint"("programmeId");

-- CreateIndex
CREATE UNIQUE INDEX "CorpsEnrolment_schoolId_corps_enrolmentNumber_key" ON "CorpsEnrolment"("schoolId", "corps", "enrolmentNumber");

-- CreateIndex
CREATE INDEX "Project_courseId_idx" ON "Project"("courseId");

-- CreateIndex
CREATE INDEX "Project_reportFileId_idx" ON "Project"("reportFileId");

-- AddForeignKey
ALTER TABLE "InsuranceCover" ADD CONSTRAINT "InsuranceCover_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_coverId_fkey" FOREIGN KEY ("coverId") REFERENCES "InsuranceCover"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Counsellor" ADD CONSTRAINT "Counsellor_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GateEntry" ADD CONSTRAINT "GateEntry_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Camera" ADD CONSTRAINT "Camera_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_answersId_fkey" FOREIGN KEY ("answersId") REFERENCES "Letter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_courtCaseId_fkey" FOREIGN KEY ("courtCaseId") REFERENCES "CourtCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Letter" ADD CONSTRAINT "Letter_informationRequestId_fkey" FOREIGN KEY ("informationRequestId") REFERENCES "InformationRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourtCase" ADD CONSTRAINT "CourtCase_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InformationRequest" ADD CONSTRAINT "InformationRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutsideJob" ADD CONSTRAINT "OutsideJob_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutsideJob" ADD CONSTRAINT "OutsideJob_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldAgency" ADD CONSTRAINT "FieldAgency_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldPlacement" ADD CONSTRAINT "FieldPlacement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldPlacement" ADD CONSTRAINT "FieldPlacement_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "CourseOffering"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldPlacement" ADD CONSTRAINT "FieldPlacement_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldPlacement" ADD CONSTRAINT "FieldPlacement_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "FieldAgency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldWeek" ADD CONSTRAINT "FieldWeek_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FieldWeek" ADD CONSTRAINT "FieldWeek_placementId_fkey" FOREIGN KEY ("placementId") REFERENCES "FieldPlacement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlacementBatchTotal" ADD CONSTRAINT "PlacementBatchTotal_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlacementBatchTotal" ADD CONSTRAINT "PlacementBatchTotal_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "Programme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetricProof" ADD CONSTRAINT "MetricProof_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetricProof" ADD CONSTRAINT "MetricProof_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "AccreditationCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchMoney" ADD CONSTRAINT "ResearchMoney_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchMoney" ADD CONSTRAINT "ResearchMoney_researchItemId_fkey" FOREIGN KEY ("researchItemId") REFERENCES "ResearchItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentAchievement" ADD CONSTRAINT "StudentAchievement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentAchievement" ADD CONSTRAINT "StudentAchievement_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalPoint" ADD CONSTRAINT "CollegeApprovalPoint_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "Programme"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- One standing row for a counsellor of the college's staff, and one for an outside one of the same name; an ended row stays beside it.
CREATE UNIQUE INDEX "Counsellor_one_standing" ON "Counsellor"("schoolId", "membershipId") WHERE "endedDay" IS NULL;
CREATE UNIQUE INDEX "Counsellor_one_standing_outside" ON "Counsellor"("schoolId", "outsideName") WHERE "endedDay" IS NULL AND "membershipId" IS NULL;

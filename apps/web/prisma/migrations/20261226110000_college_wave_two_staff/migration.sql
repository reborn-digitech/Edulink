-- The ground under the second wave of the college work, the staff's part (26 December 2026), laid once so that its builders start
-- together: a teacher's degrees, past posts, council registrations and university approvals; sanctioned posts; a yearly appraisal in
-- stages; leave by kind with a book for each person; gratuity nominations, labour agencies and work paid by the hour; the amount a fee
-- order allows, money paid on to the university, the audited year and the proposal to the fee authority; laboratories, instruments and
-- repairs; the accession register; and charges taken back, stores moved and batches with a last day.
-- Every new column starts empty and reads as today; no row changes, and nothing is dropped, renamed or made compulsory.
-- The twenty-two new tables carry the school and its row-level security (scripts/gen-rls.ts writes the policies).
-- The tables and columns are `prisma migrate diff` from the live datasource (never a shadow database); the partial unique
-- indexes at the end are by hand, as Prisma has no word for them.

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "calibratedOn" TEXT,
ADD COLUMN     "calibrationDueOn" TEXT,
ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "disposalJson" TEXT,
ADD COLUMN     "make" TEXT,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "moneySource" TEXT,
ADD COLUMN     "serialNumber" TEXT;

-- AlterTable
ALTER TABLE "FacultyRecord" ADD COLUMN     "degreeSubject" TEXT,
ADD COLUMN     "eligibilityJson" TEXT,
ADD COLUMN     "selectionMode" TEXT,
ADD COLUMN     "subjectsJson" TEXT;

-- AlterTable
ALTER TABLE "FeeDemand" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledByUserId" TEXT,
ADD COLUMN     "waiverJson" TEXT,
ADD COLUMN     "waiverStatus" TEXT;

-- AlterTable
ALTER TABLE "FeeStructure" ADD COLUMN     "approvedOn" TEXT,
ADD COLUMN     "approvedPaise" INTEGER,
ADD COLUMN     "approvedToSession" INTEGER,
ADD COLUMN     "excessByUserId" TEXT,
ADD COLUMN     "excessReason" TEXT;

-- AlterTable
ALTER TABLE "InventoryItem" ADD COLUMN     "hazardClass" TEXT;

-- AlterTable
ALTER TABLE "LeaveRequest" ADD COLUMN     "halfDay" TEXT,
ADD COLUMN     "paperSeenAt" TIMESTAMP(3),
ADD COLUMN     "paperSeenByUserId" TEXT,
ADD COLUMN     "rejoinedOn" TEXT;

-- AlterTable
ALTER TABLE "LibraryCopy" ADD COLUMN     "billRef" TEXT,
ADD COLUMN     "missingSince" TEXT,
ADD COLUMN     "pricePaise" INTEGER,
ADD COLUMN     "receivedOn" TEXT,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "supplier" TEXT,
ADD COLUMN     "withdrawnOn" TEXT,
ADD COLUMN     "withdrawnReason" TEXT;

-- AlterTable
ALTER TABLE "LibraryEResource" ADD COLUMN     "costPaise" INTEGER,
ADD COLUMN     "memberNumber" TEXT,
ADD COLUMN     "termsBeforeJson" TEXT,
ADD COLUMN     "usersJson" TEXT,
ADD COLUMN     "validFrom" TEXT,
ADD COLUMN     "validUntil" TEXT;

-- AlterTable
ALTER TABLE "LibrarySettings" ADD COLUMN     "lastStockCheckJson" TEXT,
ADD COLUMN     "minimumsJson" TEXT;

-- AlterTable
ALTER TABLE "LibraryTitle" ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "edition" TEXT;

-- AlterTable
ALTER TABLE "PayrollSettings" ADD COLUMN     "retirementAgeOther" INTEGER,
ADD COLUMN     "retirementAgeTeaching" INTEGER;

-- AlterTable
ALTER TABLE "StaffRecord" ADD COLUMN     "staffGroup" TEXT;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "batchNumber" TEXT,
ADD COLUMN     "expiresOn" TEXT,
ADD COLUMN     "moveKey" TEXT;

-- CreateTable
CREATE TABLE "LeaveRule" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "staffKind" TEXT NOT NULL DEFAULT '',
    "appointment" TEXT NOT NULL DEFAULT '',
    "halfDaysAYear" INTEGER NOT NULL,
    "carryToHalfDays" INTEGER DEFAULT 0,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaveCredit" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "halfDays" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "byUserId" TEXT,
    "requestKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UniversityRemittance" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "academicYearId" TEXT NOT NULL,
    "headId" TEXT NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "students" INTEGER,
    "paidOn" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "voidedAt" TIMESTAMP(3),
    "voidedByUserId" TEXT,
    "voidReason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UniversityRemittance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "YearAccount" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "auditorName" TEXT,
    "auditedOn" TEXT,
    "fileId" TEXT,
    "linesJson" TEXT NOT NULL DEFAULT '{}',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YearAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeProposal" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "state" TEXT NOT NULL,
    "sentOn" TEXT,
    "applicationNumber" TEXT,
    "lateCause" TEXT,
    "interimOrderOn" TEXT,
    "finalOrderOn" TEXT,
    "reviewAskedOn" TEXT,
    "interimFileId" TEXT,
    "orderFileId" TEXT,
    "linesJson" TEXT NOT NULL DEFAULT '{}',
    "coursesJson" TEXT NOT NULL DEFAULT '[]',
    "studentsJson" TEXT NOT NULL DEFAULT '[]',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeeProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffPost" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "staffKind" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "staffGroup" TEXT,
    "departmentId" TEXT,
    "subject" TEXT NOT NULL DEFAULT '',
    "category" TEXT,
    "funding" TEXT,
    "orderNumber" TEXT,
    "orderDay" TEXT,
    "holderMembershipId" TEXT,
    "heldSince" TEXT,
    "holdersBeforeJson" TEXT,
    "vacantSince" TEXT,
    "vacantReason" TEXT,
    "abolishedOn" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StaffPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppraisalRound" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "form" TEXT NOT NULL,
    "opensOn" TEXT NOT NULL,
    "closesOn" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppraisalRound_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppraisalSheet" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'SELF',
    "selfJson" TEXT NOT NULL DEFAULT '{}',
    "headJson" TEXT NOT NULL DEFAULT '{}',
    "reviewerJson" TEXT NOT NULL DEFAULT '{}',
    "scoreJson" TEXT NOT NULL DEFAULT '{}',
    "sentAt" TIMESTAMP(3),
    "headAt" TIMESTAMP(3),
    "headByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedByUserId" TEXT,
    "returnedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppraisalSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Laboratory" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "departmentId" TEXT,
    "technicianMembershipId" TEXT,
    "technicianName" TEXT,
    "technicianQualification" TEXT,
    "hoursAWeek" INTEGER,
    "safetyJson" TEXT NOT NULL DEFAULT '{}',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Laboratory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabRequirement" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL,
    "number" INTEGER,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "source" TEXT NOT NULL DEFAULT '',
    "heldJson" TEXT NOT NULL DEFAULT '{}',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EquipmentUse" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "minutes" INTEGER NOT NULL,
    "membershipId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "byUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EquipmentUse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceRequest" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "roomId" TEXT,
    "place" TEXT NOT NULL DEFAULT '',
    "assetId" TEXT,
    "text" TEXT NOT NULL,
    "fileId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedMembershipId" TEXT,
    "vendorId" TEXT,
    "outcome" TEXT,
    "costPaise" INTEGER,
    "doneOn" TEXT,
    "askedByMembershipId" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "closedByUserId" TEXT,
    "requestKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenanceContract" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "vendorId" TEXT,
    "number" TEXT,
    "users" INTEGER,
    "costPaise" INTEGER,
    "fromDay" TEXT NOT NULL,
    "toDay" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "endedAt" TIMESTAMP(3),
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaintenanceContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GratuityNomination" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "askedOn" TEXT,
    "receivedOn" TEXT,
    "checkedOn" TEXT,
    "checkedByUserId" TEXT,
    "fileId" TEXT,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GratuityNomination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabourAgency" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "work" TEXT NOT NULL,
    "licenceNumber" TEXT,
    "validUntil" TEXT,
    "workers" INTEGER,
    "endedAt" TIMESTAMP(3),
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabourAgency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabourAgencyMonth" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "workers" INTEGER,
    "wagesProofFileId" TEXT,
    "insuranceProofFileId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabourAgencyMonth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Engagement" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromKey" TEXT NOT NULL,
    "toKey" TEXT NOT NULL,
    "ratePaise" INTEGER NOT NULL,
    "per" TEXT NOT NULL,
    "limitsJson" TEXT NOT NULL DEFAULT '{}',
    "departmentId" TEXT,
    "work" TEXT NOT NULL DEFAULT '',
    "sector" TEXT,
    "industryYears" INTEGER,
    "fundedBy" TEXT,
    "universityShareBp" INTEGER,
    "coversJson" TEXT,
    "endedOn" TEXT,
    "endedReason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Engagement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EngagementHours" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "minutes" INTEGER NOT NULL,
    "lectureId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "returnedReason" TEXT,
    "billId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EngagementHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EngagementBill" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "engagementId" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "unitsCenti" INTEGER NOT NULL,
    "ratePaise" INTEGER NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "universitySharePaise" INTEGER NOT NULL DEFAULT 0,
    "paidOn" TEXT,
    "reference" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedByUserId" TEXT,
    "voidReason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EngagementBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherDegree" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "university" TEXT NOT NULL DEFAULT '',
    "year" INTEGER NOT NULL,
    "division" TEXT,
    "confirmedByUserId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "returnedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherDegree_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherPost" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "employer" TEXT NOT NULL DEFAULT '',
    "post" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fromKey" TEXT NOT NULL,
    "toKey" TEXT,
    "confirmedByUserId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "returnedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeacherCredential" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "number" TEXT,
    "approvalType" TEXT,
    "subject" TEXT NOT NULL DEFAULT '',
    "issuedOn" TEXT,
    "validUntil" TEXT,
    "proposalSentOn" TEXT,
    "portalJoinedOn" TEXT,
    "portalLeftOn" TEXT,
    "fileId" TEXT,
    "endedAt" TIMESTAMP(3),
    "endedReason" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeacherCredential_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeaveRule_schoolId_kind_staffKind_appointment_key" ON "LeaveRule"("schoolId", "kind", "staffKind", "appointment");

-- CreateIndex
CREATE INDEX "LeaveCredit_schoolId_year_idx" ON "LeaveCredit"("schoolId", "year");

-- CreateIndex
CREATE INDEX "LeaveCredit_membershipId_kind_year_idx" ON "LeaveCredit"("membershipId", "kind", "year");

-- CreateIndex
CREATE UNIQUE INDEX "LeaveCredit_membershipId_requestKey_key" ON "LeaveCredit"("membershipId", "requestKey");

-- CreateIndex
CREATE INDEX "UniversityRemittance_schoolId_academicYearId_idx" ON "UniversityRemittance"("schoolId", "academicYearId");

-- CreateIndex
CREATE INDEX "UniversityRemittance_academicYearId_idx" ON "UniversityRemittance"("academicYearId");

-- CreateIndex
CREATE INDEX "UniversityRemittance_headId_idx" ON "UniversityRemittance"("headId");

-- CreateIndex
CREATE INDEX "YearAccount_fileId_idx" ON "YearAccount"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "YearAccount_schoolId_year_key" ON "YearAccount"("schoolId", "year");

-- CreateIndex
CREATE INDEX "FeeProposal_interimFileId_idx" ON "FeeProposal"("interimFileId");

-- CreateIndex
CREATE INDEX "FeeProposal_orderFileId_idx" ON "FeeProposal"("orderFileId");

-- CreateIndex
CREATE UNIQUE INDEX "FeeProposal_schoolId_year_key" ON "FeeProposal"("schoolId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "StaffPost_holderMembershipId_key" ON "StaffPost"("holderMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "StaffPost_schoolId_code_key" ON "StaffPost"("schoolId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "AppraisalRound_schoolId_year_form_key" ON "AppraisalRound"("schoolId", "year", "form");

-- CreateIndex
CREATE INDEX "AppraisalSheet_schoolId_stage_idx" ON "AppraisalSheet"("schoolId", "stage");

-- CreateIndex
CREATE INDEX "AppraisalSheet_membershipId_idx" ON "AppraisalSheet"("membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "AppraisalSheet_roundId_membershipId_key" ON "AppraisalSheet"("roundId", "membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "Laboratory_roomId_key" ON "Laboratory"("roomId");

-- CreateIndex
CREATE INDEX "Laboratory_schoolId_idx" ON "Laboratory"("schoolId");

-- CreateIndex
CREATE INDEX "Laboratory_technicianMembershipId_idx" ON "Laboratory"("technicianMembershipId");

-- CreateIndex
CREATE INDEX "LabRequirement_schoolId_roomId_idx" ON "LabRequirement"("schoolId", "roomId");

-- CreateIndex
CREATE UNIQUE INDEX "LabRequirement_roomId_courseId_kind_name_key" ON "LabRequirement"("roomId", "courseId", "kind", "name");

-- CreateIndex
CREATE INDEX "EquipmentUse_schoolId_dateKey_idx" ON "EquipmentUse"("schoolId", "dateKey");

-- CreateIndex
CREATE INDEX "EquipmentUse_membershipId_idx" ON "EquipmentUse"("membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "EquipmentUse_assetId_dateKey_startMinute_key" ON "EquipmentUse"("assetId", "dateKey", "startMinute");

-- CreateIndex
CREATE INDEX "ServiceRequest_schoolId_status_idx" ON "ServiceRequest"("schoolId", "status");

-- CreateIndex
CREATE INDEX "ServiceRequest_assetId_idx" ON "ServiceRequest"("assetId");

-- CreateIndex
CREATE INDEX "ServiceRequest_vendorId_idx" ON "ServiceRequest"("vendorId");

-- CreateIndex
CREATE INDEX "ServiceRequest_assignedMembershipId_idx" ON "ServiceRequest"("assignedMembershipId");

-- CreateIndex
CREATE INDEX "ServiceRequest_fileId_idx" ON "ServiceRequest"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceRequest_askedByMembershipId_requestKey_key" ON "ServiceRequest"("askedByMembershipId", "requestKey");

-- CreateIndex
CREATE INDEX "MaintenanceContract_schoolId_toDay_idx" ON "MaintenanceContract"("schoolId", "toDay");

-- CreateIndex
CREATE INDEX "MaintenanceContract_vendorId_idx" ON "MaintenanceContract"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "MaintenanceContract_schoolId_title_fromDay_key" ON "MaintenanceContract"("schoolId", "title", "fromDay");

-- CreateIndex
CREATE INDEX "GratuityNomination_schoolId_idx" ON "GratuityNomination"("schoolId");

-- CreateIndex
CREATE INDEX "GratuityNomination_membershipId_idx" ON "GratuityNomination"("membershipId");

-- CreateIndex
CREATE INDEX "GratuityNomination_fileId_idx" ON "GratuityNomination"("fileId");

-- CreateIndex
CREATE INDEX "LabourAgency_schoolId_idx" ON "LabourAgency"("schoolId");

-- CreateIndex
CREATE INDEX "LabourAgencyMonth_schoolId_monthKey_idx" ON "LabourAgencyMonth"("schoolId", "monthKey");

-- CreateIndex
CREATE INDEX "LabourAgencyMonth_wagesProofFileId_idx" ON "LabourAgencyMonth"("wagesProofFileId");

-- CreateIndex
CREATE INDEX "LabourAgencyMonth_insuranceProofFileId_idx" ON "LabourAgencyMonth"("insuranceProofFileId");

-- CreateIndex
CREATE UNIQUE INDEX "LabourAgencyMonth_agencyId_monthKey_key" ON "LabourAgencyMonth"("agencyId", "monthKey");

-- CreateIndex
CREATE INDEX "Engagement_schoolId_toKey_idx" ON "Engagement"("schoolId", "toKey");

-- CreateIndex
CREATE UNIQUE INDEX "Engagement_membershipId_kind_fromKey_work_key" ON "Engagement"("membershipId", "kind", "fromKey", "work");

-- CreateIndex
CREATE INDEX "EngagementHours_schoolId_dateKey_idx" ON "EngagementHours"("schoolId", "dateKey");

-- CreateIndex
CREATE INDEX "EngagementHours_billId_idx" ON "EngagementHours"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "EngagementHours_lectureId_key" ON "EngagementHours"("lectureId");

-- CreateIndex
CREATE UNIQUE INDEX "EngagementHours_engagementId_dateKey_startMinute_key" ON "EngagementHours"("engagementId", "dateKey", "startMinute");

-- CreateIndex
CREATE INDEX "EngagementBill_schoolId_monthKey_idx" ON "EngagementBill"("schoolId", "monthKey");

-- CreateIndex
CREATE INDEX "EngagementBill_engagementId_monthKey_idx" ON "EngagementBill"("engagementId", "monthKey");

-- CreateIndex
CREATE INDEX "TeacherDegree_schoolId_membershipId_idx" ON "TeacherDegree"("schoolId", "membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherDegree_membershipId_level_title_subject_year_key" ON "TeacherDegree"("membershipId", "level", "title", "subject", "year");

-- CreateIndex
CREATE INDEX "TeacherPost_schoolId_membershipId_idx" ON "TeacherPost"("schoolId", "membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "TeacherPost_membershipId_employer_post_fromKey_key" ON "TeacherPost"("membershipId", "employer", "post", "fromKey");

-- CreateIndex
CREATE INDEX "TeacherCredential_schoolId_validUntil_idx" ON "TeacherCredential"("schoolId", "validUntil");

-- CreateIndex
CREATE INDEX "TeacherCredential_membershipId_idx" ON "TeacherCredential"("membershipId");

-- CreateIndex
CREATE INDEX "TeacherCredential_fileId_idx" ON "TeacherCredential"("fileId");

-- CreateIndex
CREATE INDEX "Asset_schoolId_calibrationDueOn_idx" ON "Asset"("schoolId", "calibrationDueOn");

-- CreateIndex
CREATE INDEX "StockMovement_schoolId_expiresOn_idx" ON "StockMovement"("schoolId", "expiresOn");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_schoolId_moveKey_kind_itemId_location_key" ON "StockMovement"("schoolId", "moveKey", "kind", "itemId", "location");

-- AddForeignKey
ALTER TABLE "LeaveRule" ADD CONSTRAINT "LeaveRule_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveCredit" ADD CONSTRAINT "LeaveCredit_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaveCredit" ADD CONSTRAINT "LeaveCredit_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UniversityRemittance" ADD CONSTRAINT "UniversityRemittance_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UniversityRemittance" ADD CONSTRAINT "UniversityRemittance_academicYearId_fkey" FOREIGN KEY ("academicYearId") REFERENCES "AcademicYear"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UniversityRemittance" ADD CONSTRAINT "UniversityRemittance_headId_fkey" FOREIGN KEY ("headId") REFERENCES "FeeHead"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "YearAccount" ADD CONSTRAINT "YearAccount_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeProposal" ADD CONSTRAINT "FeeProposal_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffPost" ADD CONSTRAINT "StaffPost_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffPost" ADD CONSTRAINT "StaffPost_holderMembershipId_fkey" FOREIGN KEY ("holderMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppraisalRound" ADD CONSTRAINT "AppraisalRound_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppraisalSheet" ADD CONSTRAINT "AppraisalSheet_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppraisalSheet" ADD CONSTRAINT "AppraisalSheet_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "AppraisalRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppraisalSheet" ADD CONSTRAINT "AppraisalSheet_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Laboratory" ADD CONSTRAINT "Laboratory_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Laboratory" ADD CONSTRAINT "Laboratory_technicianMembershipId_fkey" FOREIGN KEY ("technicianMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabRequirement" ADD CONSTRAINT "LabRequirement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentUse" ADD CONSTRAINT "EquipmentUse_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentUse" ADD CONSTRAINT "EquipmentUse_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentUse" ADD CONSTRAINT "EquipmentUse_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_askedByMembershipId_fkey" FOREIGN KEY ("askedByMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceRequest" ADD CONSTRAINT "ServiceRequest_assignedMembershipId_fkey" FOREIGN KEY ("assignedMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceContract" ADD CONSTRAINT "MaintenanceContract_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceContract" ADD CONSTRAINT "MaintenanceContract_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GratuityNomination" ADD CONSTRAINT "GratuityNomination_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GratuityNomination" ADD CONSTRAINT "GratuityNomination_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabourAgency" ADD CONSTRAINT "LabourAgency_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabourAgencyMonth" ADD CONSTRAINT "LabourAgencyMonth_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabourAgencyMonth" ADD CONSTRAINT "LabourAgencyMonth_agencyId_fkey" FOREIGN KEY ("agencyId") REFERENCES "LabourAgency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Engagement" ADD CONSTRAINT "Engagement_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Engagement" ADD CONSTRAINT "Engagement_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementHours" ADD CONSTRAINT "EngagementHours_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementHours" ADD CONSTRAINT "EngagementHours_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementHours" ADD CONSTRAINT "EngagementHours_lectureId_fkey" FOREIGN KEY ("lectureId") REFERENCES "Lecture"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementHours" ADD CONSTRAINT "EngagementHours_billId_fkey" FOREIGN KEY ("billId") REFERENCES "EngagementBill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementBill" ADD CONSTRAINT "EngagementBill_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngagementBill" ADD CONSTRAINT "EngagementBill_engagementId_fkey" FOREIGN KEY ("engagementId") REFERENCES "Engagement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherDegree" ADD CONSTRAINT "TeacherDegree_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherDegree" ADD CONSTRAINT "TeacherDegree_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherPost" ADD CONSTRAINT "TeacherPost_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherPost" ADD CONSTRAINT "TeacherPost_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherCredential" ADD CONSTRAINT "TeacherCredential_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherCredential" ADD CONSTRAINT "TeacherCredential_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One standing row per number: the same registration typed twice is one; a renewal ends the old row first.
CREATE UNIQUE INDEX "TeacherCredential_one_standing" ON "TeacherCredential"("membershipId", "kind", "body", "number", "subject") WHERE "endedAt" IS NULL AND "number" IS NOT NULL;

-- One open proposal per teacher, council or university, and subject.
CREATE UNIQUE INDEX "TeacherCredential_one_proposal" ON "TeacherCredential"("membershipId", "kind", "body", "subject") WHERE "endedAt" IS NULL AND "number" IS NULL;

-- A leave book opens once, and a year is credited and carried once, however often the button is pressed; corrections may repeat.
CREATE UNIQUE INDEX "LeaveCredit_once_a_year" ON "LeaveCredit"("membershipId", "kind", "year", "reason") WHERE "reason" IN ('OPENING', 'YEARLY', 'CARRIED', 'CARRIED_OUT');

-- One standing nomination per person; a newer one ends the old.
CREATE UNIQUE INDEX "GratuityNomination_one_standing" ON "GratuityNomination"("membershipId") WHERE "endedAt" IS NULL;

-- One standing agency of a name and its work; one that ended may come back as a new row.
CREATE UNIQUE INDEX "LabourAgency_one_standing" ON "LabourAgency"("schoolId", "name", "work") WHERE "endedAt" IS NULL;

-- One standing bill per engagement and month; one taken back stays beside the new one.
CREATE UNIQUE INDEX "EngagementBill_one_standing" ON "EngagementBill"("engagementId", "monthKey") WHERE "voidedAt" IS NULL;

-- One standing note of a payment to the university (one transfer may cover two years, or two heads); a voided one stays beside it.
CREATE UNIQUE INDEX "UniversityRemittance_one_standing" ON "UniversityRemittance"("schoolId", "academicYearId", "headId", "paidOn", "reference") WHERE "voidedAt" IS NULL;

-- The ground under the approvals register, the case desk, marks by course and the engineering accreditation report
-- (24 December 2026): letters, their seats and points; the members of a committee and the cases they open; the code of
-- conduct; a course's own table of parts and the marks by part; a student's way of entry; the report's working paper.
-- Every new column starts empty and reads as today. One thing is not an addition: a complaint may be without an account,
-- as one on paper can come from somebody who has none ("Grievance"."byMembershipId" loses NOT NULL; no row changes).
-- The tables and columns are `prisma migrate diff` from the live datasource (never a shadow database); the step at the
-- end is by hand and touches colleges only.

-- AlterTable
ALTER TABLE "CollegeFiling" ADD COLUMN     "approvedOn" TEXT,
ADD COLUMN     "filedOn" TEXT,
ADD COLUMN     "nbaReportId" TEXT;

-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "marksPlan" TEXT;

-- AlterTable
ALTER TABLE "CourseResult" ADD COLUMN     "partsJson" TEXT;

-- AlterTable
ALTER TABLE "ExamGrace" ADD COLUMN     "partKey" TEXT;

-- AlterTable
ALTER TABLE "ExamMark" ADD COLUMN     "partsJson" TEXT;

-- AlterTable
ALTER TABLE "FacultyRecord" ADD COLUMN     "loadRelief" BOOLEAN,
ADD COLUMN     "masterInEngineering" BOOLEAN;

-- AlterTable
ALTER TABLE "Grievance" ALTER COLUMN "byMembershipId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "InternalComponent" ADD COLUMN     "partKey" TEXT;

-- AlterTable
ALTER TABLE "IqacScenario" ADD COLUMN     "programmeId" TEXT;

-- AlterTable
ALTER TABLE "PeerTeamVisit" ADD COLUMN     "outcome" TEXT,
ADD COLUMN     "programmeId" TEXT,
ADD COLUMN     "reportFileId" TEXT,
ADD COLUMN     "reportOn" TEXT;

-- AlterTable
ALTER TABLE "Programme" ADD COLUMN     "maxYears" INTEGER;

-- AlterTable
ALTER TABLE "StudentProgramme" ADD COLUMN     "entryKind" TEXT,
ADD COLUMN     "entryYearOfStudy" INTEGER;

-- CreateTable
CREATE TABLE "CollegeApproval" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'YEARLY',
    "state" TEXT NOT NULL DEFAULT 'GRANTED',
    "title" TEXT NOT NULL DEFAULT '',
    "applicationNumber" TEXT,
    "appliedOn" TEXT,
    "letterNumber" TEXT,
    "letterDate" TEXT,
    "fromSession" INTEGER,
    "toSession" INTEGER,
    "validUntil" TEXT,
    "fileId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "withdrawnReason" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollegeApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeApprovalSeat" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "approvalId" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "seats" INTEGER,

    CONSTRAINT "CollegeApprovalSeat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CollegeApprovalPoint" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "approvalId" TEXT,
    "filingId" TEXT,
    "visitId" TEXT,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "receivedOn" TEXT NOT NULL,
    "dueOn" TEXT,
    "ownerMembershipId" TEXT,
    "reply" TEXT NOT NULL DEFAULT '',
    "replyFileId" TEXT,
    "sentOn" TEXT,
    "result" TEXT,
    "closedOn" TEXT,
    "followsId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollegeApprovalPoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitteeMember" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "committeeId" TEXT NOT NULL,
    "membershipId" TEXT,
    "name" TEXT NOT NULL,
    "seat" TEXT NOT NULL DEFAULT 'MEMBER',
    "role" TEXT NOT NULL DEFAULT '',
    "joinedOn" TEXT,
    "termEndsOn" TEXT,
    "leftAt" TIMESTAMP(3),
    "confirmedByUserId" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommitteeMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseFile" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "grievanceId" TEXT,
    "incidentId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "receivedHow" TEXT NOT NULL,
    "incidentOn" TEXT,
    "lateReason" TEXT NOT NULL DEFAULT '',
    "charge" TEXT NOT NULL DEFAULT '',
    "aboutAnsweredAt" TIMESTAMP(3),
    "findingCode" TEXT,
    "closedAt" TIMESTAMP(3),
    "holdCode" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaseFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseParty" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "part" TEXT NOT NULL,
    "membershipId" TEXT,
    "typedName" TEXT,
    "addedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaseParty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseStep" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "partyId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "membersJson" TEXT NOT NULL DEFAULT '[]',
    "byUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "struckAt" TIMESTAMP(3),
    "struckByUserId" TEXT,
    "struckReason" TEXT,

    CONSTRAINT "CaseStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseOrder" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "partyId" TEXT,
    "actionCode" TEXT NOT NULL,
    "fromOn" TEXT,
    "toOn" TEXT,
    "reasons" TEXT NOT NULL DEFAULT '',
    "proposedByUserId" TEXT,
    "proposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "inNameOf" TEXT,
    "state" TEXT NOT NULL DEFAULT 'PROPOSED',
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "CaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseRead" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "readerUserId" TEXT NOT NULL,
    "seat" TEXT NOT NULL,
    "what" TEXT NOT NULL,
    "stepId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaseRead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConductCode" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "firstDay" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConductCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConductDeclaration" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "codeId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "signedOn" TEXT NOT NULL,
    "how" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConductDeclaration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NbaReport" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "programmeId" TEXT,
    "format" TEXT NOT NULL,
    "scopeJson" TEXT NOT NULL DEFAULT '{}',
    "answersJson" TEXT NOT NULL DEFAULT '{}',
    "figuresJson" TEXT NOT NULL DEFAULT '{}',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NbaReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CollegeApproval_schoolId_kind_state_idx" ON "CollegeApproval"("schoolId", "kind", "state");

-- CreateIndex
CREATE INDEX "CollegeApprovalSeat_schoolId_programmeId_idx" ON "CollegeApprovalSeat"("schoolId", "programmeId");

-- CreateIndex
CREATE UNIQUE INDEX "CollegeApprovalSeat_approvalId_programmeId_key" ON "CollegeApprovalSeat"("approvalId", "programmeId");

-- CreateIndex
CREATE INDEX "CollegeApprovalPoint_schoolId_dueOn_idx" ON "CollegeApprovalPoint"("schoolId", "dueOn");

-- CreateIndex
CREATE INDEX "CollegeApprovalPoint_ownerMembershipId_idx" ON "CollegeApprovalPoint"("ownerMembershipId");

-- CreateIndex
CREATE INDEX "CollegeApprovalPoint_approvalId_idx" ON "CollegeApprovalPoint"("approvalId");

-- CreateIndex
CREATE INDEX "CommitteeMember_schoolId_committeeId_idx" ON "CommitteeMember"("schoolId", "committeeId");

-- CreateIndex
CREATE INDEX "CommitteeMember_membershipId_idx" ON "CommitteeMember"("membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "CaseFile_grievanceId_key" ON "CaseFile"("grievanceId");

-- CreateIndex
CREATE INDEX "CaseFile_schoolId_kind_closedAt_idx" ON "CaseFile"("schoolId", "kind", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CaseFile_schoolId_reference_key" ON "CaseFile"("schoolId", "reference");

-- CreateIndex
CREATE INDEX "CaseParty_caseId_idx" ON "CaseParty"("caseId");

-- CreateIndex
CREATE INDEX "CaseParty_membershipId_idx" ON "CaseParty"("membershipId");

-- CreateIndex
CREATE INDEX "CaseStep_caseId_at_idx" ON "CaseStep"("caseId", "at");

-- CreateIndex
CREATE INDEX "CaseStep_fileId_idx" ON "CaseStep"("fileId");

-- CreateIndex
CREATE INDEX "Grievance_fileId_idx" ON "Grievance"("fileId");

-- CreateIndex
CREATE INDEX "CommitteeMeeting_minutesFileId_idx" ON "CommitteeMeeting"("minutesFileId");

-- CreateIndex
CREATE INDEX "CaseOrder_caseId_idx" ON "CaseOrder"("caseId");

-- CreateIndex
CREATE INDEX "CaseRead_caseId_at_idx" ON "CaseRead"("caseId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "ConductCode_schoolId_version_key" ON "ConductCode"("schoolId", "version");

-- CreateIndex
CREATE INDEX "ConductDeclaration_studentMembershipId_idx" ON "ConductDeclaration"("studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "ConductDeclaration_codeId_studentMembershipId_key" ON "ConductDeclaration"("codeId", "studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "NbaReport_schoolId_year_scopeKey_key" ON "NbaReport"("schoolId", "year", "scopeKey");

-- AddForeignKey
ALTER TABLE "CollegeFiling" ADD CONSTRAINT "CollegeFiling_nbaReportId_fkey" FOREIGN KEY ("nbaReportId") REFERENCES "NbaReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApproval" ADD CONSTRAINT "CollegeApproval_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalSeat" ADD CONSTRAINT "CollegeApprovalSeat_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalSeat" ADD CONSTRAINT "CollegeApprovalSeat_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "CollegeApproval"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalSeat" ADD CONSTRAINT "CollegeApprovalSeat_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "Programme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalPoint" ADD CONSTRAINT "CollegeApprovalPoint_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalPoint" ADD CONSTRAINT "CollegeApprovalPoint_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "CollegeApproval"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalPoint" ADD CONSTRAINT "CollegeApprovalPoint_filingId_fkey" FOREIGN KEY ("filingId") REFERENCES "CollegeFiling"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalPoint" ADD CONSTRAINT "CollegeApprovalPoint_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "PeerTeamVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalPoint" ADD CONSTRAINT "CollegeApprovalPoint_ownerMembershipId_fkey" FOREIGN KEY ("ownerMembershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollegeApprovalPoint" ADD CONSTRAINT "CollegeApprovalPoint_followsId_fkey" FOREIGN KEY ("followsId") REFERENCES "CollegeApprovalPoint"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeMember" ADD CONSTRAINT "CommitteeMember_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeMember" ADD CONSTRAINT "CommitteeMember_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "Committee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeMember" ADD CONSTRAINT "CommitteeMember_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFile" ADD CONSTRAINT "CaseFile_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFile" ADD CONSTRAINT "CaseFile_grievanceId_fkey" FOREIGN KEY ("grievanceId") REFERENCES "Grievance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseFile" ADD CONSTRAINT "CaseFile_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseParty" ADD CONSTRAINT "CaseParty_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseParty" ADD CONSTRAINT "CaseParty_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CaseFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseParty" ADD CONSTRAINT "CaseParty_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseStep" ADD CONSTRAINT "CaseStep_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseStep" ADD CONSTRAINT "CaseStep_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CaseFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseStep" ADD CONSTRAINT "CaseStep_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "CaseParty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseOrder" ADD CONSTRAINT "CaseOrder_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseOrder" ADD CONSTRAINT "CaseOrder_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CaseFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseOrder" ADD CONSTRAINT "CaseOrder_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "CaseParty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseRead" ADD CONSTRAINT "CaseRead_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseRead" ADD CONSTRAINT "CaseRead_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CaseFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConductCode" ADD CONSTRAINT "ConductCode_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConductDeclaration" ADD CONSTRAINT "ConductDeclaration_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConductDeclaration" ADD CONSTRAINT "ConductDeclaration_codeId_fkey" FOREIGN KEY ("codeId") REFERENCES "ConductCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConductDeclaration" ADD CONSTRAINT "ConductDeclaration_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NbaReport" ADD CONSTRAINT "NbaReport_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NbaReport" ADD CONSTRAINT "NbaReport_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "Programme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The data step (by hand). The tables are under FORCE ROW LEVEL SECURITY, so a role that is neither a superuser nor
-- BYPASSRLS would see no row here and fill nothing while the migration was recorded as applied: refused.
DO $$
BEGIN
  IF NOT COALESCE((SELECT r.rolsuper OR r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user), false) THEN
    RAISE EXCEPTION 'the migrating role % cannot read Committee and Grievance past their row-level security; run the migration as the owner (npm run db:migrate here, npm run db:release on the host)', current_user;
  END IF;
END $$;

-- The names of every college's committees, but for the student council, whose list stays. No account and no confirmation
-- is copied, so nobody can open a case because of this update: the office picks the person, the principal confirms.
INSERT INTO "CommitteeMember" ("id", "schoolId", "committeeId", "name", "role")
SELECT 'c' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), c."schoolId", c."id",
       left(btrim(m.value ->> 'name'), 120), COALESCE(left(btrim(m.value ->> 'role'), 120), '')
  FROM "Committee" c
  JOIN "School" s ON s."id" = c."schoolId" AND s."kind" IN ('COLLEGE', 'AUTONOMOUS_COLLEGE')
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN left(btrim(c."membersJson"), 1) = '[' THEN c."membersJson"::jsonb ELSE '[]'::jsonb END) AS m(value)
 WHERE c."kind" <> 'STUDENT_COUNCIL' AND COALESCE(btrim(m.value ->> 'name'), '') <> '';

-- One case for each harassment and each ragging complaint already made. A decided one is closed, its finding not
-- recorded; one sent on appeal before any decision is open again. "aboutAnsweredAt" stays empty for all of them: nobody
-- was ever asked whom the complaint is about, so none opens to a committee.
INSERT INTO "CaseFile" ("id", "schoolId", "kind", "reference", "grievanceId", "receivedAt", "receivedHow", "findingCode", "closedAt")
SELECT 'c' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), g."schoolId", g."kind",
       upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), g."id", g."filedAt", 'APP',
       CASE WHEN d.done THEN 'NOT_RECORDED' END, CASE WHEN d.done THEN COALESCE(g."resolvedAt", g."updatedAt") END
  FROM "Grievance" g
  JOIN "School" s ON s."id" = g."schoolId" AND s."kind" IN ('COLLEGE', 'AUTONOMOUS_COLLEGE')
 CROSS JOIN LATERAL (SELECT g."status" = 'RESOLVED' OR (g."status" = 'ESCALATED' AND g."resolvedAt" IS NOT NULL) AS done) d
 WHERE g."kind" IN ('HARASSMENT', 'RAGGING');

INSERT INTO "CaseParty" ("id", "schoolId", "caseId", "part", "membershipId")
SELECT 'c' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24), f."schoolId", f."id", 'COMPLAINANT', g."byMembershipId"
  FROM "CaseFile" f JOIN "Grievance" g ON g."id" = f."grievanceId";

-- The ground under the second wave of the college work, the office's area (26 December 2026), laid once so that the
-- builders of its six lanes start together: an admission round for direct second year or a transfer, its merit rule, an
-- applicant's marks and a cancelled application opened again; the yearly anti-ragging undertakings; the public shelf; the
-- registers of data requests, breaches and notices seen; a committee's order, term, called meetings and reports; the
-- dated steps of an ordinary complaint; rounds of places that are not hostels, a senior for each fresher and the safety
-- register; and what the returns ask of the institution itself.
-- Every new column starts empty and reads as today; no row changes, and nothing is dropped or renamed. One column asks
-- less than before: a squad's round need not name a hostel (HostelSquadRound.hostelId).
-- The nine new tables carry the school and its row-level security (scripts/gen-rls.ts writes the policies); a public paper
-- alone may be read by anybody, and only until it is taken down.
-- The tables and columns are `prisma migrate diff` from the live datasource (never a shadow database); the three unique
-- indexes at the end are by hand, as Prisma has no word for them.

-- AlterTable
ALTER TABLE "AdmissionRound" ADD COLUMN     "entryKind" TEXT,
ADD COLUMN     "entryYearOfStudy" INTEGER,
ADD COLUMN     "meritRuleJson" TEXT;

-- AlterTable
ALTER TABLE "CollegeApplication" ADD COLUMN     "extraSeatKind" TEXT,
ADD COLUMN     "marksJson" TEXT,
ADD COLUMN     "reopenedJson" TEXT;

-- AlterTable
ALTER TABLE "CollegeOfficeSettings" ADD COLUMN     "ombudspersonJson" TEXT;

-- AlterTable
ALTER TABLE "Committee" ADD COLUMN     "electionJson" TEXT,
ADD COLUMN     "orderedOn" TEXT,
ADD COLUMN     "portalJson" TEXT,
ADD COLUMN     "termFrom" TEXT,
ADD COLUMN     "termTo" TEXT;

-- AlterTable
ALTER TABLE "CommitteeMeeting" ADD COLUMN     "noticeOn" TEXT,
ADD COLUMN     "recordJson" TEXT,
ADD COLUMN     "state" TEXT;

-- AlterTable
ALTER TABLE "Grievance" ADD COLUMN     "againstIdsJson" TEXT;

-- AlterTable
ALTER TABLE "Hostel" ADD COLUMN     "medicalJson" TEXT;

-- AlterTable
ALTER TABLE "HostelSquadRound" ADD COLUMN     "place" TEXT,
ADD COLUMN     "placeName" TEXT,
ALTER COLUMN "hostelId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "autonomousFrom" TEXT,
ADD COLUMN     "identityJson" TEXT;

-- AlterTable
ALTER TABLE "Survey" ADD COLUMN     "openedNoticeAt" TIMESTAMP(3),
ADD COLUMN     "remindedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "DataRequest" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT,
    "askedByName" TEXT,
    "aboutMembershipId" TEXT,
    "kind" TEXT NOT NULL,
    "words" TEXT NOT NULL DEFAULT '',
    "receivedOn" TEXT NOT NULL,
    "dueOn" TEXT NOT NULL,
    "answeredOn" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "note" TEXT NOT NULL DEFAULT '',
    "byUserId" TEXT NOT NULL,
    "decidedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataBreach" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "foundAt" TIMESTAMP(3) NOT NULL,
    "what" TEXT NOT NULL,
    "peopleCount" INTEGER,
    "boardToldAt" TIMESTAMP(3),
    "boardReportAt" TIMESTAMP(3),
    "peopleToldAt" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "closedAt" TIMESTAMP(3),
    "byUserId" TEXT NOT NULL,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataBreach_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NoticeSeen" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoticeSeen_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RaggingUndertaking" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentMembershipId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "studentOn" TEXT,
    "parentOn" TEXT,
    "how" TEXT,
    "portalRef" TEXT,
    "livesWhere" TEXT,
    "lodgingOn" TEXT,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RaggingUndertaking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FresherMentor" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "seniorMembershipId" TEXT NOT NULL,
    "fresherMembershipId" TEXT NOT NULL,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FresherMentor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyEvent" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "place" TEXT NOT NULL,
    "hostelId" TEXT,
    "what" TEXT NOT NULL,
    "done" TEXT NOT NULL DEFAULT '',
    "policeToldAt" TIMESTAMP(3),
    "participants" INTEGER,
    "faultsJson" TEXT,
    "fileId" TEXT,
    "closedOn" TEXT,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "struckAt" TIMESTAMP(3),
    "struckByUserId" TEXT,
    "struckReason" TEXT,

    CONSTRAINT "SafetyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommitteeReport" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodFrom" TEXT NOT NULL,
    "periodTo" TEXT NOT NULL,
    "sentOn" TEXT NOT NULL,
    "sentTo" TEXT NOT NULL,
    "figuresJson" TEXT NOT NULL DEFAULT '{}',
    "fileId" TEXT,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommitteeReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GrievanceStep" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "grievanceId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "forAt" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "membersJson" TEXT NOT NULL DEFAULT '[]',
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "struckAt" TIMESTAMP(3),
    "struckByUserId" TEXT,
    "struckReason" TEXT,

    CONSTRAINT "GrievanceStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicPaper" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "schoolSlug" TEXT NOT NULL,
    "heading" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "takenDownAt" TIMESTAMP(3),
    "takenDownByUserId" TEXT,
    "byUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PublicPaper_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DataRequest_schoolId_status_dueOn_idx" ON "DataRequest"("schoolId", "status", "dueOn");

-- CreateIndex
CREATE INDEX "DataRequest_userId_idx" ON "DataRequest"("userId");

-- CreateIndex
CREATE INDEX "DataRequest_aboutMembershipId_idx" ON "DataRequest"("aboutMembershipId");

-- CreateIndex
CREATE INDEX "DataBreach_schoolId_foundAt_idx" ON "DataBreach"("schoolId", "foundAt");

-- CreateIndex
CREATE INDEX "NoticeSeen_schoolId_version_idx" ON "NoticeSeen"("schoolId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "NoticeSeen_userId_schoolId_version_key" ON "NoticeSeen"("userId", "schoolId", "version");

-- CreateIndex
CREATE INDEX "RaggingUndertaking_schoolId_year_idx" ON "RaggingUndertaking"("schoolId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "RaggingUndertaking_studentMembershipId_year_key" ON "RaggingUndertaking"("studentMembershipId", "year");

-- CreateIndex
CREATE INDEX "FresherMentor_schoolId_year_idx" ON "FresherMentor"("schoolId", "year");

-- CreateIndex
CREATE INDEX "FresherMentor_seniorMembershipId_idx" ON "FresherMentor"("seniorMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "FresherMentor_fresherMembershipId_year_key" ON "FresherMentor"("fresherMembershipId", "year");

-- CreateIndex
CREATE INDEX "SafetyEvent_schoolId_kind_at_idx" ON "SafetyEvent"("schoolId", "kind", "at");

-- CreateIndex
CREATE INDEX "SafetyEvent_hostelId_idx" ON "SafetyEvent"("hostelId");

-- CreateIndex
CREATE INDEX "SafetyEvent_fileId_idx" ON "SafetyEvent"("fileId");

-- CreateIndex
CREATE INDEX "CommitteeReport_fileId_idx" ON "CommitteeReport"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "CommitteeReport_schoolId_kind_periodFrom_key" ON "CommitteeReport"("schoolId", "kind", "periodFrom");

-- CreateIndex
CREATE INDEX "GrievanceStep_schoolId_idx" ON "GrievanceStep"("schoolId");

-- CreateIndex
CREATE INDEX "GrievanceStep_grievanceId_at_idx" ON "GrievanceStep"("grievanceId", "at");

-- CreateIndex
CREATE INDEX "GrievanceStep_fileId_idx" ON "GrievanceStep"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicPaper_fileId_key" ON "PublicPaper"("fileId");

-- CreateIndex
CREATE INDEX "PublicPaper_schoolId_heading_year_idx" ON "PublicPaper"("schoolId", "heading", "year");

-- CreateIndex
CREATE INDEX "PublicPaper_schoolSlug_idx" ON "PublicPaper"("schoolSlug");

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataRequest" ADD CONSTRAINT "DataRequest_aboutMembershipId_fkey" FOREIGN KEY ("aboutMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataBreach" ADD CONSTRAINT "DataBreach_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoticeSeen" ADD CONSTRAINT "NoticeSeen_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoticeSeen" ADD CONSTRAINT "NoticeSeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaggingUndertaking" ADD CONSTRAINT "RaggingUndertaking_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaggingUndertaking" ADD CONSTRAINT "RaggingUndertaking_studentMembershipId_fkey" FOREIGN KEY ("studentMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FresherMentor" ADD CONSTRAINT "FresherMentor_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FresherMentor" ADD CONSTRAINT "FresherMentor_seniorMembershipId_fkey" FOREIGN KEY ("seniorMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FresherMentor" ADD CONSTRAINT "FresherMentor_fresherMembershipId_fkey" FOREIGN KEY ("fresherMembershipId") REFERENCES "Membership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyEvent" ADD CONSTRAINT "SafetyEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyEvent" ADD CONSTRAINT "SafetyEvent_hostelId_fkey" FOREIGN KEY ("hostelId") REFERENCES "Hostel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommitteeReport" ADD CONSTRAINT "CommitteeReport_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrievanceStep" ADD CONSTRAINT "GrievanceStep_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrievanceStep" ADD CONSTRAINT "GrievanceStep_grievanceId_fkey" FOREIGN KEY ("grievanceId") REFERENCES "Grievance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicPaper" ADD CONSTRAINT "PublicPaper_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One student council for each year: a repeated press makes no second one. A council from before has no year and stands apart.
CREATE UNIQUE INDEX "Committee_one_council_a_year" ON "Committee"("schoolId", "termFrom") WHERE "kind" = 'STUDENT_COUNCIL';

-- One freshers' ragging survey opened on one day, whether the nightly job or a person opens it.
CREATE UNIQUE INDEX "Survey_one_ragging_a_day" ON "Survey"("schoolId", "opensOn") WHERE "kind" = 'RAGGING';

-- The same request pressed twice is one: of one kind, from one account, about one person and in the same words. Two
-- corrections or two complaints that say different things stand side by side, each with its own days.
CREATE UNIQUE INDEX "DataRequest_one_open" ON "DataRequest"("schoolId", "userId", "kind", COALESCE("aboutMembershipId", ''), md5("words")) WHERE "status" = 'OPEN';

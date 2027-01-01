import "server-only";
import { db } from "./db";
import { forCaseDesk } from "./tenant-context";
import { readAttachments, readMedia } from "./files";
import { blobStore } from "./blob-store";
import { deleteStoredVariants, VARIANT_WIDTHS } from "./storage";

/**
 * Reclaiming stored files that nothing references any more.
 *
 * Deleting a post or an assignment leaves its bytes on disk. They are already
 * unreachable — `authorizeFileRead` denies anything no record claims, and there
 * is a test for exactly that — so this is a disk problem, not a disclosure one.
 * That is also why it is a deliberate sweep rather than a cascade: a cascade
 * that fires on the wrong delete destroys a child's work with no way back,
 * whereas an unreferenced file costs kilobytes until someone runs this.
 *
 * THE ORDER BELOW IS THE SAFETY PROPERTY. The store — a disk or a bucket,
 * blob-store.ts decides — is listed BEFORE the references are read:
 *
 *   * list disk (t0) → read references (t1)
 *   * a file written after t0 is not a candidate at all;
 *   * a reference written between t0 and t1 is still seen.
 *
 * Reading references first would invert both, and an upload landing mid-scan
 * would be deleted out from under the request that was still writing its row.
 * The grace window below is the second belt: nothing recently modified is ever
 * a candidate, however the scan interleaved.
 */

/*
 * The store is resolved per call (blob-store.ts reads the environment when
 * asked), which is what lets the test point this sweep — the one thing here
 * that DELETES — at a scratch directory rather than the real store.
 */

/** Only ever a UUID plus a known extension — the same shape storage.ts writes. */
const STORED_NAME = /^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/i;

/**
 * How recently a file may have been touched and still be left alone.
 *
 * An upload writes bytes first and the row that references them a moment later.
 * An hour is far longer than that gap and costs nothing but a later sweep.
 */
export const DEFAULT_GRACE_MS = 60 * 60 * 1000;

export type OrphanCandidate = {
  fileId: string;
  bytes: number;
  modifiedAt: Date;
};

export type OrphanReport = {
  /** Files on disk matching the stored-name shape. */
  scanned: number;
  /** Distinct file ids referenced by some record. */
  referenced: number;
  /** Unreferenced, and older than the grace window. */
  orphans: OrphanCandidate[];
  /** Unreferenced but too recent to touch — probably mid-upload. */
  skippedRecent: number;
  /** Names in the storage tree that storage.ts did not write. Never deleted. */
  unrecognised: string[];
  /** Empty unless `dryRun` was false. */
  deleted: string[];
  bytesReclaimed: number;
  /**
   * Resized copies (variants namespace) whose original is not in the store, older than the grace window (TA-139):
   * a picture said to be deleted must not live on as its 320, 640 and 1280 pixel copies. Removed unless `dryRun`.
   */
  staleVariants: number;
  /** How many of those were removed; 0 on a dry run. */
  variantsDeleted: number;
  /** Files some record points at whose bytes are NOT on disk. See below. */
  missing: number;
  /**
   * The sweep's per-school story, and it is the INVERSE of the orphans. An
   * orphan belongs to nobody by definition — no record claims it, so there is
   * no school to tell. But a reference whose bytes are gone is the opposite
   * failure, it has an owner, and it is the one a school must hear about: a
   * submission or an attachment somebody will one day click is not there.
   * Zero-missing schools are absent, so absence stays health.
   */
  perSchool: Record<string, { missing: number }>;
};

/**
 * EVERY COLUMN A STORED FILE IS REFERENCED FROM, named `model.column` — exactly the lookups
 * `authorizeFileRead` (files.ts) makes by a file's id. THEY MUST STAY IN STEP: a kind of file served there
 * and not claimed here is a live file this sweep deletes. It drifted once already: by 11 October 2026 the
 * route served admission documents, expert KYC, scholarship claims, studio work, offer letters, internship
 * files and IQAC files that no line here claimed, so a non-dry sweep would have deleted every one of them
 * (integration, 11 Oct 2026). `tests/orphans-kinds.test.ts` reads the lookups out of authorizeFileRead's
 * source and fails when the two lists differ; the `Record` below fails to compile when a name has no reader.
 */
export const FILE_REFERENCES = [
  "school.logoPath",
  "quizQuestion.imageKey",
  "quizQuestion.translations.imageKey",
  "submission.attachments",
  "application.documentsJson",
  "expertProfile.kycDocumentIds",
  "expertApplication.documentFileId", // expert-registration (15 Oct 2026)
  "schoolSiteVersion.imageFileIds", // website-builder A (15 Oct 2026)
  "schoolSiteFile.fileId", // website-two (16 Oct 2026)
  "facultyPublicProfile.publicPhotoFileId", // website-three (17 Oct 2026)
  "facultyRecord.publicPhotoFileId", // website-three (17 Oct 2026)
  "collegeApplication.documentsJson",
  "scholarshipClaim.documentsJson",
  "purchaseRecord.billFileId",
  // The staff's part of the second wave (26 Dec 2026).
  "teacherCredential.fileId",
  "gratuityNomination.fileId",
  "labourAgencyMonth.wagesProofFileId",
  "labourAgencyMonth.insuranceProofFileId",
  "feeProposal.interimFileId",
  "feeProposal.orderFileId",
  "yearAccount.fileId",
  "serviceRequest.fileId",
  "attendanceCondonation.documentFileId",
  "courseFileItem.fileId",
  "studioSubmission.fileId",
  "offer.letterFileId",
  "offer.joiningProofFileId", // proof that the student joined (26 Dec 2026)
  "outsideJob.proofFileId", // a job found without a drive (26 Dec 2026)
  "internship.reportFileId",
  "internship.parentDeclarationFileId",
  "internship.certificateFileId", // the host's certificate (25 Dec 2026)
  "project.reportFileId", // a students' project (26 Dec 2026)
  "fieldPlacement.certificateFileId", // the agency's certificate (26 Dec 2026)
  "studentAchievement.fileId", // an examination passed or an award won (26 Dec 2026)
  "letter.fileId", // the office's letters (26 Dec 2026)
  "iqacFile.fileId",
  "caseStep.fileId", // the case desk (24 Dec 2026)
  "malpracticeStep.fileId", // an unfair-means case (25 Dec 2026)
  "grievanceStep.fileId", // an ordinary complaint's step (26 Dec 2026)
  "safetyEvent.fileId", // the safety register (26 Dec 2026)
  "committeeReport.fileId", // a report a committee sent (26 Dec 2026)
  "publicPaper.fileId", // the public shelf, a paper taken down included (26 Dec 2026)
  "conductCode.fileId", // the code of conduct (24 Dec 2026)
  "activityPoint.fileId", // the proof of a claim for activity points (26 Dec 2026)
  "assignment.attachments",
  "post.media",
] as const;

export type FileReference = (typeof FILE_REFERENCES)[number];

/** The file ids a JSON column names, whatever its shape (`[{"fileId":…}]` or `{"marksheet":{"fileId":…}}`). */
function fileIdsInJson(raw: string | null | undefined): string[] {
  return [...(raw ?? "").matchAll(/"fileId"\s*:\s*"([^"]+)"/g)].map((m) => m[1]!);
}

type Claimed = { fileId: string | null | undefined; schoolId: string | null }[];

/** One reader per column: the claimed file ids with the school whose record claims them (null: nobody's, e.g. the shared quiz bank). */
const READERS: Record<FileReference, () => Promise<Claimed>> = {
  "school.logoPath": async () => (await db.school.findMany({ where: { logoPath: { not: null } }, select: { id: true, logoPath: true } })).map((r) => ({ fileId: r.logoPath, schoolId: r.id })),
  // figures (10 Oct 2026): the quiz bank's drawn figures, the question's and each translation's (no school: the bank is shared).
  "quizQuestion.imageKey": async () => (await db.quizQuestion.findMany({ where: { imageKey: { not: null } }, select: { imageKey: true } })).map((r) => ({ fileId: r.imageKey, schoolId: null })),
  "quizQuestion.translations.imageKey": async () => (await db.quizQuestionTranslation.findMany({ where: { imageKey: { not: null } }, select: { imageKey: true } })).map((r) => ({ fileId: r.imageKey, schoolId: null })),
  "submission.attachments": async () => (await db.submission.findMany({ select: { schoolId: true, attachments: true } })).flatMap((r) => readAttachments(r.attachments).map((a) => ({ fileId: a.fileId, schoolId: r.schoolId }))),
  "application.documentsJson": async () => (await db.application.findMany({ where: { documentsJson: { contains: '"fileId"' } }, select: { schoolId: true, documentsJson: true } })).flatMap((r) => fileIdsInJson(r.documentsJson).map((fileId) => ({ fileId, schoolId: r.schoolId }))),
  // An expert's KYC papers: the person's, no school's.
  "expertProfile.kycDocumentIds": async () => (await db.expertProfile.findMany({ where: { kycDocumentIds: { isEmpty: false } }, select: { kycDocumentIds: true } })).flatMap((r) => r.kycDocumentIds.map((fileId) => ({ fileId, schoolId: null }))),
  // expert-registration (15 Oct 2026): an expert's application document, the applicant's (no account, no school).
  "expertApplication.documentFileId": async () => (await db.expertApplication.findMany({ where: { documentFileId: { not: null } }, select: { documentFileId: true } })).map((r) => ({ fileId: r.documentFileId, schoolId: null })),
  // website-builder A (15 Oct 2026): the pictures a school website's versions show — a post's pictures, already the post's; kept while a version names them.
  "schoolSiteVersion.imageFileIds": async () => (await db.schoolSiteVersion.findMany({ where: { imageFileIds: { isEmpty: false } }, select: { schoolId: true, imageFileIds: true } })).flatMap((r) => r.imageFileIds.map((fileId) => ({ fileId, schoolId: r.schoolId }))),
  // website-two (16 Oct 2026): a picture or PDF uploaded for a school's website, the school's while the row stands.
  "schoolSiteFile.fileId": async () => (await db.schoolSiteFile.findMany({ select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  // website-three (17 Oct 2026): a faculty member's own public photo, on their record and on the page they published.
  "facultyPublicProfile.publicPhotoFileId": async () => (await db.facultyPublicProfile.findMany({ where: { publicPhotoFileId: { not: null } }, select: { schoolId: true, publicPhotoFileId: true } })).map((r) => ({ fileId: r.publicPhotoFileId, schoolId: r.schoolId })),
  "facultyRecord.publicPhotoFileId": async () => (await db.facultyRecord.findMany({ where: { publicPhotoFileId: { not: null } }, select: { schoolId: true, publicPhotoFileId: true } })).map((r) => ({ fileId: r.publicPhotoFileId, schoolId: r.schoolId })),
  "collegeApplication.documentsJson": async () => (await db.collegeApplication.findMany({ where: { documentsJson: { contains: '"fileId"' } }, select: { schoolId: true, documentsJson: true } })).flatMap((r) => fileIdsInJson(r.documentsJson).map((fileId) => ({ fileId, schoolId: r.schoolId }))),
  "scholarshipClaim.documentsJson": async () => (await db.scholarshipClaim.findMany({ where: { documentsJson: { contains: '"fileId"' } }, select: { schoolId: true, documentsJson: true } })).flatMap((r) => fileIdsInJson(r.documentsJson).map((fileId) => ({ fileId, schoolId: r.schoolId }))),
  // A purchase record's scanned bill (the INVENTORY module).
  "purchaseRecord.billFileId": async () => (await db.purchaseRecord.findMany({ where: { billFileId: { not: null } }, select: { schoolId: true, billFileId: true } })).map((r) => ({ fileId: r.billFileId, schoolId: r.schoolId })),
  // The staff's part of the second wave (26 Dec 2026): a teacher's registration or approval, a gratuity nomination, an agency's
  // monthly proofs, the fee authority's order, the auditor's paper, a photo of something broken. None of them is an IqacFile.
  "teacherCredential.fileId": async () => (await db.teacherCredential.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "gratuityNomination.fileId": async () => (await db.gratuityNomination.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "labourAgencyMonth.wagesProofFileId": async () => (await db.labourAgencyMonth.findMany({ where: { wagesProofFileId: { not: null } }, select: { schoolId: true, wagesProofFileId: true } })).map((r) => ({ fileId: r.wagesProofFileId, schoolId: r.schoolId })),
  "labourAgencyMonth.insuranceProofFileId": async () => (await db.labourAgencyMonth.findMany({ where: { insuranceProofFileId: { not: null } }, select: { schoolId: true, insuranceProofFileId: true } })).map((r) => ({ fileId: r.insuranceProofFileId, schoolId: r.schoolId })),
  "feeProposal.interimFileId": async () => (await db.feeProposal.findMany({ where: { interimFileId: { not: null } }, select: { schoolId: true, interimFileId: true } })).map((r) => ({ fileId: r.interimFileId, schoolId: r.schoolId })),
  "feeProposal.orderFileId": async () => (await db.feeProposal.findMany({ where: { orderFileId: { not: null } }, select: { schoolId: true, orderFileId: true } })).map((r) => ({ fileId: r.orderFileId, schoolId: r.schoolId })),
  "yearAccount.fileId": async () => (await db.yearAccount.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "serviceRequest.fileId": async () => (await db.serviceRequest.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  // A condonation's document and a course file's resources (the college's academics, 4 Oct 2026).
  "attendanceCondonation.documentFileId": async () => (await db.attendanceCondonation.findMany({ where: { documentFileId: { not: null } }, select: { schoolId: true, documentFileId: true } })).map((r) => ({ fileId: r.documentFileId, schoolId: r.schoolId })),
  "courseFileItem.fileId": async () => (await db.courseFileItem.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  // A studio submission's work (R-56, the studio half, 10 Oct 2026).
  "studioSubmission.fileId": async () => (await db.studioSubmission.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  // The placement cell's offer letters and internship papers.
  "offer.letterFileId": async () => (await db.offer.findMany({ where: { letterFileId: { not: null } }, select: { schoolId: true, letterFileId: true } })).map((r) => ({ fileId: r.letterFileId, schoolId: r.schoolId })),
  "internship.reportFileId": async () => (await db.internship.findMany({ where: { reportFileId: { not: null } }, select: { schoolId: true, reportFileId: true } })).map((r) => ({ fileId: r.reportFileId, schoolId: r.schoolId })),
  "internship.parentDeclarationFileId": async () => (await db.internship.findMany({ where: { parentDeclarationFileId: { not: null } }, select: { schoolId: true, parentDeclarationFileId: true } })).map((r) => ({ fileId: r.parentDeclarationFileId, schoolId: r.schoolId })),
  "internship.certificateFileId": async () => (await db.internship.findMany({ where: { certificateFileId: { not: null } }, select: { schoolId: true, certificateFileId: true } })).map((r) => ({ fileId: r.certificateFileId, schoolId: r.schoolId })),
  "offer.joiningProofFileId": async () => (await db.offer.findMany({ where: { joiningProofFileId: { not: null } }, select: { schoolId: true, joiningProofFileId: true } })).map((r) => ({ fileId: r.joiningProofFileId, schoolId: r.schoolId })),
  "outsideJob.proofFileId": async () => (await db.outsideJob.findMany({ where: { proofFileId: { not: null } }, select: { schoolId: true, proofFileId: true } })).map((r) => ({ fileId: r.proofFileId, schoolId: r.schoolId })),
  "project.reportFileId": async () => (await db.project.findMany({ where: { reportFileId: { not: null } }, select: { schoolId: true, reportFileId: true } })).map((r) => ({ fileId: r.reportFileId, schoolId: r.schoolId })),
  "fieldPlacement.certificateFileId": async () => (await db.fieldPlacement.findMany({ where: { certificateFileId: { not: null } }, select: { schoolId: true, certificateFileId: true } })).map((r) => ({ fileId: r.certificateFileId, schoolId: r.schoolId })),
  "studentAchievement.fileId": async () => (await db.studentAchievement.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "letter.fileId": async () => (await db.letter.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "iqacFile.fileId": async () => (await db.iqacFile.findMany({ select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  // A paper on a step of a harassment, ragging or discipline case: never an IqacFile. Its table answers only inside the case desk's lock, on this connection too.
  "caseStep.fileId": async () => forCaseDesk(async () => (await db.caseStep.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId }))),
  // A paper on a step of an unfair-means case: never an IqacFile either.
  "malpracticeStep.fileId": async () => (await db.malpracticeStep.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  // Papers opened at their own record's door alone (26 Dec 2026), never an IqacFile.
  "grievanceStep.fileId": async () => (await db.grievanceStep.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "safetyEvent.fileId": async () => (await db.safetyEvent.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "committeeReport.fileId": async () => (await db.committeeReport.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "publicPaper.fileId": async () => (await db.publicPaper.findMany({ select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "conductCode.fileId": async () => (await db.conductCode.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "activityPoint.fileId": async () => (await db.activityPoint.findMany({ where: { fileId: { not: null } }, select: { schoolId: true, fileId: true } })).map((r) => ({ fileId: r.fileId, schoolId: r.schoolId })),
  "assignment.attachments": async () => (await db.assignment.findMany({ select: { schoolId: true, attachments: true } })).flatMap((r) => readAttachments(r.attachments).map((a) => ({ fileId: a.fileId, schoolId: r.schoolId }))),
  "post.media": async () => (await db.post.findMany({ select: { schoolId: true, media: true } })).flatMap((r) => readMedia(r.media).map((m) => ({ fileId: m.fileId, schoolId: r.schoolId }))),
};

/**
 * Every file id any record currently points at, with the school to tell when its bytes are gone.
 *
 * First claimer wins the label; every claimer keeps the file alive either way. The empty string labels a
 * reference with no school to tell (a null-school post, the quiz bank, an expert's KYC) — still referenced,
 * still counted missing when gone, just nobody's card to land on.
 */
async function referencedFileIds(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const reference of FILE_REFERENCES) {
    for (const { fileId, schoolId } of await READERS[reference]()) {
      if (fileId && !ids.has(fileId)) ids.set(fileId, schoolId ?? "");
    }
  }
  return ids;
}

/** Everything in the originals namespace, with the size and mtime of each. */
async function listStored(): Promise<{ files: OrphanCandidate[]; unrecognised: string[]; rootReadable: boolean }> {
  const files: OrphanCandidate[] = [];
  const unrecognised: string[] = [];

  const store = blobStore("files");
  const rootReadable = await store.probe();
  if (rootReadable) {
    for await (const object of store.list()) {
      const entry = object.name.split("/").pop() ?? object.name;
      if (!STORED_NAME.test(entry) || object.name !== `${entry.slice(0, 2)}/${entry}`) {
        unrecognised.push(object.name);
        continue;
      }
      files.push({ fileId: entry, bytes: object.size, modifiedAt: object.modifiedAt });
    }
  }

  return { files, unrecognised, rootReadable };
}

/** A resized copy's name as storage.ts writes it: `<shard>/<original>.w<width>.webp`. */
const VARIANT_NAME = new RegExp(`^([0-9a-f-]{36}\\.[a-z0-9]{2,5})\\.w(?:${VARIANT_WIDTHS.join("|")})\\.webp$`, "i");

/**
 * The tables the readers above read, by model name: a reader the connection's row security hides rows of reads
 * "nothing references this" for a file a record does reference.
 */
const READ_TABLES = [...new Set(FILE_REFERENCES.map((reference) => reference.split(".")[0]!).map((model) => model[0]!.toUpperCase() + model.slice(1)))];

/**
 * THE SWEEP MUST SEE EVERY SCHOOL'S ROWS (TA-008). It runs with no request, so the app role's tenant is nobody's and
 * every policied reader comes back empty: run that way (`npm run files:reclaim` without with-admin-db.mjs, the
 * README's crontab line), it took every hand-in, handout and class post picture older than an hour for an orphan.
 * Postgres answers per table whether row security applies to this connection; any table that says yes refuses the
 * sweep before a single reference is read, in the words of the unreadable-store refusal below.
 */
async function tablesHiddenByRowSecurity(): Promise<string[]> {
  const rows = await db.$queryRaw<{ name: string }[]>`SELECT t AS name FROM unnest(${READ_TABLES}::text[]) AS t WHERE row_security_active(quote_ident(t))`;
  return rows.map((row) => row.name);
}

/**
 * Finds — and optionally deletes — unreferenced files.
 *
 * `dryRun` defaults to TRUE. Reporting is the safe default for something whose
 * only failure mode is deleting a child's work; a caller has to say out loud
 * that it wants files removed.
 */
export async function reclaimOrphans(
  opts: { dryRun?: boolean; graceMs?: number } = {},
): Promise<OrphanReport> {
  const dryRun = opts.dryRun ?? true;
  const graceMs = opts.graceMs ?? DEFAULT_GRACE_MS;

  const hidden = await tablesHiddenByRowSecurity();
  if (hidden.length > 0) {
    throw new Error(`This connection is subject to row-level security on ${hidden.length} table(s) the sweep reads (${hidden.slice(0, 3).join(", ")}${hidden.length > 3 ? ", …" : ""}), so it would take live files for orphans — nothing swept. Run it as the owner: node scripts/with-admin-db.mjs npx tsx --tsconfig scripts/tsconfig.json scripts/reclaim-files.ts`);
  }

  // Disk first — see the note at the top of this file.
  const { files, unrecognised, rootReadable } = await listStored();
  const referenced = await referencedFileIds();

  /**
   * AN UNREADABLE DISK IS NOT AN EMPTY ONE. Reading a root that is not there
   * as "no files" is right on a fresh deployment with nothing uploaded yet,
   * and wrong the moment the database says files exist: then the sweep has
   * been pointed at the wrong path, or the volume is not mounted, and a
   * nightly "done, nothing to reclaim" would keep the jobs page green while
   * the real disk fills. Deleting nothing is still the safe outcome; saying
   * "done" is not. A battery found this reporting a clean sweep of a file.
   */
  if (!rootReadable && referenced.size > 0) {
    throw new Error(`Storage (${blobStore("files").describe()}) is not readable, but ${referenced.size} file(s) are on record — nothing swept`);
  }

  // The other direction: a record whose bytes are not there. Only judged when
  // the disk actually answered — the unreadable-root case threw above.
  const onDisk = new Set(files.map((file) => file.fileId));
  let missing = 0;
  const perSchool: Record<string, { missing: number }> = {};
  if (rootReadable) {
    for (const [fileId, schoolId] of referenced) {
      if (onDisk.has(fileId)) continue;
      missing++;
      if (schoolId) (perSchool[schoolId] ??= { missing: 0 }).missing++;
    }
  }

  const cutoff = Date.now() - graceMs;
  let skippedRecent = 0;
  const orphans: OrphanCandidate[] = [];

  for (const file of files) {
    if (referenced.has(file.fileId)) continue;
    if (file.modifiedAt.getTime() > cutoff) {
      skippedRecent++;
      continue;
    }
    orphans.push(file);
  }

  const deleted: string[] = [];
  let bytesReclaimed = 0;

  if (!dryRun) {
    for (const orphan of orphans) {
      // Rebuilt from the validated name, never from anything user-supplied, so
      // this cannot address anything outside the originals namespace.
      try {
        await blobStore("files").delete(`${orphan.fileId.slice(0, 2)}/${orphan.fileId}`);
        deleted.push(orphan.fileId);
        bytesReclaimed += orphan.bytes;
        // Its resized copies go with it (TA-139), as with every delete through storage.ts.
        await deleteStoredVariants(orphan.fileId).catch(() => {});
        // A phone's unattached upload is an orphan like any other once the
        // grace has passed; its ticket must go with the bytes, or a later
        // post could attach a file that no longer exists.
        await db.uploadTicket.deleteMany({ where: { fileId: orphan.fileId } }).catch(() => {});
      } catch {
        // Already gone is the desired end state; anything else is reported by
        // simply not appearing in `deleted`.
      }
    }
  }

  /**
   * THE COPIES WHOSE ORIGINAL IS GONE (TA-139): deleted before deleteStoredVariants existed, or by a path that never
   * called it. Judged against the originals listed above less the ones just deleted, so a copy of a live picture is
   * never a candidate; and only a copy older than the grace window, so one made from an original uploaded after the
   * listing (and therefore made after it too) is left for the next sweep. A name storage.ts would not write is
   * left alone, as in the originals namespace.
   */
  const remaining = new Set(files.map((file) => file.fileId));
  for (const fileId of deleted) remaining.delete(fileId);
  let staleVariants = 0;
  let variantsDeleted = 0;
  if (rootReadable) {
    const variants = blobStore("variants");
    const stale: string[] = [];
    for await (const object of variants.list()) {
      const entry = object.name.split("/").pop() ?? object.name;
      const original = VARIANT_NAME.exec(entry)?.[1];
      if (!original || object.name !== `${original.slice(0, 2)}/${entry}`) continue;
      if (remaining.has(original) || object.modifiedAt.getTime() > cutoff) continue;
      stale.push(object.name);
    }
    staleVariants = stale.length;
    if (!dryRun) {
      for (const name of stale) {
        try {
          await variants.delete(name);
          variantsDeleted++;
        } catch {
          // Reported by not being counted, as for an original.
        }
      }
    }
  }

  return {
    scanned: files.length,
    referenced: referenced.size,
    orphans,
    skippedRecent,
    unrecognised,
    deleted,
    bytesReclaimed,
    staleVariants,
    variantsDeleted,
    missing,
    perSchool,
  };
}

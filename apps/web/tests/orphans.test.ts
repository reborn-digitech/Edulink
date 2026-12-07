import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { mkdir, writeFile, utimes, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { reclaimOrphans } from "@/lib/orphans";

/**
 * Reclaiming unreferenced files.
 *
 * The dangerous direction is deleting something that IS referenced — that is a
 * child's submitted work gone with no way back. So most of this file is about
 * what must survive a sweep: one file of every kind that can hold a reference,
 * plus anything too recent to judge.
 *
 * The four "still referenced" cases mirror the four branches of
 * `authorizeFileRead`. If a fifth kind of attachment is ever added there and not
 * to `referencedFileIds`, the sweep would delete live files — these tests are
 * the tripwire, so keep them in step.
 */

const db = new PrismaClient();

/**
 * A scratch store, NOT the app's.
 *
 * The sweep deletes files. Pointed at the real directory it
 * quietly reclaims every orphan in it — which is the tool working correctly and
 * a test overreaching, at the same time. `orphans.ts` resolves its root per call
 * so this can be swapped.
 */
const ROOT = resolve(process.cwd(), ".tmp-orphan-store");
const REAL_STORAGE_DIR = process.env.STORAGE_DIR;
process.env.STORAGE_DIR = ROOT;
/**
 * The sweep goes to a bucket when the five bucket settings are set (blob-store.ts), so they are taken out of this
 * process for the suite's run and put back afterwards: the store the suite sweeps is its scratch directory, never a bucket.
 */
const BUCKET_KEYS = ["STORAGE_BUCKET", "STORAGE_S3_ENDPOINT", "STORAGE_S3_REGION", "STORAGE_S3_ACCESS_KEY_ID", "STORAGE_S3_SECRET_ACCESS_KEY"] as const;
const REAL_BUCKET = BUCKET_KEYS.map((key) => [key, process.env[key]] as const);
for (const key of BUCKET_KEYS) delete process.env[key];

/** One stamp per run: the name of every school and person the suite makes, and every address, slug, code and file id it gives, carry it. */
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Orphans ${TAG}`;
/** The stamp as twelve hex digits, the end of each of the suite's own file ids, so that no record but this run's names them. */
const HEX = STAMP.toString(16).padStart(12, "0");
const LOGO = `aaaa0001-2222-3333-4444-${HEX}.png`;
const ASSIGNMENT_FILE = `aaaa0002-2222-3333-4444-${HEX}.pdf`;
const SUBMISSION_FILE = `aaaa0003-2222-3333-4444-${HEX}.pdf`;
const POST_FILE = `aaaa0004-2222-3333-4444-${HEX}.png`;
const ORPHAN = `aaaa0005-2222-3333-4444-${HEX}.png`;
/** Referenced by the assignment but never written to disk — the missing case. */
const MISSING_FILE = `aaaa0007-2222-3333-4444-${HEX}.pdf`;
const FRESH_ORPHAN = `aaaa0006-2222-3333-4444-${HEX}.png`;
const NOT_OURS = "notes.txt";

const ALL = [LOGO, ASSIGNMENT_FILE, SUBMISSION_FILE, POST_FILE, ORPHAN, FRESH_ORPHAN];

let schoolId: string;
let classId: string;
let studentMembershipId: string;
let teacherMembershipId: string;
let assignmentId: string;
/** Every school and person the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];

async function person(tag: string) {
  const id = (
    await db.user.create({
      data: { name: `${PREFIX} ${tag}`, email: `zz-orphans-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true },
      select: { id: true },
    })
  ).id;
  madePeople.push(id);
  return id;
}

function pathFor(fileId: string): string {
  return join(ROOT, fileId.slice(0, 2), fileId);
}

/** Writes a stored file, backdated so the grace window does not protect it. */
async function place(fileId: string, ageMs: number): Promise<void> {
  const target = pathFor(fileId);
  await mkdir(join(ROOT, fileId.slice(0, 2)), { recursive: true });
  await writeFile(target, Buffer.from("bytes"));
  const when = new Date(Date.now() - ageMs);
  await utimes(target, when, when);
}

beforeAll(async () => {
  // A school of the suite's own, its logo the suite's file from its making, with a teacher leading a class and a
  // pupil in that class.
  schoolId = (
    await db.school.create({
      data: {
        name: `${PREFIX} A`,
        slug: `zz-orphans-a-${TAG}`,
        code: `ZZORPA${String(STAMP).slice(-6)}`,
        contactEmail: `zz-orphans-a-${STAMP}@test.invalid`,
        timezone: "Europe/London",
        logoPath: LOGO,
        isTestFixture: true,
        verifiedAt: new Date(),
      },
      select: { id: true },
    })
  ).id;
  madeSchools.push(schoolId);
  const teacherUserId = await person("Teacher");
  teacherMembershipId = (
    await db.membership.create({ data: { userId: teacherUserId, schoolId, role: "TEACHER", status: "ACTIVE" }, select: { id: true } })
  ).id;
  classId = (
    await db.class.create({ data: { schoolId, name: `${PREFIX} Class`, joinCode: `ZZORPC${String(STAMP).slice(-6)}` }, select: { id: true } })
  ).id;
  await db.classTeacher.create({ data: { classId, schoolId, teacherMembershipId, role: "LEAD" } });
  const pupilUserId = await person("Pupil");
  studentMembershipId = (
    await db.membership.create({ data: { userId: pupilUserId, schoolId, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })
  ).id;
  await db.enrollment.create({ data: { classId, schoolId, studentMembershipId } });

  const DAY = 24 * 60 * 60 * 1000;
  for (const id of ALL) await place(id, id === FRESH_ORPHAN ? 0 : DAY);
  await mkdir(join(ROOT, "zz"), { recursive: true });
  await writeFile(join(ROOT, "zz", NOT_OURS), Buffer.from("not a stored file"));

  // One reference of each kind. The school's logo is the first, from its making.

  const assignment = await db.assignment.create({
    data: {
      schoolId,
      classId,
      authorMembershipId: teacherMembershipId,
      title: "TEST orphans assignment",
      publishedAt: new Date(),
      attachments: JSON.stringify([
        { fileId: ASSIGNMENT_FILE, name: "sheet.pdf", size: 5, mime: "application/pdf" },
        { fileId: MISSING_FILE, name: "answers.pdf", size: 5, mime: "application/pdf" },
      ]),
    },
  });
  assignmentId = assignment.id;

  await db.submission.create({
    data: {
      schoolId,
      assignmentId,
      studentMembershipId,
      status: "SUBMITTED",
      submittedAt: new Date(),
      attachments: JSON.stringify([
        { fileId: SUBMISSION_FILE, name: "work.pdf", size: 5, mime: "application/pdf" },
      ]),
    },
  });

  await db.post.create({
    data: {
      schoolId,
      classId,
      authorUserId: (await db.membership.findUniqueOrThrow({ where: { id: teacherMembershipId } }))
        .userId,
      authorMembershipId: teacherMembershipId,
      scope: "CLASS",
      title: "TEST orphans post",
      status: "APPROVED",
      tags: "[]",
      media: JSON.stringify([{ fileId: POST_FILE, kind: "image", alt: "A picture" }]),
    },
  });
});

afterAll(async () => {
  // The suite's own alone, by its lists: its school's log and the rows with no school written by its people, their
  // notices, the post and the work at its school, then the enrolment, class teacher, class and places there, the
  // school and the people; then the scratch store.
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: madePeople } }] } });
  await db.notification.deleteMany({ where: { userId: { in: madePeople } } });
  await db.post.deleteMany({ where: { schoolId: { in: madeSchools } } });
  const assignments = (await db.assignment.findMany({ where: { schoolId: { in: madeSchools } }, select: { id: true } })).map((a) => a.id);
  await db.submission.deleteMany({ where: { assignmentId: { in: assignments } } });
  await db.assignment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.classTeacher.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.class.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: madePeople } } });
  await rm(ROOT, { recursive: true, force: true });
  if (REAL_STORAGE_DIR === undefined) delete process.env.STORAGE_DIR;
  else process.env.STORAGE_DIR = REAL_STORAGE_DIR;
  for (const [key, value] of REAL_BUCKET) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await db.$disconnect();
});

describe("what must survive", () => {
  it("⚠ keeps every file a record still points at", async () => {
    // Walks every file in the store and every record that could point at one;
    // took 5.0 s once under a full battery with the dev server compiling
    // beside it, which is the default budget to the millisecond. 30 s is the
    // honest bound for a sweep, not a sign it is slow.
    const report = await reclaimOrphans({ dryRun: true, graceMs: 0 });
    const doomed = report.orphans.map((o) => o.fileId);

    // One per branch of authorizeFileRead. A missing query here deletes live work.
    expect(doomed).not.toContain(LOGO);
    expect(doomed).not.toContain(ASSIGNMENT_FILE);
    expect(doomed).not.toContain(SUBMISSION_FILE);
    expect(doomed).not.toContain(POST_FILE);
  }, 30_000);

  it("⚠ leaves recently written files alone even though nothing references them", async () => {
    // An upload writes its bytes before the row that references them. Without
    // this window a hand-in mid-flight is deleted out from under the request.
    const report = await reclaimOrphans({ dryRun: true });
    expect(report.orphans.map((o) => o.fileId)).not.toContain(FRESH_ORPHAN);
    expect(report.skippedRecent).toBeGreaterThan(0);
  });

  it("never touches a file it did not write", async () => {
    const report = await reclaimOrphans({ dryRun: true, graceMs: 0 });
    expect(report.orphans.map((o) => o.fileId)).not.toContain(NOT_OURS);
    expect(report.unrecognised.some((u) => u.endsWith(NOT_OURS))).toBe(true);
  });
});

describe("what goes", () => {
  it("finds the unreferenced file", async () => {
    const report = await reclaimOrphans({ dryRun: true, graceMs: 0 });
    expect(report.orphans.map((o) => o.fileId)).toContain(ORPHAN);
    expect(report.scanned).toBeGreaterThanOrEqual(ALL.length);
    expect(report.referenced).toBeGreaterThanOrEqual(4);
  });

  it("⚠ reports without deleting by default", async () => {
    const report = await reclaimOrphans({ graceMs: 0 });
    expect(report.deleted).toEqual([]);
    expect(report.bytesReclaimed).toBe(0);
    // Still there.
    await expect(stat(pathFor(ORPHAN))).resolves.toBeTruthy();
  });

  it("deletes only when asked, and only the orphan", async () => {
    const report = await reclaimOrphans({ dryRun: false, graceMs: 0 });

    expect(report.deleted).toContain(ORPHAN);
    await expect(stat(pathFor(ORPHAN))).rejects.toThrow();

    // Everything referenced is still on disk.
    for (const kept of [LOGO, ASSIGNMENT_FILE, SUBMISSION_FILE, POST_FILE]) {
      await expect(stat(pathFor(kept))).resolves.toBeTruthy();
    }
    expect(report.bytesReclaimed).toBeGreaterThan(0);
  });

  it("is safe to run twice", async () => {
    const report = await reclaimOrphans({ dryRun: false, graceMs: 0 });
    expect(report.deleted).not.toContain(ORPHAN); // already gone
  });
});

describe("⚠ a record whose bytes are gone is told to its school", () => {
  it("counts the referenced-but-absent file as missing, attributed per school, and never deletes for it", async () => {
    const report = await reclaimOrphans({ dryRun: true, graceMs: 0 });
    // Everything else the database references is absent from this scratch
    // store, so the totals are large; what is pinned is the suite's file
    // landing on the suite's school, which is the attribution path.
    expect(report.missing).toBeGreaterThanOrEqual(1);
    expect(report.perSchool[schoolId]?.missing ?? 0).toBeGreaterThanOrEqual(1);
    // Missing is a report, never an action: nothing about it reaches deleted.
    expect(report.deleted).toEqual([]);
  });
});

describe("⚠ an unreadable disk is not an empty one", () => {
  it("refuses to report a clean sweep when files are on record but the root cannot be read", async () => {
    const saved = process.env.STORAGE_DIR;
    process.env.STORAGE_DIR = join(ROOT, "does-not-exist");
    try {
      // The suite's own school's logo is on record, so the sweep must refuse.
      expect(await db.school.count({ where: { logoPath: { not: null } } })).toBeGreaterThan(0);
      await expect(reclaimOrphans({ dryRun: true })).rejects.toThrow(/not readable/);
    } finally {
      process.env.STORAGE_DIR = saved;
    }
  });
});

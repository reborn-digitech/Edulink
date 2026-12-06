/**
 * AT A SCHOOL THE OPERATOR HAS NOT CHECKED, A FIRST PEN STAYS ON THAT SCHOOL'S OWN RECORD OF THE PUPIL (decision 0013's
 * added words). The record's save, the intake's new account, its link of the school's own returning pupil and an admission
 * from an application put the number on the school's record alone, with no pen.set row, the intake row saying so in a note
 * of its own; a number another account holds is refused or answered as before, by the save, the intake's link and new
 * account, and an admission; the school's own search by PEN and its People search find the pupil by the record's number,
 * the People search inside a class filter only within the class, and a checked school's search by PEN does not; the
 * school's certificate and filing print the record's number; the record's number sent back unchanged while the account
 * holds none enters nothing (at a checked school, in tests/pen-move-at-check-app-role.test.ts); and at a checked school the
 * save, the intake's new account and an admission put the number on the account as before (the intake's link, in
 * tests/intake-first-pen-with-row.test.ts). A save that enters a first PEN reads the school's mark once before its
 * first write, and an intake list once for the whole list.
 *
 * As the database's owner (tests/setup.ts). ZZ schools and people of this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { db as appDb } from "@/lib/db";
import { savePupilRecord, pupilRecordFor } from "@/lib/pupil-records";
import { admitPupils } from "@/lib/intake";
import { admit } from "@/lib/admissions";
import { lookupPen } from "@/lib/pen";
import { presetsFor } from "@/lib/certificate-rules";
import { issueCertificate, saveTemplate } from "@/lib/certificates";
import { cbseCandidatesExport } from "@/lib/filings";
import { adminPeople } from "@/lib/api-reads/admin";
import { adminPeopleQuerySchema } from "@edulink/contracts";
import type { IntakeRow } from "@/lib/csv";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Kept ${TAG}`;
const BORN = "2013-04-04";
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const users: string[] = [];
const schools: string[] = [];
let counter = 0;
const pen = () => `7${String((counter += 1)).padStart(2, "0")}${String(STAMP).slice(-8)}`;

async function school(tag: string, data: Record<string, unknown> = {}) {
  ids[tag] = (await db.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-kept-${tag.toLowerCase()}-${STAMP}`, code: `ZKP${tag}${String(STAMP).slice(-6)}`, contactEmail: `zz-kept-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", ...data }, select: { id: true } })).id;
  schools.push(ids[tag]!);
}
async function person(tag: string, data: Record<string, unknown> = {}) {
  ids[tag] = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-kept-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, birthdate: new Date(`${BORN}T00:00:00.000Z`), ...data }, select: { id: true } })).id;
  users.push(ids[tag]!);
}
async function place(tag: string, at: string, role = "STUDENT", data: Record<string, unknown> = {}) {
  seat[tag] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids[at]!, role, status: "ACTIVE", ...data }, select: { id: true } })).id;
}
const ctx = (tag: string, at: string, role: string): ActiveContext => ({
  sessionId: "test", membershipId: seat[tag] ?? null, schoolId: ids[at]!, role: role as ActiveContext["role"],
  user: { id: ids[tag]!, name: tag, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
}) as ActiveContext;
const accountPen = async (userId: string) => (await db.user.findUniqueOrThrow({ where: { id: userId }, select: { penNumber: true } })).penNumber;
const recordPen = async (membershipId: string) => (await db.pupilRecord.findUnique({ where: { studentMembershipId: membershipId }, select: { penNumber: true } }))?.penNumber ?? null;
const penSet = (membershipId: string) => db.auditLog.count({ where: { action: "pen.set", targetId: membershipId } });
const row = (name: string, className: string, extra: Partial<IntakeRow>): IntakeRow =>
  ({ line: 2, name, birthdateKey: BORN, className, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: null, pen: null, admissionDateKey: null, ...extra }) as IntakeRow;
/**
 * The library's reads of a school's mark (src/lib/unchecked-school.ts's schoolMark, its one select), counted, with the
 * count at each write of a pupil record. `stop` leaves both spies in place handing every call to the client's own method:
 * a spy restored on the client's model method leaves that method undefined for the cases after it.
 */
function markReads() {
  const read = appDb.school.findUnique.bind(appDb.school);
  const write = appDb.pupilRecord.upsert.bind(appDb.pupilRecord);
  const mark = JSON.stringify({ verifiedAt: true, kind: true });
  const seen = { count: 0, atWrite: [] as number[] };
  const reads = vi.spyOn(appDb.school, "findUnique").mockImplementation(((args: { select?: unknown }) => {
    if (JSON.stringify(args?.select) === mark) seen.count += 1;
    return read(args as never);
  }) as never);
  const writes = vi.spyOn(appDb.pupilRecord, "upsert").mockImplementation(((args: unknown) => {
    seen.atWrite.push(seen.count);
    return write(args as never);
  }) as never);
  return { seen, stop: () => { reads.mockImplementation(read as never); writes.mockImplementation(write as never); } };
}

beforeAll(async () => {
  await school("U");
  await school("C", { verifiedAt: new Date() });
  for (const [tag, at, role] of [["OfficeU", "U", "ADMIN"], ["HeadU", "U", "PRINCIPAL"], ["OfficeC", "C", "ADMIN"]] as const) {
    await person(tag);
    await place(tag, at, role);
  }
  for (const [tag, at] of [["First", "U"], ["Viewed", "U"], ["Taken", "U"], ["Found", "U"], ["Outside", "U"], ["Sought", "U"], ["Papered", "U"], ["AtC", "C"], ["Unchanged", "U"], ["LeftU", "U"]] as const) {
    await person(tag);
    await place(tag, at);
  }
  await person("Holder");
  ids.classU = (await db.class.create({ data: { schoolId: ids.U!, name: `${PREFIX} U 6A`, gradeLevel: "6", joinCode: `ZKP-U${String(STAMP).slice(-5)}` }, select: { id: true } })).id;
  ids.classC = (await db.class.create({ data: { schoolId: ids.C!, name: `${PREFIX} C 6A`, gradeLevel: "6", joinCode: `ZKP-C${String(STAMP).slice(-5)}` }, select: { id: true } })).id;
  await db.enrollment.create({ data: { classId: ids.classU!, schoolId: ids.U!, studentMembershipId: seat.Found!, status: "ACTIVE" } });
  await db.enrollment.create({ data: { classId: ids.classU!, schoolId: ids.U!, studentMembershipId: seat.Papered!, status: "ACTIVE" } });
  // An admissions cycle at U with one application accepted, carrying a PEN nobody holds.
  const year = (await db.academicYear.create({ data: { schoolId: ids.U!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  ids.cycleU = (await db.admissionCycle.create({ data: { schoolId: ids.U!, academicYearId: year, name: `${PREFIX} cycle`, gradesJson: JSON.stringify([{ grade: "6", seats: 5 }]), testRequired: false, status: "OPEN" }, select: { id: true } })).id;
  // The same at C, a checked school.
  const yearC = (await db.academicYear.create({ data: { schoolId: ids.C!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  ids.cycleC = (await db.admissionCycle.create({ data: { schoolId: ids.C!, academicYearId: yearC, name: `${PREFIX} cycle C`, gradesJson: JSON.stringify([{ grade: "6", seats: 5 }]), testRequired: false, status: "OPEN" }, select: { id: true } })).id;
  // Pupils of U's own who have left, coming back by the code U gave them.
  await person("Back");
  await place("Back", "U", "STUDENT", { studentCode: `STU-ZKBACK${String(STAMP).slice(-5)}`, leftAt: new Date("2026-04-30T00:00:00.000Z") });
  await person("BackHeld");
  await place("BackHeld", "U", "STUDENT", { studentCode: `STU-ZKBKHD${String(STAMP).slice(-5)}`, leftAt: new Date("2026-04-30T00:00:00.000Z") });
});
/** An accepted application at `at`'s cycle, carrying `penNumber`, for a child born on `born`. */
let applications = 0;
const application = async (at: "U" | "C", penNumber: string, born = BORN) =>
  (await db.application.create({ data: { schoolId: ids[at]!, cycleId: ids[at === "U" ? "cycleU" : "cycleC"]!, number: (applications += 1) + 1, serial: `ZZ-${String(STAMP).slice(-5)}-${at}${applications}`, applicantName: `${PREFIX} Family ${at}${applications}`, childName: `${PREFIX} Child ${at}${applications}`, gradeApplied: "6", status: "ACCEPTED", childBirthdate: new Date(`${born}T00:00:00.000Z`), penNumber }, select: { id: true } })).id;

afterAll(async () => {
  const made = await db.user.findMany({ where: { OR: [{ email: { contains: `-${STAMP}@` } }, { name: { startsWith: PREFIX } }] }, select: { id: true } });
  const everyone = [...new Set([...users, ...made.map((u) => u.id)])];
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: everyone } }] } });
  // The intake's limits on this suite's own schools.
  await db.rateLimit.deleteMany({ where: { bucket: { in: schools.flatMap((id) => [`intake:lists:${id}`, `intake:links:${id}`]) } } });
  await db.issuedCertificate.deleteMany({ where: { schoolId: { in: schools } } });
  await db.certificateTemplate.deleteMany({ where: { schoolId: { in: schools } } });
  await db.notification.deleteMany({ where: { userId: { in: everyone } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.invite.deleteMany({ where: { schoolId: { in: schools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.application.deleteMany({ where: { schoolId: { in: schools } } });
  await db.admissionCycle.deleteMany({ where: { schoolId: { in: schools } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.class.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: everyone } } });
  await db.$disconnect();
});

describe("at a school the operator has not checked, a first PEN stays on the school's own record of the pupil", () => {
  it("the record's save keeps a first PEN on the record with no pen.set row; a second save changes it and a third clears it; the head still cannot enter one", async () => {
    const [a, b] = [pen(), pen()];
    await savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.First!, { penNumber: a });
    expect([await accountPen(ids.First!), await recordPen(seat.First!), await penSet(seat.First!)]).toEqual([null, a, 0]);
    await savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.First!, { penNumber: b });
    expect([await accountPen(ids.First!), await recordPen(seat.First!)]).toEqual([null, b]);
    await savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.First!, { penNumber: "" });
    expect([await accountPen(ids.First!), await recordPen(seat.First!)]).toEqual([null, null]);
    await expect(savePupilRecord(ctx("HeadU", "U", "PRINCIPAL"), seat.First!, { penNumber: pen() })).rejects.toMatchObject({ key: "pupilRecord.penOnlyAdmin" });
    expect([await accountPen(ids.First!), await recordPen(seat.First!)]).toEqual([null, null]);
  });

  it("a save that enters a first PEN reads the school's mark once before its first write, for the limit and for where the PEN goes", async () => {
    await person("Once");
    await place("Once", "U");
    const counted = markReads();
    try {
      await savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Once!, { penNumber: pen() });
    } finally {
      counted.stop();
    }
    expect(counted.seen.atWrite).toEqual([1]);
  });

  it("an intake list reads the school's mark once, and hands it to each row's limit", async () => {
    await person("BackOnce");
    await place("BackOnce", "U", "STUDENT", { studentCode: `STU-ZKBKON${String(STAMP).slice(-5)}`, leftAt: new Date("2026-04-30T00:00:00.000Z") });
    const counted = markReads();
    let outcomes: string[] = [];
    try {
      const res = await admitPupils(ctx("OfficeU", "U", "ADMIN"), [row(`${PREFIX} BackOnce`, `${PREFIX} U 6A`, { pen: pen(), studentCode: `STU-ZKBKON${String(STAMP).slice(-5)}` })]);
      outcomes = res.outcomes.map((o) => o.status);
    } finally {
      counted.stop();
    }
    expect(outcomes).toEqual(["admitted"]);
    expect(counted.seen.count).toBe(1);
  });

  it("the record's view says the number stands on the record alone, and the head reads it so too", async () => {
    const a = pen();
    await savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Viewed!, { penNumber: a });
    expect(await pupilRecordFor(ctx("OfficeU", "U", "ADMIN"), seat.Viewed!)).toMatchObject({ penOnRecordOnly: true, penOnRecordAtCollege: false, penEditable: true, record: { penNumber: a } });
    expect(await pupilRecordFor(ctx("HeadU", "U", "PRINCIPAL"), seat.Viewed!)).toMatchObject({ penOnRecordOnly: true, penEditable: false });
  });

  it("a number another account holds is refused at the PEN, and nothing is written", async () => {
    const x = pen();
    await db.user.update({ where: { id: ids.Holder! }, data: { penNumber: x } });
    try {
      await expect(savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Taken!, { penNumber: x })).rejects.toMatchObject({ key: "pupilRecord.penTaken", field: "penNumber" });
      expect([await accountPen(ids.Taken!), await recordPen(seat.Taken!)]).toEqual([null, null]);
    } finally {
      await db.user.update({ where: { id: ids.Holder! }, data: { penNumber: null } });
    }
  });

  it("the record's number sent back unchanged while the account holds none enters nothing: saved for another field, the number kept, though another account has come to hold it and though the pupil has left", async () => {
    // The record holds a number the account does not, and another account has come to hold it (arranged by the owner).
    const x = pen();
    await db.pupilRecord.create({ data: { schoolId: ids.U!, studentMembershipId: seat.Unchanged!, penNumber: x } });
    await db.user.update({ where: { id: ids.Holder! }, data: { penNumber: x } });
    try {
      await expect(savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Unchanged!, { penNumber: x, fatherName: "ZZ Ravi" })).resolves.toBeTruthy();
      const kept = await db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: seat.Unchanged! }, select: { penNumber: true, fatherName: true } });
      expect([kept.penNumber, kept.fatherName, await accountPen(ids.Unchanged!)]).toEqual([x, "ZZ Ravi", null]);
    } finally {
      await db.user.update({ where: { id: ids.Holder! }, data: { penNumber: null } });
    }
    // And a pupil who has left, whose record holds a number the account does not.
    const y = pen();
    await db.pupilRecord.create({ data: { schoolId: ids.U!, studentMembershipId: seat.LeftU!, penNumber: y } });
    await db.membership.update({ where: { id: seat.LeftU! }, data: { leftAt: new Date() } });
    await expect(savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.LeftU!, { penNumber: y, fatherName: "ZZ Mohan" })).resolves.toBeTruthy();
    expect([await recordPen(seat.LeftU!), await accountPen(ids.LeftU!)]).toEqual([y, null]);
  });

  it("the intake's new account is made with no PEN and its record holds the row's number, the row saying so; the link of U's own returning pupil does the same", async () => {
    const [n, l] = [pen(), pen()];
    const res = await admitPupils(ctx("OfficeU", "U", "ADMIN"), [row(`${PREFIX} New`, `${PREFIX} U 6A`, { pen: n }), { ...row(`${PREFIX} Back`, `${PREFIX} U 6A`, { pen: l, studentCode: `STU-ZKBACK${String(STAMP).slice(-5)}` }), line: 3 }]);
    expect(res.outcomes.map((o) => [o.status, o.penNoteKey])).toEqual([["admitted", "intake.penKeptOnRecord"], ["admitted", "intake.penKeptOnRecord"]]);
    const fresh = await db.membership.findFirstOrThrow({ where: { schoolId: ids.U!, user: { name: `${PREFIX} New` } }, select: { id: true, userId: true } });
    expect([await accountPen(fresh.userId), await recordPen(fresh.id), await penSet(fresh.id)]).toEqual([null, n, 0]);
    expect([await accountPen(ids.Back!), await recordPen(seat.Back!), await penSet(seat.Back!)]).toEqual([null, l, 0]);
    const admitted = await db.auditLog.findMany({ where: { action: "student.admit", targetId: { in: [fresh.id, seat.Back!] } }, select: { meta: true } });
    expect(admitted.map((r) => JSON.parse(r.meta).penKeptOnRecord)).toEqual([true, true]);
  });

  it("the link of U's own returning pupil, carrying a number another account holds, takes the pupil in with the note that the PEN is taken, the number on neither the account nor the record (a guard)", async () => {
    const x = pen();
    await db.user.update({ where: { id: ids.Holder! }, data: { penNumber: x } });
    try {
      const res = await admitPupils(ctx("OfficeU", "U", "ADMIN"), [row(`${PREFIX} BackHeld`, `${PREFIX} U 6A`, { pen: x, studentCode: `STU-ZKBKHD${String(STAMP).slice(-5)}` })]);
      expect(res.outcomes.map((o) => [o.status, o.penNoteKey, o.warnKey])).toEqual([["admitted", "intake.penTaken", "intake.penTaken"]]);
      expect([await accountPen(ids.BackHeld!), await recordPen(seat.BackHeld!), await accountPen(ids.Holder!)]).toEqual([null, null, x]);
    } finally {
      await db.user.update({ where: { id: ids.Holder! }, data: { penNumber: null } });
    }
  });

  it("an intake row and an admission at U carrying a number another account holds, for a child of another date of birth, are refused as before, and nothing is made (guards)", async () => {
    const x = pen();
    await db.user.update({ where: { id: ids.Holder! }, data: { penNumber: x } });
    try {
      const res = await admitPupils(ctx("OfficeU", "U", "ADMIN"), [row(`${PREFIX} Held row`, `${PREFIX} U 6A`, { pen: x, birthdateKey: "2012-02-02" })]);
      expect(res.outcomes.map((o) => [o.status, o.reasonKey])).toEqual([["skipped", "intake.identityRefused"]]);
      const applied = await application("U", x, "2012-02-02");
      await expect(admit(ctx("OfficeU", "U", "ADMIN"), applied, { classId: ids.classU! })).rejects.toMatchObject({ key: "intake.identityRefused" });
      expect(await db.membership.count({ where: { schoolId: ids.U!, user: { name: { in: [`${PREFIX} Held row`, `${PREFIX} Child U${applications}`] } } } })).toBe(0);
      expect(await accountPen(ids.Holder!)).toBe(x);
    } finally {
      await db.user.update({ where: { id: ids.Holder! }, data: { penNumber: null } });
    }
  });

  it("an admission from an application makes the account with no PEN, and its record holds the application's number", async () => {
    const x = pen();
    const application = await db.application.create({ data: { schoolId: ids.U!, cycleId: ids.cycleU!, number: 1, serial: `ZZ-${String(STAMP).slice(-5)}-1`, applicantName: `${PREFIX} Family`, childName: `${PREFIX} Admitted`, gradeApplied: "6", status: "ACCEPTED", childBirthdate: new Date(`${BORN}T00:00:00.000Z`), penNumber: x }, select: { id: true } });
    const admitted = await admit(ctx("OfficeU", "U", "ADMIN"), application.id, { classId: ids.classU! });
    const place = await db.membership.findUniqueOrThrow({ where: { id: admitted.studentMembershipId }, select: { id: true, userId: true } });
    expect([await accountPen(place.userId), await recordPen(place.id), await penSet(place.id)]).toEqual([null, x, 0]);
    expect(Object.keys(admitted).filter((key) => /note|warn/i.test(key))).toEqual([]);
  });

  it("U's search by PEN and its People search find its own pupil by the record's number, the People search with a class filter finding that pupil in the class and nobody outside it", async () => {
    const x = pen();
    await db.pupilRecord.upsert({ where: { studentMembershipId: seat.Found! }, create: { schoolId: ids.U!, studentMembershipId: seat.Found!, penNumber: x }, update: { penNumber: x } });
    expect(await lookupPen(ctx("OfficeU", "U", "ADMIN"), x)).toMatchObject({ found: "HERE", pupil: { membershipId: seat.Found } });
    // A second pupil of U, in no class, whose record holds the same number.
    await db.pupilRecord.create({ data: { schoolId: ids.U!, studentMembershipId: seat.Outside!, penNumber: x } });
    const inClass = await adminPeople(ctx("OfficeU", "U", "ADMIN") as never, adminPeopleQuerySchema.parse({ q: x, classId: ids.classU }));
    expect(inClass.members.map((m) => m.membershipId)).toEqual([seat.Found]);
    const everywhere = await adminPeople(ctx("OfficeU", "U", "ADMIN") as never, adminPeopleQuerySchema.parse({ q: x }));
    expect(new Set(everywhere.members.map((m) => m.membershipId))).toEqual(new Set([seat.Found, seat.Outside]));
  });

  it("U's certificate and filing print the number its record holds (guards)", async () => {
    const x = pen();
    await db.pupilRecord.create({ data: { schoolId: ids.U!, studentMembershipId: seat.Papered!, penNumber: x } });
    const preset = presetsFor("en").find((p) => p.kind === "BONAFIDE")!;
    const template = await saveTemplate(ctx("OfficeU", "U", "ADMIN"), { ...preset, name: `${PREFIX} bonafide`, intro: "This is to certify that [[pupil.name]], whose PEN is [[pupil.penNumber]], is a pupil here.", active: true });
    const issued = await issueCertificate(ctx("OfficeU", "U", "ADMIN"), { templateId: template.id, studentMembershipId: seat.Papered! });
    expect(issued.intro).toContain(`whose PEN is ${x},`);
    const sheet = await cbseCandidatesExport(ctx("OfficeU", "U", "ADMIN"), "6");
    expect(sheet.csv.split("\n").filter((line) => line.includes(`${PREFIX} Papered`.toUpperCase()) && line.includes(x))).toHaveLength(1);
    expect(await accountPen(ids.Papered!)).toBeNull();
  });

  it("another school does not find a pupil by a PEN that stands on the record of a school not checked", async () => {
    const z = pen();
    await savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Sought!, { penNumber: z });
    expect([await accountPen(ids.Sought!), await recordPen(seat.Sought!)]).toEqual([null, z]);
    expect(await lookupPen(ctx("OfficeC", "C", "ADMIN"), z)).toEqual({ pen: z, found: "NONE", pupil: null });
    const res = await admitPupils(ctx("OfficeC", "C", "ADMIN"), [row(`${PREFIX} Sought at C`, `${PREFIX} C 6A`, { pen: z })]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted" });
    const taken = await db.membership.findFirstOrThrow({ where: { schoolId: ids.C!, user: { name: `${PREFIX} Sought at C` } }, select: { userId: true } });
    expect(taken.userId).not.toBe(ids.Sought);
  });

  it("the PEN's own road at intake reads the accounts alone, and the search by PEN names a pupil by the record's number only while the pupil's place is active and not left", async () => {
    const x = pen();
    await person("Gone");
    await place("Gone", "U", "STUDENT", { leftAt: new Date("2026-03-31T00:00:00.000Z") });
    await db.pupilRecord.create({ data: { schoolId: ids.U!, studentMembershipId: seat.Gone!, penNumber: x } });
    expect(await lookupPen(ctx("OfficeU", "U", "ADMIN"), x)).toEqual({ pen: x, found: "NONE", pupil: null });
    const y = pen();
    await person("Waiting");
    await place("Waiting", "U", "STUDENT", { status: "PENDING" });
    await db.pupilRecord.create({ data: { schoolId: ids.U!, studentMembershipId: seat.Waiting!, penNumber: y } });
    expect(await lookupPen(ctx("OfficeU", "U", "ADMIN"), y)).toEqual({ pen: y, found: "NONE", pupil: null });
    const res = await admitPupils(ctx("OfficeU", "U", "ADMIN"), [row(`${PREFIX} Newcomer`, `${PREFIX} U 6A`, { pen: x })]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted" });
    const newcomer = await db.membership.findFirstOrThrow({ where: { schoolId: ids.U!, user: { name: `${PREFIX} Newcomer` } }, select: { userId: true } });
    expect(newcomer.userId).not.toBe(ids.Gone);
  });
});

describe("at a checked school the save, the intake's new account and an admission put the number on the account, as before", () => {
  it("the record's save at C puts a first PEN on the account with its pen.set row, and the view says nothing of a kept number", async () => {
    const a = pen();
    await savePupilRecord(ctx("OfficeC", "C", "ADMIN"), seat.AtC!, { penNumber: a });
    expect([await accountPen(ids.AtC!), await penSet(seat.AtC!)]).toEqual([a, 1]);
    expect(await pupilRecordFor(ctx("OfficeC", "C", "ADMIN"), seat.AtC!)).toMatchObject({ penOnRecordOnly: false });
  });

  it("the intake's new account at C carries the row's number", async () => {
    const n = pen();
    const res = await admitPupils(ctx("OfficeC", "C", "ADMIN"), [row(`${PREFIX} New at C`, `${PREFIX} C 6A`, { pen: n })]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted" });
    expect(res.outcomes[0]!.penNoteKey).toBeUndefined();
    const fresh = await db.membership.findFirstOrThrow({ where: { schoolId: ids.C!, user: { name: `${PREFIX} New at C` } }, select: { userId: true } });
    expect(await accountPen(fresh.userId)).toBe(n);
  });

  it("an admission from an application at C puts the application's number on the account it makes", async () => {
    const x = pen();
    const admitted = await admit(ctx("OfficeC", "C", "ADMIN"), await application("C", x), { classId: ids.classC! });
    const place = await db.membership.findUniqueOrThrow({ where: { id: admitted.studentMembershipId }, select: { userId: true } });
    expect(await accountPen(place.userId)).toBe(x);
  });
});

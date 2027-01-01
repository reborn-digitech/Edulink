/**
 * THE GROUND OF THE SECOND WAVE'S STAFF PART (26 Dec 2026, migration college_wave_two_staff): what the database itself
 * holds, whatever the functions written on it do. Seven of these rules are partial unique indexes written by hand, which
 * Prisma neither shows nor compares, so only a case can say that they are there.
 *
 * One ZZ college of this file's own, removed after with everything under it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { inUse } from "@/lib/academics-remove";
import { countRecords } from "@/lib/membership";

const db = new PrismaClient();
const STAMP = Date.now();
const id = { school: "", other: "", teacher: "", second: "", user: "", year: "", head: "", department: "" };
const taken = { code: "P2002" };
const pick = { select: { id: true } } as const;

beforeAll(async () => {
  const college = async (tag: string) =>
    (await db.school.create({ data: { name: `ZZ Staff Ground ${tag} ${STAMP}`, slug: `zz-staff-ground-${tag}-${STAMP}`, code: `ZT${tag}${String(STAMP).slice(-6)}`, contactEmail: `zz-staff-ground-${tag}-${STAMP}@test.invalid`, kind: "COLLEGE", isTestFixture: true }, ...pick })).id;
  id.school = await college("a");
  id.other = await college("b");
  const person = async (who: string) => {
    const user = await db.user.create({ data: { name: `ZZ Staff Ground ${who}`, email: `zz-staff-ground-${who}-${STAMP}@test.invalid`, isTestFixture: true }, ...pick });
    id.user = user.id;
    return (await db.membership.create({ data: { userId: user.id, schoolId: id.school, role: "FACULTY", status: "ACTIVE" }, ...pick })).id;
  };
  id.teacher = await person("one");
  id.second = await person("two");
  id.year = (await db.academicYear.create({ data: { schoolId: id.school, name: "ZZ 2026-27", startDate: new Date("2026-07-01"), endDate: new Date("2027-06-30") }, ...pick })).id;
  id.department = (await db.department.create({ data: { schoolId: id.school, name: "ZZ Science", code: "ZZS" }, ...pick })).id;
  id.head = (await db.feeHead.create({ data: { schoolId: id.school, name: "ZZ University", code: "ZZU" }, ...pick })).id;
});

afterAll(async () => {
  const schools = [id.school, id.other].filter(Boolean);
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { email: { startsWith: "zz-staff-ground-", endsWith: `-${STAMP}@test.invalid` } } });
  await db.$disconnect();
});

describe("what the database refuses", () => {
  it("one registration standing twice, and two open proposals for one subject; after the old row ends, a renewal may stand", async () => {
    const credential = (more: { number?: string; subject?: string } = {}) => db.teacherCredential.create({ data: { schoolId: id.school, membershipId: id.teacher, kind: "UNIVERSITY_APPROVAL", body: "ZZ University", ...more }, ...pick });
    const standing = await credential({ number: "ZZ/1" });
    await expect(credential({ number: "ZZ/1" })).rejects.toMatchObject(taken);
    await credential();
    await expect(credential()).rejects.toMatchObject(taken);
    await credential({ subject: "ZZ Physics" });
    await db.teacherCredential.update({ where: { id: standing.id }, data: { endedAt: new Date() } });
    await credential({ number: "ZZ/1" });
  });

  it("a leave book opened, credited or carried twice in a year; a correction may come again", async () => {
    const credit = (reason: string, kind = "EARNED") => db.leaveCredit.create({ data: { schoolId: id.school, membershipId: id.teacher, kind, year: 2026, halfDays: 30, reason } });
    for (const reason of ["OPENING", "YEARLY", "CARRIED", "CARRIED_OUT"]) {
      await credit(reason);
      await expect(credit(reason), reason).rejects.toMatchObject(taken);
    }
    await credit("YEARLY", "HALF_PAY");
    await credit("CORRECTION");
    await credit("CORRECTION");
    const encash = (requestKey: string) => db.leaveCredit.create({ data: { schoolId: id.school, membershipId: id.teacher, kind: "EARNED", year: 2026, halfDays: -20, reason: "ENCASHED", requestKey } });
    await encash("zz-press");
    await expect(encash("zz-press")).rejects.toMatchObject(taken);
    await encash("zz-press-2");
  });

  it("one lecture paid under two engagements", async () => {
    const pays = async (work: string) => (await db.engagement.create({ data: { schoolId: id.school, membershipId: id.teacher, kind: "VISITING", fromKey: "2027-01-01", toKey: "2027-05-31", ratePaise: 100_000, per: "LECTURE", work }, ...pick })).id;
    const programme = await db.programme.create({ data: { schoolId: id.school, departmentId: id.department, name: "ZZ BSc", code: "ZZBSC", level: "UG", durationYears: 3, regulator: "UGC" }, ...pick });
    const scheme = await db.scheme.create({ data: { schoolId: id.school, programmeId: programme.id, name: "ZZ 2026", effectiveYear: 2026 }, ...pick });
    const course = await db.course.create({ data: { schoolId: id.school, schemeId: scheme.id, code: "ZZ1", name: "ZZ Course", semester: 1 }, ...pick });
    const term = await db.academicTerm.create({ data: { schoolId: id.school, name: "ZZ Term", academicYear: "2026-27", startsOn: "2027-01-01", endsOn: "2027-05-31", registrationOpensOn: "2026-12-01", registrationClosesOn: "2026-12-31" }, ...pick });
    const offering = await db.courseOffering.create({ data: { schoolId: id.school, termId: term.id, courseId: course.id }, ...pick });
    const lecture = await db.lecture.create({ data: { schoolId: id.school, offeringId: offering.id, dateKey: "2027-01-04", startMinute: 600, endMinute: 660 }, ...pick });
    const read = (engagementId: string) => db.engagementHours.create({ data: { schoolId: id.school, engagementId, dateKey: "2027-01-04", startMinute: 600, minutes: 60, lectureId: lecture.id } });
    await read(await pays("ZZ theory"));
    const second = await pays("ZZ practical");
    await expect(read(second)).rejects.toMatchObject(taken);
  });

  it("two standing nominations, agencies of one name and work, or bills for one month; each may follow one that ended", async () => {
    const nominate = () => db.gratuityNomination.create({ data: { schoolId: id.school, membershipId: id.teacher }, ...pick });
    const nomination = await nominate();
    await expect(nominate()).rejects.toMatchObject(taken);
    await db.gratuityNomination.update({ where: { id: nomination.id }, data: { endedAt: new Date() } });
    await nominate();

    const hire = () => db.labourAgency.create({ data: { schoolId: id.school, name: "ZZ Guards", work: "GUARD" }, ...pick });
    const agency = await hire();
    await expect(hire()).rejects.toMatchObject(taken);
    await db.labourAgency.update({ where: { id: agency.id }, data: { endedAt: new Date() } });
    await hire();

    const engagement = await db.engagement.create({ data: { schoolId: id.school, membershipId: id.teacher, kind: "VISITING", fromKey: "2026-07-01", toKey: "2026-12-31", ratePaise: 100_000, per: "HOUR", createdByUserId: id.user }, ...pick });
    const bill = () => db.engagementBill.create({ data: { schoolId: id.school, engagementId: engagement.id, monthKey: "2026-08", minutes: 600, unitsCenti: 1000, ratePaise: 100_000, amountPaise: 1_000_000 }, ...pick });
    const first = await bill();
    await expect(bill()).rejects.toMatchObject(taken);
    const hours = await db.engagementHours.create({ data: { schoolId: id.school, engagementId: engagement.id, dateKey: "2026-08-03", startMinute: 600, minutes: 60, billId: first.id }, ...pick });
    await expect(db.engagementHours.create({ data: { schoolId: id.school, engagementId: engagement.id, dateKey: "2026-08-03", startMinute: 600, minutes: 45 } })).rejects.toMatchObject(taken);
    await db.engagementBill.update({ where: { id: first.id }, data: { voidedAt: new Date() } });
    await db.engagementHours.update({ where: { id: hours.id }, data: { billId: (await bill()).id } });
  });

  it("one payment to the university noted twice, more than an Int of it held whole; a voided note stays beside the new one", async () => {
    const note = (academicYearId = id.year) => db.universityRemittance.create({ data: { schoolId: id.school, academicYearId, headId: id.head, amountPaise: 3_000_000_000n, paidOn: "2026-10-05", reference: "ZZ-UTR-1", createdByUserId: id.user } });
    const first = await note();
    expect(first.amountPaise).toBe(3_000_000_000n);
    await expect(note()).rejects.toMatchObject(taken);
    // One transfer that covers last year's students too, and a year with such a note is not deleted under it.
    const before = await db.academicYear.create({ data: { schoolId: id.school, name: "ZZ 2025-26", startDate: new Date("2025-07-01"), endDate: new Date("2026-06-30") }, ...pick });
    await note(before.id);
    await expect(db.academicYear.delete({ where: { id: before.id } })).rejects.toMatchObject({ code: "P2003" });
    await db.universityRemittance.update({ where: { id: first.id }, data: { voidedAt: new Date() } });
    await note();
  });

  it("one post held by two people or one person in two posts, and one post number given twice; a post outlives its holder's membership", async () => {
    const post = (code: string, holderMembershipId?: string) => db.staffPost.create({ data: { schoolId: id.school, code, staffKind: "TEACHING", designation: "PROFESSOR", holderMembershipId }, ...pick });
    const held = await post("ZZ-1", id.second);
    await expect(post("ZZ-2", id.second)).rejects.toMatchObject(taken);
    await expect(post("ZZ-1")).rejects.toMatchObject(taken);
    await post("ZZ-3");
    await post("ZZ-4");
    await db.membership.delete({ where: { id: id.second } });
    expect(await db.staffPost.findUniqueOrThrow({ where: { id: held.id }, select: { holderMembershipId: true } })).toEqual({ holderMembershipId: null });
  });

  it("one press writing a stock move twice; the two rows of a transfer share a key, and moves without one stand side by side", async () => {
    const item = await db.inventoryItem.create({ data: { schoolId: id.school, code: "ZZ-ACID", name: "ZZ Acid", unit: "ml" }, ...pick });
    const other = await db.inventoryItem.create({ data: { schoolId: id.school, code: "ZZ-BEAKER", name: "ZZ Beaker", unit: "pc" }, ...pick });
    const move = (location: string, delta: number, moveKey: string | null, kind = "TRANSFER", itemId = item.id) => db.stockMovement.create({ data: { schoolId: id.school, itemId, kind, delta, location, moveKey } });
    await move("ZZ Store", -5, "zz-press");
    await move("ZZ Lab", 5, "zz-press");
    await expect(move("ZZ Store", -5, "zz-press")).rejects.toMatchObject(taken);
    await move("ZZ Store", -1, null);
    await move("ZZ Store", -1, null);
    // Two things in one press, and a thing given back broken: returned and written off at one place under one key.
    await move("ZZ Store", -5, "zz-press", "TRANSFER", other.id);
    await move("ZZ Lab", 1, "zz-broken", "RETURN");
    await move("ZZ Lab", -1, "zz-broken", "WRITE_OFF");
  });

  it("one request for a repair sent twice by one press; two requests without a key are two", async () => {
    const ask = (requestKey: string | null) => db.serviceRequest.create({ data: { schoolId: id.school, kind: "REPAIR", text: "ZZ projector", askedByMembershipId: id.teacher, requestKey } });
    await ask("zz-press");
    await expect(ask("zz-press")).rejects.toMatchObject(taken);
    await ask(null);
    await ask(null);
  });
});

describe("what a removal must see", () => {
  it("a programme named in a proposal to the fee authority is in use; one that no proposal names is not", async () => {
    const programme = async (code: string) => (await db.programme.create({ data: { schoolId: id.school, departmentId: id.department, name: `ZZ ${code}`, code, level: "UG", durationYears: 3, regulator: "UGC" }, ...pick })).id;
    const [asked, counted, free] = [await programme("ZZP1"), await programme("ZZP2"), await programme("ZZP3")];
    await db.feeProposal.create({ data: { schoolId: id.school, year: 2027, state: "MH", coursesJson: JSON.stringify([{ programmeId: asked, askedPaise: 1 }]), studentsJson: JSON.stringify([{ year: 2026, programmeId: counted, admissionKind: "CAP", students: 60, from: "TYPED" }]) } });
    const used = (programmeId: string) => inUse(db as unknown as Parameters<typeof inUse>[0], "PROGRAMME", programmeId);
    expect([await used(asked), await used(counted), await used(free)]).toEqual([true, true, false]);
  });

  it("a student holding a thing from the stores has a record, though the database would only empty the name", async () => {
    const user = await db.user.create({ data: { name: "ZZ Staff Ground pupil", email: `zz-staff-ground-pupil-${STAMP}@test.invalid`, isTestFixture: true }, ...pick });
    const student = (await db.membership.create({ data: { userId: user.id, schoolId: id.school, role: "STUDENT", status: "ACTIVE" }, ...pick })).id;
    const records = () => db.$transaction((tx) => countRecords(tx, student));
    expect(await records()).toBe(0);
    const item = await db.inventoryItem.create({ data: { schoolId: id.school, code: "ZZ-COAT", name: "ZZ Coat", unit: "pc" }, ...pick });
    await db.stockMovement.create({ data: { schoolId: id.school, itemId: item.id, kind: "ISSUE", delta: -1, location: "ZZ Store", toMembershipId: student } });
    expect(await records()).toBe(1);
  });
});

describe("what a college's removal takes along", () => {
  it("a college with a payment noted to the university and an audited year goes whole", async () => {
    const schoolId = id.other;
    const year = await db.academicYear.create({ data: { schoolId, name: "ZZ 2026-27", startDate: new Date("2026-07-01"), endDate: new Date("2027-06-30") }, ...pick });
    const head = await db.feeHead.create({ data: { schoolId, name: "ZZ University", code: "ZZU" }, ...pick });
    await db.universityRemittance.create({ data: { schoolId, academicYearId: year.id, headId: head.id, amountPaise: 1n, paidOn: "2026-10-05", reference: "ZZ" } });
    await db.yearAccount.create({ data: { schoolId, year: 2025 } });
    await db.school.delete({ where: { id: schoolId } });
    expect(await db.universityRemittance.count({ where: { schoolId } })).toBe(0);
    expect(await db.yearAccount.count({ where: { schoolId } })).toBe(0);
  });
});

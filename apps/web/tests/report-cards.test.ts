import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/tenancy";
import {
  assessmentsFor,
  assertMayWriteCards,
  cardsForChild,
  cardsForClass,
  generateCards,
  getCard,
  myCards,
  publishCards,
  setRemark,
  withdrawCards,
} from "@/lib/report-cards";
import type { ActiveContext } from "@/lib/session";

/**
 * Report cards.
 *
 * THE CLAIM THIS FILE EXISTS FOR is that a published card keeps saying what it
 * said. Everything else here is ordinary authorisation; that one is the property
 * that makes the feature worth having, and it is invisible until months later —
 * a teacher fixes a typo in one assignment and a document a parent read in
 * December quietly changes in March, with nothing failing anywhere.
 *
 * So there is a describe block below whose entire job is: change the marks
 * AFTER publishing, and check the card did not move.
 *
 * On two ZZ schools of the suite's own, with its own ZZ people; everything it writes is at those schools or on those
 * people, and all of it is removed afterwards.
 */

const db = new PrismaClient();

function ctx(over: Partial<ActiveContext> & { userId: string }): ActiveContext {
  return {
    sessionId: "test-session",
    membershipId: over.membershipId ?? null,
    schoolId: over.schoolId ?? null,
    role: over.role ?? null,
    user: {
      id: over.userId,
      name: "Test",
      preferredName: null,
      email: null,
      avatarKey: null,
      isMinor: false,
      isSuperuser: false,
      isAppAdmin: false,
      prefs: {
        theme: "system",
        contrast: "normal",
        font: "default",
        motion: "full",
        locale: "en",
        channels: { push: false, email: false },
        quietHours: null,
      },
    },
  };
}

/** One stamp per run: the name of every school and person the suite makes, and every address, slug and code, carry it. */
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Report Cards ${TAG}`;
/** Every school and person the suite makes, and the two papers its cards are built from, for its clean-ups. */
const madeSchools: string[] = [];
const madePeople: string[] = [];
const madeAssignments: string[] = [];

/** The suite's own pupil and parent, whose notices the cases read. */
let pupilUserId: string;
let guardianUserId: string;
const TITLE = "Term 1";

let aId: string;
let bId: string;
let classId: string;
let assignmentA: string;
let assignmentB: string;

let admin: ActiveContext;
let lead: ActiveContext;
let coTeacher: ActiveContext;
let pupil: ActiveContext;
let guardian: ActiveContext;
let otherSchoolAdmin: ActiveContext;
let principal: ActiveContext;

let leadMembershipId: string;
let pupilMembershipId: string;

async function school(tag: string, timezone: string) {
  const id = (
    await db.school.create({
      data: {
        name: `${PREFIX} ${tag}`,
        slug: `zz-report-cards-${tag.toLowerCase()}-${TAG}`,
        code: `ZZRC${tag}${String(STAMP).slice(-6)}`,
        contactEmail: `zz-report-cards-${tag.toLowerCase()}-${STAMP}@test.invalid`,
        timezone,
        isTestFixture: true,
        verifiedAt: new Date(),
      },
      select: { id: true },
    })
  ).id;
  madeSchools.push(id);
  return id;
}

async function person(tag: string) {
  const id = (
    await db.user.create({
      data: { name: `${PREFIX} ${tag}`, email: `zz-report-cards-${tag.toLowerCase().replace(/ /g, "-")}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true },
      select: { id: true },
    })
  ).id;
  madePeople.push(id);
  return id;
}

async function place(userId: string, schoolId: string, role: string) {
  return (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
}

async function makeStaff(tag: string, schoolId: string) {
  const userId = await person(tag);
  return { userId, membershipId: await place(userId, schoolId, "TEACHER") };
}

beforeAll(async () => {
  aId = await school("A", "Europe/London");
  bId = await school("B", "America/New_York");

  const adminUserId = await person("Admin");
  const adminMembershipId = await place(adminUserId, aId, "ADMIN");
  const otherAdminUserId = await person("Other Admin");
  const otherAdminMembershipId = await place(otherAdminUserId, bId, "ADMIN");

  admin = ctx({ userId: adminUserId, membershipId: adminMembershipId, schoolId: aId, role: "ADMIN" });
  otherSchoolAdmin = ctx({
    userId: otherAdminUserId,
    membershipId: otherAdminMembershipId,
    schoolId: bId,
    role: "ADMIN",
  });
  principal = ctx({
    userId: adminUserId,
    membershipId: adminMembershipId,
    schoolId: aId,
    role: "PRINCIPAL",
  });

  const l = await makeStaff("Lead Teacher", aId);
  const c = await makeStaff("Co Teacher", aId);
  leadMembershipId = l.membershipId;
  lead = ctx({
    userId: l.userId,
    membershipId: l.membershipId,
    schoolId: aId,
    role: "TEACHER",
  });
  coTeacher = ctx({
    userId: c.userId,
    membershipId: c.membershipId,
    schoolId: aId,
    role: "TEACHER",
  });

  // This suite's own class, roll and assessments, at its own school.
  const klass = await db.class.create({
    data: {
      schoolId: aId,
      name: "ZZ Report Card Test Class",
      gradeLevel: "5",
      joinCode: `ZZRCC${String(STAMP).slice(-6)}`,
    },
  });
  classId = klass.id;

  await db.classTeacher.upsert({
    where: { classId_teacherMembershipId: { classId, teacherMembershipId: l.membershipId } },
    create: { classId, schoolId: aId, teacherMembershipId: l.membershipId, role: "LEAD" },
    update: { role: "LEAD" },
  });
  await db.classTeacher.upsert({
    where: { classId_teacherMembershipId: { classId, teacherMembershipId: c.membershipId } },
    create: {
      classId,
      schoolId: aId,
      teacherMembershipId: c.membershipId,
      role: "CO",
      canTakeAttendance: false,
    },
    update: { role: "CO" },
  });

  // A pupil with a guardian, so the read rules can be tested from both sides; a second pupil of the school whom that
  // guardian does not guard; and the guardian's other child, at the second school.
  pupilUserId = await person("Pupil");
  pupilMembershipId = await place(pupilUserId, aId, "STUDENT");
  guardianUserId = await person("Parent");
  await db.guardianship.create({
    data: { parentUserId: guardianUserId, studentMembershipId: pupilMembershipId, studentSchoolId: aId, status: "ACTIVE" },
  });
  await place(await person("Other Pupil"), aId, "STUDENT");
  const otherChildMembershipId = await place(await person("Other Child"), bId, "STUDENT");
  await db.guardianship.create({
    data: { parentUserId: guardianUserId, studentMembershipId: otherChildMembershipId, studentSchoolId: bId, status: "ACTIVE" },
  });

  pupil = ctx({
    userId: pupilUserId,
    membershipId: pupilMembershipId,
    schoolId: aId,
    role: "STUDENT",
  });
  guardian = ctx({ userId: guardianUserId, schoolId: aId, role: "PARENT" });

  await db.enrollment.upsert({
    where: { classId_studentMembershipId: { classId, studentMembershipId: pupilMembershipId } },
    create: { classId, schoolId: aId, studentMembershipId: pupilMembershipId, status: "ACTIVE" },
    update: { status: "ACTIVE", removedAt: null },
  });

  /**
   * A REPORT CARD IS BUILT FROM SCHEDULED EXAMS, so the two assessments are
   * papers on an admin-scheduled series for this class's grade — the sitting
   * rows carry `examSlotId`. A plain homework assignment is no longer a
   * candidate, and a test below proves that refusal. The sittings are titled
   * as the sheet titles them (series · subject): ensureSittings brings a
   * sitting's title and max level with its paper on every generation, so a
   * fixture titled any other way is retitled under the test's feet.
   */
  const series = await db.examSeries.create({
    data: {
      schoolId: aId,
      name: "ZZ Report-card exams",
      gradeLevel: "5",
      kind: "MID_TERM",
      publishedAt: new Date(),
    },
  });
  const slotA = await db.examSlot.create({
    data: { schoolId: aId, seriesId: series.id, subject: "ZZ Maths", dateKey: "2026-03-02", pointsMilli: 100_000, position: 0 },
  });
  const slotB = await db.examSlot.create({
    data: { schoolId: aId, seriesId: series.id, subject: "ZZ Science", dateKey: "2026-03-03", pointsMilli: 100_000, position: 1 },
  });
  const a = await db.assignment.create({
    data: {
      schoolId: aId,
      classId,
      authorMembershipId: l.membershipId,
      title: "ZZ Report-card exams · ZZ Maths",
      category: "Exam",
      pointsMilli: 100_000,
      examSlotId: slotA.id,
      publishedAt: new Date(),
    },
  });
  const b = await db.assignment.create({
    data: {
      schoolId: aId,
      classId,
      authorMembershipId: l.membershipId,
      title: "ZZ Report-card exams · ZZ Science",
      category: "Exam",
      pointsMilli: 100_000,
      examSlotId: slotB.id,
      publishedAt: new Date(),
    },
  });
  assignmentA = a.id;
  assignmentB = b.id;
  madeAssignments.push(a.id, b.id);

  // A second class of the school, with one assessment of its own: its sitting of the suite's Maths paper, so that
  // nothing but its class keeps it off the suite's class's cards.
  const otherClass = await db.class.create({
    data: { schoolId: aId, name: `${PREFIX} Other Class`, gradeLevel: "5", joinCode: `ZZRCO${String(STAMP).slice(-6)}` },
    select: { id: true },
  });
  await db.assignment.create({
    data: {
      schoolId: aId,
      classId: otherClass.id,
      authorMembershipId: c.membershipId,
      title: "ZZ Another class's assessment",
      category: "Exam",
      pointsMilli: 100_000,
      examSlotId: slotA.id,
      publishedAt: new Date(),
    },
  });
});

afterEach(async () => {
  if (classId) await db.reportCard.deleteMany({ where: { classId } });
  await db.grade.deleteMany({ where: { assignmentId: { in: madeAssignments } } });
  /**
   * ⚠ THE RECIPIENTS, NOT THE SCHOOL. A delete by `{ schoolId, kind: "GRADE" }`
   * would rest on a field that is no relation, and could take a notice of
   * somebody who is not the suite's. The suite's own people are what it knows
   * about.
   */
  await db.notification.deleteMany({
    where: { userId: { in: madePeople }, kind: "GRADE" },
  });
});

afterAll(async () => {
  // The suite's own alone, by its lists: its schools' log and the rows with no school written by its people, their
  // notices, then the signatures, cards, marks, papers, years and guardianships at its schools, what hangs on its places
  // and classes, the places, the schools and the people.
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: madePeople } }] } });
  await db.notification.deleteMany({ where: { userId: { in: madePeople } } });
  await db.paperSignature.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.reportCard.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.grade.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.assignment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.examSlot.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.examSeries.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.term.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.academicYear.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: madeSchools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.classTeacher.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.class.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: madePeople } } });
  await db.$disconnect();
});

async function mark(assignmentId: string, scoreMilli: number) {
  await db.grade.upsert({
    where: {
      assignmentId_studentMembershipId: { assignmentId, studentMembershipId: pupilMembershipId },
    },
    create: {
      schoolId: aId,
      assignmentId,
      studentMembershipId: pupilMembershipId,
      gradedByMembershipId: leadMembershipId,
      scoreMilli,
    },
    update: { scoreMilli },
  });
}

const INPUT = { title: TITLE, assignmentIds: [] as string[] };

describe("⚠ who may write them", () => {
  it("lets the class teacher", async () => {
    await expect(assertMayWriteCards(lead, classId)).resolves.toBeTruthy();
  });

  it("⚠ refuses a co-teacher of the same class", async () => {
    // Narrower than "anyone who teaches this class" on purpose. The school named
    // exactly one person for this job when it made somebody LEAD.
    await expect(assertMayWriteCards(coTeacher, classId)).rejects.toBeInstanceOf(AccessError);
  });

  it("⚠ refuses a principal — they read what came out, they do not write it", async () => {
    await expect(assertMayWriteCards(principal, classId)).rejects.toBeInstanceOf(AccessError);
  });

  it("lets an admin", async () => {
    await expect(assertMayWriteCards(admin, classId)).resolves.toBeTruthy();
  });

  it("⚠ refuses an admin of another school", async () => {
    await expect(assertMayWriteCards(otherSchoolAdmin, classId)).rejects.toBeInstanceOf(AccessError);
  });
});

describe("choosing what counts", () => {
  it("offers this class's published assessments, with how many are marked", async () => {
    await mark(assignmentA, 80_000);
    const list = await assessmentsFor(lead, classId);
    const midTerm = list.find((a) => a.assignmentId === assignmentA);
    expect(midTerm).toBeDefined();
    expect(midTerm!.gradedCount).toBe(1);
    expect(midTerm!.classSize).toBeGreaterThanOrEqual(1);
  });

  it("⚠ refuses to include an assessment from another class", async () => {
    const elsewhere = await db.assignment.findFirstOrThrow({
      where: { schoolId: aId, classId: { not: classId } },
    });
    const result = await generateCards(lead, classId, {
      ...INPUT,
      assignmentIds: [elsewhere.id],
    });
    expect(result.ok).toBe(false);
  });

  it("⚠ refuses a homework assignment — only scheduled exam papers go on a card", async () => {
    const homework = await db.assignment.create({
      data: {
        schoolId: aId,
        classId,
        authorMembershipId: leadMembershipId,
        title: "ZZ Homework that must not count",
        pointsMilli: 10_000,
        publishedAt: new Date(),
      },
    });
    try {
      const list = await assessmentsFor(lead, classId);
      expect(list.some((a) => a.assignmentId === homework.id)).toBe(false);
      const result = await generateCards(lead, classId, { ...INPUT, assignmentIds: [homework.id] });
      expect(result.ok).toBe(false);
    } finally {
      await db.assignment.delete({ where: { id: homework.id } });
    }
  });

  it("refuses an empty selection and an unnamed report", async () => {
    expect((await generateCards(lead, classId, { ...INPUT, assignmentIds: [] })).ok).toBe(false);
    expect(
      (await generateCards(lead, classId, { title: " ", assignmentIds: [assignmentA] })).ok,
    ).toBe(false);
  });
});

describe("generating", () => {
  it("makes a draft per child on the roll, with the chosen assessments on it", async () => {
    await mark(assignmentA, 80_000);
    await mark(assignmentB, 90_000);

    const result = await generateCards(lead, classId, {
      title: TITLE,
      assignmentIds: [assignmentA, assignmentB],
    });
    expect(result.ok).toBe(true);
    expect(result.created).toBeGreaterThanOrEqual(1);

    const cards = await cardsForClass(lead, classId, TITLE);
    const mine = cards.find((c) => c.studentMembershipId === pupilMembershipId)!;
    expect(mine.status).toBe("DRAFT");

    const card = await getCard(lead, mine.id);
    expect(card!.items).toHaveLength(2);
    expect(card!.items[0]!.title).toBe("ZZ Report-card exams · ZZ Maths");
    expect(card!.overallPercent).toBeCloseTo(85, 1);
  });

  it("keeps the order the teacher chose", async () => {
    await generateCards(lead, classId, {
      title: TITLE,
      assignmentIds: [assignmentB, assignmentA],
    });
    const cards = await cardsForClass(lead, classId, TITLE);
    const card = await getCard(lead, cards[0]!.id);
    expect(card!.items[0]!.title).toBe("ZZ Report-card exams · ZZ Science");
  });

  it("⚠ leaves an unmarked assessment blank rather than counting it as zero", async () => {
    // A test the child has not sat is not a mark of nought. Counting it as one
    // is the single most damaging arithmetic mistake a report card can make.
    await mark(assignmentA, 80_000);
    await generateCards(lead, classId, {
      title: TITLE,
      assignmentIds: [assignmentA, assignmentB],
    });

    const cards = await cardsForClass(lead, classId, TITLE);
    const card = await getCard(lead, cards.find((c) => c.studentMembershipId === pupilMembershipId)!.id);
    expect(card!.items[1]!.scoreMilli).toBeNull();
    // 80 alone, not 40.
    expect(card!.overallPercent).toBeCloseTo(80, 1);
  });

  it("regenerating a draft replaces its contents rather than duplicating", async () => {
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });
    const first = await cardsForClass(lead, classId, TITLE);

    const again = await generateCards(lead, classId, {
      title: TITLE,
      assignmentIds: [assignmentA, assignmentB],
    });
    expect(again.updated).toBeGreaterThanOrEqual(1);

    const second = await cardsForClass(lead, classId, TITLE);
    expect(second).toHaveLength(first.length);

    const card = await getCard(lead, second.find((c) => c.studentMembershipId === pupilMembershipId)!.id);
    expect(card!.items).toHaveLength(2);
  });

  it("refuses when nobody is on the roll", async () => {
    const empty = await db.class.create({
      data: { schoolId: aId, name: "ZZ Empty", joinCode: `ZZRCE${String(STAMP).slice(-6)}` },
    });
    try {
      const result = await generateCards(admin, empty.id, {
        title: TITLE,
        assignmentIds: [assignmentA],
      });
      expect(result.ok).toBe(false);
    } finally {
      await db.class.deleteMany({ where: { id: empty.id } });
    }
  });
});

describe("built from a term", () => {
  it("⚠ the term fixes the title and the attendance window, and the card carries it", async () => {
    const year = await db.academicYear.create({
      data: { schoolId: aId, name: "ZZ RC TERMS 1998", startDate: new Date("1998-06-01T00:00:00Z"), endDate: new Date("1999-04-30T00:00:00Z") },
    });
    try {
      const term = await db.term.create({
        data: { schoolId: aId, academicYearId: year.id, name: "ZZ Half-yearly", startDate: new Date("1998-06-01T00:00:00Z"), endDate: new Date("1998-11-30T00:00:00Z") },
      });
      await mark(assignmentA, 80_000);
      const result = await generateCards(lead, classId, { title: "typed title is ignored", assignmentIds: [assignmentA], termId: term.id });
      expect(result.ok).toBe(true);
      const card = await db.reportCard.findFirstOrThrow({ where: { classId, termId: term.id } });
      expect(card.title).toBe("ZZ Half-yearly");
      expect(card.fromDateKey).toBe("1998-06-01");
      expect(card.toDateKey).toBe("1998-11-30");
      // Somebody else's term id is refused, not silently dropped.
      expect(await generateCards(lead, classId, { title: "x", assignmentIds: [assignmentA], termId: "not-a-term" })).toMatchObject({ ok: false, errorKey: "terms.notFound" });
      await db.reportCard.deleteMany({ where: { classId, termId: term.id } });
    } finally {
      await db.academicYear.delete({ where: { id: year.id } });
    }
  });
});

describe("⚠ a published card keeps saying what it said", () => {
  async function publishOne() {
    await mark(assignmentA, 80_000);
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });
    await publishCards(lead, classId, TITLE);
    const cards = await cardsForClass(lead, classId, TITLE);
    return cards.find((c) => c.studentMembershipId === pupilMembershipId)!.id;
  }

  it("⚠ does not move when the underlying mark is corrected afterwards", async () => {
    const cardId = await publishOne();
    const before = await getCard(lead, cardId);
    expect(before!.items[0]!.scoreMilli).toBe(80_000);

    // The teacher fixes a typo in the gradebook, months later.
    await mark(assignmentA, 55_000);

    const after = await getCard(lead, cardId);
    // ⚠ The document a parent read in December still says 80.
    expect(after!.items[0]!.scoreMilli).toBe(80_000);
    expect(after!.overallPercent).toBeCloseTo(80, 1);
  });

  it("⚠ does not move when the assignment is renamed", async () => {
    const cardId = await publishOne();
    await db.assignment.update({
      where: { id: assignmentA },
      data: { title: "ZZ Renamed after the fact" },
    });
    try {
      const card = await getCard(lead, cardId);
      expect(card!.items[0]!.title).toBe("ZZ Report-card exams · ZZ Maths");
    } finally {
      await db.assignment.update({
        where: { id: assignmentA },
        data: { title: "ZZ Report-card exams · ZZ Maths" },
      });
    }
  });

  it("⚠ regenerating does NOT rewrite it", async () => {
    const cardId = await publishOne();
    await mark(assignmentA, 55_000);

    const result = await generateCards(lead, classId, {
      title: TITLE,
      assignmentIds: [assignmentA, assignmentB],
    });
    expect(result.skippedPublished).toBeGreaterThanOrEqual(1);

    const card = await getCard(lead, cardId);
    expect(card!.items).toHaveLength(1);
    expect(card!.items[0]!.scoreMilli).toBe(80_000);
  });

  it("refuses to change the remark on a published card", async () => {
    const cardId = await publishOne();
    const result = await setRemark(lead, cardId, "Too late");
    expect(result.ok).toBe(false);
  });

  it("withdrawing puts it back to draft, and then it may be rewritten", async () => {
    const cardId = await publishOne();
    expect((await withdrawCards(lead, classId, TITLE)).ok).toBe(true);

    await mark(assignmentA, 55_000);
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });

    const card = await getCard(lead, cardId);
    expect(card!.status).toBe("DRAFT");
    expect(card!.items[0]!.scoreMilli).toBe(55_000);
  });

  it("⚠ carries the legal name it was published with, and gives it up when it is withdrawn", async () => {
    const cardId = await publishOne();
    const legal = (await db.membership.findUniqueOrThrow({ where: { id: pupilMembershipId }, select: { user: { select: { name: true } } } })).user.name;
    expect((await db.reportCard.findUniqueOrThrow({ where: { id: cardId } })).studentName).toBe(legal);
    // What the card prints is its own copy, whatever the account says afterwards.
    await db.reportCard.update({ where: { id: cardId }, data: { studentName: "ZZ As It Was Printed" } });
    expect((await getCard(lead, cardId))!.studentName).toBe("ZZ As It Was Printed");

    expect((await withdrawCards(lead, classId, TITLE)).ok).toBe(true);
    expect((await db.reportCard.findUniqueOrThrow({ where: { id: cardId } })).studentName).toBeNull();
    expect((await getCard(lead, cardId))!.studentName).toBe(legal);
  });
});

describe("⚠ a draft is invisible outside the staff room", () => {
  async function draftOne() {
    await mark(assignmentA, 80_000);
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });
    const cards = await cardsForClass(lead, classId, TITLE);
    return cards.find((c) => c.studentMembershipId === pupilMembershipId)!.id;
  }

  it("⚠ is not readable by the child it is about", async () => {
    // Half-written marks and an unfinished remark. "Nobody has the link yet" is
    // not access control.
    const cardId = await draftOne();
    expect(await getCard(pupil, cardId)).toBeNull();
  });

  it("⚠ is not readable by their guardian", async () => {
    const cardId = await draftOne();
    expect(await getCard(guardian, cardId)).toBeNull();
  });

  it("is readable by the class teacher, an admin and the principal", async () => {
    const cardId = await draftOne();
    expect(await getCard(lead, cardId)).not.toBeNull();
    expect(await getCard(admin, cardId)).not.toBeNull();
    expect(await getCard(principal, cardId)).not.toBeNull();
  });

  it("does not appear in the child's own list", async () => {
    await draftOne();
    expect(await myCards(pupil)).toHaveLength(0);
  });

  it("⚠ becomes readable to both once published", async () => {
    const cardId = await draftOne();
    await publishCards(lead, classId, TITLE);

    expect(await getCard(pupil, cardId)).not.toBeNull();
    expect(await getCard(guardian, cardId)).not.toBeNull();
    expect(await myCards(pupil)).toHaveLength(1);
  });

  it("⚠ is never readable by another school's admin", async () => {
    const cardId = await draftOne();
    await publishCards(lead, classId, TITLE);
    expect(await getCard(otherSchoolAdmin, cardId)).toBeNull();
  });

  it("⚠ a guardian cannot read somebody else's child's cards", async () => {
    // "Somebody else's child" must mean it: a pupil this guardian holds NO
    // guardianship over, of any relation. Merely "another pupil" could be a
    // child the guardian legitimately reads: a second child of theirs, or a
    // pupil standin-guardian.ts gave a SCHOOL-relation guardian.
    const otherPupil = await db.membership.findFirstOrThrow({
      where: {
        schoolId: aId,
        role: "STUDENT",
        status: "ACTIVE",
        id: { not: pupilMembershipId },
        guardianships: { none: { parentUserId: guardianUserId } },
      },
    });
    await expect(cardsForChild(guardian, otherPupil.id)).rejects.toBeInstanceOf(AccessError);
  });

  it("a guardian sees their own child's published cards", async () => {
    await draftOne();
    await publishCards(lead, classId, TITLE);
    const cards = await cardsForChild(guardian, pupilMembershipId);
    expect(cards).toHaveLength(1);
  });

  /**
   * ⚠ THE SCHOOL COMES FROM THE CHILD, NOT FROM THE SESSION.
   *
   * A parent with one child at each of two schools has ONE activeSchoolId and
   * two children, and the child switcher on the grades page moves between them
   * without touching the session. Scoping the lookup by the session's school
   * showed one child's report cards and returned an empty list for the other —
   * a wrong answer indistinguishable from "no report cards yet", which is the
   * kind that never gets reported as a bug.
   *
   * The guardianship is still the authorisation. This only fixes where the
   * school is read from.
   */
  it("⚠ finds the card when the parent's session is pointed at their OTHER child's school", async () => {
    await draftOne();
    await publishCards(lead, classId, TITLE);

    const elsewhere = ctx({
      userId: guardian.user.id,
      schoolId: bId,
      role: "PARENT",
    });
    const cards = await cardsForChild(elsewhere, pupilMembershipId);
    expect(cards).toHaveLength(1);
  });
});

describe("publishing", () => {
  it("goes out as a set, and tells the child and their guardian", async () => {
    await mark(assignmentA, 80_000);
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });

    const result = await publishCards(lead, classId, TITLE);
    expect(result.ok).toBe(true);
    expect(result.published).toBeGreaterThanOrEqual(1);

    const told = await db.notification.count({
      where: {
        userId: { in: [pupilUserId, guardianUserId] },
        kind: "GRADE",
        title: "Your report card is ready",
      },
    });
    expect(told).toBeGreaterThanOrEqual(1);
  });

  it("refuses when there is nothing to publish", async () => {
    expect((await publishCards(lead, classId, "No such term")).ok).toBe(false);
  });

  it("⚠ a co-teacher cannot publish", async () => {
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });
    await expect(publishCards(coTeacher, classId, TITLE)).rejects.toBeInstanceOf(AccessError);
  });

  it("refuses to withdraw a set that was never published", async () => {
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });
    expect((await withdrawCards(lead, classId, TITLE)).ok).toBe(false);
  });
});

describe("the card itself", () => {
  it("carries the school's name and logo, for the printout", async () => {
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });
    const cards = await cardsForClass(lead, classId, TITLE);
    const card = await getCard(lead, cards[0]!.id);
    expect(card!.school.name).toBe(`${PREFIX} A`);
    expect(card!.school).toHaveProperty("logoPath");
  });

  it("says who wrote it and what window it covered", async () => {
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });
    const cards = await cardsForClass(lead, classId, TITLE);
    const card = await getCard(lead, cards[0]!.id);
    expect(card!.authorName).toBe(`${PREFIX} Lead Teacher`);
    expect(card!.fromDateKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(card!.toDateKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("takes a remark while it is a draft", async () => {
    await generateCards(lead, classId, { title: TITLE, assignmentIds: [assignmentA] });
    const cards = await cardsForClass(lead, classId, TITLE);
    expect((await setRemark(lead, cards[0]!.id, "A strong term.")).ok).toBe(true);

    const card = await getCard(lead, cards[0]!.id);
    expect(card!.remark).toBe("A strong term.");
  });
});

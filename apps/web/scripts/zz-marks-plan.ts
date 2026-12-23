/**
 * COURSES WITH A TABLE OF MARKS OF THEIR OWN (gaps of the college side, 23 December 2026), built by `npm run zz:fixtures`
 * through zz-exams.ts: "ZZ Kanad College", affiliated, with ACADEMICS and EXAMS on, and one programme for each pattern the
 * universities and councils were found to use. The figures are examples typed by a college; no university is named by them.
 *
 *   ENG30  30 inside and 70 in the paper, 40 % of each and of the whole
 *   ENG50  50 and 50, 40 % inside, 35 % in the paper, 40 % of the whole
 *   DIP    a head of theory (30 and 70) at 40 %, class practical and self-learning at 40 % each; class by percentage
 *   PHAR   30 and 45 with 50 % of the whole alone; who fails sits the whole paper again; class by percentage
 *   DENT   a head of theory (written, viva, tests) and one of practicals at 50 % each; the failed head alone is sat again;
 *          nine years at most; finished by its courses
 *   NURS   English on a paper of 50 at 40 %, and Anatomy of 25 and 75 at 50 % of each; finished by its courses
 *
 * Each has a student who passes, at the limit or with a class, and one who falls just short. The dentistry student who
 * missed the practical head sat it again in a supplementary examination, with the theory carried. Both sessions are
 * PUBLISHED, worked by the same functions as a run.
 *
 * A COLLEGE OF ITS OWN, and no line in the other sample colleges: a scheme or a course more there would move their
 * accreditation figures (programmes revised, new courses, all courses) and a newly admitted student's scheme, and the demo
 * colleges are what a college without tables is shown. Written in one transaction, once: a rerun finds it and adds nothing.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { marksPlanSchema, partsGivenBy, partsMax, type GivenBy, type MarksPlan, type PartKind, type Resit, type ResultParts } from "@edulink/contracts";
import { lockTotals } from "../src/lib/academics-assessment";
import { sgpaCourses, termClass } from "../src/lib/exam-cell-marks";
import { gradingTableOf, rulesOf, sgpaHundredths, termStatusOf } from "../src/lib/exam-cell-rules";
import { carryFrom, classByMarks, judgeByPlan, marksByPart, type CarriedMark } from "../src/lib/marks-plan";

export const MARKS_COLLEGE_SLUG = "zz-kanad-college";

type P = [key: string, name: string, givenBy: GivenBy, max: number, minPercent: number | null, head?: string, kind?: PartKind];
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
const planOf = (parts: P[], heads: [string, string, number][], minPercent: number, resit: Resit): MarksPlan =>
  marksPlanSchema.parse({ parts: parts.map(([key, name, givenBy, max, min, head, kind]) => ({ key, name, short: key, kind: kind ?? "WRITTEN", head: head ?? null, givenBy, max, minPercent: min })), heads: heads.map(([key, name, min]) => ({ key, name, minPercent: min })), minPercent, resit });

const BANDS = [{ cls: "DISTINCTION", minPercent: 75 }, { cls: "FIRST", minPercent: 60 }, { cls: "SECOND", minPercent: 50 }, { cls: "PASS", minPercent: 40 }];
const GRADES = [["O", 10, 80], ["A", 8, 60], ["B", 7, 50], ["P", 5, 40], ["F", 0, 0]].map(([grade, points, minPercent]) => ({ grade, points, minPercent }));

type Marks = Record<string, number>;
type Sample = { code: string; programme: string; department: string; stream: string; regulator: string; years: number; maxYears?: number; rules: Record<string, unknown>; courses: { code: string; name: string; credits: number; plan: MarksPlan }[]; /** By student: a course's marks, in the order of the courses. */ students: Marks[][] };
/** The samples: a table each, and each student's marks. The figures they come to are held by tests/gap-markdemo.test.ts. */
export const MARKS_SAMPLES: Sample[] = [
  { code: "ENG30", programme: "ZZ BE, thirty and seventy", department: "ZZ Engineering", stream: "ENGINEERING", regulator: "AICTE", years: 4, rules: {}, courses: [{ code: "ENG101", name: "ZZ Engineering Mechanics", credits: 3, plan: planOf([["IN", "Tests inside", IN, 30, 40], ["TH", "Theory paper", EX, 70, 40]], [], 40, "PARTS") }], students: [[{ IN: 12, TH: 28 }], [{ IN: 11, TH: 60 }]] },
  { code: "ENG50", programme: "ZZ BE, fifty and fifty", department: "ZZ Engineering", stream: "ENGINEERING", regulator: "AICTE", years: 4, rules: {}, courses: [{ code: "ENG201", name: "ZZ Circuit Theory", credits: 4, plan: planOf([["IN", "Tests inside", IN, 50, 40], ["TH", "Theory paper", EX, 50, 35]], [], 40, "PARTS") }], students: [[{ IN: 20, TH: 20 }], [{ IN: 20, TH: 17.5 }]] },
  {
    code: "DIP", programme: "ZZ Diploma in Engineering", department: "ZZ Engineering", stream: "ENGINEERING", regulator: "AICTE", years: 3, rules: { classBy: "PERCENT", percentBands: BANDS },
    courses: [{ code: "DIP101", name: "ZZ Workshop Technology", credits: 4, plan: planOf([["TT", "Class tests", IN, 30, null, "T"], ["TH", "Theory paper", EX, 70, null, "T"], ["CP", "Class practical", IN, 25, 40, undefined, "PRACTICAL"], ["SL", "Self-learning", IN, 25, 40, undefined, "TERM_WORK"]], [["T", "Theory", 40]], 0, "PARTS") }],
    students: [[{ TT: 20, TH: 52, CP: 20, SL: 16 }], [{ TT: 12, TH: 30, CP: 20, SL: 9 }], [{ TT: 12, TH: 30, CP: 20, SL: 10 }]],
  },
  { code: "PHAR", programme: "ZZ Pharmacy", department: "ZZ Pharmacy", stream: "PHARMACY", regulator: "PCI", years: 4, rules: { classBy: "PERCENT", percentBands: BANDS }, courses: [{ code: "PHA101", name: "ZZ Pharmaceutics", credits: 4, plan: planOf([["IN", "Sessional marks", IN, 30, null], ["TH", "Theory paper", EX, 45, null]], [], 50, "COURSE") }], students: [[{ IN: 10, TH: 28 }], [{ IN: 10, TH: 27 }], [{ IN: 22, TH: 32 }]] },
  {
    code: "DENT", programme: "ZZ Dentistry", department: "ZZ Dentistry", stream: "HEALTH_SCIENCES", regulator: "OTHER", years: 5, maxYears: 9, rules: { classBy: "PERCENT", percentBands: BANDS, subjectDistinctionPercent: 75, finishBy: "COURSES" },
    courses: [{ code: "DEN101", name: "ZZ Dental Anatomy", credits: 6, plan: planOf([["TH", "Written paper", EX, 70, null, "T"], ["VV", "Viva", EX, 20, null, "T", "VIVA"], ["TI", "Theory inside", IN, 10, null, "T"], ["PR", "Practical", EX, 90, null, "P", "PRACTICAL"], ["PI", "Practical inside", IN, 10, null, "P", "PRACTICAL"]], [["T", "Theory", 50], ["P", "Practicals", 50]], 0, "HEADS") }],
    students: [[{ TH: 54, VV: 15, TI: 8, PR: 68, PI: 9 }], [{ TH: 33, VV: 10, TI: 7, PR: 42, PI: 7 }]],
  },
  {
    code: "NURS", programme: "ZZ Nursing", department: "ZZ Nursing", stream: "HEALTH_SCIENCES", regulator: "INC", years: 4, rules: { classBy: "PERCENT", percentBands: BANDS, finishBy: "COURSES" },
    courses: [{ code: "NUR101", name: "ZZ English", credits: 2, plan: planOf([["TH", "Theory paper", EX, 50, 40]], [], 40, "COURSE") }, { code: "NUR102", name: "ZZ Anatomy", credits: 4, plan: planOf([["IN", "Tests inside", IN, 25, 50], ["TH", "Theory paper", EX, 75, 50]], [], 50, "COURSE") }],
    students: [[{ TH: 22.5 }, { IN: 13, TH: 38 }], [{ TH: 22.5 }, { IN: 10, TH: 50 }]],
  },
];
/** Sat again in the supplementary examination: the dentistry student's practical alone. */
const AGAIN = { code: "DENT", student: 1, marks: { PR: 43 } as Marks };

const milli = (m: number) => Math.round(m * 1000);
const rulesFor = (s: Sample) => ({ minPercentPerCourse: 40, atktLimit: 2, totalCredits: 160, internalMax: 40, externalMax: 60, minTermCredits: 0, maxTermCredits: 30, ...s.rules });

/** `as` gives a suite its own copy, under a slug and addresses of its own. */
export async function buildMarksPlans(db: PrismaClient, as: { slug: string; name: string; tag: string } = { slug: MARKS_COLLEGE_SLUG, name: "ZZ Kanad College", tag: "zz.marks" }): Promise<{ id: string; made: boolean; courses: number; students: number }> {
  const count = async (id: string, made: boolean) => ({ id, made, courses: await db.course.count({ where: { schoolId: id } }), students: await db.studentProgramme.count({ where: { schoolId: id } }) });
  const there = await db.school.findUnique({ where: { slug: as.slug }, select: { id: true } });
  if (there) return count(there.id, false);
  const id = await db.$transaction((tx) => build(tx, as), { timeout: 60_000 });
  return count(id, true);
}

async function build(db: Prisma.TransactionClient, as: { slug: string; name: string; tag: string }): Promise<string> {
  const s = (await db.school.create({ data: { name: as.name, slug: as.slug, kind: "COLLEGE", isTestFixture: true, code: `ZZK-${as.tag.replace(/[^a-z0-9]/gi, "").slice(-12).toUpperCase()}`, city: "Pune", country: "India", region: "Maharashtra", contactEmail: `${as.tag}.office@zz.test`, timezone: "Asia/Kolkata", verifiedAt: new Date(), streamsJson: JSON.stringify(["ENGINEERING", "PHARMACY", "HEALTH_SCIENCES"]) }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS"].map((module) => ({ schoolId: s, module })) });
  // No password: whoever looks signs in by `npm run zz:token`, as with every ZZ person.
  const person = async (key: string, name: string, role: string, extra: Record<string, unknown> = {}) => {
    const user = await db.user.create({ data: { email: `${as.tag}.${key}@zz.test`, name, isTestFixture: true, emailVerifiedAt: new Date(), isMinor: false, birthdate: new Date(role === "STUDENT" ? "2005-06-15T00:00:00Z" : "1980-06-15T00:00:00Z") }, select: { id: true } });
    return { userId: user.id, id: (await db.membership.create({ data: { userId: user.id, schoolId: s, role, status: "ACTIVE", ...extra }, select: { id: true } })).id };
  };
  await person("admin", "ZZ Kanad Registrar", "ADMIN", { title: "Registrar" });
  await person("principal", "ZZ Kanad Principal", "PRINCIPAL", { title: "Principal" });
  const ctrl = await person("examctrl", "ZZ Kanad Controller", "EXAM_CONTROLLER");
  const second = await person("examctrl2", "ZZ Kanad Second Controller", "EXAM_CONTROLLER");
  await db.academicYear.create({ data: { schoolId: s, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true } });
  const term = (name: string, startsOn: string, endsOn: string) => db.academicTerm.create({ data: { schoolId: s, name, academicYear: "2026–27", startsOn, endsOn, registrationOpensOn: startsOn, registrationClosesOn: endsOn }, select: { id: true } });
  const termId = (await term("ZZ Odd term 2026–27", "2026-06-15", "2026-10-31")).id;

  type Course = { id: string; code: string; name: string; credits: number; plan: MarksPlan };
  type Sitting = { sample: Sample; student: string; courses: { course: Course; marks: Marks; locked: { milli: number; parts: Record<string, number> } | null; carried?: Record<string, CarriedMark> }[] };
  const sittings: Sitting[] = [];
  let place = 0;
  for (const sample of MARKS_SAMPLES) {
    const code = sample.department.slice(3, 7).toUpperCase();
    const department = await db.department.upsert({ where: { schoolId_code: { schoolId: s, code } }, create: { schoolId: s, code, name: sample.department }, update: {}, select: { id: true } });
    const programme = await db.programme.create({ data: { schoolId: s, departmentId: department.id, code: sample.code, name: sample.programme, level: "UG", durationYears: sample.years, maxYears: sample.maxYears ?? null, intake: 60, regulator: sample.regulator, stream: sample.stream, attendanceThreshold: 75 }, select: { id: true } });
    const scheme = await db.scheme.create({ data: { schoolId: s, programmeId: programme.id, name: `${sample.programme}, 2026`, effectiveYear: 2026, gradingTable: JSON.stringify(GRADES), passingRules: JSON.stringify(rulesFor(sample)) }, select: { id: true } });
    const students: string[] = [];
    for (const n of sample.students.keys()) {
      place += 1;
      const st = await person(`student${String(place).padStart(2, "0")}`, `ZZ ${sample.code} Student ${n + 1}`, "STUDENT", { studentCode: `${as.tag.replace(/[^a-z0-9]/gi, "").slice(-12).toUpperCase()}-${String(place).padStart(3, "0")}` });
      await db.studentProgramme.create({ data: { schoolId: s, studentMembershipId: st.id, programmeId: programme.id, schemeId: scheme.id, entryYear: 2026, yearOfStudy: 1, semester: 1, prn: `ZZK2026${String(place).padStart(3, "0")}`, status: "ACTIVE" } });
      students.push(st.id);
      sittings.push({ sample, student: st.id, courses: [] });
    }
    for (const [j, k] of sample.courses.entries()) {
      const course: Course = { ...k, id: (await db.course.create({ data: { schoolId: s, schemeId: scheme.id, code: k.code, name: k.name, semester: 1, creditsL: k.credits, marksPlan: JSON.stringify(k.plan) }, select: { id: true } })).id };
      const offeringId = (await db.courseOffering.create({ data: { schoolId: s, termId, courseId: course.id }, select: { id: true } })).id;
      for (const studentMembershipId of students) await db.courseRegistration.create({ data: { schoolId: s, termId, offeringId, studentMembershipId, kind: "CORE", status: "REGISTERED" } });
      // Each college part from one test on its own maximum, moderated and locked.
      const inside = partsGivenBy(k.plan, IN);
      const tests = [];
      for (const [position, p] of inside.entries()) {
        const marks = students.map((studentMembershipId, n) => ({ schoolId: s, studentMembershipId, marksTenths: Math.round(sample.students[n]![j]![p.key]! * 10), enteredByUserId: ctrl.userId }));
        const { id } = await db.internalComponent.create({ data: { schoolId: s, offeringId, name: `ZZ ${p.name}`, kind: "UNIT_TEST", maxMarks: p.max, weight: p.max, position, partKey: inside.length > 1 ? p.key : null, moderatedByUserId: ctrl.userId, moderatedAt: new Date("2026-10-20T06:00:00Z"), marks: { create: marks } }, select: { id: true } });
        tests.push({ id, maxMarks: p.max, weight: p.max, partKey: inside.length > 1 ? p.key : null, marks });
      }
      const totals = lockTotals(tests, students, k.plan);
      if (inside.length > 0) await db.internalLock.create({ data: { schoolId: s, offeringId, termId, outOf: partsMax(inside), totalsJson: JSON.stringify(totals), lockedByUserId: ctrl.userId, lockedAt: new Date("2026-10-25T06:00:00Z") } });
      for (const [n, student] of students.entries()) {
        const own = inside.length > 0 ? totals[n]! : null;
        sittings.find((x) => x.student === student)!.courses.push({ course, marks: Object.fromEntries(partsGivenBy(k.plan, EX).map((p) => [p.key, sample.students[n]![j]![p.key]!])), locked: own && { milli: own.totalHundredths * 10, parts: Object.fromEntries(Object.entries(own.parts!).map(([p, h]) => [p, h * 10])) } });
      }
    }
  }

  /** A session with its marks typed by two people, its run worked as runResults works it, and published. */
  const publish = async (name: string, kind: "REGULAR" | "SUPPLEMENTARY", day: string, sat: Sitting[]) => {
    const at = (time: string) => new Date(`${day}T${time}Z`);
    const old = kind === "SUPPLEMENTARY";
    const sessionId = (await db.examSession.create({ data: { schoolId: s, name, kind, termId, status: "PUBLISHED", createdByUserId: ctrl.userId }, select: { id: true } })).id;
    const judged: { x: Sitting; parts: ResultParts[] }[] = [];
    const runId = (await db.resultRun.create({ data: { schoolId: s, sessionId, number: 1, status: "PUBLISHED", computedAt: at("05:00:00"), computedByUserId: ctrl.userId, publishedAt: at("06:00:00"), publishedByUserId: ctrl.userId, summaryJson: "{}" }, select: { id: true } })).id;
    const count = { students: 0, passed: 0, atkt: 0, failed: 0 };
    for (const x of sat) {
      const rules = rulesOf(JSON.stringify(rulesFor(x.sample)));
      const table = gradingTableOf(JSON.stringify(GRADES));
      const papers = x.courses.map((c) => ({ courseId: c.course.id, kind: old ? ("BACKLOG" as const) : ("REGULAR" as const) }));
      await db.examForm.create({ data: { schoolId: s, sessionId, studentMembershipId: x.student, coursesJson: JSON.stringify(papers), eligibilityJson: JSON.stringify({ eligible: true, courses: [], noDues: [] }), eligible: true, noDues: true, status: "APPROVED", submittedAt: at("04:00:00"), decidedAt: at("04:30:00"), decidedByUserId: ctrl.userId, lockedAt: at("04:40:00") } });
      const mine = [];
      for (const c of x.courses) {
        const entry = (byUserId: string, m: number) => ({ milli: milli(m), absent: false, byUserId, at: at("04:50:00").toISOString() });
        const parts = Object.fromEntries(Object.entries(c.marks).map(([key, m]) => [key, { entry1: entry(ctrl.userId, m), entry2: entry(second.userId, m), milli: milli(m), absent: false, matched: true, graceMilli: 0 }]));
        const externalMilli = Object.values(c.marks).reduce((a, m) => a + milli(m), 0);
        await db.examMark.create({ data: { schoolId: s, sessionId, courseId: c.course.id, studentMembershipId: x.student, externalMilli, matched: true, partsJson: JSON.stringify(parts), source: "DOUBLE_ENTRY", version: 1, enteredByUserId: second.userId } });
        const v = judgeByPlan(c.course.plan, marksByPart(c.course.plan, { row: { internalMilli: null, externalMilli, absent: false, matched: true, graceMilli: 0, parts }, lock: c.locked, carried: c.carried }), rules, table);
        mine.push({ studentMembershipId: x.student, courseId: c.course.id, kind: papers[0]!.kind, creditsTenths: c.course.credits * 10, internalMilli: v.internalMilli, externalMilli: v.externalMilli, graceMilli: 0, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: v.grade, pointsTenths: v.pointsTenths, status: v.passed ? "PASS" : "FAIL", v, course: c.course });
      }
      const failed = mine.filter((r) => r.status !== "PASS").length;
      const status = termStatusOf(failed, rules.atktLimit);
      for (const r of mine) if (r.status === "FAIL" && status === "ATKT") r.status = "ATKT";
      const over = sgpaCourses(mine);
      const sgpa = sgpaHundredths(over);
      const cls = rules.classBy === "PERCENT" ? classByMarks(mine, { sessionKind: kind, status, failedBefore: new Set() }, rules).cls : termClass(status, kind, sgpa, rules.classBands);
      const earned = over.filter((r) => r.status === "PASS").reduce((a, r) => a + r.creditsTenths, 0);
      for (const { v, course, studentMembershipId, ...r } of mine) {
        await db.courseResult.create({ data: { schoolId: s, runId, studentMembershipId, ...r, partsJson: JSON.stringify(v.parts) } });
        const owes = { studentMembershipId_courseId: { studentMembershipId, courseId: course.id } };
        if (r.status !== "PASS") await db.backlog.create({ data: { schoolId: s, studentMembershipId, courseId: course.id, firstFailedSessionId: sessionId, firstFailedAt: at("06:00:00"), lastSessionId: sessionId } });
        else if (old) await db.backlog.update({ where: owes, data: { status: "CLEARED", clearedSessionId: sessionId, clearedAt: at("06:00:00"), lastSessionId: sessionId, attempts: 2 } });
      }
      await db.termResult.create({ data: { schoolId: s, runId, studentMembershipId: x.student, termId, sgpaHundredths: sgpa, creditsAttemptedTenths: over.reduce((a, r) => a + r.creditsTenths, 0), creditsEarnedTenths: earned, status, cls } });
      await db.creditPush.upsert({ where: { studentMembershipId_termId: { studentMembershipId: x.student, termId } }, create: { schoolId: s, studentMembershipId: x.student, termId, runId, creditsTenths: earned }, update: { runId, creditsTenths: earned } });
      count.students += 1;
      count[status === "PASS" ? "passed" : status === "ATKT" ? "atkt" : "failed"] += 1;
      judged.push({ x, parts: mine.map((r) => r.v.parts!) });
    }
    await db.resultRun.update({ where: { id: runId }, data: { summaryJson: JSON.stringify(count) } });
    return { runId, judged };
  };
  const winter = "ZZ Winter 2026";
  const first = await publish(winter, "REGULAR", "2026-11-20", sittings);
  const again = first.judged.filter((r) => r.x.sample.code === AGAIN.code)[AGAIN.student]!;
  const [c] = again.x.courses;
  await publish("ZZ Winter 2026, supplementary", "SUPPLEMENTARY", "2026-12-15", [{ ...again.x, courses: [{ ...c!, marks: AGAIN.marks, carried: carryFrom(c!.course.plan, again.parts[0]!, { runId: first.runId, sessionName: winter }, false) }] }]);
  return s;
}

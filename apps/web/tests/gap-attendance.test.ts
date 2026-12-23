/**
 * Attendance and the shortage rules of a college (22 December 2026), at a ZZ college of this file's own: theory and
 * practical judged apart where the council does (EXAM-06), the classes left counted by the student's own batch
 * (ACAD-06), the starting figure by level and State (EXAM-09), the Bar Council's 70 over all subjects (EXAM-10),
 * waiting late registrations before the decided ones (EXTRA-L05), and students short counted once each (EXTRA-X14).
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { attendanceReport, attendanceRows, condonationsFor, decideCondonation, eligibilityForTerm, lectureSheet, markLecture } from "@/lib/academics-attendance";
import { hodHome } from "@/lib/academics-homes";
import { listLateRegistrations } from "@/lib/academics-registration";
import { saveProgramme } from "@/lib/academics";
import { submitForm } from "@/lib/exam-cell";
import { attendanceByKind } from "@edulink/contracts";
import { AttendanceTable } from "@/components/academics/parts";
import { ProgrammeRegulatorFields } from "@/components/academics/programme-regulator-fields";
import { I18nProvider } from "@/lib/i18n";
import { translator } from "@/lib/i18n/dictionary";
import { dictionaryAsset } from "@/lib/i18n/asset";
import type { ActiveContext } from "@/lib/session";

// The .tsx pages compile to the classic runtime here.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const TODAY = todayKey("Asia/Kolkata");
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};
const users: string[] = [];

const RULES = JSON.stringify({ minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 1, maxTermCredits: 30 });

async function as(who: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: id.college!, role: role as never });
  const s = (await getSession())!;
  return { ...s, schoolId: id.college!, membershipId: m[who]!, role } as unknown as ActiveContext;
}
async function person(who: string, role: string) {
  u[who] = (await db.user.create({ data: { name: `ZZ Gap attendance ${who}`, email: `zz-gap-attendance-${who.toLowerCase()}-${STAMP}@test.invalid`, isMinor: false }, select: { id: true } })).id;
  users.push(u[who]!);
  m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id.college!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGA${who}${String(STAMP).slice(-6)}` } : {}) }, select: { id: true } })).id;
}
async function programme(tag: string, hod: string, regulator: string, level: string, threshold: number) {
  id[`${tag}Dept`] = (await db.department.create({ data: { schoolId: id.college!, code: tag, name: `ZZ Gap attendance ${tag}`, hodMembershipId: m[hod], condoneFloorPercent: 65 }, select: { id: true } })).id;
  id[`${tag}Prog`] = (await db.programme.create({ data: { schoolId: id.college!, departmentId: id[`${tag}Dept`]!, code: tag, name: `ZZ ${tag}`, level, durationYears: 4, regulator, attendanceThreshold: threshold }, select: { id: true } })).id;
  id[`${tag}Scheme`] = (await db.scheme.create({ data: { schoolId: id.college!, programmeId: id[`${tag}Prog`]!, name: `ZZ ${tag} 2026`, effectiveYear: 2026, passingRules: RULES }, select: { id: true } })).id;
}
/** A course of the programme offered this term: its offering id under `code`, its course id under `code + "Course"`. */
async function offer(tag: string, code: string) {
  id[`${code}Course`] = (await db.course.create({ data: { schoolId: id.college!, schemeId: id[`${tag}Scheme`]!, code, name: `ZZ ${code}`, semester: 1, creditsL: 3, kind: "CORE" }, select: { id: true } })).id;
  id[code] = (await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term!, courseId: id[`${code}Course`]!, facultyMembershipId: m.faculty, lectureHours: 3 }, select: { id: true } })).id;
}
const seat = (who: string, tag: string) => db.studentProgramme.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, programmeId: id[`${tag}Prog`]!, schemeId: id[`${tag}Scheme`]!, entryYear: 2026 } });
const register = (who: string, code: string) => db.courseRegistration.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, offeringId: id[code]!, termId: id.term!, kind: "CORE" } });
/** `held` lectures of a kind on days before today, each student present at the first `attended` of them. */
async function lectures(code: string, kind: string, held: number, attended: Record<string, number>, labBatchId: string | null = null) {
  const rows = await db.lecture.createManyAndReturn({ data: Array.from({ length: held }, (_, i) => ({ schoolId: id.college!, offeringId: id[code]!, dateKey: addDaysToKey(TODAY, -1 - (i % 50)), startMinute: 540, endMinute: 590, kind, labBatchId })), select: { id: true } });
  await db.lectureAttendance.createMany({ data: rows.flatMap((l, i) => Object.entries(attended).map(([who, n]) => ({ schoolId: id.college!, lectureId: l.id, studentMembershipId: m[who]!, status: i < n ? "PRESENT" : "ABSENT", markedByMembershipId: m.faculty! }))) });
}
const rowOf = async (who: string, code: string) => (await attendanceRows(id.college!, id.term!, { studentMembershipId: m[who]! })).find((r) => r.offeringId === id[code])!;

const SHORT = Array.from({ length: 12 }, (_, i) => `short${i}`);

beforeAll(async () => {
  id.college = (await db.school.create({ data: { name: `ZZ Gap attendance college ${STAMP}`, slug: `zz-gap-attendance-${STAMP}`, code: `ZGA${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-attendance-${STAMP}@test.invalid`, kind: "COLLEGE", timezone: "Asia/Kolkata", country: "India", region: "Maharashtra" }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS"].map((module) => ({ schoolId: id.college!, module })) });
  for (const [who, role] of [["admin", "ADMIN"], ["principal", "PRINCIPAL"], ["faculty", "FACULTY"], ["hodEng", "HOD"], ["hodMed", "HOD"], ["hodLaw", "HOD"], ["hodBig", "HOD"], ["meera", "STUDENT"], ["loner", "STUDENT"], ["medic", "STUDENT"], ["lawyer", "STUDENT"], ["lawyer2", "STUDENT"], ["lawyer3", "STUDENT"], ...SHORT.map((s) => [s, "STUDENT"])] as [string, string][]) await person(who, role);
  // Ten of every weekday from today to the last day.
  id.term = (await db.academicTerm.create({ data: { schoolId: id.college, name: "ZZ Now", academicYear: "2026–27", startsOn: addDaysToKey(TODAY, -60), endsOn: addDaysToKey(TODAY, 69), registrationOpensOn: addDaysToKey(TODAY, -60), registrationClosesOn: addDaysToKey(TODAY, -50) }, select: { id: true } })).id;
  await programme("ENG", "hodEng", "AICTE", "UG", 75);
  await programme("MED", "hodMed", "NMC", "UG", 75);
  await programme("LAW", "hodLaw", "BCI", "UG", 70);
  await programme("BIG", "hodBig", "UGC", "UG", 75);
}, 120000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (id.college) await db.school.delete({ where: { id: id.college } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120000);

describe("EXAM-06: theory and practical judged apart where the council does", () => {
  beforeAll(async () => {
    await offer("MED", "ANAT");
    await seat("medic", "MED");
    await register("medic", "ANAT");
    await lectures("ANAT", "LECTURE", 40, { medic: 36 });
    await lectures("ANAT", "LAB", 20, { medic: 11 });
  });

  it("36 of 40 in theory and 11 of 20 in practical is short of medicine's 80 per cent in practical", async () => {
    const [e] = await eligibilityForTerm(id.term!, { studentMembershipId: m.medic! });
    expect([e!.eligible, e!.percent, e!.threshold]).toEqual([false, 55, 80]);
    const r = await rowOf("medic", "ANAT");
    expect(r.parts).toMatchObject([{ kind: "THEORY", held: 40, attended: 36, percent: 90, threshold: 75 }, { kind: "PRACTICAL", held: 20, attended: 11, percent: 55, threshold: 80 }]);
    // One reading for a phone that knows no parts: the figures of the kind that decides, together.
    expect(r).toMatchObject({ held: 20, attended: 11, percent: 55, threshold: 80 });
  });

  it("the examination form is refused for it", async () => {
    const session = await db.examSession.create({ data: { schoolId: id.college!, name: "ZZ Winter", termId: id.term!, status: "FORMS" }, select: { id: true } });
    const form = await db.examForm.create({ data: { schoolId: id.college!, sessionId: session.id, studentMembershipId: m.medic!, coursesJson: JSON.stringify([{ courseId: id.ANATCourse, kind: "REGULAR" }]) }, select: { id: true } });
    await expect(submitForm(await as("medic", "STUDENT"), form.id)).rejects.toMatchObject({ key: "examCell.refuseNotEligible" });
    // The refused draft must not stand as a decided form for the lectures below.
    await db.examForm.delete({ where: { id: form.id } });
  });

  it("the student's table names each kind of class with its own figures", async () => {
    const html = renderToStaticMarkup(React.createElement(AttendanceTable, { t: translator("en"), rows: [await rowOf("medic", "ANAT")] })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(html).toContain("Theory: 36 of 40 Practical: 11 of 20 Theory: 90% Practical: 55%");
    expect(html).toContain("Below 80%");
  });

  it("the register of a practical shows the practical figure and its rule, a lecture's the theory", async () => {
    const [lab, theory] = await Promise.all(["LAB", "LECTURE"].map((kind) => db.lecture.findFirstOrThrow({ where: { offeringId: id.ANAT!, kind }, select: { id: true } })));
    const ctx = await as("faculty", "FACULTY");
    expect(await lectureSheet(ctx, lab!.id)).toMatchObject({ threshold: 80, entries: [{ percent: 55 }] });
    expect(await lectureSheet(ctx, theory!.id)).toMatchObject({ threshold: 75, entries: [{ percent: 90 }] });
  });

  it("a practical that first takes the student under 80 tells them, theory being well above", async () => {
    await offer("MED", "PHYS");
    await register("medic", "PHYS");
    await lectures("PHYS", "LECTURE", 40, { medic: 40 });
    await lectures("PHYS", "LAB", 4, { medic: 4 });
    const l = await db.lecture.create({ data: { schoolId: id.college!, offeringId: id.PHYS!, dateKey: TODAY, startMinute: 0, endMinute: 1, kind: "LAB" }, select: { id: true } });
    const ctx = await as("faculty", "FACULTY");
    // 4 of 5 is 80: on the line.
    expect(await markLecture(ctx, l.id, { clientId: `zz-${STAMP}-1`, entries: [{ studentMembershipId: m.medic!, status: "ABSENT" }] } as never)).toMatchObject({ noticesSent: 0 });
    const l2 = await db.lecture.create({ data: { schoolId: id.college!, offeringId: id.PHYS!, dateKey: TODAY, startMinute: 1, endMinute: 2, kind: "LAB" }, select: { id: true } });
    expect(await markLecture(ctx, l2.id, { clientId: `zz-${STAMP}-2`, entries: [{ studentMembershipId: m.medic!, status: "ABSENT" }] } as never)).toMatchObject({ noticesSent: 1 });
  });

  it("an engineering course keeps one figure over all its classes", async () => {
    await offer("ENG", "MIXD");
    await seat("loner", "ENG");
    await register("loner", "MIXD");
    await lectures("MIXD", "LECTURE", 40, { loner: 36 });
    await lectures("MIXD", "LAB", 20, { loner: 11 });
    const r = await rowOf("loner", "MIXD");
    expect(r).toMatchObject({ held: 60, attended: 47, percent: 78.3, threshold: 75, eligible: true });
    expect(r.parts).toBeUndefined();
  });

  it("only the councils and levels whose text was read are judged apart, at the programme's own figure", () => {
    const at = (regulator: string, level: string, n: number) => attendanceByKind({ regulator, level }, n);
    expect([at("NMC", "UG", 75), at("NMC", "UG", 85), at("INC", "UG", 80), at("DCI", "UG", 75), at("PCI", "DIPLOMA", 75)]).toEqual([{ theory: 75, practical: 80 }, { theory: 85, practical: 85 }, { theory: 80, practical: 80 }, { theory: 75, practical: 75 }, { theory: 75, practical: 75 }]);
    for (const [r, l] of [["NMC", "PG"], ["DCI", "PG"], ["PCI", "UG"], ["BCI", "UG"], ["AICTE", "UG"], ["NCTE", "UG"], ["OTHER", "UG"]] as const) expect(at(r, l, 75)).toBeNull();
  });
});

describe("ACAD-06: the classes left are the student's own batch's", () => {
  it("three batches weekly, ten weeks left, 4 of 5 attended: 10 left and 2 may be missed", async () => {
    await offer("ENG", "LABS");
    await seat("meera", "ENG");
    await register("meera", "LABS");
    await register("loner", "LABS");
    const cls = await db.class.create({ data: { schoolId: id.college!, name: "ZZ Gap attendance A", joinCode: `ZGA${STAMP}` }, select: { id: true } });
    const div = (await db.division.create({ data: { schoolId: id.college!, classId: cls.id, programmeId: id.ENGProg!, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
    const period = (await db.timetablePeriod.create({ data: { schoolId: id.college!, name: "ZZ P1", startMinute: 540, endMinute: 590, position: 1 }, select: { id: true } })).id;
    const batches: string[] = [];
    for (const [i, name] of ["B1", "B2", "B3"].entries()) {
      const b = (await db.labBatch.create({ data: { schoolId: id.college!, divisionId: div, name }, select: { id: true } })).id;
      batches.push(b);
      await db.offeringSlot.create({ data: { schoolId: id.college!, offeringId: id.LABS!, weekday: i + 1, periodId: period, kind: "LAB", labBatchId: b } });
    }
    await db.labBatchMember.create({ data: { schoolId: id.college!, batchId: batches[0]!, divisionId: div, studentMembershipId: m.meera! } });
    await lectures("LABS", "LAB", 5, { meera: 4 }, batches[0]!);
    const r = await rowOf("meera", "LABS");
    expect([r.held, r.attended, r.remaining, r.canMiss]).toEqual([5, 4, 10, 2]);
    // A student in no batch has none of the batches' hours; an hour of the whole division is everybody's.
    expect(await rowOf("loner", "LABS")).toMatchObject({ remaining: 0 });
    await db.offeringSlot.create({ data: { schoolId: id.college!, offeringId: id.LABS!, weekday: 4, periodId: period } });
    expect((await rowOf("meera", "LABS")).remaining).toBe(20);
    expect((await rowOf("loner", "LABS")).remaining).toBe(10);
  });
});

describe("EXAM-09: a new programme's starting figure follows the council, the level and the State", () => {
  it("dental PG 80, pharmacy diploma 75, an agriculture degree in Maharashtra 70; the office's own figure stands", async () => {
    const ctx = await as("admin", "ADMIN");
    const make = async (code: string, regulator: string, level: string, attendanceThreshold?: number) => {
      const { id: pid } = await saveProgramme(ctx, { departmentId: id.ENGDept!, code, name: `ZZ ${code}`, level, durationYears: 2, intake: 10, regulator, attendanceThreshold, exitPoints: [] } as never);
      return (await db.programme.findUniqueOrThrow({ where: { id: pid }, select: { attendanceThreshold: true } })).attendanceThreshold;
    };
    expect([await make("MDS", "DCI", "PG"), await make("DPH", "PCI", "DIPLOMA"), await make("BAG", "ICAR", "UG")]).toEqual([80, 75, 70]);
    expect([await make("BDS", "DCI", "UG"), await make("BPH", "PCI", "UG"), await make("MPH", "PCI", "PG"), await make("MAG", "ICAR", "PG")]).toEqual([75, 80, 80, 75]);
    expect(await make("BA2", "ICAR", "UG", 78)).toBe(78);
    await db.school.update({ where: { id: id.college! }, data: { region: "Karnataka" } });
    expect(await make("BA3", "ICAR", "UG")).toBe(75);
    await db.school.update({ where: { id: id.college! }, data: { region: "Maharashtra" } });
  });
});

describe("EXAM-09 and EXAM-06: the programme form", () => {
  const form = (props: Parameters<typeof ProgrammeRegulatorFields>[0]) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ProgrammeRegulatorFields, props)));

  it("fills the figure of the level and the State, and says where theory and practical are judged apart", () => {
    expect(form({ stream: "HEALTH_SCIENCES", initialRegulator: "DCI", level: "PG" })).toMatch(/name="attendanceThreshold"[^>]*value="80"/);
    expect(form({ stream: "PHARMACY", initialRegulator: "PCI", level: "DIPLOMA" })).toMatch(/name="attendanceThreshold"[^>]*value="75"/);
    expect(form({ streams: ["AGRICULTURE"], state: "Maharashtra" })).toMatch(/name="attendanceThreshold"[^>]*value="70"/);
    expect(form({ streams: ["AGRICULTURE"], state: "Karnataka" })).toMatch(/name="attendanceThreshold"[^>]*value="75"/);
    expect(form({ stream: "HEALTH_SCIENCES", initialRegulator: "NMC", level: "UG" })).toContain("75 % in theory, 80 % in practical");
    expect(form({ streams: ["ENGINEERING"] })).not.toContain("judged apart");
  });
});

describe("EXAM-10: a law student's shortage needs 70 over all subjects as well", () => {
  let ask = "";
  beforeAll(async () => {
    for (const c of ["CONT", "TORT"]) await offer("LAW", c);
    for (const who of ["lawyer", "lawyer2"]) {
      await seat(who, "LAW");
      for (const c of ["CONT", "TORT"]) await register(who, c);
    }
    // 66 and 70 of a hundred each: 68 over both. The second student: 66 and 74, 70 over both.
    await lectures("CONT", "LECTURE", 100, { lawyer: 66, lawyer2: 66 });
    await lectures("TORT", "LECTURE", 100, { lawyer: 70, lawyer2: 74 });
    ask = (await db.attendanceCondonation.create({ data: { schoolId: id.college!, studentMembershipId: m.lawyer!, termId: id.term!, offeringId: id.CONT!, ground: "MEDICAL", note: "ZZ fever" }, select: { id: true } })).id;
  });

  it("the head of department cannot excuse 66 in the subject with 68 over all", async () => {
    await expect(decideCondonation(await as("hodLaw", "HOD"), ask, { decision: "APPROVE", note: "" })).rejects.toMatchObject({ key: "academics.refuseBelowOverall", vars: { overall: 68, needed: 70 } });
  });

  it("a head's approval on record does not open the form while the student is at 68 over all", async () => {
    await db.attendanceCondonation.update({ where: { id: ask }, data: { status: "HOD_APPROVED" } });
    expect(await rowOf("lawyer", "CONT")).toMatchObject({ percent: 66, condoned: false, eligible: false });
    // Asked for one course alone, the figure over all subjects is still over all.
    expect((await attendanceRows(id.college!, id.term!, { offeringIds: [id.CONT!] })).find((r) => r.studentMembershipId === m.lawyer)).toMatchObject({ eligible: false });
    await db.attendanceCondonation.update({ where: { id: ask }, data: { status: "ASKED" } });
  });

  it("the principal reads the Council's rule and the figure over all subjects beside a forwarded ask, and cannot approve it either", async () => {
    await decideCondonation(await as("hodLaw", "HOD"), ask, { decision: "FORWARD", note: "" });
    const ctx = await as("principal", "PRINCIPAL");
    const list = await condonationsFor({ schoolId: id.college!, role: "PRINCIPAL", membershipId: m.principal!, userId: u.principal!, timeZone: "Asia/Kolkata" } as never, "OPEN");
    expect(list.items.find((c) => c.id === ask)).toMatchObject({ percent: 66, council: { subject: 65, overall: 70, overallPercent: 68, met: false } });
    await expect(decideCondonation(ctx, ask, { decision: "APPROVE", note: "" })).rejects.toMatchObject({ key: "academics.refuseBelowOverall" });
    expect(await rowOf("lawyer", "CONT")).toMatchObject({ condoned: false, eligible: false });
  });

  it("66 in the subject with 70 over all is the head's to excuse", async () => {
    const other = await db.attendanceCondonation.create({ data: { schoolId: id.college!, studentMembershipId: m.lawyer2!, termId: id.term!, offeringId: id.CONT!, ground: "MEDICAL", note: "ZZ fever" }, select: { id: true } });
    expect(await decideCondonation(await as("hodLaw", "HOD"), other.id, { decision: "APPROVE", note: "" })).toMatchObject({ status: "HOD_APPROVED", council: { overallPercent: 70, met: true } });
    expect(await rowOf("lawyer2", "CONT")).toMatchObject({ condoned: true, eligible: true });
  });

  it("a department's floor set under 65 does not let the head excuse 62 in the subject, with 72 over all", async () => {
    await db.department.update({ where: { id: id.LAWDept! }, data: { condoneFloorPercent: 60 } });
    for (const c of ["EVID", "PROP"]) {
      await offer("LAW", c);
      await register("lawyer3", c);
    }
    await seat("lawyer3", "LAW");
    await lectures("EVID", "LECTURE", 50, { lawyer3: 31 });
    await lectures("PROP", "LECTURE", 50, { lawyer3: 41 });
    const low = await db.attendanceCondonation.create({ data: { schoolId: id.college!, studentMembershipId: m.lawyer3!, termId: id.term!, offeringId: id.EVID!, ground: "MEDICAL", note: "ZZ fever" }, select: { id: true } });
    await expect(decideCondonation(await as("hodLaw", "HOD"), low.id, { decision: "APPROVE", note: "" })).rejects.toMatchObject({ key: "academics.refuseBelowSubject", vars: { percent: 62, needed: 65 } });
    await db.attendanceCondonation.update({ where: { id: low.id }, data: { status: "HOD_APPROVED" } });
    expect(await rowOf("lawyer3", "EVID")).toMatchObject({ percent: 62, condoned: false, eligible: false });
    await db.department.update({ where: { id: id.LAWDept! }, data: { condoneFloorPercent: 65 } });
  });
});

describe("EXTRA-L05: a waiting late registration is never behind the decided ones", () => {
  it("after 210 approvals the principal still reads the 5 that wait, first, and the decided ones by term", async () => {
    const base = { schoolId: id.college!, reason: "ZZ late", openUntil: TODAY, askedByUserId: u.admin! };
    const old = (await db.academicTerm.create({ data: { schoolId: id.college!, name: "ZZ Before", academicYear: "2025–26", startsOn: addDaysToKey(TODAY, -300), endsOn: addDaysToKey(TODAY, -100), registrationOpensOn: addDaysToKey(TODAY, -300), registrationClosesOn: addDaysToKey(TODAY, -290) }, select: { id: true } })).id;
    // Decided last, asked in the older term: the term orders them, not the day.
    await db.lateRegistration.createMany({ data: Array.from({ length: 210 }, (_, i) => ({ ...base, termId: i < 140 ? id.term! : old, studentMembershipId: m[SHORT[i % 12]!]!, status: "APPROVED", askedAt: new Date(Date.now() - (300 - i) * 60000), decidedAt: new Date(Date.now() - (300 - i) * 60000) })) });
    await db.lateRegistration.createMany({ data: SHORT.slice(0, 5).map((s) => ({ ...base, termId: id.term!, studentMembershipId: m[s]!, status: "ASKED" })) });
    const list = await listLateRegistrations(await as("principal", "PRINCIPAL"));
    // The count the principal's front page makes of this list.
    expect(list.items.filter((l) => l.status === "ASKED")).toHaveLength(5);
    expect(list.items.slice(0, 5).every((l) => l.status === "ASKED")).toBe(true);
    const terms = list.items.slice(5).map((l) => l.termId);
    expect(terms.lastIndexOf(id.term!)).toBeLessThan(terms.indexOf(old));
  });
});

describe("EXTRA-X14: a department's shortages count students", () => {
  beforeAll(async () => {
    const codes = ["BIG1", "BIG2", "BIG3", "BIG4", "BIG5"];
    for (const c of codes) await offer("BIG", c);
    for (const s of SHORT) {
      await seat(s, "BIG");
      for (const c of codes) await register(s, c);
    }
    for (const c of codes) await lectures(c, "LECTURE", 4, Object.fromEntries(SHORT.map((s) => [s, 2])));
  });

  it("twelve students short in all five courses are 12, short in 60 courses in all", async () => {
    const home = await hodHome(await as("hodBig", "HOD"));
    expect([home.defaulters, home.defaulterCourses]).toEqual([12, 60]);
  });

  it("the list still holds a row for each course", async () => {
    const report = await attendanceReport(await as("principal", "PRINCIPAL"), { termId: id.term!, departmentId: id.BIGDept!, defaultersOnly: "1" });
    expect(report.rows).toHaveLength(60);
  });
});

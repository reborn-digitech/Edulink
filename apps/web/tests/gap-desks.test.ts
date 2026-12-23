/**
 * The desks of single streams (gap review of 22 December 2026): the practical record, the law internships and moots,
 * the clinical desk, and two totals counted from a shortened list.
 *
 * One ZZ college of this suite's own, with LAW, ENGINEERING and HEALTH_SCIENCES, made through the operator's
 * createSchool and removed after by its id. Each case holds its entry's example with the entry's own figures.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { clinicalDeskSchema, familyClinicalSchema, labDeskSchema, savedForExperiment, type MootCourtSave } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { createSchool } from "@/lib/superuser";
import { classCode } from "@/lib/codes";
import { setDuties } from "@/lib/duties";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { translator } from "@/lib/i18n/dictionary";
import { FORM_IDLE } from "@/lib/form-state";
import * as records from "@/lib/stream-records";
import { lawInternshipSummary } from "@/lib/stream-summaries";
import { councilDocument } from "@/lib/council-filings";
import { clinicalDesk, clinicalSupervision, myClinical } from "@/lib/clinical";
import { labDesk } from "@/lib/duty-desks";
import { antiRaggingRegister } from "@/lib/anti-ragging";
import { savePracticalsAction } from "@/app/(app)/admin/stream-records/actions";
import { MootCourtsPage } from "@/components/stream-records/moot-courts-page";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }) }));

const { savePracticals, practicalSheet, saveMootCourt, mootCourts, lawInternships } = records;
const db = new PrismaClient();
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gapdesks-${who}-${STAMP}@test.invalid`;
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const D = (n: number) => addDaysToKey(TODAY, n);
const ids: Record<string, string> = {};
const operator = () => ({ user: { id: ids.operator, isSuperuser: true, email: MAIL("op") } }) as unknown as ActiveContext;

async function as(who: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids.S!, role: role as never });
  return (await getSession())!;
}

async function person(who: string, role: string): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ GD ${who}`, email: MAIL(who) }, select: { id: true } })).id;
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids.S!, role, status: "ACTIVE" }, select: { id: true } })).id;
}

/** `n` students at once: their membership ids, in order. */
async function crowd(prefix: string, n: number): Promise<string[]> {
  await db.user.createMany({ data: Array.from({ length: n }, (_, i) => ({ name: `ZZ GD ${prefix} ${String(i + 1).padStart(3, "0")}`, email: MAIL(`${prefix}-${String(i + 1).padStart(3, "0")}`) })) });
  const users = await db.user.findMany({ where: { email: { startsWith: `zz-gapdesks-${prefix}-`, endsWith: `-${STAMP}@test.invalid` } }, orderBy: { email: "asc" }, select: { id: true } });
  await db.membership.createMany({ data: users.map((u) => ({ userId: u.id, schoolId: ids.S!, role: "STUDENT", status: "ACTIVE" })) });
  const rows = await db.membership.findMany({ where: { schoolId: ids.S!, userId: { in: users.map((u) => u.id) } }, select: { id: true, userId: true } });
  const by = new Map(rows.map((r) => [r.userId, r.id]));
  return users.map((u) => by.get(u.id)!);
}

async function programme(key: string, code: string, stream: string, years: number, level = "UG"): Promise<void> {
  ids[key] = (await db.programme.create({ data: { schoolId: ids.S!, departmentId: ids.dept!, code, name: `ZZ GD ${code}`, level, durationYears: years, intake: 60, regulator: stream === "LAW" ? "BCI" : stream === "ENGINEERING" ? "AICTE" : "INC", stream }, select: { id: true } })).id;
  ids[`${key}Scheme`] = (await db.scheme.create({ data: { schoolId: ids.S!, programmeId: ids[key]!, name: `ZZ GD ${code} scheme`, effectiveYear: 2024 }, select: { id: true } })).id;
}

const seat = (students: string[], key: string, entryYear: number) => db.studentProgramme.createMany({ data: students.map((m) => ({ schoolId: ids.S!, studentMembershipId: m, programmeId: ids[key]!, schemeId: ids[`${key}Scheme`]!, entryYear })) });

async function division(key: string, programmeKey: string, students: string[]): Promise<void> {
  const klass = await db.class.create({ data: { schoolId: ids.S!, name: `ZZ GD ${key}`, gradeLevel: "1", subject: key, joinCode: classCode() }, select: { id: true } });
  ids[key] = (await db.division.create({ data: { schoolId: ids.S!, classId: klass.id, programmeId: ids[programmeKey]!, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
  await db.enrollment.createMany({ data: students.map((m, i) => ({ schoolId: ids.S!, classId: klass.id, studentMembershipId: m, rollNumber: i + 1 })) });
}

async function offering(key: string, code: string, students: string[]): Promise<void> {
  const course = (await db.course.create({ data: { schoolId: ids.S!, schemeId: ids.btechScheme!, code, name: `ZZ GD ${code}`, semester: 1, creditsL: 3, creditsP: 1 }, select: { id: true } })).id;
  ids[key] = (await db.courseOffering.create({ data: { schoolId: ids.S!, termId: ids.term!, courseId: course, divisionId: ids.labDivision!, facultyMembershipId: ids.teacherM!, practicalHours: 2 }, select: { id: true } })).id;
  await db.courseRegistration.createMany({ data: students.map((m) => ({ schoolId: ids.S!, studentMembershipId: m, offeringId: ids[key]!, termId: ids.term!, kind: "CORE" })) });
}

const draw = (page: React.ReactElement) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));

let batchA: string[] = [];
let batchB: string[] = [];

beforeAll(async () => {
  ids.operator = (await db.user.create({ data: { name: "ZZ GD Operator", email: MAIL("op"), isSuperuser: true }, select: { id: true } })).id;
  const made = await createSchool(operator(), { contactEmail: MAIL("contact"), timezone: TZ, name: `ZZ Gap desks College ${STAMP}`, kind: "COLLEGE", streams: ["LAW", "ENGINEERING", "HEALTH_SCIENCES"] });
  if (!made.ok) throw new Error(made.errorKey);
  ids.S = made.schoolId;
  await db.school.update({ where: { id: ids.S }, data: { isTestFixture: true } });
  await db.schoolModule.createMany({ data: ["HOSTEL", "IQAC", "ACADEMICS", "PLACEMENT"].map((module) => ({ schoolId: ids.S!, module })), skipDuplicates: true });
  for (const [who, role] of [["admin", "ADMIN"], ["teacher", "FACULTY"], ["lab", "FACULTY"], ["coord", "FACULTY"], ["super", "FACULTY"], ["other", "FACULTY"], ["nurse", "STUDENT"], ["moot1", "STUDENT"], ["moot2", "STUDENT"], ["moot3", "STUDENT"]] as const) await person(who, role);
  ids.dept = (await db.department.create({ data: { schoolId: ids.S, code: "GEN", name: "ZZ GD Department" }, select: { id: true } })).id;
  await programme("btech", "BTECH", "ENGINEERING", 4);
  await programme("llb", "LLB", "LAW", 3);
  await programme("llm", "LLM", "LAW", 2, "PG");
  await programme("bscn", "BSCN", "HEALTH_SCIENCES", 4);
  ids.term = (await db.academicTerm.create({ data: { schoolId: ids.S, name: "ZZ GD term", academicYear: "2026–27", startsOn: D(-60), endsOn: D(60), registrationOpensOn: D(-70), registrationClosesOn: D(-50) }, select: { id: true } })).id;
  const forty = await crowd("btech", 60);
  batchA = forty.slice(0, 20);
  batchB = forty.slice(20, 40);
  await seat(forty, "btech", 2026);
  await division("labDivision", "btech", forty);
  await offering("exp", "ME101", [...batchA, ...batchB]);
  await offering("bulk", "ME102", forty);
  await seat([ids.nurseM!], "bscn", 2026);
  await division("nursing", "bscn", [ids.nurseM!]);
  ids.site = (await db.clinicalSite.create({ data: { schoolId: ids.S, name: "ZZ GD Hospital", kind: "HOSPITAL", contactRole: "NURSING_SUPERINTENDENT" }, select: { id: true } })).id;
  ids.ward = (await db.clinicalDepartment.create({ data: { schoolId: ids.S, siteId: ids.site, name: "ZZ GD Labour room" }, select: { id: true } })).id;
  const admin = await as("admin", "ADMIN");
  await setDuties(admin, ids.labM!, ["LAB_INCHARGE"]);
  await setDuties(admin, ids.coordM!, ["CLINICAL_COORDINATOR"]);
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const users = await db.user.findMany({ where: { email: { contains: `-${STAMP}@test.invalid` } }, select: { id: true } });
  const people = users.map((u) => u.id);
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, ...(ids.S ? [{ schoolId: ids.S }, { targetId: ids.S }] : [])] } });
  if (ids.S) {
    await db.invite.deleteMany({ where: { schoolId: ids.S } });
    await db.school.deleteMany({ where: { id: ids.S } });
  }
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 120_000);

describe("EXTRA-K01: an experiment recorded again keeps the marks already entered", () => {
  const rowsOf = (no: number) => db.practicalRecord.findMany({ where: { offeringId: ids.exp, experimentNo: no }, select: { studentMembershipId: true, performedOn: true, marks: true, title: true } });

  it("batch B's Thursday leaves batch A's twenty on Monday with their marks", async () => {
    const teacher = await as("teacher", "FACULTY");
    const [monday, thursday] = [D(-7), D(-4)];
    expect(await savePracticals(teacher, { offeringId: ids.exp!, experimentNo: 3, title: "ZZ GD Pendulum", performedOn: monday, entries: batchA.map((m, i) => ({ studentMembershipId: m, marks: 10 + i })) })).toEqual({ count: 20 });
    // Batch A was not unticked: its boxes come back empty beside batch B's marks.
    const done = await savePracticals(teacher, { offeringId: ids.exp!, experimentNo: 3, title: "ZZ GD Pendulum", performedOn: thursday, entries: [...batchA.map((m) => ({ studentMembershipId: m, marks: null })), ...batchB.map((m) => ({ studentMembershipId: m, marks: 7 }))] });
    const rows = await rowsOf(3);
    const of = (list: string[]) => list.map((m) => rows.find((r) => r.studentMembershipId === m)!).map((r) => [r.performedOn, r.marks]);
    expect(of(batchA)).toEqual(batchA.map((_, i) => [monday, 10 + i]));
    expect(of(batchB)).toEqual(batchB.map(() => [thursday, 7]));
    expect(done).toEqual({ count: 20 });
  });

  it("the form's own entries correct a saved mark or day, clear a mark, and one missing mark changes one student", async () => {
    const teacher = await as("teacher", "FACULTY");
    const [a, b, c] = batchA as [string, string, string];
    await savePracticals(teacher, { offeringId: ids.exp!, experimentNo: 4, title: "ZZ GD Spring", performedOn: D(-7), entries: [{ studentMembershipId: a, marks: 5 }, { studentMembershipId: b, marks: 6 }, { studentMembershipId: c, marks: null }] });
    const form = new FormData();
    for (const [k, v] of Object.entries({ offeringId: ids.exp!, back: "/faculty/practicals", experimentNo: "4", title: "ZZ GD Spring constant", performedOn: D(-1) })) form.set(k, v);
    for (const [m, mark] of [[a, "5"], [b, ""], [c, "9"]] as const) {
      form.append("student", m);
      form.set(`marks:${m}`, mark);
      form.set(`saved:${m}`, D(-7));
    }
    const state = await savePracticalsAction(FORM_IDLE, form);
    expect(state).toMatchObject({ ok: true });
    const read = async () => {
      const rows = await rowsOf(4);
      return [a, b, c].map((m) => rows.find((r) => r.studentMembershipId === m)!).map((r) => [r.title, r.performedOn, r.marks]);
    };
    expect(await read()).toEqual([["ZZ GD Spring constant", D(-7), 5], ["ZZ GD Spring constant", D(-7), null], ["ZZ GD Spring constant", D(-7), 9]]);
    // Asked to move, the saved entries take the form's day.
    form.set("moveDay", "on");
    expect(await savePracticalsAction(FORM_IDLE, form)).toMatchObject({ ok: true });
    expect((await read()).map((r) => r[1])).toEqual([D(-1), D(-1), D(-1)]);
    // Blank boxes over saved entries, sent by a page that did not know of them: nothing changes, and the form says so.
    for (const m of [a, b, c]) {
      form.set(`marks:${m}`, "");
      form.delete(`saved:${m}`);
    }
    expect(await savePracticalsAction(FORM_IDLE, form)).toEqual(expect.objectContaining({ ok: true, message: translator("en")("streamRecords.practicalUnchanged") }));
    expect((await read()).map((r) => r[2])).toEqual([5, null, 9]);
  });

  it("the form reads what is saved for a number: marks, days, and who is signed", async () => {
    const sheet = await practicalSheet(await as("teacher", "FACULTY"), { offeringId: ids.exp });
    const saved = savedForExperiment(sheet.records, 3);
    expect(saved.title).toBe("ZZ GD Pendulum");
    expect(saved.rows.size).toBe(40);
    expect(saved.rows.get(batchA[0]!)).toMatchObject({ marks: 10, performedOn: D(-7), signed: false });
    expect(savedForExperiment(sheet.records, 99)).toMatchObject({ title: "", rows: new Map() });
    // Drawn for the number, the web's boxes hold the marks and the days; a signed student has a line and no box.
    const { ExperimentFields } = await import("@/components/stream-records/experiment-fields");
    const records = sheet.records.map((r) => (r.experimentNo === 3 && r.studentMembershipId === batchA[1] ? { ...r, signed: true } : r));
    const html = draw(React.createElement(ExperimentFields, { students: sheet.students, records, nextNo: 3, today: TODAY, locale: "en" }));
    const box = (name: string) => new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html)?.[0] ?? "no box";
    expect(box(`marks:${batchA[0]}`)).toContain('value="10"');
    expect(box(`saved:${batchA[0]}`)).toContain(`value="${D(-7)}"`);
    expect(box(`marks:${batchA[1]}`)).toBe("no box");
    expect(box("title")).toContain('value="ZZ GD Pendulum"');
  });
});

describe("COUNCIL-03: the Bar Council's weeks", () => {
  const add = (m: string, kind: string, from: string, to: string) => ({ schoolId: ids.S!, studentMembershipId: m, companyName: `ZZ GD ${kind}`, kind, fromKey: from, toKey: to, hours: 100, windowSemester: 2, supervisorName: "ZZ GD Adv.", status: "EVALUATED" });

  it("counts 8 weeks, not 12, for two internships over the same December", async () => {
    const law = await crowd("law", 180);
    await seat(law.slice(0, 60), "llb", 2024);
    await seat(law.slice(60, 120), "llb", 2025);
    await seat(law.slice(120, 180), "llb", 2026);
    const [masters] = await crowd("llm", 1);
    await seat([masters!], "llm", 2025);
    // 44 of the final year serve 12 weeks, one 8 with an overlap below; a master's student serves 4.
    await db.internship.createMany({ data: [
      ...law.slice(0, 45).flatMap((m) => [add(m, "COURT", "2025-06-01", "2025-06-28"), add(m, "FIRM", "2025-12-01", "2025-12-28"), add(m, "LEGAL_AID", "2026-06-01", "2026-06-28")]),
      add(law[45]!, "COURT", "2026-06-01", "2026-06-28"),
      add(law[45]!, "FIRM", "2026-12-01", "2026-12-28"),
      add(law[45]!, "LEGAL_AID", "2026-12-01", "2026-12-28"),
      add(masters!, "FIRM", "2026-06-01", "2026-06-28"),
    ] });
    ids.leaver = law[0]!;
    ids.fresher = law[120]!;
    ids.masters = masters!;
    const s = await lawInternshipSummary(ids.S!, 2026);
    expect(s.perStudent.find((p) => p.studentMembershipId === law[45])).toMatchObject({ weeks: 8, minimumWeeks: 12, meets: false });
  });

  it("counts 45 of the 60 final-year students, not of all 180, and the return prints it", async () => {
    const s = await lawInternshipSummary(ids.S!, 2026);
    expect([s.meetingMinimum, s.students]).toEqual([45, 60]);
    const listed = (m: string) => s.perStudent.find((p) => p.studentMembershipId === m);
    expect(listed(ids.leaver!)).toMatchObject({ weeks: 12, meets: true, finalYear: true });
    // A first-year is listed with the weeks served so far and is not counted; a master's student is held to no minimum.
    expect(listed(ids.fresher!)).toMatchObject({ weeks: 0, finalYear: false });
    expect(s.perStudent.some((p) => p.studentMembershipId === ids.masters)).toBe(false);
    // The year's own figures: 45 + 3 + the master's one; December's double entry is four weeks served, not eight.
    expect(s).toMatchObject({ internships: 49, byKind: { COURT: 1, FIRM: 2, LEGAL_AID: 46 }, weeks: 45 * 4 + 8 + 4 });
    // The return prints the same two numbers.
    const printed = await councilDocument(ids.S!, "BCI_RETURN", 2026, null);
    expect(printed.figures.meetingMinimum).toBe(45);
    expect(JSON.stringify(printed.document)).toContain("45 / 60");
  });

  it("keeps a past year's internships when a student leaves", async () => {
    const before = await lawInternshipSummary(ids.S!, 2025);
    expect(before.internships).toBe(90);
    // Whoever came in 2026 is not listed under 2025, with no weeks against the minimum.
    expect(before.perStudent.some((p) => p.studentMembershipId === ids.fresher)).toBe(false);
    await db.membership.update({ where: { id: ids.leaver }, data: { leftAt: new Date(`${D(-1)}T00:00:00Z`) } });
    expect((await lawInternshipSummary(ids.S!, 2025)).internships).toBe(90);
    // Gone in the final year itself, so still one of that year's sixty, as the placement record counts a batch.
    const now = await lawInternshipSummary(ids.S!, 2026);
    expect([now.meetingMinimum, now.students]).toEqual([45, 60]);
  });

  it("the office reads each student's weeks, at the door and on the page: the law course's 180, not the master's student", async () => {
    const s = await lawInternships(await as("admin", "ADMIN"), 2026);
    expect(s.perStudent).toHaveLength(180);
    expect(s.perStudent.filter((p) => p.finalYear)).toHaveLength(60);
    const { default: StreamRecordsPage } = await import("@/app/(app)/admin/stream-records/page");
    await as("admin", "ADMIN");
    // The page shows the year the clock stands in, so it is read on a day of 2026-27, the year of the internships above.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T06:00:00Z") });
    const page = await StreamRecordsPage().finally(() => vi.useRealTimers());
    const html = draw(page);
    expect(html).toContain("Each student&#x27;s internship weeks");
    expect(html).toContain("LLB · weeks: 8 of 12");
    expect(html).toContain("45 / 60");
  });
});

describe("EXTRA-K03 and EXTRA-K04: moots", () => {
  const moot = (over: Partial<MootCourtSave> = {}): MootCourtSave => ({ name: "ZZ GD National moot", at: "2026-03-14", kind: "NATIONAL", teams: [{ name: "ZZ GD Team", membershipIds: [ids.moot1M!, ids.moot2M!, ids.moot3M!], outcome: "PARTICIPATED" }], result: "ZZ GD Semifinalst", judgeNotes: "", ...over });

  it("K03: the correction form keeps a box, ticked, for two members who have left", async () => {
    const admin = await as("admin", "ADMIN");
    await seat([ids.moot1M!, ids.moot2M!, ids.moot3M!], "llb", 2025);
    const { id } = await saveMootCourt(admin, moot());
    expect((await lawInternshipSummary(ids.S!, 2025)).mootCourts.participants).toBe(3);
    await db.membership.updateMany({ where: { id: { in: [ids.moot1M!, ids.moot2M!] } }, data: { leftAt: new Date("2026-06-30T00:00:00Z"), status: "INACTIVE" } });
    await as("admin", "ADMIN");
    const html = draw(await MootCourtsPage({ roles: ["ADMIN"], base: "/admin/stream-records/moot-courts", searchParams: Promise.resolve({ correct: id }) }));
    const ticked = [...html.matchAll(/<input[^>]*name="team1Member"[^>]*>/g)].map((m) => m[0]).filter((x) => x.includes("checked"));
    expect(ticked.map((x) => /value="([^"]+)"/.exec(x)![1]).sort()).toEqual([ids.moot1M!, ids.moot2M!, ids.moot3M!].sort());
    // Saved with the boxes as drawn, the spelling is corrected and the three are still counted.
    await saveMootCourt(await as("admin", "ADMIN"), { ...moot({ result: "ZZ GD Semifinalist" }), id, teams: [{ name: "ZZ GD Team", membershipIds: ticked.map((x) => /value="([^"]+)"/.exec(x)![1]!), outcome: "PARTICIPATED" }] });
    expect((await mootCourts(await as("admin", "ADMIN"))).items.find((m) => m.id === id)).toMatchObject({ result: "ZZ GD Semifinalist", teams: [{ members: { length: 3 } }] });
    expect((await lawInternshipSummary(ids.S!, 2025)).mootCourts.participants).toBe(3);
    ids.kept = id;
  });

  it("K04: a moot entered twice is removed, six stay, and a day ahead is refused", async () => {
    const admin = await as("admin", "ADMIN");
    for (let n = 2; n <= 6; n += 1) await saveMootCourt(admin, moot({ name: `ZZ GD Moot ${n}`, at: `2026-0${n > 5 ? 5 : n}-10`, kind: "INTER" }));
    const twice = (await saveMootCourt(await as("teacher", "FACULTY"), moot({ name: "ZZ GD Moot 6 again", at: "2026-05-10", kind: "INTER" }))).id;
    expect((await lawInternshipSummary(ids.S!, 2025)).mootCourts.total).toBe(7);
    await expect(saveMootCourt(await as("admin", "ADMIN"), moot({ name: "ZZ GD Planned", at: D(1) }))).rejects.toMatchObject({ key: "streamRecords.refuseFutureDay", status: 422, field: "at" });
    // Not another teacher's to remove; its author's.
    await expect(records.removeMootCourt(await as("other", "FACULTY"), twice)).rejects.toMatchObject({ key: "streamRecords.refuseNotYourMoot" });
    await records.removeMootCourt(await as("teacher", "FACULTY"), twice);
    expect((await lawInternshipSummary(ids.S!, 2025)).mootCourts.total).toBe(6);
    // Who removed it is in the audit log, beside the moot's day and kind.
    expect(await db.auditLog.findFirst({ where: { schoolId: ids.S, action: "streamRecords.moot.remove", targetId: twice }, select: { actorUserId: true } })).toEqual({ actorUserId: ids.teacher });
    await expect(records.removeMootCourt(await as("admin", "ADMIN"), twice)).rejects.toMatchObject({ key: "access.entryNotFound" });
    // Once the year's return exists the moots stay.
    const filing = await db.collegeFiling.create({ data: { schoolId: ids.S!, kind: "BCI_RETURN", year: 2025, format: "XLSX", body: "", hash: "zz-gd" }, select: { id: true } });
    await expect(records.removeMootCourt(await as("admin", "ADMIN"), ids.kept!)).rejects.toMatchObject({ key: "riskDecisions.refuseMootFiled", status: 409 });
    await db.collegeFiling.delete({ where: { id: filing.id } });
    expect((await mootCourts(await as("admin", "ADMIN"))).items).toHaveLength(6);
  });
});

describe("EXTRA-L13 and HEALTH-01: the clinical desk", () => {
  it("L13: with 720 postings entered for the year, the 60 running today are on the desk and counted", async () => {
    // Sixty a month: three months past, this one, eight ahead.
    const months = Array.from({ length: 12 }, (_, i) => ({ from: D((i - 3) * 30 - 10), to: D((i - 3) * 30 + 19) }));
    await db.clinicalPosting.createMany({ data: months.flatMap((m) => Array.from({ length: 60 }, (_, n) => ({ schoolId: ids.S!, siteId: ids.site!, departmentId: ids.ward!, divisionId: ids.nursing!, supervisorMembershipId: ids.superM!, fromKey: m.from, toKey: m.to, rotationOrder: n + 1 }))) });
    ids.posting = (await db.clinicalPosting.findFirstOrThrow({ where: { schoolId: ids.S, fromKey: months[3]!.from, rotationOrder: 1 }, select: { id: true } })).id;
    const d = clinicalDeskSchema.parse(await clinicalDesk(await as("coord", "FACULTY")));
    expect(d.summary.current).toBe(60);
    expect(d.summary).toMatchObject({ postings: 720, students: 1 });
    expect(d.postings.filter((p) => p.current)).toHaveLength(60);
    expect(d.postings.slice(0, 60).every((p) => p.current)).toBe(true);
    // A posting far ahead is reached by its day.
    const far = await clinicalDesk(await as("coord", "FACULTY"), { on: months[11]!.from });
    expect(far.postings).toHaveLength(60);
    expect(far.postings.every((p) => p.from === months[11]!.from)).toBe(true);
    expect(far.summary.current).toBe(60);
    // A day no posting holds says so, and does not ask for a first posting to be made.
    await as("coord", "FACULTY");
    const { default: ClinicalDeskPage } = await import("@/app/(app)/duties/clinical/page");
    const empty = draw(await ClinicalDeskPage({ searchParams: Promise.resolve({ on: "2020-01-01" }) }));
    expect(empty).toContain("No posting holds this day");
    expect(empty).not.toContain("No posting yet");
    const mine = await clinicalSupervision(await as("super", "FACULTY"));
    expect(mine.postings.filter((p) => p.current)).toHaveLength(60);
  });

  it("L13: a student with 600 signed entries reads 600", async () => {
    await db.logbookEntry.createMany({ data: Array.from({ length: 600 }, (_, i) => ({ schoolId: ids.S!, postingId: ids.posting!, studentMembershipId: ids.nurseM!, clientId: `zz-gd-${STAMP}-${i}`, onKey: D(-(i % 10)), kind: "CASE", count: 1, state: "SIGNED", signedAt: new Date(), signedByMembershipId: ids.superM! })) });
    const mine = familyClinicalSchema.parse(await myClinical(await as("nurse", "STUDENT")));
    expect(mine.summary.signed).toBe(600);
    expect(mine.postings[0]!.current).toBe(true);
  });

  it("HEALTH-01: one signed entry for six deliveries is counted as six procedures, and the page names the councils' figures", async () => {
    await db.logbookEntry.create({ data: { schoolId: ids.S!, postingId: ids.posting!, studentMembershipId: ids.nurseM!, clientId: `zz-gd-${STAMP}-six`, onKey: TODAY, kind: "PROCEDURE", count: 6, note: "ZZ GD Deliveries conducted.", state: "SIGNED", signedAt: new Date(), signedByMembershipId: ids.superM! } });
    await as("coord", "FACULTY");
    const { default: ClinicalDeskPage } = await import("@/app/(app)/duties/clinical/page");
    const html = draw(await ClinicalDeskPage({ searchParams: Promise.resolve({}) }));
    expect(html).not.toContain("No council states");
    expect(html).toContain("at least 50 extractions, 2 impactions and 15 cleanings");
    expect(html).toContain("20 antenatal and 15 postnatal assessments, 10 partographs");
    const d = await clinicalDesk(await as("coord", "FACULTY"));
    const row = d.postings.find((p) => p.id === ids.posting)!.students[0]!;
    expect(row).toMatchObject({ signed: 601, signedWork: [{ kind: "CASE", count: 600 }, { kind: "PROCEDURE", count: 6 }] });
    for (const l of ["en", "hi", "mr"] as const) for (const n of ["50", "15", "20", "10"]) expect(`${translator(l)("duties.clinical.requirementsDental")} ${translator(l)("duties.clinical.requirementsNursing")}`).toContain(n);
  });
});

describe("EXTRA-K13: totals are counted, not the length of a shortened list", () => {
  it("600 unsigned entries read 600 on the lab desk", async () => {
    const students = (await db.courseRegistration.findMany({ where: { offeringId: ids.bulk }, select: { studentMembershipId: true } })).map((r) => r.studentMembershipId);
    expect(students).toHaveLength(60);
    await db.practicalRecord.createMany({ data: students.flatMap((m) => Array.from({ length: 10 }, (_, n) => ({ schoolId: ids.S!, offeringId: ids.bulk!, studentMembershipId: m, experimentNo: n + 1, title: `ZZ GD Exp ${n + 1}`, performedOn: D(-n - 1) }))) });
    const other = await db.practicalRecord.count({ where: { offeringId: ids.exp, signedAt: null } });
    const desk = labDeskSchema.parse(await labDesk(await as("lab", "FACULTY")));
    expect(desk.toSignTotal ?? desk.toSign.length).toBe(600 + other);
    const { default: LabDeskPage } = await import("@/app/(app)/duties/lab/page");
    await as("lab", "FACULTY");
    const html = draw(await LabDeskPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain(String(600 + other));
  });

  it("120 rounds in thirty days read 120 on the register, with those that found something", async () => {
    const hostel = (await db.hostel.create({ data: { schoolId: ids.S!, name: "ZZ GD Hostel", kind: "GIRLS" }, select: { id: true } })).id;
    const now = Date.now();
    await db.hostelSquadRound.createMany({ data: Array.from({ length: 120 }, (_, i) => ({ schoolId: ids.S!, hostelId: hostel, at: new Date(now - (i * 5.9 + 1) * 3_600_000), members: "ZZ GD Squad", flagged: i >= 110, loggedByUserId: ids.admin! })) });
    const r = await antiRaggingRegister(await as("admin", "ADMIN"));
    expect(r.hostelOn).toBe(true);
    expect(r.summary).toMatchObject({ rounds30: 120, flagged30: 10 });
  });
});

/**
 * EXACT CREDITS AND PRESCRIBED HOURS (the piece "ahours", 24 December 2026).
 *
 *   ACAD-05    a course of 1.5 or 0.5 credits could not be saved, so the average, the credits earned and the grade card
 *              followed an invented whole number; a phone in use still reads whole numbers alone
 *   HEALTH-07  a course held no hours, so hours held could not be put against hours due: 45 lectures and 30 hours of
 *              laboratory are prescribed, and the teacher, the head and the office read what is held and what will be missing
 *   ACAD-03    (the piece "acredit") a course was core or elective and no more, so a student with the total and nothing
 *              under one head of the scheme got a degree: courses take a coded head, the office types the least credits of
 *              each, and the degree, the certificates and the convocation list wait for every head
 *   ACAD-08    (the piece "aelective") a student saw the courses of their own scheme and semester alone: a course can be
 *              opened to other programmes and years with seats for them, may ask for another to be passed first, and may
 *              be given up until a day of the term; the office reads who has not registered, and credits earned are said
 *   ACAD-07    (the piece "aminor") nothing said that a student takes a minor, honours or the research fourth year: their
 *              courses now count to it and not to the ordinary degree, and the degree and the transcript name one finished
 *   WELFARE-22 (the piece "hpoints") the technical council's activity points were kept nowhere: a student claims them with
 *              a proof, a teacher approves or lowers them, and the total stands on the transcript beside what is asked
 *
 * A scratch ZZ college and a ZZ school of this suite's own, removed by the ids collected here. The clock stands at noon
 * of Tuesday 20 October 2026 in a term from 1 July to 30 November.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown, locale: "en" as "en" | "hi" | "mr" }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), redirect: (to: string) => { throw new Error(`WENT ${to}`); }, usePathname: () => "/", useRouter: () => ({ push: () => undefined, refresh: () => undefined }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<object>()), useT: () => translator(who.locale), useLocale: () => who.locale }));
vi.mock("@/lib/i18n/server", async (original) => ({ ...(await original<object>()), getT: async () => translator(who.locale), getLocale: async () => who.locale }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/session", async (original) => ({ ...(await original<object>()), getSession: async () => who.ctx }));
vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));

import { CREDIT_HEAD_LISTS, CREDIT_HEADS, academicsStructureSchema, courseHoursSchema, courseSaveSchema, listOfCreditHead, notRegisteredSchema, offeringSchema, passingRulesSchema, schemeSaveSchema, studentAcademicsSchema, registrationViewSchema, ACTIVITY_POINT_KINDS, activityPointsAsked, activityPointsFor, activityPointsSchema, myActivityPointsSchema, TRACK_KINDS, TRACK_STATES, trackExtraCredits, tracksSchema, type CourseHoursRow } from "@edulink/contracts";
import { saveCourseAction, saveCourseHeadsAction, saveCourseMarksAction } from "@/app/(app)/admin/academics/actions";
import { POST as headsDoor } from "@/app/api/v1/academics/courses/heads/route";
import { GET as hoursDoor } from "@/app/api/v1/academics/hours/route";
import { GET as tracksDoor, POST as tracksPost } from "@/app/api/v1/academics/tracks/route";
import { POST as trackCourseDoor } from "@/app/api/v1/academics/tracks/course/route";
import { POST as trackStateDoor } from "@/app/api/v1/academics/tracks/state/route";
import { GET as myPointsDoor, POST as claimDoor } from "@/app/api/v1/student/points/route";
import { POST as withdrawDoor } from "@/app/api/v1/student/points/withdraw/route";
import { GET as pointsDoor } from "@/app/api/v1/academics/points/route";
import { POST as decideDoor } from "@/app/api/v1/academics/points/decide/route";
import { GET as missingDoor } from "@/app/api/v1/academics/registration/missing/route";
import { academicsStructure, listOfferings, readPassingRules, saveAttainmentRules, saveCourse, saveOffering, saveScheme, saveTerm, structureForPhones } from "@/lib/academics";
import { claimPoints, decidePoints, myPoints, pointClaims, pointTotals, withdrawPoints } from "@/lib/activity-points";
import { listTracks, saveTrack, setTrackCourse, setTrackState, trackDesk } from "@/lib/academics-tracks";
import { creditHeadsView, creditsUnderHeads, outsideCourses, saveCourseHeads, setRegistrationHead } from "@/lib/academics-credits";
import { studentAcademics } from "@/lib/academics-homes";
import { courseHours } from "@/lib/academics-hours";
import { carryRegistrations, notRegistered, registrationView, saveRegistration, withdrawCourse } from "@/lib/academics-registration";
import { creditsForPhones, creditTenthsOf, readPrescribedHours } from "@/lib/academics-rules";
import { assertProgrammeFinished, completionState } from "@/lib/college-records";
import { coursesOf, termCourses } from "@/lib/exam-cell-academics";
import { averageOfSemesters, buildConvocation, issueDocument, programmeCompletion } from "@/lib/exam-cell-after";
import { publishRun, runResults } from "@/lib/exam-cell-marks";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

vi.stubGlobal("React", React);

let c: College;
let admin: ActiveContext;
let n = 0;
const staff: Record<string, ActiveContext> = {};
const say = translator("en");

const newCourse = async (over: Record<string, unknown> = {}) => (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZZH${(n += 1)}${c.suffix}`, name: `ZZ Course ${n}`, semester: 2, creditsL: 1, creditsP: 1, ...over }, select: { id: true } })).id;
/** The course's form as the office's page sends it. */
async function form(id: string | null, over: Record<string, string> = {}): Promise<FormData> {
  const k = id ? (await academicsStructure(admin)).courses.find((x) => x.id === id)! : null;
  const { courseVersion } = await import("@/lib/academics");
  const f = new FormData();
  const values: Record<string, string> = {
    schemeId: k?.schemeId ?? c.schemeId, code: k?.code ?? `ZZN${(n += 1)}${c.suffix}`, name: k?.name ?? "ZZ New course", semester: String(k?.semester ?? 2), creditsL: String(k?.creditsL ?? 1), creditsT: String(k?.creditsT ?? 0), creditsP: String(k?.creditsP ?? 1),
    creditsExact: k?.creditsTenths == null ? "" : String(k.creditsTenths / 10), hoursLECTURE: String(k?.hours?.LECTURE ?? ""), hoursTUTORIAL: String(k?.hours?.TUTORIAL ?? ""), hoursLAB: String(k?.hours?.LAB ?? ""), kind: k?.kind ?? "CORE", outcomes: "", ...(k ? { id: k.id, version: courseVersion(k) } : {}), ...over,
  };
  for (const [key, v] of Object.entries(values)) f.set(key, v);
  return f;
}
const post = async (id: string | null, over: Record<string, string> = {}) => saveCourseAction(FORM_IDLE, await form(id, over));
const read = (id: string) => db.course.findUniqueOrThrow({ where: { id } });

const HTML = (x: unknown) => renderToStaticMarkup(x as React.ReactElement).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

/** A whole page as the browser gets it, its words alone. */
const page = async (Page: (p: never) => Promise<unknown>, props: Record<string, unknown>) => {
  const { Writable } = await import("node:stream");
  const { renderToPipeableStream } = await import("react-dom/server");
  const { ToastProvider } = await import("@/components/ui/toast");
  const node = React.createElement(ToastProvider, null, (await Page(props as never)) as React.ReactNode);
  return new Promise<string>((done, fail) => {
    let html = "";
    const out = new Writable({ write(chunk, _e, next) { html += String(chunk); next(); } });
    out.on("finish", () => done(plain(html.replaceAll("&#x27;", "'").replaceAll("<!-- -->", ""))));
    const stream = renderToPipeableStream(node, { onAllReady: () => stream.pipe(out), onError: fail });
  });
};

/** A paper's words as they are printed. */
const printed = async (h: College, id: string, locale: "en" | "hi" | "mr" = "en") => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { renderExamDocumentPdf } = await import("@/lib/exam-cell-pdf");
  const { documentForPdf } = await import("@/lib/exam-cell-after");
  const pdf = await getDocument({ data: new Uint8Array(await renderExamDocumentPdf(await documentForPdf(h.ctx("ctrl"), id), translator(locale), "http://localhost")), verbosity: 0 }).promise;
  const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_x, k) => (await (await pdf.getPage(k + 1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ")));
  return pages.join(" ").replace(/\s+/g, " ");
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T06:30:00Z"));
  c = await makeCollege("GapCredits", { students: 2 });
  const membership = async (key: string, user: string, role: string) => {
    const id = (await db.membership.create({ data: { userId: user, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } })).id;
    staff[key] = { ...c.ctx("ctrl", "EXAM_CONTROLLER"), membershipId: id, role: role as never, user: { ...c.ctx("ctrl", "EXAM_CONTROLLER").user, id: user } } as ActiveContext;
  };
  await membership("ADMIN", c.user.ctrl2!, "ADMIN");
  await membership("FACULTY", c.user.dual!, "FACULTY");
  await membership("HOD", c.user.ctrl!, "HOD");
  await membership("OTHER", c.user.principal!, "FACULTY");
  staff.PRINCIPAL = c.ctx("principal");
  admin = staff.ADMIN!;
  await db.department.updateMany({ where: { schoolId: c.id }, data: { hodMembershipId: staff.HOD!.membershipId } });
}, 120_000);
beforeEach(() => {
  who.ctx = admin;
  who.locale = "en";
});
afterAll(async () => {
  vi.useRealTimers();
  if (c) await c.drop();
  await db.$disconnect();
}, 120_000);

describe("exact credits", () => {
  it("one reading: the exact figure, 0 too, else the three together; and a phone in use gets a whole number, never 0 for a course that carries credit", () => {
    expect([15, 5, 0, null].map((creditsTenths) => creditTenthsOf({ creditsL: 1, creditsT: 0, creditsP: 1, creditsTenths }))).toEqual([15, 5, 0, 20]);
    expect([0, 3, 5, 15, 24, 40].map(creditsForPhones)).toEqual([{ credits: 0 }, { credits: 1, creditsTenths: 3 }, { credits: 1, creditsTenths: 5 }, { credits: 2, creditsTenths: 15 }, { credits: 2, creditsTenths: 24 }, { credits: 4 }]);
    expect([null, "{}", "no", "[1]", '{"LECTURE":-3}', '{"LECTURE":45,"LAB":30}'].map((x) => readPrescribedHours(x))).toEqual([null, null, null, null, null, { LECTURE: 45, LAB: 30 }]);
  });

  it("the office types 1.5 on the course; the structure, an offering and the exam cell read it, and an older phone 2", async () => {
    expect(await post(null, { code: `ZZHALF${c.suffix}`, creditsExact: "1.5" })).toMatchObject({ ok: true });
    const row = await db.course.findFirstOrThrow({ where: { schoolId: c.id, code: `ZZHALF${c.suffix}` } });
    expect(row).toMatchObject({ creditsL: 1, creditsP: 1, creditsTenths: 15 });
    const read = academicsStructureSchema.parse(structureForPhones(await academicsStructure(admin))).courses.find((k) => k.id === row.id)!;
    expect(read).toMatchObject({ credits: 2, creditsTenths: 15, noCredit: false });
    expect((await coursesOf(c.id, [row.id])).get(row.id)!.creditsTenths).toBe(15);
    const offering = await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: row.id }, select: { id: true } });
    expect((await termCourses(c.id, c.term)).find((k) => k.courseId === row.id)!.creditsTenths).toBe(15);
    const offerings = (await listOfferings(admin, { termId: c.term })).offerings;
    expect(offeringSchema.parse(offerings.find((o) => o.id === offering.id)!)).toMatchObject({ credits: 2, creditsTenths: 15 });
    // A course of whole credits is answered as before, with no figure beside it.
    expect(offerings.find((o) => o.id === c.o1)).toMatchObject({ credits: 3 });
    expect(offerings.find((o) => o.id === c.o1)).not.toHaveProperty("creditsTenths");
    // The page says the exact figure, and the box holds it.
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    const html = HTML(await ProgrammesPage({ searchParams: Promise.resolve({ edit: row.id }) }));
    expect(plain(html)).toContain("1.5 (1+0+1)");
    expect(html).toMatch(/<input[^>]*name="creditsExact"[^>]*value="1.5"/);
    await db.courseOffering.delete({ where: { id: offering.id } });
  });

  it("0.5 with three noughts is a course with credit; 0 is one without, whatever the three say; an empty box adds the three", async () => {
    const id = await newCourse();
    expect(await post(id, { creditsL: "0", creditsP: "0", creditsExact: "0.5" })).toMatchObject({ ok: true });
    const structure = async () => (await academicsStructure(admin)).courses.find((k) => k.id === id)!;
    expect(await structure()).toMatchObject({ credits: 1, creditsTenths: 5, noCredit: false });
    // A save that leaves the figure out, as the course's table of marks and an older caller do, keeps it.
    const marks = new FormData();
    marks.set("courseId", id);
    marks.set("how", "SCHEME");
    expect(await saveCourseMarksAction(FORM_IDLE, marks)).toMatchObject({ ok: true });
    expect(await structure()).toMatchObject({ creditsTenths: 5, noCredit: false });
    expect(await post(id, { creditsL: "0", creditsP: "2", creditsExact: "0" })).toMatchObject({ ok: true });
    expect(await structure()).toMatchObject({ credits: 0, creditsTenths: 0, noCredit: true });
    expect(await post(id, { creditsL: "0", creditsP: "2", creditsExact: "" })).toMatchObject({ ok: true });
    expect(await structure()).toMatchObject({ credits: 2, creditsTenths: null, noCredit: false });
    // Three noughts and nothing said is still asked about, and so is 0.5 with the tick that it carries none.
    expect(await post(id, { creditsL: "0", creditsP: "0", creditsExact: "" })).toMatchObject({ ok: false, message: say("academics.refuseNoCreditUnsaid"), field: "creditsL" });
    expect(await post(id, { creditsL: "0", creditsP: "0", creditsExact: "0.5", noCredit: "1" })).toMatchObject({ ok: false, message: say("academics.refuseNoCreditHours") });
    // One decimal is what is kept: 1.25 is refused at its box with what was typed.
    for (const wrong of ["1.25", "-1", "37", "a lot"]) expect(await post(id, { creditsExact: wrong }), wrong).toMatchObject({ ok: false, field: "creditsExact", values: expect.objectContaining({ creditsExact: wrong }) });
    expect((await structure()).creditsTenths).toBeNull();
  });

  it("two people with the course open: the second does not undo the first, and one save pressed twice is one save", async () => {
    const id = await newCourse();
    const [first, second] = [await form(id, { creditsExact: "1.5" }), await form(id, { name: "ZZ Another name" })];
    expect(await saveCourseAction(FORM_IDLE, first)).toMatchObject({ ok: true });
    expect(await saveCourseAction(FORM_IDLE, second)).toMatchObject({ ok: false, message: say("academics.refuseCourseChanged", { code: (await read(id)).code }), values: expect.objectContaining({ name: "ZZ Another name" }) });
    expect(await saveCourseAction(FORM_IDLE, first)).toMatchObject({ ok: true });
    expect(await read(id)).toMatchObject({ creditsTenths: 15, name: expect.not.stringContaining("Another") });
    const both = await Promise.all([form(id, { creditsExact: "2.5" }), form(id, { creditsExact: "3.5" })].map(async (f) => saveCourseAction(FORM_IDLE, await f)));
    expect(both.filter((x) => x.ok)).toHaveLength(1);
  });

  it("is the office's to write", async () => {
    const id = await newCourse();
    const k = await read(id);
    for (const role of ["PRINCIPAL", "HOD", "FACULTY", "STUDENT"]) expect(await refusalOf(saveCourse({ ...admin, role } as ActiveContext, courseSaveSchema.parse({ id, schemeId: k.schemeId, code: k.code, name: k.name, semester: 2, creditsL: 1, creditsT: 0, creditsP: 1, creditsTenths: 15, kind: "CORE", outcomes: [] }))), role).toMatchObject({ key: "access.wrongRoleForThisAction" });
    expect((await read(id)).creditsTenths).toBeNull();
  });

  it("registration counts them exactly: 4.5 is under a scheme that asks 5 and stands where it asks 4", async () => {
    const rules = JSON.parse((await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId } })).passingRules) as Record<string, unknown>;
    const band = (minTermCredits: number, maxTermCredits: number) => db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...rules, minTermCredits, maxTermCredits }) } });
    await db.studentProgramme.updateMany({ where: { studentMembershipId: c.students[0]! }, data: { semester: 5 } });
    await db.academicTerm.update({ where: { id: c.term }, data: { registrationClosesOn: "2026-10-31" } });
    const made = await Promise.all([15, 15, 15].map(async (creditsTenths) => (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: await newCourse({ semester: 5, kind: "ELECTIVE", creditsTenths }) }, select: { id: true } })).id));
    const student = c.ctx("s1");
    // By rounded credits the three are 6, inside both bands.
    await band(5, 30);
    expect(await refusalOf(saveRegistration(student, { termId: c.term, offeringIds: made }))).toMatchObject({ key: "academics.refuseUnderCredits", vars: { credits: 4.5, min: 5 } });
    await band(0, 4);
    expect(await refusalOf(saveRegistration(student, { termId: c.term, offeringIds: made }))).toMatchObject({ key: "academics.refuseOverCredits", vars: { credits: 4.5, max: 4 } });
    await band(4, 30);
    await saveRegistration(student, { termId: c.term, offeringIds: made });
    const view = registrationViewSchema.parse(await registrationView(student, { termId: c.term }));
    expect(view).toMatchObject({ chosenCredits: 5, chosenCreditsTenths: 45 });
    const { RegistrationForm } = await import("@/components/academics/registration-form");
    const words = plain(HTML(React.createElement(RegistrationForm, { t: say, view, action: async (before) => before })));
    expect(words).toContain(say("academics.creditsBand", { chosen: 4.5, min: 4, max: 30 }));
    expect(words).toContain(say("academics.creditsN", { n: 1.5 }));
    await db.courseOffering.deleteMany({ where: { id: { in: made } } });
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify(rules) } });
    await db.academicTerm.update({ where: { id: c.term }, data: { registrationClosesOn: "2026-07-15" } });
  });

  it("the average and the credits earned go by them; a draft made before they were put right is computed again, and a published result holds them", async () => {
    const session = await c.session("ZZ Half credits");
    await c.mark(session, c.c1, c.students[0]!, 60_000); // 20 + 60
    await c.mark(session, c.c2, c.students[0]!, 30_000); // 20 + 30
    for (const course of [c.c1, c.c2]) await c.mark(session, course, c.students[1]!, 45_000);
    const run = (await runResults(c.ctx("ctrl"), session)).id!;
    const whole = await db.termResult.findFirstOrThrow({ where: { runId: run, studentMembershipId: c.students[0]! } });
    expect(whole.creditsAttemptedTenths).toBe(70);
    // The first course is of 1.5 credits and not 3.
    expect(await post(c.c1, { creditsL: "2", creditsExact: "1.5" })).toMatchObject({ ok: true });
    expect(await refusalOf(publishRun(c.ctx("ctrl"), session, run))).toMatchObject({ key: "examCell.refuseRunStale", status: 409 });
    const again = (await runResults(c.ctx("ctrl"), session)).id!;
    const rows = await db.courseResult.findMany({ where: { runId: again, studentMembershipId: c.students[0]! }, select: { courseId: true, creditsTenths: true, pointsTenths: true } });
    const [a, b] = [c.c1, c.c2].map((id) => rows.find((r) => r.courseId === id)!);
    expect([a!.creditsTenths, b!.creditsTenths]).toEqual([15, 40]);
    const result = await db.termResult.findFirstOrThrow({ where: { runId: again, studentMembershipId: c.students[0]! } });
    expect(result.creditsAttemptedTenths).toBe(55);
    expect(result.sgpaHundredths).toBe(Math.round(((15 * a!.pointsTenths + 40 * b!.pointsTenths) / 55) * 10));
    expect(result.sgpaHundredths).not.toBe(whole.sgpaHundredths);
    await publishRun(c.ctx("ctrl"), session, again);
    expect((await db.creditPush.findFirstOrThrow({ where: { schoolId: c.id, studentMembershipId: c.students[0]! } })).creditsTenths).toBe(55);
    // Published: another figure is refused at its box, the same figure and the hours are not.
    expect(await post(c.c1, { creditsExact: "2.5" })).toMatchObject({ ok: false, field: "creditsExact", message: say("academics.refuseCoursePublished", { code: (await read(c.c1)).code }) });
    expect(await post(c.c1, { creditsExact: "" })).toMatchObject({ ok: false, field: "creditsExact" });
    expect(await post(c.c1, { creditsExact: "0" })).toMatchObject({ ok: false, field: "creditsExact", message: say("academics.refusePlanPublished", { code: (await read(c.c1)).code }) });
    expect(await post(c.c1, { hoursLECTURE: "45" })).toMatchObject({ ok: true });
    expect(await read(c.c1)).toMatchObject({ creditsTenths: 15, hoursJson: '{"LECTURE":45}' });
  });
});

describe("hours held against hours prescribed", () => {
  let division: { id: string; classId: string };
  let period: { id: string };
  let two: { id: string };
  let course: string;
  let offering: string;
  const slotOf: Record<string, string> = {};
  const batch: Record<string, string> = {};
  const part = (r: CourseHoursRow | undefined, kind: string) => r?.parts.find((p) => p.kind === kind);
  const mine = async (ctx = staff.FACULTY!) => (await courseHours(ctx, { offeringId: offering })).rows[0];
  /** A class on the register; marked unless said otherwise. */
  async function held(dateKey: string, kind: string, minutes: number, o: { batch?: string; marked?: boolean; cancelled?: boolean; slot?: string; of?: string } = {}) {
    const l = await db.lecture.create({ data: { schoolId: c.id, offeringId: o.of ?? offering, dateKey, startMinute: 600, endMinute: 600 + minutes, kind, labBatchId: o.batch ?? null, slotId: o.slot ?? null, ...(o.cancelled ? { cancelledAt: new Date() } : {}) }, select: { id: true } });
    if (o.marked !== false) await db.lectureAttendance.create({ data: { schoolId: c.id, lectureId: l.id, studentMembershipId: c.students[0]!, status: "ABSENT", markedByMembershipId: staff.FACULTY!.membershipId! } });
    return l;
  }

  beforeAll(async () => {
    await db.school.update({ where: { id: c.id }, data: { teachingDays: "1,2,3,4,5" } });
    const cls = await db.class.create({ data: { schoolId: c.id, name: "ZZ FE A", gradeLevel: "FE", joinCode: `ZZ${c.suffix}` }, select: { id: true } });
    division = await db.division.create({ data: { schoolId: c.id, classId: cls.id, programmeId: c.programmeId, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true, classId: true } });
    period = await db.timetablePeriod.create({ data: { schoolId: c.id, name: "ZZ 1", startMinute: 600, endMinute: 660, position: 1 }, select: { id: true } });
    two = await db.timetablePeriod.create({ data: { schoolId: c.id, name: "ZZ lab", startMinute: 660, endMinute: 780, position: 2 }, select: { id: true } });
    course = await newCourse();
    offering = (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: course, divisionId: division.id, facultyMembershipId: staff.FACULTY!.membershipId }, select: { id: true } })).id;
    for (const [i, name] of ["A1", "A2"].entries()) {
      batch[name] = (await db.labBatch.create({ data: { schoolId: c.id, divisionId: division.id, name }, select: { id: true } })).id;
      await db.labBatchMember.create({ data: { schoolId: c.id, batchId: batch[name]!, divisionId: division.id, studentMembershipId: c.students[i]!, fromKey: "2026-07-01" } });
    }
    // Monday and Tuesday an hour of lecture; Wednesday two hours of laboratory for each batch.
    for (const [key, weekday, periodId, kind, b] of [["mon", 1, period.id, "LECTURE", null], ["tue", 2, period.id, "LECTURE", null], ["wedA1", 3, two.id, "LAB", "A1"], ["wedA2", 3, two.id, "LAB", "A2"]] as const) slotOf[key] = (await db.offeringSlot.create({ data: { schoolId: c.id, offeringId: offering, weekday, periodId, kind, labBatchId: b ? batch[b]! : null }, select: { id: true } })).id;
  }, 60_000);

  it("a course with none prescribed is in no row and is counted; the office types them, and only whole hours over nought are taken", async () => {
    expect(await courseHours(staff.FACULTY!, { offeringId: offering })).toEqual({ termId: c.term, rows: [], notPrescribed: 1 });
    for (const wrong of ["0", "4.5", "3001", "x"]) expect(await post(course, { hoursLAB: wrong }), wrong).toMatchObject({ ok: false, field: "hoursLAB" });
    expect(await post(course, { hoursLECTURE: "45", hoursLAB: "30" })).toMatchObject({ ok: true });
    expect((await read(course)).hoursJson).toBe('{"LECTURE":45,"LAB":30}');
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    expect(plain(HTML(await ProgrammesPage({ searchParams: Promise.resolve({}) })))).toContain("Hours prescribed: Lecture 45 · Lab 30");
    // Emptied, they are taken back.
    expect(await post(course, { hoursLECTURE: "", hoursLAB: "" })).toMatchObject({ ok: true });
    expect((await read(course)).hoursJson).toBeNull();
    expect(await post(course, { hoursLECTURE: "45", hoursLAB: "30" })).toMatchObject({ ok: true });
  });

  it("before any class is marked nothing is held, and the timetable's days to the term's end are still to come", async () => {
    // From Tuesday 20 October to Monday 30 November: Mondays 26 Oct, 2, 9, 16, 23 and 30 Nov; Tuesdays 20, 27 Oct, 3, 10, 17, 24 Nov; Wednesdays 21, 28 Oct, 4, 11, 18, 25 Nov.
    const r = await mine();
    expect(part(r, "LECTURE")).toEqual({ kind: "LECTURE", prescribed: 45, held: 0, toCome: 12, short: 33 });
    expect(part(r, "LAB")).toEqual({ kind: "LAB", prescribed: 30, held: 0, toCome: 12, short: 18, batchName: "A1" });
    // A closed day is not to come; an examination week is on the calendar and closes nothing.
    const closed = await db.holiday.create({ data: { schoolId: c.id, name: "ZZ Diwali", kind: "HOLIDAY", startDateKey: "2026-11-09", endDateKey: "2026-11-10" }, select: { id: true } });
    expect(part(await mine(), "LECTURE")).toMatchObject({ toCome: 10, short: 35 });
    await db.holiday.delete({ where: { id: closed.id } });
  });

  it("held is the marked classes by the clock: a cancelled one, and one nobody marked, are not among them", async () => {
    await held("2026-07-06", "LECTURE", 60);
    await held("2026-07-07", "LECTURE", 50);
    await held("2026-07-13", "LECTURE", 60, { marked: false });
    await held("2026-07-14", "LECTURE", 60, { cancelled: true });
    // 110 minutes are 1.8 hours, not 2 classes; the missing is rounded up, so it never reads as less.
    expect(part(await mine(), "LECTURE")).toMatchObject({ held: 1.8, toCome: 12, short: 31.2 });
    // A tutorial is another kind, and none is prescribed.
    await held("2026-07-08", "TUTORIAL", 60);
    expect((await mine())!.parts.map((p) => p.kind)).toEqual(["LECTURE", "LAB"]);
  });

  it("a class of today or later: marked it is held and no longer to come, cancelled it is neither", async () => {
    await held("2026-10-20", "LECTURE", 60, { slot: slotOf.tue! });
    expect(part(await mine(), "LECTURE")).toMatchObject({ held: 2.8, toCome: 11, short: 31.2 });
    await held("2026-10-26", "LECTURE", 60, { slot: slotOf.mon!, cancelled: true });
    expect(part(await mine(), "LECTURE")).toMatchObject({ held: 2.8, toCome: 10, short: 32.2 });
    // Made ahead by a page somebody opened, and not marked yet: counted once.
    await held("2026-10-27", "LECTURE", 60, { slot: slotOf.tue!, marked: false });
    expect(part(await mine(), "LECTURE")).toMatchObject({ held: 2.8, toCome: 10, short: 32.2 });
  });

  it("a practical held batch by batch has the hours of the batch furthest behind, not both added", async () => {
    await held("2026-07-01", "LAB", 120, { batch: batch.A1! });
    await held("2026-07-08", "LAB", 120, { batch: batch.A1! });
    await held("2026-07-08", "LAB", 120, { batch: batch.A2! });
    expect(part(await mine(), "LAB")).toMatchObject({ held: 2, toCome: 12, short: 16, batchName: "A2" });
    // A practical of the whole division is every batch's.
    await held("2026-07-15", "LAB", 180);
    expect(part(await mine(), "LAB")).toMatchObject({ held: 5, short: 13, batchName: "A2" });
    // A batch emptied into the other one holds nobody back.
    await db.labBatchMember.updateMany({ where: { batchId: batch.A2! }, data: { untilKey: "2026-10-01" } });
    expect(part(await mine(), "LAB")).toMatchObject({ held: 7, short: 11, batchName: "A1" });
    await db.labBatchMember.updateMany({ where: { batchId: batch.A2! }, data: { untilKey: null } });
  });

  it("exactly enough is no shortage, and after the last day what is not held is missing", async () => {
    expect(await post(course, { hoursLECTURE: "12", hoursLAB: "" })).toMatchObject({ ok: true });
    expect(part(await mine(), "LECTURE")).toMatchObject({ held: 2.8, toCome: 10, short: 0 });
    expect(await post(course, { hoursLECTURE: "13" })).toMatchObject({ ok: true });
    expect(part(await mine(), "LECTURE")).toMatchObject({ short: 0.2 });
    vi.setSystemTime(new Date("2026-11-30T06:30:00Z"));
    expect(part(await mine(), "LECTURE")).toMatchObject({ toCome: 1, short: 9.2 });
    vi.setSystemTime(new Date("2026-12-01T06:30:00Z"));
    expect(part(await mine(), "LECTURE")).toMatchObject({ held: 2.8, toCome: 0, short: 10.2 });
    vi.setSystemTime(new Date("2026-10-20T06:30:00Z"));
    expect(await post(course, { hoursLECTURE: "45", hoursLAB: "30" })).toMatchObject({ ok: true });
  });

  it("the teacher reads their own courses, the head their department's, the office and the principal all; nobody else, and not another college", async () => {
    const idsOf = async (ctx: ActiveContext, q = {}) => (await courseHours(ctx, { termId: c.term, ...q })).rows.map((r) => r.offeringId);
    expect(await idsOf(staff.FACULTY!)).toEqual([offering]);
    expect(await idsOf(staff.OTHER!)).toEqual([]);
    expect(await idsOf(staff.OTHER!, { offeringId: offering })).toEqual([]);
    // The fixture's own first course was given 45 hours above, and is taught by nobody yet.
    for (const key of ["HOD", "ADMIN", "PRINCIPAL"]) expect((await idsOf(staff[key]!)).sort(), key).toEqual([offering, c.o1].sort());
    await db.department.updateMany({ where: { schoolId: c.id }, data: { hodMembershipId: null } });
    expect(await idsOf(staff.HOD!)).toEqual([]);
    // A course the head teaches in a department they do not head: they read it as its teacher.
    await db.courseOffering.update({ where: { id: c.o1 }, data: { facultyMembershipId: staff.HOD!.membershipId } });
    expect(await idsOf(staff.HOD!, { offeringId: c.o1 })).toEqual([c.o1]);
    expect(await idsOf(staff.HOD!, { offeringId: offering })).toEqual([]);
    await db.courseOffering.update({ where: { id: c.o1 }, data: { facultyMembershipId: null } });
    await db.department.updateMany({ where: { schoolId: c.id }, data: { hodMembershipId: staff.HOD!.membershipId } });
    for (const role of ["STUDENT", "PARENT", "ACCOUNTANT"]) expect(await refusalOf(courseHours({ ...admin, role } as ActiveContext, {})), role).toMatchObject({ key: "access.wrongRoleForThisAction" });
    const other = await makeCollege("GapCreditsB", { students: 0 });
    try {
      const theirs = { ...other.ctx("principal") };
      expect(await courseHours(theirs, { termId: c.term })).toEqual({ termId: null, rows: [], notPrescribed: 0 });
      expect((await courseHours(theirs, { offeringId: offering })).rows).toEqual([]);
    } finally {
      await other.drop();
    }
  });

  it("the door answers it, and with shortOnly the furthest behind first", async () => {
    who.ctx = staff.HOD;
    const ask = async (q: string) => courseHoursSchema.parse(await (await hoursDoor(new Request(`http://localhost/api/v1/academics/hours${q}`))).json());
    // 45 lectures of c1 with nothing on the timetable are further behind than this course's 32.2 and 13.
    const all = await ask("?shortOnly=1");
    expect(all.rows.map((r) => [r.offeringId, r.parts.reduce((x, p) => x + p.short, 0)])).toEqual([[offering, 45.2], [c.o1, 45]]);
    await db.course.update({ where: { id: c.c1 }, data: { hoursJson: '{"LECTURE":60}' } });
    expect((await ask("?shortOnly=1")).rows.map((r) => r.offeringId)).toEqual([c.o1, offering]);
    await db.course.update({ where: { id: c.c1 }, data: { hoursJson: null } });
    expect(await ask("")).toMatchObject({ rows: [{ offeringId: offering, divisionName: "ZZ FE A", facultyName: "ZZ TACEC dual" }], notPrescribed: 2 });
    expect((await hoursDoor(new Request("http://localhost/api/v1/academics/hours?shortOnly=yes"))).status).toBe(422);
  });

  it("each reads it on their own page, in three languages; a head whose college prescribes none sees no card", async () => {
    const { default: Attendance } = await import("@/app/(app)/admin/academics/attendance/page");
    const { default: Hod } = await import("@/app/(app)/hod/page");
    const { default: Offering } = await import("@/app/(app)/faculty/offerings/[offeringId]/page");
    const { CourseHoursCard } = await import("@/components/academics/course-hours");
    const hours = await courseHours(admin, { termId: c.term });
    for (const locale of ["en", "hi", "mr"] as const) {
      const t = translator(locale);
      const words = plain(HTML(React.createElement(CourseHoursCard, { t, hours, streams: [], all: false, other: "/x", office: "write" })));
      for (const s of [t("academics.hoursShortTitle"), t("academics.hoursN", { n: 32.2 }), t("academics.hoursNotPrescribed", { n: 2 }), t("streamRecords.batchN", { name: "A2" })]) expect(words).toContain(s);
    }
    who.ctx = admin;
    expect(await page(Attendance as never, { searchParams: Promise.resolve({}) })).toMatch(/Courses that will fall short of their hours.*32\.2 hours.*2 courses of this term have no prescribed hours/);
    expect(await page(Attendance as never, { searchParams: Promise.resolve({ hours: "all" }) })).toContain(say("academics.hoursShowShort"));
    who.ctx = staff.HOD;
    expect(await page(Hod as never, { searchParams: Promise.resolve({}) })).toMatch(/Courses that will fall short of their hours.*32\.2 hours/);
    who.ctx = staff.FACULTY;
    expect(await page(Offering as never, { params: Promise.resolve({ offeringId: offering }), searchParams: Promise.resolve({ tab: "attendance" }) })).toMatch(/Hours held and hours prescribed.*32\.2 hours/);
    const kept = (await read(course)).hoursJson;
    await db.course.update({ where: { id: course }, data: { hoursJson: null } });
    who.ctx = staff.HOD;
    expect(await page(Hod as never, { searchParams: Promise.resolve({}) })).not.toContain("prescribed hours");
    who.ctx = admin;
    expect(await page(Attendance as never, { searchParams: Promise.resolve({}) })).toContain(say("academics.hoursNone"));
    await db.course.update({ where: { id: course }, data: { hoursJson: kept } });
  });
});

describe("credits by head (ACAD-03)", () => {
  /** An autonomous college whose scheme asks 7 credits: c1 of 3 and c2 of 4, both passed by the first two students. */
  let h: College;
  let office: ActiveContext;
  let extra: string;
  const as = (role: string, base = h.ctx("ctrl2")) => ({ ...base, role }) as ActiveContext;
  const save = (input: Partial<Parameters<typeof saveCourseHeads>[1]>) => saveCourseHeads(office, { schemeId: h.schemeId, courses: [], ...input });
  const headsOf = async () => Object.fromEntries((await db.course.findMany({ where: { schemeId: h.schemeId }, orderBy: { code: "asc" }, select: { id: true, creditHead: true } })).map((k) => [k.id, k.creditHead]));
  const least = async () => readPassingRules((await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId } })).passingRules).headMinimums?.heads;
  const degree = (s: number) => issueDocument(h.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: h.students[s]! });
  const mine = async (s: number) => studentAcademicsSchema.parse(await studentAcademics(h.ctx(`s${s + 1}`))).creditHeads;
  const listed = async () => {
    await buildConvocation(h.ctx("ctrl"), { year: 2026, finalize: false });
    return (await db.convocation.findFirstOrThrow({ where: { schoolId: h.id, year: 2026 } })).listJson;
  };

  beforeAll(async () => {
    h = await makeCollege("GapHeads", { autonomous: true, students: 3, totalCredits: 7 });
    const id = (await db.membership.create({ data: { userId: h.user.ctrl2!, schoolId: h.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
    office = { ...as("ADMIN"), membershipId: id };
    const session = await h.session("ZZ Heads", { students: h.students.slice(0, 2) });
    for (const s of h.students.slice(0, 2)) for (const k of [h.c1, h.c2]) await h.mark(session, k, s, 50_000);
    await publishRun(h.ctx("ctrl"), session, (await runResults(h.ctx("ctrl"), session)).id!);
    extra = (await db.course.create({ data: { schoolId: h.id, schemeId: h.schemeId, code: `ZCZ${h.suffix}`, name: "ZZ Pottery", semester: 2, kind: "ELECTIVE", creditsL: 2 }, select: { id: true } })).id;
  }, 120_000);
  afterAll(async () => {
    if (h) await h.drop();
  }, 120_000);

  it("a head's code is in one list alone; each has its name in three languages", () => {
    expect(new Set(CREDIT_HEADS).size).toBe(Object.values(CREDIT_HEAD_LISTS).flat().length);
    expect(CREDIT_HEAD_LISTS.MAHARASHTRA).toHaveLength(6);
    for (const [list, heads] of Object.entries(CREDIT_HEAD_LISTS)) for (const head of heads) {
      expect(listOfCreditHead(head)).toBe(list);
      for (const locale of ["en", "hi", "mr"] as const) expect(translator(locale)(`academics.head${head}` as never)).not.toContain("academics.");
    }
    expect(listOfCreditHead("CORE")).toBeNull();
  });

  it("until a scheme has figures nothing is refused, and the student's page is as it was", async () => {
    expect(await programmeCompletion(h.id, h.students[0]!)).toMatchObject({ finished: true, earned: 7, needed: 7, heads: [] });
    expect(await mine(0)).toBeUndefined();
    // Heads with no figures ask nothing either: the student reads them, and is finished.
    await save({ courses: [{ courseId: h.c1, head: "UGC_MAJOR" }] });
    expect(await programmeCompletion(h.id, h.students[0]!)).toMatchObject({ finished: true, heads: [] });
    expect(await mine(0)).toMatchObject({ hasResult: true, noHeadTenths: 40, rows: expect.arrayContaining([{ head: "UGC_MAJOR", earnedTenths: 30, leastTenths: null }]) });
    expect((await degree(1)).ok).toBe(true);
    await save({ courses: [{ courseId: h.c1, head: null }] });
    expect(await mine(0)).toBeUndefined();
  });

  it("the office sets many courses and the least credits in one form; a second save over it is refused, the same one sent twice is not", async () => {
    who.ctx = office;
    const view = (await creditHeadsView(office, { list: "UGC" })).scheme!;
    const f = new FormData();
    for (const [k, v] of Object.entries({ schemeId: h.schemeId, version: view.version, [`head-${h.c1}`]: "UGC_MAJOR", [`head-${h.c2}`]: "UGC_SKILL", [`head-${extra}`]: "", "least-UGC_MAJOR": "3", "least-UGC_SKILL": "4.5", "least-UGC_MINOR": "", "least-UGC_VALUE": "0" })) f.set(k, v);
    expect(await saveCourseHeadsAction(FORM_IDLE, f)).toMatchObject({ ok: true });
    expect(await headsOf()).toEqual({ [h.c1]: "UGC_MAJOR", [h.c2]: "UGC_SKILL", [extra]: null });
    expect(await least()).toEqual({ UGC_MAJOR: 30, UGC_SKILL: 45 });
    expect(await saveCourseHeadsAction(FORM_IDLE, f)).toMatchObject({ ok: true });
    expect(await db.auditLog.count({ where: { schoolId: h.id, action: "academics.course.heads", meta: { contains: "UGC_SKILL" } } })).toBe(1);
    // Somebody else's page, opened before that save.
    f.set("least-UGC_SKILL", "9");
    const stale = await saveCourseHeadsAction(FORM_IDLE, f);
    expect(stale).toMatchObject({ ok: false, message: say("academics.refuseHeadsChanged") });
    // A second decimal, and a figure past any scheme, are refused at their own box.
    f.set("version", (await creditHeadsView(office, {})).scheme!.version);
    for (const typed of ["4.55", "401", "-1"]) {
      f.set("least-UGC_SKILL", typed);
      expect(await saveCourseHeadsAction(FORM_IDLE, f), typed).toMatchObject({ ok: false, field: "least-UGC_SKILL" });
    }
    expect(await least()).toEqual({ UGC_MAJOR: 30, UGC_SKILL: 45 });
  });

  it("the heads of one scheme are of one list; another college's course, and other people, are refused", async () => {
    expect(await refusalOf(save({ courses: [{ courseId: extra, head: "MH_OPEN" }] }))).toMatchObject({ key: "academics.refuseHeadLists", status: 422 });
    expect(await refusalOf(save({ least: { AICTE_CORE: 10 } }))).toMatchObject({ key: "academics.refuseHeadLists" });
    expect(await refusalOf(save({ courses: [{ courseId: c.c1, head: "UGC_MAJOR" }] }))).toMatchObject({ key: "academics.refuseHeadsChanged" });
    expect(await refusalOf(saveCourseHeads(admin, { schemeId: h.schemeId, courses: [] }))).toMatchObject({ key: "access.entryNotFound" });
    expect(await refusalOf(creditHeadsView(admin, { schemeId: h.schemeId }))).toMatchObject({ key: "access.entryNotFound" });
    for (const role of ["PRINCIPAL", "HOD", "FACULTY", "STUDENT"]) expect(await refusalOf(saveCourseHeads({ ...office, role } as ActiveContext, { schemeId: h.schemeId, courses: [] })), role).toMatchObject({ key: "access.wrongRoleForThisAction" });
    for (const role of ["HOD", "FACULTY", "STUDENT"]) expect(await refusalOf(creditHeadsView({ ...office, role } as ActiveContext, {})), role).toMatchObject({ key: "access.wrongRoleForThisAction" });
    expect((await read(c.c1)).creditHead).toBeNull();
    // Another list for the whole scheme, in one save, goes through; and back.
    const all = (heads: [string, string | null][]) => heads.map(([courseId, head]) => ({ courseId, head: head as never }));
    await save({ courses: all([[h.c1, "MH_MAJOR"], [h.c2, "MH_SKILL"]]), least: { MH_MAJOR: 30 } });
    expect((await creditHeadsView(office, {})).scheme).toMatchObject({ used: "MAHARASHTRA", list: "MAHARASHTRA", least: { MH_MAJOR: 30 } });
    await save({ courses: all([[h.c1, "UGC_MAJOR"], [h.c2, "UGC_SKILL"]]), least: { UGC_MAJOR: 30, UGC_SKILL: 45 } });
  });

  it("a save of the scheme, by a form or a caller that never heard of heads, keeps the figures; so does the attainment's", async () => {
    const ask = { UGC_MAJOR: 30, UGC_SKILL: 45 };
    const row = await db.scheme.create({ data: { schoolId: h.id, programmeId: h.programmeId, name: "ZZ Later scheme", effectiveYear: 2027 } });
    await saveCourseHeads(office, { schemeId: row.id, courses: [], least: ask });
    const kept = async () => readPassingRules((await db.scheme.findUniqueOrThrow({ where: { id: row.id } })).passingRules);
    // What the office has not typed is still not typed: the least credits alone make no pass rules.
    expect(await kept()).toEqual({ ...readPassingRules("{}"), headMinimums: { heads: ask } });
    const input = schemeSaveSchema.parse({ id: row.id, programmeId: h.programmeId, name: row.name, effectiveYear: 2027, gradingTable: [{ grade: "P", points: 4, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }], passingRules: { ...(await kept()), totalCredits: 130, headMinimums: { heads: {} } } });
    expect(input.passingRules).not.toHaveProperty("headMinimums");
    await saveScheme(office, input);
    expect(await kept()).toMatchObject({ totalCredits: 130, headMinimums: { heads: ask } });
    await saveAttainmentRules(office, row.id, { finalPercent: 60, targetPercent: 55, level3: 70, level2: 60, level1: 50, surveyPercent: 20 });
    expect(await kept()).toMatchObject({ totalCredits: 130, attainment: { targetPercent: 55 }, headMinimums: { heads: ask } });
    // And the heads' own save leaves the rest of the rules.
    await saveCourseHeads(office, { schemeId: row.id, courses: [], least: {} });
    expect(await kept()).toMatchObject({ totalCredits: 130, attainment: { targetPercent: 55 } });
    expect(await kept()).not.toHaveProperty("headMinimums");
    await db.scheme.delete({ where: { id: row.id } });
    // Rules this version cannot read keep them too.
    expect(readPassingRules('{"minPercentPerCourse":"?","headMinimums":{"heads":{"UGC_MAJOR":30}}}').headMinimums).toEqual({ heads: { UGC_MAJOR: 30 } });
    expect(passingRulesSchema.safeParse({ ...readPassingRules("{}"), headMinimums: { heads: { NOT_A_HEAD: 10 } } }).success).toBe(false);
  });

  it("with the total earned and one head short, the degree, both certificates and the convocation list wait, and say which; exactly on the figure passes", async () => {
    const s = h.students[0]!;
    // 3 + 4 credits of the 7 asked, 4 of the 4.5 under skill.
    const words = "Skill enhancement: 4 of 4.5";
    expect(await refusalOf(degree(0))).toEqual({ key: "examCell.refuseDegreeHeads", status: 409, vars: { heads: words } });
    expect(await programmeCompletion(h.id, s)).toMatchObject({ finished: false, earned: 7, needed: 7, heads: [{ head: "UGC_SKILL", earnedTenths: 40, leastTenths: 45 }] });
    expect(await completionState(h.id, s, "COURSE_COMPLETION")).toMatchObject({ heads: [{ head: "UGC_SKILL" }] });
    for (const kind of ["COURSE_COMPLETION", "PROVISIONAL"]) expect(await refusalOf(assertProgrammeFinished(h.id, s, kind)), kind).toMatchObject({ key: expect.stringMatching(/^certificates\.refuse(EarlierTerms)?Heads$/), vars: { heads: words } });
    expect(await listed()).not.toContain(s);
    // A course whose head was taken away is said, as giving it back may be all that is missing.
    await save({ courses: [{ courseId: h.c2, head: null }] });
    expect(await refusalOf(degree(0))).toMatchObject({ vars: { heads: "Skill enhancement: 0 of 4.5; credits of courses with no head: 4" } });
    await save({ courses: [{ courseId: h.c2, head: "UGC_SKILL" }], least: { UGC_MAJOR: 30, UGC_SKILL: 40 } });
    expect(await programmeCompletion(h.id, s)).toMatchObject({ finished: true, heads: [] });
    expect((await completionState(h.id, s, "COURSE_COMPLETION")).state).toBe("FINE");
    expect(await listed()).toContain(s);
    // Short of the total: the total is said, as before.
    await db.scheme.update({ where: { id: h.schemeId }, data: { passingRules: (await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId } })).passingRules.replace('"totalCredits":7', '"totalCredits":8') } });
    expect(await refusalOf(degree(0))).toMatchObject({ key: "examCell.refuseDegreeCredits", vars: { earned: 7, needed: 8 } });
    await db.scheme.update({ where: { id: h.schemeId }, data: { passingRules: (await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId } })).passingRules.replace('"totalCredits":8', '"totalCredits":7') } });
  });

  it("an internship's credits stand under the list's own head; a course counts under the head this student registered it for", async () => {
    const s = h.students[0]!;
    await save({ least: { UGC_MAJOR: 30, UGC_SKILL: 40, UGC_INTERNSHIP: 20 } });
    expect(await refusalOf(degree(0))).toMatchObject({ vars: { heads: "Summer internship: 0 of 2" } });
    const intern = await db.internship.create({ data: { schoolId: h.id, studentMembershipId: s, kind: "INDUSTRY", companyName: "ZZ Works", supervisorName: "ZZ Guide", windowSemester: 1, fromKey: "2026-05-01", toKey: "2026-06-15", hours: 90, status: "CREDITED", credits: 2, creditedAt: new Date() }, select: { id: true } });
    expect(await programmeCompletion(h.id, s)).toMatchObject({ finished: true, heads: [] });
    expect((await mine(0))!.rows.find((r) => r.head === "UGC_INTERNSHIP")).toEqual({ head: "UGC_INTERNSHIP", earnedTenths: 20, leastTenths: 20 });
    // The same course as this student's minor.
    const reg = await db.courseRegistration.create({ data: { schoolId: h.id, studentMembershipId: s, offeringId: h.o2, termId: h.term, kind: "MINOR", creditHead: "UGC_MINOR" }, select: { id: true } });
    expect((await mine(0))!.rows.filter((r) => r.earnedTenths).map((r) => [r.head, r.earnedTenths])).toEqual([["UGC_MAJOR", 30], ["UGC_MINOR", 40], ["UGC_INTERNSHIP", 20]]);
    await db.courseRegistration.update({ where: { id: reg.id }, data: { status: "DROPPED" } });
    expect((await mine(0))!.rows.filter((r) => r.earnedTenths).map((r) => r.head)).toEqual(["UGC_MAJOR", "UGC_SKILL", "UGC_INTERNSHIP"]);
    await db.courseRegistration.delete({ where: { id: reg.id } });
    await db.internship.delete({ where: { id: intern.id } });
    await save({ least: { UGC_MAJOR: 30, UGC_SKILL: 40 } });
  });

  it("the student reads each head beside its least, and before any result no nought", async () => {
    const { default: Mine } = await import("@/app/(app)/student/academics/page");
    who.ctx = h.ctx("s1");
    const first = await page(Mine as never, { searchParams: Promise.resolve({}) });
    expect(first).toMatch(/My credits by head.*Major 3 3 Reached.*Skill enhancement 4 4 Reached/);
    who.ctx = h.ctx("s3");
    const none = await page(Mine as never, { searchParams: Promise.resolve({}) });
    expect(none).toContain(say("academics.headsNoResult"));
    expect(none).toMatch(/Major — 3 Minor — — /);
    expect(await mine(2)).toMatchObject({ hasResult: false });
  });

  it("the office's page, the principal's, and the printed table with what each head stands for", async () => {
    await save({ courses: [{ courseId: extra, head: "UGC_VALUE" }], least: { UGC_MAJOR: 30, UGC_SKILL: 40, UGC_VALUE: 60 } });
    await db.course.update({ where: { id: h.c1 }, data: { hoursJson: '{"LECTURE":45}' } });
    const { default: Credits } = await import("@/app/(app)/admin/academics/credits/page");
    const { default: Print } = await import("@/app/(app)/admin/academics/credits/print/page");
    const q = (over: Record<string, string> = {}) => ({ searchParams: Promise.resolve({ scheme: h.schemeId, ...over }) });
    who.ctx = office;
    const view = await page(Credits as never, q());
    expect(view).toContain("no student can reach it: Value-added courses.");
    expect(view).toContain(say("academics.headsSave"));
    expect(await page(Credits as never, q({ list: "AICTE" }))).toContain("This scheme now uses the list “National framework (UGC)”");
    who.ctx = { ...h.ctx("principal") };
    const reads = await page(Credits as never, q());
    expect(reads).not.toContain(say("academics.headsSave"));
    expect(reads).toContain("ZZ Pottery 2 2 Elective Value-added courses");
    // 3 + 4 of the core courses and the 6 asked of the electives: 13 counted.
    const sheet = await page(Print as never, q());
    expect(sheet).toMatch(/Major 1 3 0 3 3 23\.1% 45 .*Skill enhancement 1 4 0 4 4 30\.8% — 1 core course has no hours typed Value-added courses 1 0 2 6 6 46\.2% — .*Total 3 7 2 13 13 100% 45/);
    expect(sheet).toContain("Credits the scheme asks for the programme: 7.");
    const { default: Programmes } = await import("@/app/(app)/admin/academics/programmes/page");
    who.ctx = office;
    expect(HTML(await Programmes({ searchParams: Promise.resolve({}) }))).toContain(`/admin/academics/credits?scheme=${h.schemeId}`);
  });

  it("the engineering report of a department and of a course each carry the table; a scheme with no heads has none", async () => {
    const { councilDocument } = await import("@/lib/council-filings");
    const { keepNba, nbaPaperOf } = await import("@/lib/nba-paper");
    const { departmentId } = await db.programme.findUniqueOrThrow({ where: { id: h.programmeId }, select: { departmentId: true } });
    await db.school.update({ where: { id: h.id }, data: { streamsJson: JSON.stringify(["ENGINEERING"]) } });
    await db.programme.update({ where: { id: h.programmeId }, data: { regulator: "AICTE", stream: "ENGINEERING" } });
    const NAME = "Credits of the scheme by head";
    const former = (await councilDocument(h.id, "NBA_SAR", 2026, departmentId)).document.sections.find((x) => x.heading?.startsWith(NAME));
    expect(former?.table?.rows).toContainEqual(["Major", 1, 3, 3, 3, "23.1%", "45"]);
    await db.nbaReport.create({ data: { schoolId: h.id, year: 2026, scopeKey: h.programmeId, programmeId: h.programmeId, format: "TIER2_2025" } });
    const { kept } = await keepNba(h.id, h.programmeId, 2026);
    expect(nbaPaperOf(kept).document.sections.find((x) => x.heading?.startsWith(NAME))?.table).toEqual(former!.table);
    // A paper sent before the heads were kept is made again as it was.
    const { creditHeads, ...before } = kept;
    expect(creditHeads).toHaveLength(1);
    expect(nbaPaperOf(before).document.sections.some((x) => x.heading?.startsWith(NAME))).toBe(false);
    const { headTablesTaught } = await import("@/lib/academics-credits");
    expect(await headTablesTaught(c.id, [c.programmeId], { from: "2026-06-01", to: "2027-05-31" })).toEqual([]);
  });

  it("a student moved to another division keeps the head and the track of each course carried with them", async () => {
    const division = async (name: string) => {
      const cls = await db.class.create({ data: { schoolId: h.id, name, gradeLevel: "FE", joinCode: `${name}${h.suffix}` }, select: { id: true } });
      return (await db.division.create({ data: { schoolId: h.id, classId: cls.id, programmeId: h.programmeId, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
    };
    const [from, to] = [await division("ZZ A"), await division("ZZ B")];
    const s = h.students[2]!;
    const offer = async (divisionId: string) => (await db.courseOffering.create({ data: { schoolId: h.id, termId: h.term, courseId: extra, divisionId }, select: { id: true } })).id;
    const [old, next] = [await offer(from), await offer(to)];
    const track = (await db.studentTrack.create({ data: { schoolId: h.id, studentMembershipId: s, programmeId: h.programmeId, kind: "MINOR", name: "ZZ Pottery", fromSemester: 1, creditsTenths: 180, createdByUserId: h.user.ctrl2! }, select: { id: true } })).id;
    await db.courseRegistration.create({ data: { schoolId: h.id, studentMembershipId: s, offeringId: old, termId: h.term, kind: "ELECTIVE", creditHead: "UGC_MINOR", trackId: track } });
    // A row dropped there before is taken up again, and with the new head.
    await db.courseRegistration.create({ data: { schoolId: h.id, studentMembershipId: s, offeringId: next, termId: h.term, kind: "ELECTIVE", status: "DROPPED" } });
    await db.$transaction((tx) => carryRegistrations(tx as never, { schoolId: h.id, userId: h.user.ctrl2!, timeZone: "Asia/Kolkata" }, s, to));
    expect(await db.courseRegistration.findFirstOrThrow({ where: { studentMembershipId: s, offeringId: next } })).toMatchObject({ status: "REGISTERED", creditHead: "UGC_MINOR", trackId: track });
  });

  it("the door: tenths in, how many courses changed out; a head no list has is refused", async () => {
    who.ctx = office;
    const ask = async (body: object) => headsDoor(new Request("http://localhost/api/v1/academics/courses/heads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    const done = await ask({ schemeId: h.schemeId, courses: [{ courseId: h.c1, head: "UGC_MINOR" }], least: {} });
    expect(await done.json()).toMatchObject({ count: 1 });
    expect(await least()).toBeUndefined();
    expect((await ask({ schemeId: h.schemeId, courses: [{ courseId: h.c1, head: "CORE" }] })).status).toBe(422);
    who.ctx = h.ctx("principal");
    expect((await ask({ schemeId: h.schemeId, courses: [] })).status).toBe(403);
    // The structure a phone reads carries the head, as text.
    expect(academicsStructureSchema.parse(structureForPhones(await academicsStructure(office))).courses.find((k) => k.id === h.c1)!.creditHead).toBe("UGC_MINOR");
  });
});

describe("courses opened to other programmes, a course to be passed first, and giving one up (ACAD-08)", () => {
  /**
   * The college of the fixture (programme P, semester 1, courses c1 and c2 of 3 and 4 credits) and a second programme Q
   * whose three students sit in semester 3, year 2: one core course of 4 credits, one elective of 2, 20 October in a term
   * whose registration is open to the 31st unless a case says otherwise.
   */
  let h: College;
  let office: ActiveContext;
  let q: { programme: string; scheme: string; core: string; elective: string };
  let physics: string;
  const students: string[] = [];
  const as = (role: string, membershipId: string, user: string) => ({ ...h.ctx("ctrl2"), role, membershipId, user: { ...h.ctx("ctrl2").user, id: user } }) as ActiveContext;
  const by = (n: number) => h.ctx(`s${n}`);
  const make = async (schemeId: string, over: Record<string, unknown>) => (await db.course.create({ data: { schoolId: h.id, schemeId, code: `ZZO${(n += 1)}${h.suffix}`, name: `ZZ Open ${n}`, semester: 1, creditsL: 2, ...over } as never, select: { id: true } })).id;
  const offer = async (courseId: string, open?: object | null, over: Record<string, unknown> = {}) => (await db.courseOffering.create({ data: { schoolId: h.id, termId: h.term, courseId, ...(open ? { openToJson: JSON.stringify(open) } : {}), ...over }, select: { id: true } })).id;
  const days = (registrationClosesOn: string, withdrawBy: string | null = null) => db.academicTerm.update({ where: { id: h.term }, data: { registrationOpensOn: "2026-07-01", registrationClosesOn, withdrawBy } });
  const reg = (offeringId: string, s: number) => db.courseRegistration.findUnique({ where: { offeringId_studentMembershipId: { offeringId, studentMembershipId: h.students[s - 1]! } } });
  const view = async (s: number) => registrationViewSchema.parse(await registrationView(by(s), { termId: h.term }));
  const take = (s: number, ...offeringIds: string[]) => saveRegistration(by(s), { termId: h.term, offeringIds });
  const words = async (v: Awaited<ReturnType<typeof view>>, office = false) => {
    const { RegistrationForm } = await import("@/components/academics/registration-form");
    return HTML(React.createElement(RegistrationForm, { t: say, view: v, action: async (before) => before, withdraw: async () => undefined, office }));
  };

  beforeAll(async () => {
    h = await makeCollege("GapOpen", { autonomous: true, students: 5, totalCredits: 20 });
    office = as("ADMIN", (await db.membership.create({ data: { userId: h.user.ctrl2!, schoolId: h.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id, h.user.ctrl2!);
    const p = await db.programme.findUniqueOrThrow({ where: { id: h.programmeId } });
    const rules = (await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId } })).passingRules;
    await db.scheme.update({ where: { id: h.schemeId }, data: { passingRules: JSON.stringify({ ...JSON.parse(rules), minTermCredits: 0, maxTermCredits: 26 }) } });
    const programme = (await db.programme.create({ data: { schoolId: h.id, departmentId: p.departmentId, code: `ZCQ${h.suffix}`, name: "ZZ BCom", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
    const scheme = (await db.scheme.create({ data: { schoolId: h.id, programmeId: programme, name: "ZZ Commerce scheme", effectiveYear: 2024, passingRules: JSON.stringify({ ...JSON.parse(rules), minTermCredits: 6, maxTermCredits: 8 }), gradingTable: (await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId } })).gradingTable }, select: { id: true } })).id;
    q = { programme, scheme, core: "", elective: "" };
    // Three students of commerce; students 4 and 5 stay in the first programme.
    students.push(...h.students.slice(0, 3));
    for (const s of h.students) await db.studentProgramme.upsert({ where: { studentMembershipId: s }, create: { schoolId: h.id, studentMembershipId: s, programmeId: h.programmeId, schemeId: h.schemeId, entryYear: 2026, yearOfStudy: 1, semester: 1 }, update: { status: "ACTIVE" } });
    await db.studentProgramme.updateMany({ where: { studentMembershipId: { in: students } }, data: { programmeId: programme, schemeId: scheme, yearOfStudy: 2, semester: 3, divisionId: null } });
    q.core = await offer(await make(scheme, { semester: 3, creditsL: 4 }));
    q.elective = await offer(await make(scheme, { semester: 3, kind: "ELECTIVE" }));
    physics = await make(h.schemeId, { name: "ZZ Physics for all", kind: "CORE", semester: 1, creditsL: 3 });
    await db.internalLock.deleteMany({ where: { schoolId: h.id } });
    await days("2026-10-31");
  }, 120_000);
  afterAll(async () => {
    if (h) await h.drop();
  }, 120_000);

  it("a course of another programme is offered only once it is opened to that programme and year, is written as an open elective, and its credits count in the term", async () => {
    const id = await offer(physics);
    expect((await view(1)).offerings.map((o) => o.offeringId).sort()).toEqual([q.core, q.elective].sort());
    expect(await refusalOf(take(1, id))).toMatchObject({ key: "academics.refuseNotYourOffering" });
    // Opened by the office's own form.
    who.ctx = office;
    const { saveOfferingAction } = await import("@/app/(app)/admin/academics/actions");
    const send = async (over: [string, string][]) => {
      const f = new FormData();
      for (const [k, v] of [["id", id], ["termId", h.term], ["courseId", physics], ["lectureHours", "3"], ["tutorialHours", "0"], ["practicalHours", "0"], ...over] as [string, string][]) f.append(k, v);
      return saveOfferingAction(FORM_IDLE, f);
    };
    expect(await send([["openToOthers", "1"], ["openProgramme", q.programme], ["openYear", "3"], ["openSeats", "2"]])).toMatchObject({ ok: true });
    expect((await view(1)).offerings.some((o) => o.offeringId === id), "year 3 alone").toBe(false);
    expect(await send([["openToOthers", "1"], ["openProgramme", q.programme], ["openYear", "2"], ["openSeats", "2"]])).toMatchObject({ ok: true });
    const row = (await view(1)).offerings.find((o) => o.offeringId === id)!;
    expect(row).toMatchObject({ kind: "OPEN", openFrom: expect.stringContaining("ZZ TACEC BSc"), required: false, chosen: false, seatsLeft: 2, credits: 3 });
    // 4 of the core and 3 of this; with the elective of 2 it is 9 of the 8 allowed.
    expect(await refusalOf(take(1, q.elective, id))).toMatchObject({ key: "academics.refuseOverCredits", vars: { credits: 9, max: 8 } });
    expect(await take(1, id)).toMatchObject({ chosenCredits: 7 });
    expect(await reg(id, 1)).toMatchObject({ kind: "OPEN", status: "REGISTERED" });
    // The first programme's own student has it as the core course it is, on no seat of the outsiders'.
    await take(4);
    expect(await reg(id, 4)).toMatchObject({ kind: "CORE" });
    const listed = (await listOfferings(office, { termId: h.term })).offerings.find((o) => o.id === id)!;
    expect(offeringSchema.parse(listed)).toMatchObject({ openTo: { programmeIds: [q.programme], years: [2], seats: 2 }, outside: 1, registered: 2 });
    const { default: Offerings } = await import("@/app/(app)/admin/academics/offerings/page");
    who.ctx = office;
    expect(await page(Offerings as never, { searchParams: Promise.resolve({ termId: h.term }) })).toContain(`Open to: ZCQ${h.suffix} · years of study: 2 · from other programmes: 1, seats for them: 2`);
    // The programme it is open to closes: it stands ticked on the form, so that a save of another box does not open the course to everybody.
    await db.programme.update({ where: { id: q.programme }, data: { archivedAt: new Date() } });
    const { OfferingOpenFields } = await import("@/components/academics/offering-open");
    const boxes = HTML(React.createElement(OfferingOpenFields, { t: say, s: await academicsStructure(office), offering: listed }));
    expect(boxes).toMatch(new RegExp(`<input[^>]*name="openProgramme"[^>]*checked=""[^>]*value="${q.programme}"`));
    await db.programme.update({ where: { id: q.programme }, data: { archivedAt: null } });
    // A save by a caller that never heard of the opening keeps it; closed again, whoever is registered keeps the course and nobody new is let in.
    const plainSave = { id, termId: h.term, courseId: physics, divisionId: null, facultyMembershipId: null, lectureHours: 3, tutorialHours: 0, practicalHours: 0, roomId: null, capacity: null };
    expect((await saveOffering(office, plainSave)).openTo).toMatchObject({ seats: 2 });
    expect(await refusalOf(saveOffering(office, { ...plainSave, openTo: { programmeIds: [c.programmeId], years: [], seats: null } })), "another college's programme").toMatchObject({ key: "academics.refuseUnknownProgramme" });
    expect(await send([])).toMatchObject({ ok: true });
    expect(await take(1, id)).toMatchObject({ chosenCredits: 7 });
    expect(await refusalOf(take(2, id))).toMatchObject({ key: "academics.refuseNotYourOffering" });
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
    await db.courseOffering.delete({ where: { id } });
  });

  it("the last seat for outsiders is given once when two press together, and does not touch the programme's own students", async () => {
    const id = await offer(physics, { programmeIds: [], years: [], seats: 1 });
    const both = await Promise.all([1, 2].map((s) => take(s, id).then(() => "in", (e: { key?: string }) => e.key)));
    expect(both.sort()).toEqual(["academics.refuseFullOutside", "in"]);
    expect(await db.courseRegistration.count({ where: { offeringId: id, status: "REGISTERED" } })).toBe(1);
    expect((await view(3)).offerings.find((o) => o.offeringId === id)!.seatsLeft).toBe(0);
    await take(4);
    expect(await reg(id, 4)).toMatchObject({ kind: "CORE", status: "REGISTERED" });
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
    await db.courseOffering.delete({ where: { id } });
  });

  it("a course to be passed first: refused without a published pass, taken with one by its code in another scheme, and the office may say it was passed before", async () => {
    const first = await make(h.schemeId, { code: `ZZFIRST${h.suffix}`, name: "ZZ First", semester: 1 });
    const second = await make(q.scheme, { name: "ZZ Second", semester: 3, kind: "ELECTIVE" });
    const [k1, k2] = await Promise.all([first, second].map((id) => db.course.findUniqueOrThrow({ where: { id } })));
    const save = (k: typeof k1, over: Record<string, unknown>) => saveCourse(office, courseSaveSchema.parse({ id: k!.id, schemeId: k!.schemeId, code: k!.code, name: k!.name, semester: k!.semester, creditsL: k!.creditsL, creditsT: 0, creditsP: 0, kind: k!.kind, outcomes: [], ...over }));
    await save(k2, { neededCourseId: first });
    expect(await refusalOf(save(k1, { neededCourseId: second }))).toMatchObject({ key: "academics.refuseNeededCircle", status: 422 });
    expect(await refusalOf(save(k1, { neededCourseId: first }))).toMatchObject({ key: "academics.refuseNeededCircle" });
    expect(await refusalOf(save(k1, { neededCourseId: c.c1 })), "another college's").toMatchObject({ key: "academics.refuseUnknownCourse" });
    // Left out it stays.
    await save(k2, {});
    expect((await read(second)).neededCourseId).toBe(first);
    const id = await offer(second);
    const v = await view(1);
    expect(v.offerings.find((o) => o.offeringId === id)).toMatchObject({ needs: { code: k1!.code, name: "ZZ First", passed: false } });
    const html = await words(v);
    expect(plain(html)).toContain(`${k1!.code} ZZ First must be passed first`);
    expect(html).toMatch(new RegExp(`<input[^>]*disabled=""[^>]*name="course-${id}"|<input[^>]*name="course-${id}"[^>]*disabled=""`));
    expect(html).not.toContain('name="neededPassed"');
    expect(await refusalOf(take(1, id))).toMatchObject({ key: "academics.refuseNeeded", status: 409, vars: { needed: `${k1!.code} ZZ First` } });
    expect(await refusalOf(saveRegistration(by(1), { termId: h.term, offeringIds: [id], neededPassed: true })), "a student's own word").toMatchObject({ key: "academics.refuseNeeded" });
    // Passed under the first programme's scheme, by a course of the same code.
    const twin = await make(q.scheme, { code: `ZZFIRST${h.suffix}`, name: "ZZ First of commerce", semester: 1 });
    const session = await h.session("ZZ Needed", { students: h.students.slice(1, 2), courses: [{ courseId: twin, kind: "REGULAR" }] });
    await db.courseOffering.create({ data: { schoolId: h.id, termId: h.term, courseId: twin } }).then(async (o) => {
      await db.courseRegistration.create({ data: { schoolId: h.id, studentMembershipId: h.students[1]!, offeringId: o.id, termId: h.term, kind: "CORE" } });
      await db.internalLock.create({ data: { schoolId: h.id, offeringId: o.id, termId: h.term, outOf: 30, totalsJson: JSON.stringify([{ studentMembershipId: h.students[1]!, totalHundredths: 2000 }]), lockedByUserId: h.user.ctrl! } });
    });
    await h.mark(session, twin, h.students[1]!, 50_000);
    await publishRun(h.ctx("ctrl"), session, (await runResults(h.ctx("ctrl"), session)).id!);
    const after = await view(2);
    expect(after.offerings.find((o) => o.offeringId === id)!.needs).toMatchObject({ passed: true });
    // The two credits passed are said, where a nought stood before.
    expect(after.creditsEarned).toBe(2);
    expect(plain(await words(after))).toContain(say("academics.creditsEarnedLine", { n: 2 }));
    expect((await view(1)).creditsEarned).toBe(0);
    expect(await words(v)).not.toContain("Credits earned so far");
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
    await take(2, id);
    // The office: told what to do, and its word is in the log.
    const behalf = { termId: h.term, offeringIds: [id], studentMembershipId: h.students[0]! };
    expect(await refusalOf(saveRegistration(office, behalf))).toMatchObject({ key: "academics.refuseNeededOffice" });
    expect(await words(v, true)).toContain('name="neededPassed"');
    await saveRegistration(office, { ...behalf, neededPassed: true });
    expect((await db.auditLog.findFirstOrThrow({ where: { schoolId: h.id, action: "academics.registration", targetId: h.students[0]! }, orderBy: { createdAt: "desc" } })).meta).toContain(k1!.code);
    // Registered already: a save of the rest does not ask again.
    await take(1, id);
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
    await db.courseOffering.delete({ where: { id } });
  });

  it("a core course of the student's own semester is not held back by it", async () => {
    const needed = await make(q.scheme, { semester: 1 });
    const core = (await db.courseOffering.findUniqueOrThrow({ where: { id: q.core } })).courseId;
    await db.course.update({ where: { id: core }, data: { neededCourseId: needed } });
    expect((await view(1)).offerings.find((o) => o.offeringId === q.core)).not.toHaveProperty("needs");
    await take(1, q.elective);
    expect(await reg(q.core, 1)).toMatchObject({ status: "REGISTERED" });
    await db.course.update({ where: { id: core }, data: { neededCourseId: null } });
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
  });

  it("the term's last day to give a course up: not before registration closes nor after the term, kept by a save that leaves it out", async () => {
    const t = await db.academicTerm.findUniqueOrThrow({ where: { id: h.term } });
    const base = { id: t.id, name: t.name, academicYear: "2026-27", startsOn: t.startsOn, endsOn: t.endsOn, registrationOpensOn: "2026-07-01", registrationClosesOn: "2026-10-10" };
    expect(await refusalOf(saveTerm(office, { ...base, withdrawBy: "2026-10-09" }))).toMatchObject({ key: "academics.refuseWithdrawDate", status: 422 });
    expect(await refusalOf(saveTerm(office, { ...base, withdrawBy: "2027-12-31" }))).toMatchObject({ key: "academics.refuseWithdrawDate" });
    await saveTerm(office, { ...base, withdrawBy: "2026-10-10" });
    await saveTerm(office, { ...base, withdrawBy: "2026-10-25" });
    await saveTerm(office, base);
    expect((await db.academicTerm.findUniqueOrThrow({ where: { id: h.term } })).withdrawBy).toBe("2026-10-25");
    expect(await refusalOf(saveTerm(office, { ...base, registrationClosesOn: "2026-10-26" })), "the window moved past it").toMatchObject({ key: "academics.refuseWithdrawDate" });
    const { default: Terms } = await import("@/app/(app)/admin/academics/terms/page");
    who.ctx = office;
    expect(await page(Terms as never, { searchParams: Promise.resolve({ edit: h.term }) })).toMatch(/a course may be given up until 25\/10\/2026/);
    await saveTerm(office, { ...base, withdrawBy: null });
    expect((await db.academicTerm.findUniqueOrThrow({ where: { id: h.term } })).withdrawBy).toBeNull();
    await days("2026-10-31");
  });

  it("a course is given up after registration closed, to the last day and not after; the row stays with the day, and the teacher is told once", async () => {
    const teacher = (await db.membership.create({ data: { userId: h.user.dual!, schoolId: h.id, role: "FACULTY", status: "ACTIVE" }, select: { id: true } })).id;
    const id = await offer(physics, { programmeIds: [], years: [], seats: null }, { facultyMembershipId: teacher });
    await take(1, id);
    const give = (offeringId = id, ctx = by(1), studentMembershipId?: string) => withdrawCourse(ctx, { offeringId, ...(studentMembershipId ? { studentMembershipId } : {}) });
    await days("2026-10-20", "2026-10-25");
    expect(await refusalOf(give()), "on the day it closes").toMatchObject({ key: "academics.refuseWithdrawEarly", vars: { until: "20/10/2026" } });
    await days("2026-10-10", null);
    expect(await refusalOf(give())).toMatchObject({ key: "academics.refuseNoWithdrawal" });
    expect((await view(1)).offerings.every((o) => !o.mayWithdraw)).toBe(true);
    await days("2026-10-10", "2026-10-19");
    expect(await refusalOf(give()), "the day after").toMatchObject({ key: "academics.refuseWithdrawLate", vars: { until: "19/10/2026" } });
    await days("2026-10-10", "2026-10-20");
    expect(await refusalOf(give(q.core))).toMatchObject({ key: "academics.refuseWithdrawCore" });
    // 7 credits, and the scheme asks 6: without the 3 there are 4.
    expect(await refusalOf(give())).toMatchObject({ key: "academics.refuseWithdrawUnder", vars: { credits: 4, min: 6 } });
    await db.scheme.update({ where: { id: q.scheme }, data: { passingRules: (await db.scheme.findUniqueOrThrow({ where: { id: q.scheme } })).passingRules.replace('"minTermCredits":6', '"minTermCredits":4') } });
    const before = await view(1);
    expect(before.offerings.filter((o) => o.mayWithdraw).map((o) => o.offeringId)).toEqual([id]);
    expect(plain(await words(before))).toMatch(/Give up a course Registration has closed\. .* until 20\/10\/2026/);
    // Its marks locked, or on an examination form: too late.
    const lock = await db.internalLock.create({ data: { schoolId: h.id, offeringId: id, termId: h.term, outOf: 30, totalsJson: "[]", lockedByUserId: h.user.ctrl! }, select: { id: true } });
    expect(await refusalOf(give())).toMatchObject({ key: "academics.refuseWithdrawLocked" });
    await db.internalLock.delete({ where: { id: lock.id } });
    const session = await h.session("ZZ Form", { students: [h.students[0]!], courses: [{ courseId: physics, kind: "REGULAR" }] });
    expect(await refusalOf(give())).toMatchObject({ key: "academics.refuseWithdrawForm" });
    await db.examSession.delete({ where: { id: session } });
    // Somebody else's, and a teacher's hand.
    expect(await refusalOf(give(id, by(2)))).toMatchObject({ key: "access.entryNotFound" });
    expect(await refusalOf(give(id, by(2), h.students[0]!))).toMatchObject({ key: "access.wrongRoleForThisAction" });
    expect(await refusalOf(give(id, as("FACULTY", teacher, h.user.dual!), h.students[0]!))).toMatchObject({ key: "access.wrongRoleForThisAction" });
    const told = () => db.notification.count({ where: { userId: h.user.dual!, schoolId: h.id, title: { contains: "given up" } } });
    await Promise.all([give(), give()]);
    const after = registrationViewSchema.parse(await give());
    expect(await reg(id, 1)).toMatchObject({ status: "DROPPED", withdrawnAt: new Date("2026-10-20T06:30:00Z") });
    expect(after).toMatchObject({ chosenCredits: 4, withdrawn: [{ offeringId: id, on: "2026-10-20" }] });
    expect(plain(await words(after))).toContain("ZZ Physics for all: given up on 20/10/2026");
    expect(await told()).toBe(1);
    expect(await db.auditLog.count({ where: { schoolId: h.id, action: "academics.registration.withdraw" } })).toBe(1);
    // A late registration the principal approved brings it back, on the same row and with no day on it.
    await db.lateRegistration.create({ data: { schoolId: h.id, studentMembershipId: h.students[0]!, termId: h.term, reason: "ZZ", openUntil: "2026-10-22", status: "APPROVED", askedByUserId: h.user.ctrl2! } });
    await take(1, id);
    expect(await reg(id, 1)).toMatchObject({ status: "REGISTERED", withdrawnAt: null, kind: "OPEN" });
    // The office for the student, who is told.
    await give(id, office, h.students[0]!);
    expect(await db.notification.count({ where: { userId: h.user.s1!, schoolId: h.id, title: { contains: "given up for you" } } })).toBe(1);
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
    await db.lateRegistration.deleteMany({ where: { schoolId: h.id } });
    await db.courseOffering.delete({ where: { id } });
  });

  it("two courses given up at one moment do not together go under the scheme's least credits", async () => {
    await days("2026-10-31");
    const ids = [await offer(await make(q.scheme, { semester: 3, kind: "ELECTIVE" })), q.elective];
    await db.scheme.update({ where: { id: q.scheme }, data: { passingRules: (await db.scheme.findUniqueOrThrow({ where: { id: q.scheme } })).passingRules.replace('"minTermCredits":4', '"minTermCredits":6') } });
    await take(2, ...ids);
    await days("2026-10-10", "2026-10-20");
    const both = await Promise.all(ids.map((offeringId) => withdrawCourse(by(2), { offeringId }).then(() => "out", (e: { key?: string }) => e.key)));
    expect(both.sort()).toEqual(["academics.refuseWithdrawUnder", "out"]);
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
    await db.courseOffering.delete({ where: { id: ids[0]! } });
    await days("2026-10-31");
  });

  it("who has not registered: only whose semester is taught, nobody who left, and not before registration opens", async () => {
    await take(1, q.elective);
    await db.membership.update({ where: { id: h.students[2]! }, data: { leftAt: new Date("2026-10-01") } });
    // Student 5 sits in a semester nothing is offered to.
    await db.studentProgramme.updateMany({ where: { studentMembershipId: h.students[4]! }, data: { semester: 5 } });
    const ids = async (query: Parameters<typeof notRegistered>[1] = {}) => { const l = await notRegistered(office, query); return { who: l.items.map((x) => x.studentMembershipId), total: l.total, notOffered: l.notOffered, begun: l.begun }; };
    expect(await ids()).toEqual({ who: [h.students[3], h.students[1]], total: 2, notOffered: 1, begun: true });
    expect(await ids({ programmeId: q.programme })).toEqual({ who: [h.students[1]], total: 1, notOffered: 0, begun: true });
    who.ctx = h.ctx("principal");
    const door = await missingDoor(new Request(`http://localhost/api/v1/academics/registration/missing?programmeId=${q.programme}`));
    expect(notRegisteredSchema.parse(await door.json())).toMatchObject({ total: 1, items: [{ programmeCode: `ZCQ${h.suffix}`, semester: 3 }] });
    who.ctx = by(1);
    expect((await missingDoor(new Request("http://localhost/api/v1/academics/registration/missing"))).status).toBe(403);
    const { default: Registration } = await import("@/app/(app)/admin/academics/registration/page");
    who.ctx = office;
    const html = await page(Registration as never, { searchParams: Promise.resolve({}) });
    expect(html).toMatch(/Not registered yet .*Not registered: 2 .*Students left out because no course of their semester is offered to them this term: 1/);
    expect(html).toContain("Register ZZ TACEC s2");
    // A course given up leaves the core ones, so whoever gave one up is no stranger to the term.
    await db.academicTerm.update({ where: { id: h.term }, data: { registrationOpensOn: "2026-10-21" } });
    expect(await ids()).toEqual({ who: [], total: 0, notOffered: 0, begun: false });
    expect(await page(Registration as never, { searchParams: Promise.resolve({}) })).toContain("Registration has not opened yet");
    await days("2026-10-31");
    await db.membership.update({ where: { id: h.students[2]! }, data: { leftAt: null } });
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
  });

  it("another programme's major counts as an open course for the student from outside, and the office may choose another head of their list", async () => {
    await db.course.update({ where: { id: physics }, data: { creditHead: "AICTE_CORE" } });
    await db.course.update({ where: { id: (await db.courseOffering.findUniqueOrThrow({ where: { id: q.core } })).courseId }, data: { creditHead: "UGC_MAJOR" } });
    const id = await offer(physics, { programmeIds: [], years: [], seats: null });
    await take(1, id);
    const under = async () => (await creditsUnderHeads(h.id, h.students[0]!, { id: q.scheme, least: {} }, [{ courseId: physics, tenths: 30 }], 0))!;
    const only = async () => { const u = await under(); return [u.rows.filter((r) => r.earnedTenths).map((r) => r.head), u.noHeadTenths]; };
    expect(await only()).toEqual([["UGC_MULTIDISCIPLINARY"], 0]);
    await db.course.update({ where: { id: physics }, data: { creditHead: "UGC_SKILL" } });
    expect(await only(), "a skill course is one for everybody").toEqual([["UGC_SKILL"], 0]);
    await db.course.update({ where: { id: physics }, data: { creditHead: "UGC_MAJOR" } });
    const row = (await outsideCourses(office, h.students[0]!))!.rows[0]!;
    expect(row).toMatchObject({ head: "UGC_MULTIDISCIPLINARY", typed: false });
    who.ctx = office;
    const { default: Registration } = await import("@/app/(app)/admin/academics/registration/page");
    expect(await page(Registration as never, { searchParams: Promise.resolve({ student: h.students[0]! }) })).toContain("Credit heads of courses from other programmes");
    expect(await refusalOf(setRegistrationHead(office, { registrationId: row.registrationId, head: "MH_OPEN" }))).toMatchObject({ key: "academics.refuseHeadNotInList" });
    expect(await refusalOf(setRegistrationHead(by(1), { registrationId: row.registrationId, head: "UGC_MINOR" }))).toMatchObject({ key: "access.wrongRoleForThisAction" });
    expect(await setRegistrationHead(office, { registrationId: row.registrationId, head: "UGC_MINOR" })).toEqual({ changed: true });
    expect(await setRegistrationHead(office, { registrationId: row.registrationId, head: "UGC_MINOR" })).toEqual({ changed: false });
    expect(await only()).toEqual([["UGC_MINOR"], 0]);
    expect(await setRegistrationHead(office, { registrationId: row.registrationId, head: null })).toEqual({ changed: true });
    expect(await only()).toEqual([["UGC_MULTIDISCIPLINARY"], 0]);
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id } });
    await db.courseOffering.delete({ where: { id } });
  });

  it("a student moved to another division keeps a course opened from another programme's division, and nobody is told that it stayed", async () => {
    const division = async (name: string, programmeId: string) => {
      const cls = await db.class.create({ data: { schoolId: h.id, name, gradeLevel: "FE", joinCode: `${name}${h.suffix}` }, select: { id: true } });
      return (await db.division.create({ data: { schoolId: h.id, classId: cls.id, programmeId, yearOfStudy: 2, academicYear: "2026–27" }, select: { id: true } })).id;
    };
    const [theirs, mine] = [await division("ZZOP", h.programmeId), await division("ZZOQ", q.programme)];
    const id = await offer(physics, { programmeIds: [], years: [], seats: null }, { divisionId: theirs });
    await take(1, id);
    const moved = await db.$transaction((tx) => carryRegistrations(tx as never, { schoolId: h.id, userId: h.user.ctrl2!, timeZone: "Asia/Kolkata" }, h.students[0]!, mine));
    expect(moved).toMatchObject({ carried: [], left: [] });
    expect(await reg(id, 1)).toMatchObject({ status: "REGISTERED" });
  });
});

describe("minors, honours and the research fourth year (ACAD-07)", () => {
  /** An autonomous college whose scheme asks 7 credits: c1 of 3 (core) and c2 of 4 (an elective), both passed by the first two students. */
  let h: College;
  let office: ActiveContext;
  let head: ActiveContext;
  let teachers: string[];
  const s = (n: number) => h.students[n - 1]!;
  const add = (n: number, over: Partial<Parameters<typeof saveTrack>[1]> = {}) => saveTrack(office, { studentMembershipId: s(n), kind: "MINOR", name: "ZZ Data Science", fromSemester: 1, creditsTenths: 40, ...over });
  const track = (id: string) => db.studentTrack.findUniqueOrThrow({ where: { id } });
  const state = (id: string, status: "ACTIVE" | "FINISHED" | "LEFT") => setTrackState(office, { id, status });
  const degree = (n: number) => issueDocument(h.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: s(n) });
  const asks = async (totalCredits: number, over: object = {}) => {
    const scheme = await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId } });
    await db.scheme.update({ where: { id: h.schemeId }, data: { passingRules: JSON.stringify({ ...JSON.parse(scheme.passingRules), totalCredits, ...over }) } });
  };
  const notices = (user: string) => db.notification.findMany({ where: { userId: h.user[user]! }, orderBy: { createdAt: "asc" } });
  const reg = (n: number, offeringId: string) => db.courseRegistration.findUniqueOrThrow({ where: { offeringId_studentMembershipId: { offeringId, studentMembershipId: s(n) } } });

  beforeAll(async () => {
    h = await makeCollege("GapTracks", { autonomous: true, students: 7, totalCredits: 7 });
    const member = async (user: string, role: string) => (await db.membership.create({ data: { userId: h.user[user]!, schoolId: h.id, role, status: "ACTIVE" }, select: { id: true } })).id;
    const as = (id: string, role: string, user: string) => ({ ...h.ctx("ctrl2"), membershipId: id, role, user: { ...h.ctx("ctrl2").user, id: h.user[user]! } }) as ActiveContext;
    office = as(await member("ctrl2", "ADMIN"), "ADMIN", "ctrl2");
    head = as(await member("principal", "HOD"), "HOD", "principal");
    teachers = [await member("dual", "FACULTY"), await member("ctrl", "FACULTY")];
    await db.course.update({ where: { id: h.c2 }, data: { kind: "ELECTIVE" } });
    const session = await h.session("ZZ Tracks", { students: h.students.slice(0, 2) });
    for (const x of h.students.slice(0, 2)) for (const k of [h.c1, h.c2]) await h.mark(session, k, x, 50_000);
    await publishRun(h.ctx("ctrl"), session, (await runResults(h.ctx("ctrl"), session)).id!);
    await db.courseRegistration.createMany({ data: h.students.slice(0, 2).flatMap((x) => [{ schoolId: h.id, studentMembershipId: x, offeringId: h.o1, termId: h.term, kind: "CORE" }, { schoolId: h.id, studentMembershipId: x, offeringId: h.o2, termId: h.term, kind: "ELECTIVE" }]) });
    await db.academicTerm.update({ where: { id: h.term }, data: { registrationClosesOn: "2026-10-31" } });
  }, 120_000);
  afterAll(async () => {
    if (h) await h.drop();
  }, 120_000);

  it("the extra credits a paper asks: 18 to 20 for an engineering degree, 9 to 12 for a diploma, and none said for another council's", () => {
    expect(trackExtraCredits({ regulator: "AICTE", level: "UG" })).toEqual({ from: 18, to: 20 });
    expect(trackExtraCredits({ regulator: "AICTE", level: "DIPLOMA" })).toEqual({ from: 9, to: 12 });
    expect(trackExtraCredits({ regulator: "UGC", level: "UG" })).toBeNull();
    for (const locale of ["en", "hi", "mr"] as const) for (const k of [...TRACK_KINDS, ...TRACK_STATES]) expect(translator(locale)(`academics.track${k}` as never)).not.toContain("academics.");
  });

  it("the office puts a student on a minor once, though two press together; its course counts to it and not to the degree, which then waits", async () => {
    const both = await Promise.all([add(1), add(1)]);
    expect(both.map((x) => x.changed).sort()).toEqual([false, true]);
    expect(both[0]!.id).toBe(both[1]!.id);
    const id = both[0]!.id;
    expect((await notices("s1")).filter((x) => x.titleKey === "academics.notifyTrackTitle")).toHaveLength(1);
    expect(await refusalOf(add(1, { name: "zz data science", creditsTenths: 50 }))).toMatchObject({ key: "academics.refuseTrackTwice", status: 409 });
    expect(await programmeCompletion(h.id, s(1))).toMatchObject({ finished: true, earned: 7 });
    const chosen = await reg(1, h.o2);
    expect(await refusalOf(setTrackCourse(office, { registrationId: (await reg(1, h.o1)).id, trackId: id }))).toMatchObject({ key: "academics.refuseTrackCore" });
    expect(await setTrackCourse(office, { registrationId: chosen.id, trackId: id })).toEqual({ changed: true });
    expect(await setTrackCourse(office, { registrationId: chosen.id, trackId: id })).toEqual({ changed: false });
    expect(await programmeCompletion(h.id, s(1))).toMatchObject({ finished: false, earned: 3, needed: 7 });
    expect(await refusalOf(degree(1))).toMatchObject({ key: "examCell.refuseDegreeCredits", vars: { earned: 3, needed: 7 } });
    // The other student has no track: as before.
    expect(await programmeCompletion(h.id, s(2))).toMatchObject({ finished: true, earned: 7 });
    // Another student's track, and another college's, are nobody's here.
    expect(await refusalOf(setTrackCourse(office, { registrationId: (await reg(2, h.o2)).id, trackId: id }))).toMatchObject({ key: "access.entryNotFound" });
  });

  it("is finished once its credits are passed, and the degree and the transcript name it; the finish is not taken back while that degree stands", async () => {
    const [{ id }] = [await db.studentTrack.findFirstOrThrow({ where: { studentMembershipId: s(1) } })];
    await saveTrack(office, { id, studentMembershipId: s(1), kind: "MINOR", name: "ZZ Data Science", fromSemester: 1, creditsTenths: 45, version: (await track(id)).updatedAt.toISOString() });
    expect(await refusalOf(state(id, "FINISHED"))).toMatchObject({ key: "academics.refuseTrackShort", vars: { earned: 4, asked: 4.5 } });
    await saveTrack(office, { id, studentMembershipId: s(1), kind: "MINOR", name: "ZZ Data Science", fromSemester: 1, creditsTenths: 40 });
    await asks(3);
    // Not finished yet: the transcript says whose credits stand beside the degree.
    await issueDocument(h.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: s(1) });
    const paper = async (kind: string) => db.examDocument.findFirstOrThrow({ where: { schoolId: h.id, studentMembershipId: s(1), kind }, orderBy: { issuedAt: "desc" } });
    expect(JSON.parse((await paper("TRANSCRIPT")).dataJson)).toMatchObject({ creditsEarned: 7, besideCredits: 4 });
    expect(await state(id, "FINISHED")).toEqual({ changed: true, guideGone: false });
    expect(await state(id, "FINISHED")).toEqual({ changed: false, guideGone: false });
    expect(await track(id)).toMatchObject({ status: "FINISHED", finishedOn: "2026-10-20" });
    expect(await refusalOf(setTrackCourse(office, { registrationId: (await reg(1, h.o2)).id, trackId: null }))).toMatchObject({ key: "academics.refuseTrackFinishedFirst" });
    expect((await degree(1)).ok).toBe(true);
    const row = await paper("DEGREE");
    expect(JSON.parse(row.dataJson).tracks).toEqual([{ kind: "MINOR", name: "ZZ Data Science", credits: 4, finishedOn: "2026-10-20" }]);
    // The page itself, as it is printed.
    expect(await printed(h, row.id)).toContain("Minor in ZZ Data Science, credits: 4");
    await issueDocument(h.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: s(1) });
    expect(await printed(h, (await paper("TRANSCRIPT")).id)).toMatch(/Minor in ZZ Data Science, credits: 4, completed on/);
    for (const locale of ["hi", "mr"] as const) expect((await printed(h, row.id, locale)).length).toBeGreaterThan(100);
    expect(await refusalOf(state(id, "ACTIVE"))).toMatchObject({ key: "academics.refuseTrackOnDegree", status: 409 });
    // A result put right since: the office's word stands, and no new degree names what is short.
    await db.studentTrack.update({ where: { id }, data: { creditsTenths: 50 } });
    expect(await refusalOf(degree(1))).toMatchObject({ key: "examCell.refuseDegreeTrack", vars: { name: "ZZ Data Science", earned: 4, asked: 5 } });
    await db.studentTrack.update({ where: { id }, data: { creditsTenths: 40 } });
    await db.examDocument.updateMany({ where: { schoolId: h.id }, data: { revokedAt: new Date() } });
    expect(await state(id, "ACTIVE")).toMatchObject({ changed: true });
    await asks(7);
  });

  it("the student says at registration which course is for the minor: its credits are outside the term's limits, a caller that says nothing changes nothing", async () => {
    await asks(7, { minTermCredits: 0, maxTermCredits: 3 });
    const me = h.ctx("s3");
    expect(await refusalOf(saveRegistration(me, { termId: h.term, offeringIds: [h.o2] }))).toMatchObject({ key: "academics.refuseOverCredits", vars: { credits: 7, max: 3 } });
    const { id } = await add(3);
    const said = [{ offeringId: h.o2, trackId: id }];
    const v = registrationViewSchema.parse(await saveRegistration(me, { termId: h.term, offeringIds: [h.o2], forTracks: said }));
    expect(v).toMatchObject({ chosenCredits: 3, trackCreditsTenths: 40, tracks: [{ id, kind: "MINOR", name: "ZZ Data Science" }] });
    expect(v.offerings.find((o) => o.offeringId === h.o2)).toMatchObject({ chosen: true, trackId: id });
    // An app that never heard of it.
    await saveRegistration(me, { termId: h.term, offeringIds: [h.o2] });
    expect((await reg(3, h.o2)).trackId).toBe(id);
    expect(await refusalOf(saveRegistration(me, { termId: h.term, offeringIds: [h.o2], forTracks: [{ offeringId: h.o1, trackId: id }] }))).toMatchObject({ key: "academics.refuseTrackCore" });
    expect(await refusalOf(saveRegistration(h.ctx("s4"), { termId: h.term, offeringIds: [h.o2], forTracks: said }))).toMatchObject({ key: "academics.refuseTrackNotYours" });
    // The page's own form sends what each box says.
    const { registerAction } = await import("@/app/(app)/student/academics/actions");
    const { RegistrationForm } = await import("@/components/academics/registration-form");
    const html = HTML(React.createElement(RegistrationForm, { t: say, view: v, action: async (before) => before, withdraw: async () => undefined }));
    expect(html).toContain(`name="track-${h.o2}"`);
    expect(html).not.toContain(`name="track-${h.o1}"`);
    expect(html).toContain("4 for a minor or honours");
    who.ctx = me;
    const f = new FormData();
    for (const [k, x] of [["termId", h.term], [`course-${h.o2}`, "1"], ["tracksShown", "1"], [`track-${h.o2}`, id]] as const) f.append(k, x);
    expect(await registerAction(FORM_IDLE, f)).toMatchObject({ ok: true, message: say("academics.registered") });
    expect((await reg(3, h.o2)).trackId).toBe(id);
    await asks(7, { maxTermCredits: 30 });
    f.set(`track-${h.o2}`, "");
    expect(await registerAction(FORM_IDLE, f)).toMatchObject({ ok: true, message: say("academics.registered") });
    expect((await reg(3, h.o2)).trackId).toBeNull();
    // Left: no new course may be taken for it.
    await state(id, "LEFT");
    expect((await registrationView(me, { termId: h.term })).tracks).toBeUndefined();
    // The same minor again takes the row up again.
    expect(await add(3)).toEqual({ id, changed: true });
  });

  it("the research year: four years, semester 7, 75 per cent, a project of 12 credits, and five students a guide though two are added at once", async () => {
    const research = { kind: "HONOURS_RESEARCH" as const, name: "ZZ Physics", fromSemester: 7, creditsTenths: 120, averagePercent: 75 };
    expect(await refusalOf(add(4, research))).toMatchObject({ key: "academics.refuseTrackNoFourthYear" });
    await db.programme.update({ where: { id: h.programmeId }, data: { durationYears: 4 } });
    expect(await refusalOf(add(4, { ...research, creditsTenths: 115 }))).toMatchObject({ key: "academics.refuseTrackProject", vars: { n: 12 } });
    expect(await refusalOf(add(4, { ...research, fromSemester: 6 }))).toMatchObject({ key: "academics.refuseTrackResearchSemester" });
    expect(await refusalOf(add(4, { ...research, averagePercent: undefined }))).toMatchObject({ key: "academics.refuseTrackAverageUnsaid", vars: { held: 0, asked: 6 } });
    expect(await refusalOf(add(4, { ...research, averagePercent: 74.99 }))).toMatchObject({ key: "academics.refuseTrackAverage", vars: { percent: 74.99, min: 75 } });
    const guide = teachers[0]!;
    for (const x of [1, 2, 3]) await add(x, { ...research, guideMembershipId: guide });
    await add(4, { ...research, guideMembershipId: guide });
    expect((await notices("dual")).filter((x) => x.titleKey === "academics.notifyTrackGuideTitle")).toHaveLength(4);
    const last = await Promise.allSettled([add(5, { ...research, guideMembershipId: guide }), add(6, { ...research, guideMembershipId: guide })]);
    expect(last.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.studentTrack.count({ where: { guideMembershipId: guide, status: "ACTIVE" } })).toBe(5);
    expect(await refusalOf(add(7, { ...research, guideMembershipId: guide }))).toMatchObject({ key: "academics.refuseTrackGuideFull", vars: { n: 5 } });
    // One left makes a place; taking that one up again then finds none, and leaves it without a guide.
    const [mine] = await db.studentTrack.findMany({ where: { studentMembershipId: s(4), kind: "HONOURS_RESEARCH" } });
    await state(mine!.id, "LEFT");
    expect((await add(7, { ...research, guideMembershipId: guide })).changed).toBe(true);
    expect(await state(mine!.id, "ACTIVE")).toEqual({ changed: true, guideGone: true });
    expect((await track(mine!.id)).guideMembershipId).toBeNull();
    // A student who has left the college takes no place either, by the form's count and the limit's.
    const guided = async () => (await trackDesk(office, s(4))).guides.find((x) => x.id === guide)!.students;
    expect(await guided()).toBe(5);
    await db.membership.update({ where: { id: s(1) }, data: { leftAt: new Date() } });
    expect(await guided()).toBe(4);
    const again = (await track(mine!.id));
    expect(await saveTrack(office, { id: again.id, studentMembershipId: s(4), kind: "HONOURS_RESEARCH", name: again.name, fromSemester: 7, creditsTenths: 120, guideMembershipId: guide })).toMatchObject({ changed: true });
    await db.studentTrack.update({ where: { id: again.id }, data: { guideMembershipId: null } });
    await db.membership.update({ where: { id: s(1) }, data: { leftAt: null } });
    expect(await db.auditLog.findFirst({ where: { schoolId: h.id, action: "academics.track.add", targetId: s(4) } }).then((x) => JSON.parse(x!.meta ?? "{}"))).toMatchObject({ averagePercent: 75, averageFrom: "TYPED" });
    // The research year is the degree's own: its courses count to both, a core course too.
    await db.course.update({ where: { id: h.c2 }, data: { kind: "CORE" } });
    const two = await db.studentTrack.findFirstOrThrow({ where: { studentMembershipId: s(2), kind: "HONOURS_RESEARCH" } });
    await db.courseRegistration.updateMany({ where: { studentMembershipId: s(2), offeringId: h.o2 }, data: { kind: "CORE" } });
    await setTrackCourse(office, { registrationId: (await reg(2, h.o2)).id, trackId: two.id });
    expect(await programmeCompletion(h.id, s(2))).toMatchObject({ finished: true, earned: 7 });
    expect((await listTracks(office, { studentMembershipId: s(2) })).items[0]).toMatchObject({ earnedTenths: 40, guideName: "ZZ TACEC dual" });
    // A registration sent afterwards leaves the core course with it.
    await saveRegistration(h.ctx("s2"), { termId: h.term, offeringIds: [], forTracks: [] });
    expect((await reg(2, h.o2)).trackId).toBe(two.id);
    await db.course.update({ where: { id: h.c2 }, data: { kind: "ELECTIVE" } });
  });

  it("the average is read from the results kept here where they cover the six semesters, and what is typed then changes nothing", async () => {
    await db.course.updateMany({ where: { id: { in: [h.c1, h.c2] } }, data: { semester: 9 } });
    expect(await averageOfSemesters(h.id, s(1), 6)).toEqual({ semesters: 0, percent: null });
    await db.course.updateMany({ where: { id: { in: [h.c1, h.c2] } }, data: { semester: 1 } });
    const held = await averageOfSemesters(h.id, s(1), 6);
    expect(held.semesters).toBe(1);
    expect(held.percent).toBeGreaterThan(50);
  });

  it("the page: the office writes, the principal and the exam cell read all, a head their department's; a student and another college nothing", async () => {
    const { default: Tracks } = await import("@/app/(app)/admin/academics/tracks/page");
    const q = (over: Record<string, string> = {}) => ({ searchParams: Promise.resolve(over) });
    who.ctx = office;
    const words = await page(Tracks as never, q({ student: s(1) }));
    expect(words).toContain("Minor in ZZ Data Science");
    expect(words).toContain("Credits passed: 0 of 12");
    expect(words).toContain(say("academics.trackAdd"));
    expect(words).toContain("Mark as finished");
    for (const locale of ["hi", "mr"] as const) {
      who.locale = locale;
      expect(await page(Tracks as never, q())).not.toMatch(/academics\.[a-z]/);
    }
    who.locale = "en";
    who.ctx = h.ctx("ctrl");
    expect(await page(Tracks as never, q())).not.toContain(say("academics.trackAdd"));
    expect((await listTracks(head)).total).toBe(0);
    await db.department.updateMany({ where: { schoolId: h.id }, data: { hodMembershipId: head.membershipId } });
    expect((await listTracks(head)).total).toBe(await db.studentTrack.count({ where: { schoolId: h.id } }));
    expect((await listTracks(admin)).total, "another college").toBe(0);
    expect(await refusalOf(listTracks(h.ctx("s1")))).toHaveProperty("key");
    expect(await refusalOf(saveTrack(h.ctx("ctrl"), { studentMembershipId: s(1), kind: "MINOR", name: "ZZ Other", fromSemester: 1, creditsTenths: 40 }))).toHaveProperty("key");
    // The student's own card, and none for one who has no track.
    const mine = studentAcademicsSchema.parse(await studentAcademics(h.ctx("s1")));
    expect(mine.tracks?.find((x) => x.kind === "MINOR")).toMatchObject({ name: "ZZ Data Science", earnedTenths: 40, creditsTenths: 40 });
    const { default: Mine } = await import("@/app/(app)/student/academics/page");
    who.ctx = h.ctx("s1");
    expect(await page(Mine as never, q())).toMatch(/My minor and honours.*Minor in ZZ Data Science.*Credits passed: 4 of 4/);
  });

  it("the doors: what is asked is checked, and each answers what its schema says", async () => {
    const ask = (run: (r: Request) => Promise<Response>, path: string, body: object) => run(new Request(`http://localhost/api/v1/academics/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    who.ctx = office;
    const [t2] = await db.studentTrack.findMany({ where: { studentMembershipId: s(5) } }).then(async (rows) => (rows.length ? rows : [await track((await add(5)).id)]));
    const read = await tracksDoor(new Request("http://localhost/api/v1/academics/tracks?status=ACTIVE&page=1"));
    expect(tracksSchema.parse(await read.json()).items.every((x) => x.status === "ACTIVE")).toBe(true);
    expect((await ask(tracksPost, "tracks", { studentMembershipId: s(5), kind: "MASTER", name: "ZZ", fromSemester: 1, creditsTenths: 40 })).status).toBe(422);
    expect(await (await ask(trackStateDoor, "tracks/state", { id: t2!.id, status: "LEFT" })).json()).toMatchObject({ changed: true });
    expect(tracksSchema.parse(await (await tracksDoor(new Request("http://localhost/api/v1/academics/tracks?status=LEFT"))).json()).items.map((x) => x.id)).toEqual([t2!.id]);
    expect((await ask(trackCourseDoor, "tracks/course", { registrationId: (await reg(3, h.o2)).id, trackId: t2!.id })).status).toBe(404);
    who.ctx = h.ctx("principal");
    expect((await ask(tracksPost, "tracks", { studentMembershipId: s(5), kind: "MINOR", name: "ZZ Ha", fromSemester: 1, creditsTenths: 40 })).status).toBe(403);
  });
});

describe("the technical council's activity points (WELFARE-22)", () => {
  let h: College;
  let office: ActiveContext;
  let teacher: ActiveContext;
  let other: ActiveContext;
  const s = (n: number) => h.students[n - 1]!;
  const by = (n: number) => h.ctx(`s${n}`);
  const claim = (n: number, over: Partial<Parameters<typeof claimPoints>[1]> = {}) => claimPoints(by(n), { kind: "WATER", title: "ZZ Village tank", onDay: "2026-10-18", hours: 85, asked: 20, teacherMembershipId: teacher.membershipId, ...over });
  const row = (id: string) => db.activityPoint.findUniqueOrThrow({ where: { id } });
  const notices = (user: string, titleKey: string) => db.notification.count({ where: { userId: h.user[user]!, titleKey } });
  const entered = (n: number, entryKind: string | null, entryYearOfStudy: number | null = null) => db.studentProgramme.updateMany({ where: { studentMembershipId: s(n) }, data: { entryKind, entryYearOfStudy } });
  const programme = (data: object) => db.programme.update({ where: { id: h.programmeId }, data });

  beforeAll(async () => {
    h = await makeCollege("GapPoints", { autonomous: true, students: 4, totalCredits: 7 });
    const member = async (user: string, role: string) => (await db.membership.create({ data: { userId: h.user[user]!, schoolId: h.id, role, status: "ACTIVE" }, select: { id: true } })).id;
    const as = (id: string, role: string, user: string) => ({ ...h.ctx("ctrl2"), membershipId: id, role, user: { ...h.ctx("ctrl2").user, id: h.user[user]! } }) as ActiveContext;
    office = as(await member("ctrl2", "ADMIN"), "ADMIN", "ctrl2");
    teacher = as(await member("dual", "FACULTY"), "FACULTY", "dual");
    other = as(await member("ctrl", "HOD"), "HOD", "ctrl");
    const session = await h.session("ZZ Points", { students: [s(1)] });
    for (const k of [h.c1, h.c2]) await h.mark(session, k, s(1), 50_000);
    await publishRun(h.ctx("ctrl"), session, (await runResults(h.ctx("ctrl"), session)).id!);
  }, 120_000);
  afterAll(async () => {
    if (h) await h.drop();
  }, 120_000);

  it("whom the policy is for, and Table 3's figures by the year of study entered", () => {
    expect([1, 2, 3, null].map((y) => activityPointsAsked("UG", y))).toEqual([100, 75, null, null]);
    expect([1, 2, 3, null].map((y) => activityPointsAsked("DIPLOMA", y))).toEqual([75, 50, null, null]);
    expect(activityPointsFor({ regulator: "AICTE", level: "UG", stream: "ENGINEERING" })).toBe(true);
    expect(activityPointsFor({ regulator: "AICTE", level: "DIPLOMA", stream: null })).toBe(true);
    for (const p of [{ regulator: "AICTE", level: "UG", stream: "MANAGEMENT" }, { regulator: "AICTE", level: "PG", stream: "ENGINEERING" }, { regulator: "UGC", level: "UG", stream: "ENGINEERING" }, { regulator: "PCI", level: "DIPLOMA", stream: "PHARMACY" }]) expect(activityPointsFor(p), JSON.stringify(p)).toBe(false);
    for (const locale of ["en", "hi", "mr"] as const) for (const k of ACTIVITY_POINT_KINDS) expect(translator(locale)(`activityPoints.kind${k}` as never)).not.toContain("activityPoints.");
  });

  it("a student of another council's programme is asked for none: the page says so, a claim is refused, and the transcript says nothing", async () => {
    expect(await myPoints(by(1))).toMatchObject({ applies: false, target: null, items: [] });
    expect(await refusalOf(claim(1))).toMatchObject({ key: "activityPoints.refuseNotAsked" });
    const { default: Mine } = await import("@/app/(app)/student/points/page");
    who.ctx = by(1);
    expect(await page(Mine as never, {})).toContain(say("activityPoints.notAskedTitle"));
    expect((await pointTotals(office)).programmes).toEqual([]);
    await programme({ regulator: "AICTE", stream: "ENGINEERING", durationYears: 4 });
  });

  it("what is asked goes by the way of entry, and where it is not recorded no figure is made up", async () => {
    expect(await myPoints(by(1))).toMatchObject({ applies: true, target: null, entrySaid: false, total: 0 });
    await entered(1, "FIRST_YEAR", 1);
    await entered(2, "LATERAL");
    await entered(3, "BY_TRANSFER", 3);
    expect((await myPoints(by(1))).target).toBe(100);
    expect((await myPoints(by(2))).target).toBe(75);
    expect(await myPoints(by(3))).toMatchObject({ target: null, entrySaid: true });
  });

  it("a claim made by two presses is one, and its teacher is told once; the day and the points are checked", async () => {
    expect(await refusalOf(claim(1, { onDay: "2026-10-21" }))).toMatchObject({ key: "activityPoints.refuseAhead" });
    expect(await refusalOf(claim(1, { onDay: "2025-12-31" }))).toMatchObject({ key: "activityPoints.refuseBefore", vars: { year: 2026 } });
    expect(await refusalOf(claim(1, { teacherMembershipId: h.member["principal:PRINCIPAL"]! }))).toMatchObject({ key: "activityPoints.refuseTeacher" });
    const two = await Promise.all([claim(1), claim(1)]);
    expect(two.map((x) => x.changed).sort()).toEqual([false, true]);
    expect(await notices("dual", "activityPoints.notifyClaimTitle")).toBe(1);
    expect(await refusalOf(claim(1, { asked: 10 }))).toMatchObject({ key: "activityPoints.refuseWaits" });
    expect(await myPoints(by(1))).toMatchObject({ total: 0, waiting: 1 });
    who.ctx = by(1);
    const sent = await claimDoor(new Request("http://localhost/api/v1/student/points", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "WATER", title: "ZZ Tank two", onDay: "2026-10-18", asked: 21, teacherMembershipId: null }) }));
    expect(sent.status, "21 for one activity").toBe(422);
  });

  it("the teacher it was sent to lowers it with a note, once though two press; the student is told, and it enters the total and the transcript, not the average", async () => {
    const { id } = await db.activityPoint.findFirstOrThrow({ where: { studentMembershipId: s(1) } });
    expect(await refusalOf(decidePoints(other, { id, status: "APPROVED", given: 20 })), "another teacher").toMatchObject({ key: "access.entryNotFound" });
    expect(await refusalOf(decidePoints(office, { id, status: "APPROVED", given: 20 })), "the office, while a teacher has it").toMatchObject({ key: "access.entryNotFound" });
    expect(await refusalOf(decidePoints(teacher, { id, status: "APPROVED" }))).toMatchObject({ key: "activityPoints.refuseGivenUnsaid" });
    expect(await refusalOf(decidePoints(teacher, { id, status: "APPROVED", given: 15 }))).toMatchObject({ key: "activityPoints.refuseNoteUnsaid" });
    await db.activityPoint.update({ where: { id }, data: { asked: 18 } });
    expect(await refusalOf(decidePoints(teacher, { id, status: "APPROVED", given: 19 }))).toMatchObject({ key: "activityPoints.refuseOverAsked", vars: { asked: 18 } });
    await db.activityPoint.update({ where: { id }, data: { asked: 20 } });
    const before = await issueDocument(h.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: s(1) });
    const two = await Promise.all([1, 2].map(() => decidePoints(teacher, { id, status: "APPROVED", given: 15, note: "ZZ 60 hours are shown" })));
    expect(two.map((x) => x.changed).sort()).toEqual([false, true]);
    expect(await notices("s1", "activityPoints.notifyDecidedTitle")).toBe(1);
    expect(await myPoints(by(1))).toMatchObject({ total: 15, waiting: 0 });
    expect(await refusalOf(withdrawPoints(by(1), { id }))).toMatchObject({ key: "activityPoints.refuseDecided" });
    const after = await issueDocument(h.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: s(1) });
    const data = async (x: { id: string | null }) => JSON.parse((await db.examDocument.findUniqueOrThrow({ where: { id: x.id! } })).dataJson);
    const [was, now] = [await data(before), await data(after)];
    expect(was.activityPoints).toBeUndefined();
    expect(now.activityPoints).toEqual({ total: 15, target: 100 });
    expect([now.cgpa, now.creditsEarned]).toEqual([was.cgpa, was.creditsEarned]);
    expect(await printed(h, after.id!)).toContain("Activity points of the technical council, outside the average: 15 of 100");
    // The shortage stops no degree, which does not name the points.
    const degree = await issueDocument(h.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: s(1) });
    expect((await data(degree)).activityPoints).toBeUndefined();
    // The log has no word of the note.
    expect(JSON.stringify(await db.auditLog.findMany({ where: { schoolId: h.id, action: { startsWith: "activityPoints." } } }))).not.toContain("60 hours");
  });

  it("one refused is sent again on its own row with the answer kept in the log; a decision is taken back by whoever may decide", async () => {
    const { id } = await claim(1, { kind: "ENERGY", title: "ZZ Lamps", asked: 10 });
    await decidePoints(teacher, { id, status: "REFUSED", note: "ZZ no proof" });
    expect(await claim(1, { id, kind: "ENERGY", title: "ZZ Lamps again", asked: 8 })).toEqual({ id, changed: true });
    expect(await row(id)).toMatchObject({ status: "CLAIMED", given: null, decisionNote: null, title: "ZZ Lamps again" });
    expect(await refusalOf(claim(2, { id, kind: "ENERGY", title: "ZZ Hers" })), "another student's row").toMatchObject({ key: "access.entryNotFound" });
    await decidePoints(teacher, { id, status: "APPROVED", given: 8 });
    expect((await myPoints(by(1))).total).toBe(23);
    expect(await refusalOf(claim(1, { kind: "ENERGY", title: "ZZ lamps AGAIN", asked: 8 }))).toMatchObject({ key: "activityPoints.refuseApproved" });
    expect(await decidePoints(teacher, { id, status: "CLAIMED" })).toEqual({ changed: true });
    expect((await myPoints(by(1))).total).toBe(15);
    expect(await withdrawPoints(by(1), { id })).toEqual({ changed: true });
    expect(await withdrawPoints(by(1), { id })).toEqual({ changed: false });
    expect(await refusalOf(decidePoints(teacher, { id, status: "APPROVED", given: 8 }))).toMatchObject({ key: "activityPoints.refuseGone" });
  });

  it("a claim taken back and sent again with other points is not approved from a page opened before", async () => {
    const { decidePointsAction } = await import("@/app/(app)/faculty/points/actions");
    const { ClaimsToDecide } = await import("@/components/academics/activity-points");
    const { id } = await claim(4, { title: "ZZ Two hours", hours: 2, asked: 2 });
    const read = (await pointClaims(teacher)).items.find((x) => x.id === id)!;
    expect(HTML(React.createElement(ClaimsToDecide, { t: say, locale: "en", claims: [read], action: decidePointsAction }))).toContain(`name="version" value="${read.version}"`);
    vi.setSystemTime(new Date("2026-10-20T06:31:00Z"));
    await withdrawPoints(by(4), { id });
    await claim(4, { id, title: "ZZ Ninety hours", hours: 90, asked: 20 });
    who.ctx = teacher;
    const press = async (version: string) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ claimId: id, version, status: "APPROVED", given: "2", note: "ZZ seen" })) f.set(k, v);
      return decidePointsAction(FORM_IDLE, f);
    };
    expect(await press(read.version!)).toMatchObject({ ok: false, message: say("academics.refuseTrackChanged") });
    expect(await row(id)).toMatchObject({ status: "CLAIMED", given: null });
    // As it stands now it is decided, and the same press twice is one decision.
    const now = (await pointClaims(teacher)).items.find((x) => x.id === id)!.version!;
    expect([(await press(now)).ok, (await press(now)).ok]).toEqual([true, true]);
    await db.activityPoint.delete({ where: { id } });
    vi.setSystemTime(new Date("2026-10-20T06:30:00Z"));
  });

  it("the proof is the student's own upload alone, and one that is replaced is thrown away", async () => {
    const ticket = async (user: string) => {
      const fileId = `zz-points-${h.suffix.toLowerCase()}-${(n += 1)}.png`;
      await db.uploadTicket.create({ data: { userId: h.user[user]!, fileId, mime: "image/png", size: 10 } });
      return fileId;
    };
    expect(await refusalOf(claim(2, { fileId: await ticket("s1") }))).toMatchObject({ key: "iqac.refuseFile" });
    const first = await ticket("s2");
    const { id } = await claim(2, { fileId: first });
    expect((await row(id)).fileId).toBe(first);
    const { authorizeFileRead } = await import("@/lib/files");
    const may = async (x: ActiveContext) => (await authorizeFileRead(first, x)).allowed;
    expect([await may(by(2)), await may(teacher), await may(office), await may(other), await may(by(1))]).toEqual([true, true, true, false, false]);
    await decidePoints(teacher, { id, status: "REFUSED", note: "ZZ unclear photo" });
    const second = await ticket("s2");
    await claim(2, { id, fileId: second });
    expect((await row(id)).fileId).toBe(second);
    // Sent again with no other file, the proof stays.
    await decidePoints(teacher, { id, status: "REFUSED", note: "ZZ again" });
    await claim(2, { id });
    expect((await row(id)).fileId).toBe(second);
  });

  it("the office decides what is sent to nobody; a teacher who leaves gives theirs to the office, which is told, and so is a guide's research student", async () => {
    const { id } = await claim(3, { teacherMembershipId: null, title: "ZZ Office claim" });
    expect(await notices("ctrl2", "activityPoints.notifyClaimTitle")).toBe(1);
    expect((await pointClaims(office)).items.map((x) => [x.id, x.mayDecide])).toEqual([[id, true]]);
    expect((await pointClaims(h.ctx("principal"))).items.map((x) => x.mayDecide)).toEqual([false]);
    expect(await refusalOf(decidePoints(h.ctx("principal"), { id, status: "APPROVED", given: 20 }))).toHaveProperty("key");
    expect((await pointClaims(other)).total).toBe(0);
    await decidePoints(office, { id, status: "APPROVED", given: 20 });
    await db.studentTrack.create({ data: { schoolId: h.id, studentMembershipId: s(4), programmeId: h.programmeId, kind: "HONOURS_RESEARCH", name: "ZZ Fluids", fromSemester: 7, creditsTenths: 120, guideMembershipId: teacher.membershipId, createdByUserId: h.user.ctrl2! } });
    const waiting = await db.activityPoint.findMany({ where: { teacherMembershipId: teacher.membershipId, status: "CLAIMED" }, select: { id: true } });
    expect(waiting).toHaveLength(1);
    const { writeStaffLeaving } = await import("@/lib/staff-leaving");
    expect(await writeStaffLeaving({ schoolId: h.id, membershipId: teacher.membershipId!, lastDay: "2026-10-19", reason: "RESIGNED" as never, actorUserId: h.user.ctrl2! })).toMatchObject({ ok: true });
    expect((await pointClaims(office)).items.map((x) => x.id)).toEqual([waiting[0]!.id]);
    expect([await notices("ctrl2", "activityPoints.notifyLeaverTitle"), await notices("ctrl2", "academics.notifyGuideLeftTitle")]).toEqual([1, 1]);
    expect((await myPoints(by(2))).teachers.map((x) => x.membershipId)).toEqual([other.membershipId]);
    expect(await refusalOf(claim(2, { title: "ZZ For one who left" }))).toMatchObject({ key: "activityPoints.refuseTeacher" });
  });

  it("the three pages, in three languages, and each student's total beside what is asked", async () => {
    await db.mentoringGroup.create({ data: { schoolId: h.id, termId: h.term, facultyMembershipId: other.membershipId!, name: "ZZ Group", members: { create: [{ schoolId: h.id, studentMembershipId: s(1) }] } } as never });
    const { default: Mine } = await import("@/app/(app)/student/points/page");
    const { default: Teacher } = await import("@/app/(app)/faculty/points/page");
    const { default: Office } = await import("@/app/(app)/admin/academics/points/page");
    const q = (over: Record<string, string> = {}) => ({ searchParams: Promise.resolve(over) });
    who.ctx = by(1);
    const words = await page(Mine as never, {});
    expect(words).toMatch(/Points: 15 of 100.*Points still to earn: 85\..*ZZ Village tank Approved.*points given: 15 of 20.*Answer: ZZ 60 hours are shown/);
    expect(words).toContain("(my mentor)");
    await claim(1, { kind: "SKILLS", title: "ZZ Tailoring", teacherMembershipId: other.membershipId });
    for (const locale of ["en", "hi", "mr"] as const) {
      who.locale = locale;
      who.ctx = by(1);
      const texts = [await page(Mine as never, {})];
      who.ctx = other;
      texts.push(await page(Teacher as never, q()), await page(Teacher as never, q({ show: "decided" })));
      who.ctx = office;
      texts.push(await page(Office as never, q()), await page(Office as never, q({ show: "decided" })));
      expect(texts.join(" ")).not.toMatch(/(activityPoints|academics|examCell)\.[a-z]/);
    }
    who.locale = "en";
    who.ctx = other;
    expect(await page(Teacher as never, q())).toMatch(/ZZ Tailoring Waiting.*Points given.*Approve Refuse/);
    who.ctx = office;
    const all = await page(Office as never, q());
    expect(all).toMatch(/s1 .*15 100 85 to go/);
    expect(all).toMatch(/s2 .*0 75 75 to go/);
    expect(all).toMatch(/s3 .*20 — no figure for the year entered/);
    expect(all).toMatch(/s4 .*0 — way of entry not recorded/);
  });

  it("the student's own download holds the tracks and the claims; the doors answer what their schemas say, and refuse the others", async () => {
    const { personExport } = await import("@/lib/person-export");
    const doc = JSON.stringify((await personExport({ ...by(1), role: "STUDENT" }, s(1))).document);
    expect(doc).toContain("ZZ Village tank");
    const post = (run: (r: Request) => Promise<Response>, body: object) => run(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    who.ctx = by(1);
    const mine = myActivityPointsSchema.parse(await (await myPointsDoor()).json());
    expect(mine).toMatchObject({ total: 15, target: 100 });
    const id = mine.items.find((x) => x.title === "ZZ Tailoring")!.id;
    expect((await pointsDoor(new Request("http://localhost/x"))).status).toBe(403);
    who.ctx = other;
    expect((await myPointsDoor()).status).toBe(403);
    expect(activityPointsSchema.parse(await (await pointsDoor(new Request("http://localhost/x?status=WAITING"))).json()).items.map((x) => x.id)).toEqual([id]);
    expect((await post(decideDoor, { id, status: "APPROVED", given: 21 })).status).toBe(422);
    expect(await (await post(decideDoor, { id, status: "REFUSED", note: "ZZ see me" })).json()).toEqual({ changed: true });
    who.ctx = by(1);
    expect((await post(withdrawDoor, { id })).status).toBe(409);
  });

  it("the years the council's norms are read for follow the college's own clock", async () => {
    const { TeachersNotes } = await import("@/components/academics/load");
    const ratios = [{ needed: 1, faculty: 1, students: 1 }] as never;
    vi.setSystemTime(new Date("2027-05-31T20:00:00Z"));
    const at = (zone: string) => HTML(React.createElement(TeachersNotes, { t: say, ratios, zone }));
    const [india, utc] = [at("Asia/Kolkata"), at("UTC")];
    vi.setSystemTime(new Date("2026-10-20T06:30:00Z"));
    expect(india).not.toBe(utc);
  });
});

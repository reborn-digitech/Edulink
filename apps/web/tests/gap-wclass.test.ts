/**
 * What was wrong on the pages of teaching, mentoring and the student's day (read in a browser, December 2026):
 *  - a course's forms lost what was typed on a refusal, and a moot court that ends before it starts said only "Some of
 *    this needs another look." (STU-1);
 *  - one press ended a mentorship for good, and an ended one still offered its button and "Say hello" (STU-3);
 *  - the queue of asks was drawn with one time by the server and another by the browser (STU-6);
 *  - a college student was sent to "your school", and sentences counted, named or dated a thing wrongly (STU-8 to STU-23).
 * One ZZ college and one ZZ school of this suite's own, removed by the ids it collected.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { PLATFORM_FEATURES, type CourseAttendance, type InternshipView, type ProjectView, type SiteEnquiryRow } from "@edulink/contracts";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ push() {}, refresh() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
// The guardian's home asks whether a cookie is there, which the stand-in jar does not answer.
vi.mock("next/headers", async (importOriginal) => {
  const real = await importOriginal<typeof import("./stubs/next-headers")>();
  return { ...real, cookies: async () => ({ ...(await real.cookies()), has: () => false }) };
});
const ended: string[] = [];
vi.mock("@/app/(app)/mentoring/actions", () => ({ consent: async () => ({ ok: true }), say: async () => ({ ok: true }), close: async (threadId: string) => (ended.push(threadId), { ok: true }), askForMentor: async () => ({ ok: true }), pair: async () => ({ ok: true }), decideRequest: async () => ({ ok: true }) }));

import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { createSession, getSession } from "@/lib/session";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { setFeaturesForTests } from "@/lib/platform-features";
import { setActivePlansForTests } from "@/lib/person-plans";
import { getMentorship } from "@/lib/mentoring";
import { AttendanceTable, projectionText } from "@/components/academics/parts";
import { ProjectList } from "@/components/placement/projects";
import { InternshipStaffList } from "@/components/placement/internships";
import * as faculty from "@/app/(app)/faculty/actions";
import { setWorkAction } from "@/app/(app)/faculty/work/actions";
import { EnquiriesSection } from "@/app/(app)/admin/website/editor/enquiries-section";
import { MentorPanel } from "@/app/(app)/mentoring/[threadId]/panel";
import MentoringPage from "@/app/(app)/mentoring/page";
import PeoplePage from "@/app/(app)/remarks/people/page";
import OfferingPage from "@/app/(app)/faculty/offerings/[offeringId]/page";
import StudentHome from "@/app/(app)/student/page";
import ParentDashboard from "@/app/(app)/parent/page";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

// The .tsx pages compile to the classic runtime here.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const TODAY = todayKey("Asia/Kolkata");
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};
const users: string[] = [];
type At = "college" | "school";

async function person(who: string, role: string | null, at: At, extra: { birthdate?: Date; isMinor?: boolean } = {}) {
  u[who] = (await db.user.create({ data: { name: `ZZ Wclass ${who}`, email: `zz-gap-wclass-${who.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true, ...extra }, select: { id: true } })).id;
  users.push(u[who]!);
  if (role) m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id[at]!, role, status: "ACTIVE" }, select: { id: true } })).id;
}
async function as(who: string, role: string, at: At = "college") {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: role === "PARENT" || role === "EXPERT" ? null : id[at]!, role: role as never });
  return (await getSession())!;
}
const wrap = (node: React.ReactNode) => React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node));
const html = (node: React.ReactNode) => renderToStaticMarkup(wrap(node));
/** The home as drawn, the parts of it that load by themselves worked out first. */
async function settle(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(settle)) as Promise<React.ReactNode>;
  if (!React.isValidElement(node)) return node;
  const el = node as React.ReactElement<{ children?: React.ReactNode }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return settle(await (el.type as (p: unknown) => Promise<React.ReactNode>)(el.props));
  const children = el.props.children;
  if (typeof children === "function" || children === undefined) return el;
  return Array.isArray(children) ? React.cloneElement(el, undefined, ...((await settle(children)) as React.ReactNode[])) : React.cloneElement(el, undefined, await settle(children));
}
const text = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const mentoring = async () => text(html(await MentoringPage({ searchParams: Promise.resolve({}) })));
const people = async (role?: string) => text(html(await PeoplePage({ searchParams: Promise.resolve(role ? { role } : {}) })));
const offering = async (tab: string) => html(await OfferingPage({ params: Promise.resolve({ offeringId: id.offering! }), searchParams: Promise.resolve({ tab }) }));
/** A form's action answered in place: what it says, at which box, and what it kept; a redirect gives its address. */
type InPlace = (previous: FormState, form: FormData) => Promise<FormState>;
async function post(action: unknown, values: Record<string, string>): Promise<FormState | string> {
  const form = new FormData();
  for (const [k, v] of Object.entries(values)) form.set(k, v);
  const act = action as InPlace;
  return (act.length > 1 ? act(FORM_IDLE, form) : (action as (form: FormData) => Promise<FormState>)(form)).catch((e: { digest?: string; message?: string }) => `${e.digest ?? e.message}`);
}

beforeAll(async () => {
  for (const [at, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const) {
    id[at] = (await db.school.create({ data: { name: `ZZ Gap wclass ${at} ${STAMP}`, slug: `zz-gap-wclass-${at}-${STAMP}`, code: `ZGW${at[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-wclass-${at}-${STAMP}@test.invalid`, kind, timezone: "Asia/Kolkata", isTestFixture: true, teachingDays: "0,1,2,3,4,5,6" }, select: { id: true } })).id;
  }
  await db.schoolModule.create({ data: { schoolId: id.college!, module: "ACADEMICS" } });
  const year = new Date().getUTCFullYear();
  const adult = { birthdate: new Date(Date.UTC(year - 21, 0, 15)), isMinor: false };
  const minor = { birthdate: new Date(Date.UTC(year - 16, 0, 15)), isMinor: true };
  await person("office", "ADMIN", "college");
  await person("faculty", "FACULTY", "college");
  await person("adult", "STUDENT", "college", adult);
  await person("minor", "STUDENT", "college", minor);
  await person("father", null, "college");
  await person("head", "ADMIN", "school");
  await person("pupil", "STUDENT", "school", minor);
  await person("mother", null, "school");
  await person("mentor", null, "college");
  await person("mentorTwo", null, "college");
  await db.guardianship.createMany({ data: [
    { parentUserId: u.father!, studentMembershipId: m.minor!, studentSchoolId: id.college!, relation: "PARENT", status: "ACTIVE" },
    { parentUserId: u.mother!, studentMembershipId: m.pupil!, studentSchoolId: id.school!, relation: "PARENT", status: "ACTIVE" },
  ] });
  for (const who of ["mentor", "mentorTwo"]) id[who] = (await db.expertProfile.create({ data: { userId: u[who]!, headline: "ZZ Wclass biologist", offering: "MENTORING", mentorCapacity: 40, publishedAt: new Date(), verifiedAt: new Date() }, select: { id: true } })).id;
  id.term = (await db.academicTerm.create({ data: { schoolId: id.college!, name: "ZZ Now", academicYear: "2026–27", startsOn: addDaysToKey(TODAY, -60), endsOn: addDaysToKey(TODAY, 40), registrationOpensOn: addDaysToKey(TODAY, -60), registrationClosesOn: addDaysToKey(TODAY, -50) }, select: { id: true } })).id;
  const dept = (await db.department.create({ data: { schoolId: id.college!, code: "LAW", name: "ZZ Law" }, select: { id: true } })).id;
  const programme = (await db.programme.create({ data: { schoolId: id.college!, departmentId: dept, code: "LLB", name: "ZZ LLB", level: "UG", durationYears: 3, regulator: "BCI" }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId: id.college!, programmeId: programme, name: "ZZ LLB 2026", effectiveYear: 2026, passingRules: "{}" }, select: { id: true } })).id;
  const course = (await db.course.create({ data: { schoolId: id.college!, schemeId: scheme, code: "EVID", name: "ZZ Evidence", semester: 1, creditsL: 3, kind: "CORE", outcomes: JSON.stringify([{ code: "CO1", text: "ZZ weigh a witness" }]) }, select: { id: true } })).id;
  id.offering = (await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term, courseId: course, facultyMembershipId: m.faculty, lectureHours: 3 }, select: { id: true } })).id;
}, 120_000);

beforeEach(() => {
  setFeaturesForTests([...PLATFORM_FEATURES]);
  setActivePlansForTests([]);
});
afterEach(() => {
  vi.useRealTimers();
  setFeaturesForTests([...PLATFORM_FEATURES]);
  __resetCookies();
  __setHeaders({});
});
afterAll(async () => {
  const schools = [id.college, id.school].filter((x): x is string => Boolean(x));
  if (schools.length) {
    await db.mentorThread.deleteMany({ where: { schoolId: { in: schools } } });
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
  }
  if (users.length) {
    await db.expertProfile.deleteMany({ where: { userId: { in: users } } });
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("STU-1: a course's forms keep what was typed", () => {
  it("a plan with one wrong line is refused at the plan, every line of it kept; put right, it is saved", async () => {
    await as("faculty", "FACULTY");
    const plan = "1 | ZZ Relevancy | CO1 |\nZZ no week here";
    expect(await post(faculty.savePlanAction, { offeringId: id.offering!, plan })).toMatchObject({ ok: false, field: "plan", message: t("academics.refusePlanLine", { line: "ZZ no week here" }), values: { plan } });
    expect(await post(faculty.savePlanAction, { offeringId: id.offering!, plan: "99 | ZZ Relevancy | CO1 |" })).toMatchObject({ ok: false, field: "plan" });
    expect(await post(faculty.savePlanAction, { offeringId: id.offering!, plan: "1 | ZZ Relevancy | CO1 |" })).toMatchObject({ ok: true, message: t("academics.planSaved") });
  });

  it("a moot court that ends before it starts says so at its end, the day and times kept; a second at one hour is refused at its start", async () => {
    await as("faculty", "FACULTY");
    const typed = { offeringId: id.offering!, classKind: "MOOT_COURT", dateKey: TODAY, from: "15:00", to: "14:00" };
    expect(await post(faculty.addSingleClassAction, typed)).toMatchObject({ ok: false, field: "to", message: "The class must end after it starts.", values: { dateKey: TODAY, from: "15:00", to: "14:00" } });
    expect(await post(faculty.addSingleClassAction, { ...typed, from: "" })).toMatchObject({ ok: false, field: "from" });
    expect(await post(faculty.addSingleClassAction, { ...typed, dateKey: addDaysToKey(TODAY, 90), to: "16:00" })).toMatchObject({ ok: false, field: "dateKey" });
    expect(await post(faculty.addSingleClassAction, { ...typed, to: "16:00" })).toMatchObject({ ok: true });
    expect(await post(faculty.addSingleClassAction, { ...typed, to: "16:00" })).toMatchObject({ ok: false, field: "from", message: t("academics.refuseSingleOverlap") });
  });

  it("the forms beside them answer the same way: a resource, the review, a mentor's note and group, a piece of work", async () => {
    await as("faculty", "FACULTY");
    expect(await post(faculty.addItemAction, { offeringId: id.offering!, kind: "NOTES", title: "ZZ Notes", url: "", coCodes: "" })).toMatchObject({ ok: false, field: "url", values: { title: "ZZ Notes" } });
    expect(await post(faculty.addItemAction, { offeringId: id.offering!, kind: "NOTES", title: "ZZ Notes", url: "https://example.org/n", coCodes: "CO9" })).toMatchObject({ ok: false, field: "coCodes" });
    expect(await post(faculty.reviewAction, { offeringId: id.offering!, note: "ZZ read it all" })).toMatchObject({ ok: false, values: { note: "ZZ read it all" } });
    expect(await post(faculty.mentoringNoteAction, { groupId: "czznogroup0000000000000", studentMembershipId: m.adult!, note: "ZZ a long note" })).toMatchObject({ ok: false, values: { note: "ZZ a long note" } });
    expect(await post(faculty.mentoringGroupAction, { termId: id.term!, facultyMembershipId: m.faculty!, name: "ZZ Group" })).toMatchObject({ ok: false, values: { name: "ZZ Group" } });
    expect(await post(setWorkAction, { offeringId: id.offering!, title: "ZZ Essay", body: "ZZ write a page", category: "", points: "", dueAt: "2020-01-01T10:00", publish: "false" })).toMatchObject({ ok: false, field: "dueAt", message: t("collegeWork.refusePastDue"), values: { body: "ZZ write a page" } });
  });
});

describe("STU-3: ending a mentorship", () => {
  let dom: Dom;
  const asked: string[] = [];
  let answer = false;
  beforeAll(async () => {
    dom = await setUpDom("http://localhost:3000/mentoring/zz");
    vi.stubGlobal("confirm", (q: string) => (asked.push(q), answer));
    (dom.window as unknown as { confirm: unknown }).confirm = (q: string) => (asked.push(q), answer);
  });
  afterAll(async () => {
    await dom.unmountAll();
    dom.window.close();
    vi.unstubAllGlobals();
    (globalThis as { React?: typeof React }).React = React;
  });
  const panel = { threadId: "zz-thread", messages: [], canPost: true, awaitingConsent: false, canAgree: false, ownWord: true, canClose: true, closed: false };

  it.each([["the button at the foot", {}, "mentoring.endThis"], ["the guardian's No", { canPost: false, awaitingConsent: true, canAgree: true }, "mentoring.noEndIt"]] as const)("%s asks first, and ends nothing until the answer is yes", async (_n, flags, label) => {
    ended.length = 0;
    asked.length = 0;
    const { host } = await dom.mount(React.createElement(MentorPanel, { ...panel, ...flags } as Parameters<typeof MentorPanel>[0]));
    // The drawn words are the dictionary's, or its keys where none is loaded.
    const button = [...host.querySelectorAll("button")].find((b) => [t(label), label].includes(b.textContent ?? ""));
    answer = false;
    await dom.click(button);
    expect([asked.length, ended]).toEqual([1, []]);
    answer = true;
    await dom.click(button);
    expect(ended).toEqual(["zz-thread"]);
  });
});

describe("STU-3: a mentorship that has ended", () => {
  it("nobody is offered its end again, and nobody is told to say hello", async () => {
    const thread = await db.mentorThread.create({ data: { schoolId: id.college!, expertProfileId: id.mentorTwo!, expertUserId: u.mentorTwo!, studentMembershipId: m.minor!, createdByMembershipId: m.office!, purpose: "ZZ finding a way in", status: "ACTIVE" }, select: { id: true } });
    const canEnd = async () => [(await getMentorship(await as("office", "ADMIN"), thread.id)).canEnd, (await getMentorship(await as("father", "PARENT"), thread.id)).canEnd];
    expect(await canEnd()).toEqual([true, true]);
    await db.mentorThread.update({ where: { id: thread.id }, data: { status: "CLOSED", closedAt: new Date() } });
    expect(await canEnd()).toEqual([false, false]);
    await db.mentorThread.delete({ where: { id: thread.id } });
    const drawn = text(html(React.createElement(MentorPanel, { threadId: "zz", messages: [], canPost: false, awaitingConsent: false, canAgree: false, ownWord: false, canClose: false, closed: true } as Parameters<typeof MentorPanel>[0])));
    expect(drawn).not.toContain("Say hello");
    expect(drawn).toContain("No messages were written.");
  });
});

describe("STU-6, STU-8, STU-9: the mentoring page", () => {
  it("the queue of asks is drawn with the server's time, whatever the hour is where it is read", async () => {
    const thread = await db.mentorThread.create({ data: { schoolId: id.college!, expertProfileId: id.mentorTwo!, expertUserId: u.mentorTwo!, studentMembershipId: m.adult!, createdByMembershipId: m.adult!, purpose: "ZZ asking for a way in", status: "REQUESTED" }, select: { id: true } });
    await as("office", "ADMIN");
    const page = await MentoringPage({ searchParams: Promise.resolve({}) });
    const now = html(page);
    expect(text(now)).toMatch(/asked (now|\d+ seconds? ago)/);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 7_000 });
    expect(html(page)).toBe(now);
    vi.useRealTimers();
    expect(text(now)).toContain("1 student asking for a mentor");
    await db.mentorThread.delete({ where: { id: thread.id } });
  });

  it("a college student of either age is sent to their college; a pupil still to their school", async () => {
    await as("adult", "STUDENT");
    const adult = await mentoring();
    expect(adult).toContain("Someone from outside the college");
    expect(adult).not.toMatch(/your school|outside school/i);
    await as("minor", "STUDENT");
    const minor = await mentoring();
    expect(minor).toContain("Your college looks at it first. If they agree, your guardian has to say yes too.");
    expect(minor).not.toMatch(/your school|outside school/i);
    await as("pupil", "STUDENT", "school");
    const pupil = await mentoring();
    expect(pupil).toContain("Someone from outside school who can help you with something over time");
    expect(pupil).toContain(t("mentoring.intro"));
    expect(pupil).toContain("Your school looks at it first");
    expect(pupil).not.toMatch(/college/i);
  });

  it("one mentorship waiting is one, two are two", async () => {
    const waiting = async (who: string) => (await db.mentorThread.create({ data: { schoolId: id.college!, expertProfileId: id[who]!, expertUserId: u[who]!, studentMembershipId: m.minor!, createdByMembershipId: m.office!, purpose: "ZZ finding a way in", status: "PENDING_CONSENT" }, select: { id: true } })).id;
    const one = await waiting("mentor");
    await as("father", "PARENT");
    expect(await mentoring()).toContain("1 mentorship needs your agreement before anyone can send a message.");
    const two = await waiting("mentorTwo");
    expect(await mentoring()).toContain("2 mentorships need your agreement before anyone can send a message.");
    await db.mentorThread.deleteMany({ where: { id: { in: [one, two] } } });
  });
});

describe("the words of the student's day and of a course", () => {
  const row = (over: Partial<CourseAttendance>): CourseAttendance => ({ offeringId: "zz", courseCode: "EVID", courseName: "ZZ Evidence", held: 12, attended: 11, percent: 91.7, threshold: 75, eligible: true, condoned: false, remaining: 0, canMiss: 0, ...over }) as CourseAttendance;

  it("STU-10: with no class left in the term, nobody is told to attend all 0 left", () => {
    expect(projectionText(t, row({}))).toBe("No more classes this term");
    expect(text(html(React.createElement(AttendanceTable, { t, rows: [row({})] })))).not.toContain("Attend all 0");
    expect(projectionText(t, row({ remaining: 4 }))).toBe("Attend all 4 left to stay on the line");
    expect(projectionText(translator("hi"), row({}))).not.toContain("0");
  });

  it("STU-17: the indirect part of an outcome has one name, the survey it is read from", async () => {
    await as("faculty", "FACULTY");
    const page = text(await offering("file"));
    expect(page).toContain("The course feedback, once it is in, counts for 20%");
    expect(page).not.toMatch(/exit survey/i);
    for (const locale of ["en", "hi", "mr"] as const) {
      const tr = translator(locale);
      const name = tr("academics.colIndirect");
      expect([tr("academics.attainmentSurveyShare", { survey: 20 }), tr("collegeHub.indirectFromSurvey"), tr("academics.fieldSurveyPercent")].map((s) => s.toLowerCase().includes(name.toLowerCase())), locale).toEqual([true, true, true]);
    }
  });

  it("STU-18: a project's review and a diary's day are written day first", () => {
    const project = { id: "zz", title: "ZZ Bridge", guideName: "ZZ Guide", guideMembershipId: "zz-guide", students: [], marks: null, reviews: [{ on: "2026-11-01", byName: "ZZ Guide", note: "ZZ good", marks: null }] } as unknown as ProjectView;
    const projects = text(html(React.createElement(ProjectList, { projects: [project], t, back: "/", myMembershipId: "zz-other" })));
    expect(projects).toContain("01/11/2026");
    expect(projects).not.toContain("2026-11-01");
    const internship = { id: "zz", studentName: "ZZ Asha", company: "ZZ Works", role: "ZZ", status: "APPROVED", kind: "INDUSTRY", from: "2026-05-01", to: "2026-06-01", windowSemester: 6, files: [], diary: [{ on: "2026-05-18", hours: 6, text: "ZZ surveyed" }], hours: 6 } as unknown as InternshipView;
    const list = text(html(React.createElement(InternshipStaffList, { internships: [internship], t, back: "/", canDecide: false, supervisors: [], rule: { creditsMin: 1, creditsMax: 4, hoursMin: 1, hoursMax: 100 }, ruleKinds: [] })));
    expect(list).toContain("18/05/2026");
    expect(list).not.toContain("2026-05-18");
  });

  it("STU-19: with the questions all answered, the list of new ones says that none is new", () => {
    const list = (enquiries: Partial<SiteEnquiryRow>[], counts: Record<"NEW" | "REPLIED" | "CLOSED", number>) => text(html(React.createElement(EnquiriesSection, { inbox: { enquiries: enquiries as SiteEnquiryRow[], counts }, when: (x: string) => x })));
    expect(list([], { NEW: 0, REPLIED: 2, CLOSED: 0 })).toContain("No new questions.");
    expect(list([], { NEW: 0, REPLIED: 0, CLOSED: 0 })).toContain("No questions yet.");
  });

  it("STU-22: a college student's lectures are in order, a pupil's day period by period, and a closed college is not a school", async () => {
    const home = async (page: Promise<React.ReactNode>) => text(renderToStaticMarkup((await settle(wrap(await page))) as React.ReactElement));
    await as("minor", "STUDENT");
    const student = await home(StudentHome());
    expect(student).toContain("Your lectures today, in order. The whole week is on your timetable.");
    expect(student).not.toContain("period by period");
    await as("father", "PARENT");
    const guardian = await home(ParentDashboard({ searchParams: Promise.resolve({}) }));
    expect(guardian).toContain("Today's lectures, in order. The whole week is on the Timetable page.");
    await as("pupil", "STUDENT", "school");
    expect(await home(StudentHome())).toContain(t("student.todayLessonsBody"));
    // On a day the college does not teach.
    await db.school.update({ where: { id: id.college! }, data: { teachingDays: String((new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 1) % 7) } });
    await as("minor", "STUDENT");
    const closed = await home(StudentHome());
    await db.school.update({ where: { id: id.college! }, data: { teachingDays: "0,1,2,3,4,5,6" } });
    expect(closed).toContain("The college is closed today.");
    expect(closed).not.toContain("No school");
  });

  it("STU-23: whom to write to, in a college's words at a college and a school's at a school", async () => {
    await as("faculty", "FACULTY");
    const lecturer = await people();
    expect(lecturer).toContain("Students and parents write to the college's staff. Staff can write to anyone at the college.");
    expect(lecturer).toMatch(/Students ·? ?\d/);
    expect(lecturer).toContain("College office");
    for (const [who, role] of [["adult", "STUDENT"], ["father", "PARENT"]] as const) {
      await as(who, role);
      const page = await people();
      expect(page, who).toContain("About a student");
      expect(page, who).not.toMatch(/pupil|school's|School admin/i);
    }
    await as("pupil", "STUDENT", "school");
    const pupil = await people();
    expect(pupil).toContain(t("convo.rule"));
    expect(pupil).toContain("About a pupil");
    expect(pupil).toContain("School admin");
  });
});

/**
 * EIGHT SMALL POINTS the second readers of 23 December 2026 noted, each with its entry's own figures: marks a form left
 * open puts back (ODDS-01), a mentor pairing nobody tells the grown student of (02), what a consent switch opens (03),
 * the website's older questions (04), a deposit given back that the Tally file never showed (05), a deposit paid in two
 * years (06), a notice that led a teacher to a closed page (07), and two counts of one unit (08).
 *
 * One ZZ college and one ZZ school of this suite's own, removed by the ids it collected.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { PLATFORM_FEATURES } from "@edulink/contracts";
import { en } from "@/lib/i18n/en";
import { DICTIONARIES } from "@edulink/i18n";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { setFeaturesForTests } from "@/lib/platform-features";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { createSchool } from "@/lib/superuser";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider, loadDictionary } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { practicalSheet, savePracticals } from "@/lib/stream-records";
import { savePracticalsAction } from "@/app/(app)/admin/stream-records/actions";
import { saveJuryMarks } from "@/lib/studio";
import { runJob } from "@/lib/jobs";
import { siteInbox } from "@/lib/site-inbox";
import { applicationView, apply, withdraw } from "@/lib/admissions";
import { accountsOverview } from "@/lib/accounts";
import { carryForward } from "@/lib/fees-reports";
import { recordCounterPayment } from "@/lib/fees-payments";
import { leaveCollege } from "@/lib/college-records";
import { depositsList, recordDepositReturn } from "@/lib/deposits";
import { tallyReceipts } from "@/lib/tally-export";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/" }));

const db = new PrismaClient();
const { hi, mr } = DICTIONARIES as unknown as Record<"hi" | "mr", typeof en>;
const t = translator("en");
const TZ = "Asia/Kolkata";
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gapodds-${who}-${STAMP}@test.invalid`;
const TODAY = todayKey(TZ);
const D = (n: number) => addDaysToKey(TODAY, n);
const R = (rupees: number) => rupees * 100;
const FIRST = `${TODAY.slice(0, 7)}-01`;
const LAST_END = addDaysToKey(FIRST, -1);
const LAST_FIRST = `${LAST_END.slice(0, 7)}-01`;
const DAY_MS = 86_400_000;
const ids: Record<string, string> = {};
const users: string[] = [];
const schools: string[] = [];

async function as(who: string, role: string, at: string | null = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: at ? ids[at]! : null, role: role as never });
  return (await getSession())!;
}
async function person(who: string, role: string | null, at = "college", extra: Record<string, unknown> = {}): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Odds ${who}`, email: MAIL(who), prefs: "{}", isTestFixture: true, birthdate: new Date("2004-01-01T00:00:00Z"), isMinor: false, ...extra }, select: { id: true } })).id;
  users.push(ids[who]!);
  if (role) ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[at]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { joinedAt: new Date("2024-06-15T00:00:00Z"), studentCode: `ZZGO${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}
const wrap = (node: React.ReactNode) => React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node));
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const draw = (node: React.ReactNode) => words(renderToStaticMarkup(wrap(node)));

beforeAll(async () => {
  ids.operator = (await db.user.create({ data: { name: "ZZ Odds Operator", email: MAIL("op"), isSuperuser: true, isTestFixture: true }, select: { id: true } })).id;
  users.push(ids.operator);
  const operator = { user: { id: ids.operator, isSuperuser: true, email: MAIL("op") } } as unknown as ActiveContext;
  const made = await createSchool(operator, { contactEmail: MAIL("college"), timezone: TZ, name: `ZZ Gap odds college ${STAMP}`, kind: "COLLEGE", streams: ["ENGINEERING", "ARCHITECTURE"] });
  if (!made.ok) throw new Error(made.errorKey);
  ids.college = made.schoolId;
  schools.push(ids.college);
  await db.school.update({ where: { id: ids.college }, data: { isTestFixture: true } });
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "WEBSITE", "SCHOLARSHIPS"].map((module) => ({ schoolId: ids.college!, module })), skipDuplicates: true });
  ids.school = (await db.school.create({ data: { name: `ZZ Gap odds school ${STAMP}`, slug: `zz-gap-odds-school-${STAMP}`, code: `ZGO${String(STAMP).slice(-7)}`, contactEmail: MAIL("school"), timezone: TZ, kind: "SCHOOL", isTestFixture: true, verifiedAt: new Date(), profilePublishedAt: new Date() }, select: { id: true } })).id;
  schools.push(ids.school);
  for (const [who, role] of [["admin", "ADMIN"], ["accounts", "ACCOUNTS"], ["teacher", "FACULTY"], ["hod", "HOD"], ["juror", "FACULTY"], ["officer", "FACULTY"], ["asha", "STUDENT"], ["bilal", "STUDENT"], ["chitra", "STUDENT"]] as const) await person(who, role);
  setFeaturesForTests([...PLATFORM_FEATURES]);
  const S = ids.college;
  ids.dept = (await db.department.create({ data: { schoolId: S, code: "GEN", name: "ZZ Odds Department", hodMembershipId: ids.hodM }, select: { id: true } })).id;
  ids.term = (await db.academicTerm.create({ data: { schoolId: S, name: "ZZ Odds term", academicYear: "2026–27", startsOn: D(-60), endsOn: D(60), registrationOpensOn: D(-70), registrationClosesOn: D(-50) }, select: { id: true } })).id;
  const offering = async (key: string, code: string, stream: string) => {
    const programmeId = (await db.programme.create({ data: { schoolId: S, departmentId: ids.dept!, code, name: `ZZ Odds ${code}`, level: "UG", durationYears: 4, intake: 60, regulator: "AICTE", stream }, select: { id: true } })).id;
    const schemeId = (await db.scheme.create({ data: { schoolId: S, programmeId, name: `ZZ Odds ${code}`, effectiveYear: 2025 }, select: { id: true } })).id;
    const courseId = (await db.course.create({ data: { schoolId: S, schemeId, code, name: `ZZ Odds ${code} course`, semester: 1, creditsL: 2, creditsP: 2 }, select: { id: true } })).id;
    ids[key] = (await db.courseOffering.create({ data: { schoolId: S, termId: ids.term!, courseId, facultyMembershipId: ids.teacherM!, practicalHours: 2 }, select: { id: true } })).id;
    await db.courseRegistration.createMany({ data: ["asha", "bilal", "chitra"].map((who) => ({ schoolId: S, studentMembershipId: ids[`${who}M`]!, offeringId: ids[key]!, termId: ids.term!, kind: "CORE" })) });
  };
  await offering("lab", "ZZLAB", "ENGINEERING");
  await offering("design", "ZZDES", "ARCHITECTURE");
}, 120_000);

afterEach(() => {
  vi.useRealTimers();
  setFeaturesForTests([...PLATFORM_FEATURES]);
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  setFeaturesForTests(null);
  // A walk-in pupil or an operator's invitation may have made an account of its own: read before the schools go.
  const own = await db.user.findMany({ where: { email: { endsWith: `-${STAMP}@test.invalid`, startsWith: "zz-gapodds-" } }, select: { id: true } });
  const people = [...new Set([...users, ...own.map((u) => u.id)])];
  await db.rateLimit.deleteMany({ where: { bucket: { in: people.map((id) => `admissions-apply:${id}`) } } });
  await db.mentorThread.deleteMany({ where: { schoolId: { in: schools } } });
  await db.expertProfile.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { targetId: { in: schools } }, { actorUserId: { in: people } }] } });
  await db.invite.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.updateMany({ where: { id: { in: schools } }, data: { admissionsContactMembershipId: null } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 120_000);

/** A browser page for React to draw in; `vi.unstubAllGlobals` puts it away. */
function browser(): Window & typeof globalThis {
  // jsdom is borrowed from the phone app's jest, as tests/gap-record.test.ts does.
  const jest = createRequire(createRequire(resolve(__dirname, "../../mobile/package.json")).resolve("jest-expo/package.json"));
  const { JSDOM } = createRequire(jest.resolve("jest-environment-jsdom/package.json"))("jsdom") as { JSDOM: new (h: string, o: object) => { window: Window & typeof globalThis } };
  const win = new JSDOM("<main></main>", { url: "http://localhost/", pretendToBeVisual: true }).window;
  const names = ["window", "document", "HTMLElement", "HTMLInputElement", "Element", "Node", "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"] as const;
  for (const n of names) vi.stubGlobal(n, n === "window" ? win : (win as unknown as Record<string, unknown>)[n]);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  return win;
}

/* --------------------------------------------------------------- ODDS-01 */

describe("ODDS-01: a practicals form left open since the morning", () => {
  const marks = async (no: number) => Object.fromEntries((await db.practicalRecord.findMany({ where: { offeringId: ids.lab, experimentNo: no }, select: { studentMembershipId: true, marks: true } })).map((r) => [["asha", "bilal", "chitra"].find((w) => ids[`${w}M`] === r.studentMembershipId)!, r.marks]));
  /** What a browser sends of the form as it was drawn, with what the teacher typed over it. */
  async function formOf(no: number, typed: Record<string, string>): Promise<FormData> {
    const { ExperimentFields } = await import("@/components/stream-records/experiment-fields");
    const sheet = await practicalSheet(await as("teacher", "FACULTY"), { offeringId: ids.lab });
    const html = renderToStaticMarkup(wrap(React.createElement(ExperimentFields, { students: sheet.students, records: sheet.records, nextNo: no, today: TODAY, locale: "en" })));
    const form = new FormData();
    form.set("offeringId", ids.lab!);
    form.set("back", "/faculty/practicals");
    for (const [tag] of html.matchAll(/<input[^>]*>/g)) {
      const at = (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]?.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
      const name = at("name");
      if (!name || (at("type") === "checkbox" && !/ checked/.test(tag))) continue;
      form.append(name, at("value") ?? "");
    }
    for (const [k, v] of Object.entries(typed)) form.set(k, v);
    return form;
  }

  it("Asha's 14 corrected to 17 by the head stays 17 when the teacher saves Bilal's mark, and the teacher is told", async () => {
    const teacher = await as("teacher", "FACULTY");
    await savePracticals(teacher, { offeringId: ids.lab!, experimentNo: 1, title: "ZZ Pendulum", performedOn: D(-3), entries: [{ studentMembershipId: ids.ashaM!, marks: 14 }, { studentMembershipId: ids.chitraM!, marks: 11 }] });
    const morning = await formOf(1, { [`marks:${ids.bilalM}`]: "12", [`marks:${ids.chitraM}`]: "13" });
    await savePracticals(await as("hod", "HOD"), { offeringId: ids.lab!, experimentNo: 1, title: "ZZ Pendulum", performedOn: D(-3), entries: [{ studentMembershipId: ids.ashaM!, marks: 17 }] });
    await as("teacher", "FACULTY");
    const state = await savePracticalsAction(FORM_IDLE, morning);
    expect(state.ok).toBe(true);
    expect(await marks(1)).toEqual({ asha: 17, bilal: 12, chitra: 13 });
    expect(state).toMatchObject({ note: expect.stringContaining("ZZ Odds asha (17, ") });
    expect((state as { note?: string }).note).not.toContain("chitra");
  });

  it("a form without the opening values, an older phone's, saves as before; a mark given meanwhile to a student who had none is kept too", async () => {
    const teacher = await as("teacher", "FACULTY");
    expect(await savePracticals(teacher, { offeringId: ids.lab!, experimentNo: 1, title: "ZZ Pendulum", performedOn: D(-3), entries: [{ studentMembershipId: ids.ashaM!, marks: 15 }] })).toEqual({ count: 1 });
    expect((await marks(1)).asha).toBe(15);
    const { POST } = await import("@/app/api/v1/stream-records/practicals/route");
    await savePracticals(teacher, { offeringId: ids.lab!, experimentNo: 2, title: "ZZ Spring", performedOn: D(-2), entries: [{ studentMembershipId: ids.bilalM!, marks: 9 }] });
    const res = await POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ offeringId: ids.lab, experimentNo: 2, title: "ZZ Spring", performedOn: TODAY, entries: [{ studentMembershipId: ids.bilalM, marks: null, was: null }, { studentMembershipId: ids.ashaM, marks: 8, was: null }] }) }));
    const body = (await res.json()) as { count: number; kept?: unknown };
    expect(await marks(2)).toEqual({ asha: 8, bilal: 9 });
    expect(body).toEqual({ count: 1, kept: [{ studentMembershipId: ids.bilalM, name: "ZZ Odds bilal", marks: 9, performedOn: D(-2) }] });
  });

  it("a refresh of the open page moves the opening value of a box nobody touched, and not of one already typed in", async () => {
    const { OpenedWith } = await import("@/components/ui/opened-with");
    const win = browser();
    const { createRoot } = await import("react-dom/client");
    const main = win.document.querySelector("main")!;
    const root = createRoot(main);
    const form = (asha: string, bilal: string) => React.createElement("form", null, ...[["asha", asha], ["bilal", bilal]].flatMap(([who, value]) => [React.createElement(OpenedWith, { key: `was-${who}`, name: `was_${who}`, value: value!, boxes: [`marks_${who}`] }), React.createElement("input", { key: who, name: `marks_${who}` })]));
    const was = () => ["asha", "bilal"].map((who) => main.querySelector<HTMLInputElement>(`[name="was_${who}"]`)!.value);
    try {
      await React.act(async () => root.render(form("14", "9")));
      await React.act(async () => void main.querySelector('[name="marks_asha"]')!.dispatchEvent(new win.Event("input", { bubbles: true })));
      await React.act(async () => root.render(form("17", "11")));
      expect(was()).toEqual(["14", "11"]);
    } finally {
      await React.act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("the jury's sheet is one form too: a juror's page from the morning does not put blanks over another juror's marks", async () => {
    const studio = await db.studio.create({ data: { schoolId: ids.college!, offeringId: ids.design!, termId: ids.term!, title: "ZZ Reading room", coordinatorMembershipId: ids.teacherM!, briefIssuedOn: D(-30) }, select: { id: true } });
    const jury = (await db.studioJury.create({ data: { schoolId: ids.college!, studioId: studio.id, on: TODAY, title: "ZZ Final", panelJson: JSON.stringify([ids.jurorM, ids.teacherM]), chairMembershipId: ids.teacherM! }, select: { id: true } })).id;
    const none = { marks: null, remark: "", was: null };
    await saveJuryMarks(await as("juror", "FACULTY"), jury, { entries: [{ studentMembershipId: ids.ashaM!, marks: 72, remark: "ZZ clear" }] });
    const done = await saveJuryMarks(await as("teacher", "FACULTY"), jury, { entries: [{ studentMembershipId: ids.ashaM!, ...none }, { studentMembershipId: ids.bilalM!, ...none, marks: 55 }] });
    expect(await db.studioJuryMark.findMany({ where: { juryId: jury }, orderBy: { marksTenths: "asc" }, select: { marksTenths: true, remark: true } })).toEqual([{ marksTenths: 550, remark: "" }, { marksTenths: 720, remark: "ZZ clear" }]);
    expect(done).toEqual({ saved: 1, kept: [{ studentMembershipId: ids.ashaM, name: "ZZ Odds asha", marks: 72 }] });
    // Where the only mark sent was left as it is, the page does not say that the marks are saved.
    const { saveJuryMarksAction } = await import("@/app/(app)/faculty/studios/actions");
    const form = new FormData();
    for (const [k, v] of [["juryId", jury], ["student", ids.ashaM!], [`marks_${ids.ashaM}`, "60"], [`remark_${ids.ashaM}`, ""], [`was_${ids.ashaM}`, "null"]] as const) form.set(k, v);
    const state = await saveJuryMarksAction(FORM_IDLE, form);
    expect([state.ok, state.message, state.note?.includes("ZZ Odds asha (72)")]).toEqual([true, undefined, true]);
    // The page carries, for each student, what the sheet said when it was drawn.
    const { default: StudiosPage } = await import("@/app/(app)/faculty/studios/page");
    const html = renderToStaticMarkup(wrap(await StudiosPage({ searchParams: Promise.resolve({}) } as Parameters<typeof StudiosPage>[0])));
    expect(html.replace(/&quot;/g, '"')).toContain(`name="was_${ids.ashaM}" value="{"marks":72,"remark":"ZZ clear"}"`);
  });
});

/* --------------------------------------------------------------- ODDS-02 */

describe("ODDS-02: a pairing that waits for a yes on the student's eighteenth birthday", () => {
  let thread = "";
  const told = async () => (await db.notification.findMany({ where: { userId: ids.meera, url: `/mentoring/${thread}` }, select: { titleKey: true } })).map((n) => n.titleKey);
  const nightly = (now: Date) => runJob("accounts:tidy", now, { schoolIds: [ids.college!] });

  it("the student is told once, the night of the birthday, and not again", async () => {
    const [y, m, d] = D(1).split("-").map(Number);
    await person("meera", "STUDENT", "college", { birthdate: new Date(Date.UTC(y! - 18, m! - 1, d!)), isMinor: true });
    await person("father", null);
    await person("mentor", null);
    await db.guardianship.create({ data: { parentUserId: ids.father!, studentMembershipId: ids.meeraM!, studentSchoolId: ids.college!, relation: "PARENT", status: "ACTIVE" } });
    const profile = (await db.expertProfile.create({ data: { userId: ids.mentor!, headline: "ZZ Odds biologist", offering: "MENTORING", mentorCapacity: 3, publishedAt: new Date(), verifiedAt: new Date() }, select: { id: true } })).id;
    thread = (await db.mentorThread.create({ data: { schoolId: ids.college!, expertProfileId: profile, expertUserId: ids.mentor!, studentMembershipId: ids.meeraM!, purpose: "ZZ marine biology" }, select: { id: true } })).id;
    await nightly(new Date());
    expect(await told()).toEqual([]);
    const birthday = new Date(Date.now() + DAY_MS);
    await nightly(birthday);
    expect(await told()).toEqual(["notifTitle.mentorYoursToDecide"]);
    await nightly(new Date(birthday.getTime() + DAY_MS));
    await db.notification.deleteMany({ where: { userId: ids.meera, url: `/mentoring/${thread}` } });
    await nightly(new Date(birthday.getTime() + 2 * DAY_MS));
    expect(await told(), "a notice read and tidied away is not sent again").toEqual([]);
  });

  it("the father's old notice opens a page that says whose decision it is, and the door says it in words; a stranger still finds nothing", async () => {
    await db.user.update({ where: { id: ids.meera }, data: { birthdate: new Date("2004-01-01T00:00:00Z"), isMinor: false } });
    await person("stranger", null);
    const { default: Page } = await import("@/app/(app)/mentoring/[threadId]/page");
    const { GET } = await import("@/app/api/v1/shared/mentoring/[threadId]/route");
    const params = { params: Promise.resolve({ threadId: thread }) };
    const open = () => Page(params).then((node) => draw(node), (error: { digest?: string }) => `not found: ${String(error.digest ?? error)}`);
    await as("father", "PARENT", null);
    const page = await open();
    expect(page).toContain("The student decides now");
    expect(page).not.toContain("not found:");
    const res = await GET(new Request("http://localhost/x"), params);
    expect([res.status, (await res.json()).error]).toEqual([404, en.access.mentorshipIsTheStudents]);
    await as("stranger", "PARENT", null);
    expect(await open()).toContain("not found:");
  });
});

/* --------------------------------------------------------------- ODDS-03 */

describe("ODDS-03: each switch says what it opens", () => {
  it("results names the coming papers with hall and seat; money the library; messages the notices; attendance the timetable, in three languages", () => {
    const want = {
      en: { RESULTS: /hall and seat.*hall tickets.*grade cards/i, MONEY: /library/i, MESSAGES: /notices/i, ATTENDANCE: /timetable/i },
      hi: { RESULTS: /हॉल.*सीट.*।$/, MONEY: /पुस्तकालय|लाइब्रेरी/, MESSAGES: /सूचना/, ATTENDANCE: /समय-?\s?सारणी|टाइमटेबल/ },
      mr: { RESULTS: /हॉल.*(आसन|सीट|बैठक).*\.$/, MONEY: /ग्रंथालय|लायब्ररी/, MESSAGES: /सूचना/, ATTENDANCE: /वेळापत्रक/ },
    };
    for (const [locale, dict] of [["en", en], ["hi", hi], ["mr", mr]] as const) {
      const grant = dict.consent.grant;
      for (const [key, re] of Object.entries(want[locale])) expect(grant[key as "RESULTS"].what, `${locale} ${key}`).toMatch(re);
    }
  });
});

/* --------------------------------------------------------------- ODDS-04 */

describe("ODDS-04: 150 new questions, and one that arrives between two pages", () => {
  const ask = (i: number, minutesAgo: number) => ({ id: `zzgo-q-${String(i).padStart(4, "0")}-${STAMP}`, schoolId: ids.college!, name: `ZZ Asker ${i}`, contact: MAIL(`asker-${i}`), message: "Is there a place?", status: "NEW", createdAt: new Date(Date.now() - minutesAgo * 60_000) });

  it("pressed on the page: 100, then 150 of 151, then the new one too, none twice", async () => {
    await db.schoolSiteEnquiry.createMany({ data: Array.from({ length: 150 }, (_, i) => ask(i, i + 1)) });
    const inbox = await siteInbox(await as("admin", "ADMIN"));
    const { EnquiriesSection } = await import("@/app/(app)/admin/website/editor/enquiries-section");
    const win = browser();
    await loadDictionary(dictionaryAsset("en").href, async () => ({ ok: true, json: async () => en }));
    const { createRoot } = await import("react-dom/client");
    const main = win.document.querySelector("main")!;
    const root = createRoot(main);
    const shown = () => [...main.querySelectorAll("[data-enquiry]")].map((li) => li.getAttribute("data-enquiry")!);
    const button = () => [...main.querySelectorAll("button")].find((b) => b.textContent?.includes(t("siteEditor.enquiriesOlder")));
    const press = async (upTo: number) => {
      await React.act(async () => button()!.click());
      for (let i = 0; i < 40 && shown().length < upTo; i += 1) await React.act(async () => void (await new Promise((r) => setTimeout(r, 100))));
    };
    try {
      await React.act(async () => root.render(wrap(React.createElement(EnquiriesSection, { inbox, when: (iso: string) => iso }))));
      expect(shown()).toHaveLength(100);
      await db.schoolSiteEnquiry.create({ data: ask(150, 0) });
      await press(150);
      if (button()) await press(151);
      expect(shown(), words(main.innerHTML).match(/Showing \d+ of \d+\./)?.[0]).toHaveLength(151);
      expect(new Set(shown()).size).toBe(151);
      expect(button()).toBeUndefined();
    } finally {
      await React.act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  }, 60_000);

  it("the door pages by the last row given: with one arriving between, the second page is the other 50 and the total 151", async () => {
    await db.schoolSiteEnquiry.deleteMany({ where: { schoolId: ids.college! } });
    await db.schoolSiteEnquiry.createMany({ data: Array.from({ length: 150 }, (_, i) => ask(i, i + 1)) });
    const { GET } = await import("@/app/api/v1/admin/site/enquiries/route");
    await as("admin", "ADMIN");
    const page = async (before = "") => (await (await GET(new Request(`http://localhost/api/v1/admin/site/enquiries?status=NEW${before && `&before=${before}`}`))).json()) as { enquiries: { id: string }[]; counts: { NEW: number } };
    const first = await page();
    await db.schoolSiteEnquiry.create({ data: ask(150, 0) });
    const second = await page(first.enquiries.at(-1)!.id);
    expect([first.enquiries.length, second.enquiries.length, second.counts.NEW]).toEqual([100, 50, 151]);
    expect(new Set([...first.enquiries, ...second.enquiries, ...(await page()).enquiries].map((e) => e.id)).size).toBe(151);
  });
});

/* ----------------------------------------------------- ODDS-05 and ODDS-06 */

type Row = { type: string; number: string; ledger: string; debit: number; credit: number; date: string };
const book = (csv: string): Row[] =>
  csv.trim().split("\r\n").slice(1).map((l) => {
    const [date, type, number, ledger, debit, credit] = l.split(",");
    return { date: date!, type: type!, number: number!, ledger: ledger!, debit: Number(debit || 0), credit: Number(credit || 0) };
  });
const line = (head: string, rupees: number) => ({ headId: ids[head]!, code: head.toUpperCase().slice(0, 3), name: `ZZ ${head}`, grossPaise: R(rupees), concessionPaise: 0 });
const file = async (from: string, to: string) => (await tallyReceipts(await as("accounts", "ACCOUNTS"), from, to, "CSV")).content;
async function owe(who: string, year: string, lines: ReturnType<typeof line>[], due: string): Promise<string> {
  const net = lines.reduce((s, l) => s + l.grossPaise, 0);
  return (await db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, academicYearId: ids[year]!, label: "ZZ Year fee", dueDate: new Date(`${due}T00:00:00Z`), grossPaise: net, netPaise: net, linesJson: JSON.stringify(lines) }, select: { id: true } })).id;
}
const pay = async (who: string, rupees: number) => recordCounterPayment(await as("accounts", "ACCOUNTS"), { studentMembershipId: ids[`${who}M`]!, amountPaise: R(rupees), method: "CASH" });
const mine = async (who: string) => (await depositsList(await as("accounts", "ACCOUNTS"))).items.find((r) => r.studentMembershipId === ids[`${who}M`]);

describe("ODDS-05 and ODDS-06: the refundable deposit in the books", () => {
  beforeAll(async () => {
    const year = async (key: string, start: number, isCurrent: boolean) => (ids[key] = (await db.academicYear.create({ data: { schoolId: ids.college!, name: `${start}–${(start + 1) % 100}`, startDate: new Date(`${start}-06-01T00:00:00Z`), endDate: new Date(`${start + 1}-05-31T00:00:00Z`), isCurrent }, select: { id: true } })).id);
    await db.academicYear.updateMany({ where: { schoolId: ids.college }, data: { isCurrent: false } });
    await year("y24", 2024, false);
    await year("y25", 2025, false);
    await year("y26", 2026, true);
    for (const [key, kind] of [["tuition", "TUITION"], ["deposit", "CAUTION_DEPOSIT"]] as const) ids[key] = (await db.feeHead.create({ data: { schoolId: ids.college!, name: `ZZ ${key}`, code: key.toUpperCase().slice(0, 6), kind }, select: { id: true } })).id;
  });

  it("ODDS-05: Rs 5,000 given back to a leaver on 12 June is a payment voucher of that day, against the ledger its receipt credited", async () => {
    await person("leaver", "STUDENT");
    await owe("leaver", "y25", [line("deposit", 5_000)], "2025-07-15");
    await pay("leaver", 5_000);
    await leaveCollege(await as("admin", "ADMIN"), ids.leaverM!, { leftOn: "2026-06-05", reason: "GRADUATED" });
    await recordDepositReturn(await as("accounts", "ACCOUNTS"), ids.leaverM!, { paidOn: "2026-06-12", reference: "ZZUTR5000" });
    const now = await file(FIRST, TODAY);
    const rows = book(now).filter((r) => r.number.startsWith("DEPOSIT-ZZGOleaver"));
    expect(rows.map((r) => [r.type, r.ledger, r.debit, r.credit])).toEqual([["Payment", "Fees - ZZ deposit", 5_000, 0], ["Payment", "Bank", 0, 5_000]]);
    expect(new Set(rows.map((r) => r.date)).size).toBe(1);
    expect(rows[0]!.date).toMatch(/2026-06-12|12-06-2026|20260612/);
    expect(now).toContain("ZZUTR5000");
    // Received and given back: nothing is left on the deposit's ledger.
    expect(book(now).filter((r) => r.ledger === "Fees - ZZ deposit").reduce((s, r) => s + r.debit - r.credit, 0)).toBe(0);
  });

  it("ODDS-05: a day corrected later leaves last month's file as the accountant has it, and is in this month's", async () => {
    const at = new Date(`${LAST_FIRST.slice(0, 7)}-10T06:00:00Z`);
    await db.auditLog.updateMany({ where: { schoolId: ids.college, action: "deposit.return", targetId: ids.leaverM }, data: { createdAt: at } });
    const key = { studentMembershipId_event_cycleKey: { studentMembershipId: ids.leaverM!, event: "LEAVING", cycleKey: "" } };
    const kept = JSON.parse((await db.noDuesClearance.findUniqueOrThrow({ where: key, select: { clearsJson: true } })).clearsJson);
    await db.noDuesClearance.update({ where: key, data: { clearsJson: JSON.stringify({ ...kept, depositReturn: { ...kept.depositReturn, recordedAt: at.toISOString() } }) } });
    const given = await file(LAST_FIRST, LAST_END);
    expect(given).toContain("DEPOSIT-ZZGOleaver");
    expect(await file(FIRST, TODAY)).not.toContain("DEPOSIT-ZZGOleaver");
    await recordDepositReturn(await as("accounts", "ACCOUNTS"), ids.leaverM!, { paidOn: "2026-06-13", reference: "ZZUTR5000", correct: true });
    expect(await file(LAST_FIRST, LAST_END)).toBe(given);
    const rows = book(await file(FIRST, TODAY)).filter((r) => r.number.includes("DEPOSIT-ZZGOleaver"));
    expect(rows.map((r) => [r.type, r.ledger, r.debit, r.credit])).toEqual([["Receipt", "Bank", 5_000, 0], ["Receipt", "Fees - ZZ deposit", 0, 5_000], ["Payment", "Fees - ZZ deposit", 5_000, 0], ["Payment", "Bank", 0, 5_000]]);
    // The reference alone corrected: no money moved, and no entry more.
    await recordDepositReturn(await as("accounts", "ACCOUNTS"), ids.leaverM!, { paidOn: "2026-06-13", reference: "ZZUTR5001", correct: true });
    expect(book(await file(FIRST, TODAY)).filter((r) => r.number.includes("DEPOSIT-ZZGOleaver"))).toHaveLength(4);
  });

  it("ODDS-05: a reference typed with the leaving counts as given back that day; what is kept for dues is no voucher; both page and guide say so", async () => {
    await person("owes", "STUDENT");
    await owe("owes", "y26", [line("deposit", 5_000)], "2026-06-15");
    await pay("owes", 5_000);
    await owe("owes", "y26", [line("tuition", 1_200)], "2026-07-15");
    const { clearLine } = await import("@/lib/no-dues");
    await clearLine(await as("accounts", "ACCOUNTS"), ids.owesM!, { event: "LEAVING", desk: "ACCOUNTS", note: "ZZ kept from the deposit" });
    await leaveCollege(await as("admin", "ADMIN"), ids.owesM!, { leftOn: TODAY, reason: "LEFT", cautionReturnRef: "ZZATLEAVING" });
    const rows = book(await file(FIRST, TODAY)).filter((r) => r.number.startsWith("DEPOSIT-ZZGOowes"));
    expect(rows.map((r) => [r.ledger, r.debit, r.credit])).toEqual([["Fees - ZZ deposit", 3_800, 0], ["Bank", 0, 3_800]]);
    expect(t("tally.receiptsIntroCollege", { days: 1 })).toContain("deposits given back");
  });

  it("ODDS-05: given back with a leaving last month, it stays in that month's file when the leaving is undone, and when the student was taken back and leaves again", async () => {
    const { closeLeavingRecord, undoDeparture } = await import("@/lib/school-record");
    const at = new Date(`${LAST_FIRST.slice(0, 7)}-10T06:00:00Z`);
    const day = `${LAST_FIRST.slice(0, 7)}-10`;
    // The third was recorded before a leaving logged the reference typed with it.
    for (const [who, how] of [["undone", "undo"], ["taken", "readmit"], ["unlogged", "old"]] as const) {
      await person(who, "STUDENT");
      await owe(who, "y25", [line("deposit", 2_000)], "2025-07-15");
      await pay(who, 2_000);
      await leaveCollege(await as("admin", "ADMIN"), ids[`${who}M`]!, { leftOn: day, reason: "LEFT", cautionReturnRef: `ZZTYPED${who}` });
      await db.auditLog.updateMany({ where: { schoolId: ids.college, targetId: ids[`${who}M`], action: { in: ["deposit.return", "college.leaving"] } }, data: { createdAt: at } });
      await db.schoolRecord.updateMany({ where: { schoolId: ids.college, studentMembershipId: ids[`${who}M`] }, data: { createdAt: at } });
      if (how === "old") await db.auditLog.deleteMany({ where: { schoolId: ids.college, targetId: ids[`${who}M`], action: "deposit.return" } });
      const mine = async (from: string, to: string) => book(await file(from, to)).filter((r) => r.number.includes(`DEPOSIT-ZZGO${who}`));
      const given = await mine(LAST_FIRST, LAST_END);
      expect(given.map((r) => [r.type, r.ledger, r.debit, r.credit])).toEqual([["Payment", "Fees - ZZ deposit", 2_000, 0], ["Payment", "Bank", 0, 2_000]]);
      if (how === "undo") {
        expect(await undoDeparture(await as("admin", "ADMIN"), ids[`${who}M`]!)).toMatchObject({ ok: true });
        expect(await mine(LAST_FIRST, LAST_END)).toEqual(given);
        await leaveCollege(await as("admin", "ADMIN"), ids[`${who}M`]!, { leftOn: day, reason: "LEFT" });
      } else {
        await closeLeavingRecord(db as never, ids.college!, ids[`${who}M`]!, "READMITTED");
        await db.membership.update({ where: { id: ids[`${who}M`]! }, data: { leftAt: null } });
        await leaveCollege(await as("admin", "ADMIN"), ids[`${who}M`]!, { leftOn: TODAY, reason: "LEFT" });
      }
      expect(await mine(LAST_FIRST, LAST_END)).toEqual(given);
      expect(await mine(FIRST, TODAY)).toEqual([]);
    }
  });

  it("ODDS-06: a deposit of Rs 10,000, 4,000 paid in the first year and the balance carried and paid in the next, is a deposit of 10,000", async () => {
    await person("twoyears", "STUDENT");
    await owe("twoyears", "y25", [line("deposit", 10_000)], "2025-07-15");
    await pay("twoyears", 4_000);
    expect(await mine("twoyears")).toMatchObject({ paidPaise: R(4_000) });
    expect(await carryForward(await as("admin", "ADMIN"), { fromYearId: ids.y25!, toYearId: ids.y26! })).toEqual({ pupils: 1, carriedPaise: R(6_000) });
    const before = (await accountsOverview(await as("accounts", "ACCOUNTS"))).incomeExpense;
    const receipt = await pay("twoyears", 6_000);
    const after = (await accountsOverview(await as("accounts", "ACCOUNTS"))).incomeExpense;
    expect(await mine("twoyears")).toMatchObject({ state: "HELD", paidPaise: R(10_000), year: "2025-26" });
    expect({ fees: after.feesCollectedPaise - before.feesCollectedPaise, deposits: after.depositsReceivedPaise - before.depositsReceivedPaise }).toEqual({ fees: 0, deposits: R(6_000) });
    expect(book(await file(FIRST, TODAY)).filter((r) => r.number === receipt.serial).map((r) => r.ledger).sort()).toEqual(["Cash", "Fees - ZZ deposit"]);
    const left = await leaveCollege(await as("admin", "ADMIN"), ids.twoyearsM!, { leftOn: TODAY, reason: "LEFT" });
    expect(left.cautionReturnPaise).toBe(R(10_000));
  });

  it("ODDS-06: a carry made before this, and a fee and a deposit on one demand carried twice, are read back to where they came from", async () => {
    await person("older", "STUDENT");
    // Rs 5,000 of fee and Rs 10,000 of deposit, Rs 6,000 paid: 4,000 of it is the deposit's share, as before.
    await owe("older", "y24", [line("tuition", 5_000), line("deposit", 10_000)], "2024-07-15");
    await pay("older", 6_000);
    for (const [from, to] of [["y24", "y25"], ["y25", "y26"]] as const) {
      await carryForward(await as("admin", "ADMIN"), { fromYearId: ids[from]!, toYearId: ids[to]! });
      // As a carry wrote its line until now: the old demand's id and the balance, and nothing about a deposit.
      const row = await db.feeDemand.findFirstOrThrow({ where: { studentMembershipId: ids.olderM, academicYearId: ids[to] }, select: { id: true, linesJson: true } });
      const lines = (JSON.parse(row.linesJson) as Record<string, unknown>[]).map((l) => ({ headId: l.headId, code: l.code, name: l.name, grossPaise: l.grossPaise, concessionPaise: l.concessionPaise }));
      await db.feeDemand.update({ where: { id: row.id }, data: { linesJson: JSON.stringify(lines) } });
    }
    expect(await mine("older")).toMatchObject({ paidPaise: R(4_000) });
    const receipt = await pay("older", 9_000);
    // Its receipt, and so the file for Tally, reads it back too: 3,000 of the fee's balance and the deposit's 6,000.
    const paid = book(await file(FIRST, TODAY)).filter((r) => r.number === receipt.serial && r.ledger !== "Cash");
    expect(paid.map((r) => r.credit).sort()).toEqual([3_000, 6_000]);
    expect(paid.find((r) => r.ledger === "Fees - ZZ deposit")?.credit).toBe(6_000);
    expect(await mine("older")).toMatchObject({ state: "HELD", paidPaise: R(10_000) });
    const left = await leaveCollege(await as("admin", "ADMIN"), ids.olderM!, { leftOn: TODAY, reason: "LEFT" });
    expect(left.cautionReturnPaise).toBe(R(10_000));
  });
});

/* --------------------------------------------------------------- ODDS-07 */

describe("ODDS-07: a new application is told to the school's admissions contact", () => {
  const notices = (who: string) => db.notification.findMany({ where: { userId: ids[who], schoolId: ids.school }, orderBy: { createdAt: "asc" }, select: { titleKey: true, url: true } });

  it("a teacher named as the contact cannot open an application, and gets the words without a link; the office's own notice is as it was", async () => {
    await person("steacher", "TEACHER", "school");
    await person("sadmin", "ADMIN", "school");
    await person("sfamily", null);
    const year = await db.academicYear.create({ data: { schoolId: ids.school!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-04-30T00:00:00Z"), isCurrent: true }, select: { id: true } });
    const cycle = await db.admissionCycle.create({ data: { schoolId: ids.school!, academicYearId: year.id, name: "ZZ Odds cycle", gradesJson: JSON.stringify([{ grade: "5", seats: 5 }]), status: "OPEN" }, select: { id: true } });
    const asks = async (childName: string) => (await apply(await as("sfamily", "PARENT", null), { schoolId: ids.school!, cycleId: cycle.id, childName, childBirthdate: "2016-02-02", gradeApplied: "5" })).id;

    await db.school.update({ where: { id: ids.school }, data: { admissionsContactMembershipId: ids.steacherM } });
    const first = await asks("ZZ Odds Child One");
    await expect(applicationView(await as("steacher", "TEACHER", "school"), first)).rejects.toMatchObject({ key: "admissions.notFound" });
    await withdraw(await as("sfamily", "PARENT", null), first);
    expect(await notices("steacher")).toEqual([{ titleKey: "admissions.notifNew", url: null }, { titleKey: "admissions.notifWithdrawn", url: null }]);

    await db.school.update({ where: { id: ids.school }, data: { admissionsContactMembershipId: ids.sadminM } });
    const second = await asks("ZZ Odds Child Two");
    expect(await notices("sadmin")).toEqual([{ titleKey: "admissions.notifNew", url: `/admin/admissions/applications/${second}` }]);
  });
});

/* --------------------------------------------------------------- ODDS-08 */

describe("ODDS-08: two pages count one unit in two ways, and each says which", () => {
  it("three volunteers, one of whom left: the desk's 2 are in the unit today, the year's 3 were in it at any time", async () => {
    for (const who of ["asha", "bilal", "chitra"]) await db.corpsEnrolment.create({ data: { schoolId: ids.college!, corps: "NSS", studentMembershipId: ids[`${who}M`]!, enrolledOn: "2026-06-10", leftOn: who === "chitra" ? "2026-07-01" : null } });
    const admin = await as("admin", "ADMIN");
    const { CorpsPage } = await import("@/components/stream-records/corps-page");
    const { default: RecordsPage } = await import("@/app/(app)/admin/stream-records/page");
    const { streamRecordsSummary } = await import("@/lib/stream-records");
    const desk = draw(await CorpsPage({ corps: "NSS", searchParams: Promise.resolve({}) }));
    const year = draw(await RecordsPage());
    expect((await streamRecordsSummary(admin)).corps.nss.enrolled).toBe(3);
    expect(desk).toMatch(/In the unit today 2 |2 In the unit today/);
    expect(year).toMatch(/NSS volunteers, in the unit at any time this year 3 |3 NSS volunteers, in the unit at any time this year/);
    expect(t("streams.figure.nss", { enrolled: 3, hours: 0 })).toBe("NSS this year: in the unit at any time 3 · hours 0");
    for (const dict of [hi, mr]) {
      expect(dict.duties.corps.statEnrolled).not.toBe(dict.streamRecords.statNssEnrolled);
      expect([dict.duties.corps.statEnrolled, dict.streamRecords.statNssEnrolled, dict.streamRecords.statNccEnrolled, dict.streams.figure.nss].filter((s) => !/आज|कभी भी|कधीही/.test(s))).toEqual([]);
    }
  });
});

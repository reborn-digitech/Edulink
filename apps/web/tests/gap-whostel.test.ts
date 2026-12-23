/**
 * What a reader who opened the hostel's and the duties' pages in a browser saw wrong (December 2026), at a ZZ education
 * college of this suite's own, with a ZZ school beside it whose hostel page keeps its words.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";
import { createSchool } from "@/lib/superuser";
import { setDuties } from "@/lib/duties";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { translator } from "@/lib/i18n/dictionary";
import { FORM_IDLE } from "@/lib/form-state";
import { allotBed, hostelsView, listBoarders } from "@/lib/hostel";
import * as practice from "@/lib/teaching-practice";
import * as actions from "@/app/(app)/duties/actions";
import AntiRaggingPage from "@/app/(app)/duties/anti-ragging/page";
import ResearchDeskPage from "@/app/(app)/duties/research/page";
import TeachingPracticePage from "@/app/(app)/duties/teaching-practice/page";
import RoomsPage from "@/app/(app)/hostel/rooms/page";
import SquadPage from "@/app/(app)/hostel/squad/page";
import VisitorsPage from "@/app/(app)/hostel/visitors/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/hostel", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));

// The suite's esbuild compiles JSX to React.createElement.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const MAIL = (who: string) => `zz-gap-whostel-${who}-${STAMP}@test.invalid`;
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const ids: Record<string, string> = {};
type Page = (props: never) => Promise<React.ReactNode>;
/** A server page's HTML for whoever is signed in; client parts print dictionary keys, server parts English. */
const html = async (page: Page, searchParams: Record<string, string> = {}) => renderToStaticMarkup(React.createElement(React.Fragment, null, await page({ searchParams: Promise.resolve(searchParams) } as never)));
const formOf = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

async function as(who: string, role: string, schoolId = ids.college!): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId, role: role as never });
  return (await getSession())!;
}

async function person(who: string, role: string, schoolId = ids.college!): Promise<string> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Walk ${who}`, email: MAIL(who) }, select: { id: true } })).id;
  return (ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id);
}

beforeAll(async () => {
  ids.operator = (await db.user.create({ data: { name: "ZZ Walk Operator", email: MAIL("op"), isSuperuser: true }, select: { id: true } })).id;
  const operator = { user: { id: ids.operator, isSuperuser: true, email: MAIL("op") } } as unknown as ActiveContext;
  const made = await createSchool(operator, { contactEmail: MAIL("contact"), timezone: TZ, name: `ZZ Gap whostel College ${STAMP}`, kind: "COLLEGE", streams: ["EDUCATION"] });
  if (!made.ok) throw new Error(made.errorKey);
  ids.college = made.schoolId;
  await db.school.update({ where: { id: ids.college }, data: { isTestFixture: true } });
  ids.school = (await db.school.create({ data: { name: `ZZ Gap whostel School ${STAMP}`, slug: `zz-gap-whostel-${STAMP}`, code: `ZW${String(STAMP).slice(-6)}`, contactEmail: MAIL("school"), timezone: TZ, kind: "SCHOOL" }, select: { id: true } })).id;
  for (const [schoolId, module] of [[ids.college, "HOSTEL"], [ids.college, "IQAC"], [ids.school, "HOSTEL"]] as const) await db.schoolModule.upsert({ where: { schoolId_module: { schoolId, module } }, create: { schoolId, module }, update: {} });
  await person("admin", "ADMIN");
  await person("coord", "FACULTY");
  await person("warden", "WARDEN");
  await person("student", "STUDENT");
  await person("boarder", "STUDENT");
  await person("bedless", "STUDENT");
  await person("schoolWarden", "WARDEN", ids.school);
  await person("pupil", "STUDENT", ids.school);
  await setDuties(await as("admin", "ADMIN"), ids.coordM!, ["PRACTICE_TEACHING_COORDINATOR", "ANTI_RAGGING_SQUAD", "RESEARCH_DEAN"]);
  const dept = (await db.department.create({ data: { schoolId: ids.college, code: "EDU", name: "ZZ Walk Education" }, select: { id: true } })).id;
  const programme = (await db.programme.create({ data: { schoolId: ids.college, departmentId: dept, code: "BED", name: "B.Ed. (two-year)", level: "UG", durationYears: 2, intake: 100, regulator: "NCTE", stream: "EDUCATION" }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId: ids.college, programmeId: programme, name: "ZZ Walk scheme", effectiveYear: 2023 }, select: { id: true } })).id;
  await db.studentProgramme.create({ data: { schoolId: ids.college, studentMembershipId: ids.studentM!, programmeId: programme, schemeId: scheme, entryYear: 2025 } });
  ids.place = (await db.practiceSchool.create({ data: { schoolId: ids.college, name: "ZZ Walk Warje School", udise: "27250501104" }, select: { id: true } })).id;
  for (const [key, schoolId] of [["house", ids.college], ["schoolHouse", ids.school]] as const) {
    ids[key] = (await db.hostel.create({ data: { schoolId, name: "ZZ Walk House", kind: "MIXED" }, select: { id: true } })).id;
    ids[`${key}Room`] = (await db.hostelRoom.create({ data: { schoolId, hostelId: ids[key]!, number: "G-14", beds: 3 }, select: { id: true } })).id;
  }
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  const schools = [ids.college, ids.school].filter((x): x is string => Boolean(x));
  const users = (await db.user.findMany({ where: { email: { contains: `-${STAMP}@test.invalid` } }, select: { id: true } })).map((u) => u.id);
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { targetId: { in: schools } }, { actorUserId: { in: users } }] } });
    await db.invite.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("CAM-5: one UDISE code belongs to one practice school", () => {
  it("CAM-5: a code another practice school holds is refused at its box, naming that school, new or corrected, and by two at once", async () => {
    const office = await as("admin", "ADMIN");
    const refused = { key: "duties.teachingPractice.refuseDuplicateUdise", status: 409, field: "udise", vars: { name: "ZZ Walk Warje School" } };
    await expect(practice.savePracticeSchool(office, { name: "ZZ Walk Karve School", udise: "27250501104", contact: "" })).rejects.toMatchObject(refused);
    const other = (await practice.savePracticeSchool(office, { name: "ZZ Walk Karve School", udise: null, contact: "" })).id;
    await expect(practice.savePracticeSchool(office, { id: other, name: "ZZ Walk Karve School", udise: "27250501104", contact: "" })).rejects.toMatchObject(refused);
    // Its own code is no clash, and two schools without one are none either.
    await practice.savePracticeSchool(office, { id: ids.place, name: "ZZ Walk Warje School", udise: "27250501104", contact: "ZZ Head" });
    await practice.savePracticeSchool(office, { name: "ZZ Walk Third School", udise: null, contact: "" });
    const both = await Promise.allSettled(["A", "B"].map((x) => practice.savePracticeSchool(office, { name: `ZZ Walk Race ${x}`, udise: "27250501999", contact: "" })));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("CAM-5: two schools that shared a code before the rule can still have their contact put right", async () => {
    const office = await as("admin", "ADMIN");
    const [one] = await Promise.all(["one", "two"].map((x) => db.practiceSchool.create({ data: { schoolId: ids.college!, name: `ZZ Walk Shared ${x}`, udise: "27250501888" }, select: { id: true, name: true } })));
    await practice.savePracticeSchool(office, { id: one!.id, name: one!.name, udise: "27250501888", contact: "ZZ New head" });
    expect(await db.practiceSchool.findUniqueOrThrow({ where: { id: one!.id }, select: { contact: true, udise: true } })).toEqual({ contact: "ZZ New head", udise: "27250501888" });
    await practice.savePracticeSchool(office, { id: one!.id, name: one!.name, udise: null, contact: "ZZ New head" });
    await expect(practice.savePracticeSchool(office, { id: one!.id, name: one!.name, udise: "27250501888", contact: "" })).rejects.toMatchObject({ key: "duties.teachingPractice.refuseDuplicateUdise", vars: { name: "ZZ Walk Shared two" } });
  });
});

describe("CAM-4 and CAM-18: a refusal on the teaching-practice page", () => {
  let dom: Dom;
  let posting: string;
  let lesson: string;
  beforeAll(async () => {
    const coord = await as("coord", "FACULTY");
    posting = (await practice.savePracticePosting(coord, { studentMembershipId: ids.studentM!, practiceSchoolId: ids.place!, from: "2026-08-17", to: "2026-09-12", lessonsPlanned: 20 })).id;
    lesson = (await practice.addLessonObservation(coord, posting, { at: "2026-08-24", grade: "B", note: "ZZ clear objectives" })).id;
    await practice.addLessonObservation(coord, posting, { at: "2026-09-07", grade: "A", note: "" });
  });
  afterAll(async () => {
    if (!dom) return;
    await dom.unmountAll();
    dom.window.close();
    vi.unstubAllGlobals();
    (globalThis as { React?: typeof React }).React = React;
  });

  it("CAM-18: days that cut a watched lesson off are refused by that lesson's day, at the box that cut it", async () => {
    const coord = await as("coord", "FACULTY");
    const span = { id: posting, studentMembershipId: ids.studentM!, practiceSchoolId: ids.place!, from: "2026-08-17", to: "2026-09-12", lessonsPlanned: 20 };
    const refused = { key: "duties.teachingPractice.refuseLessonOutside", status: 409 };
    await expect(practice.savePracticePosting(coord, { ...span, to: "2026-09-01" })).rejects.toMatchObject({ ...refused, field: "to", vars: { day: "07/09/2026" } });
    await expect(practice.savePracticePosting(coord, { ...span, from: "2026-08-25" })).rejects.toMatchObject({ ...refused, field: "from", vars: { day: "24/08/2026" } });
  });

  it("CAM-4: each action of the page answers its form, with the box named and what was typed kept", async () => {
    await as("coord", "FACULTY");
    const wrong = { id: posting, studentMembershipId: ids.studentM!, practiceSchoolId: ids.place!, from: "2026-08-17", to: "2026-08-01", lessonsPlanned: "31" };
    expect(await actions.practicePostingAction(FORM_IDLE, formOf(wrong))).toMatchObject({ ok: false, field: "to", message: "The posting cannot end before it starts.", values: wrong });
    expect(await actions.lessonObservationAction(FORM_IDLE, formOf({ id: lesson, postingId: posting, at: "2026-10-30", grade: "A", note: "ZZ typed" }))).toMatchObject({ ok: false, field: "at", values: { note: "ZZ typed" } });
    expect(await actions.practiceSchoolAction(FORM_IDLE, formOf({ name: "ZZ Walk Fourth School", udise: "27250501104", contact: "ZZ typed" }))).toMatchObject({ ok: false, field: "udise", message: "ZZ Walk Warje School already has this UDISE code.", values: { contact: "ZZ typed" } });
    expect(await actions.cancelPracticePostingAction(FORM_IDLE, formOf({ postingId: posting, reason: "x" }))).toMatchObject({ ok: false, field: "reason", values: { reason: "x" } });
    expect(await actions.practicePostingAction(FORM_IDLE, formOf({ ...wrong, to: "2026-09-19" }))).toMatchObject({ ok: true, message: "The posting is saved." });
  });

  it("CAM-4: on the page the refused note stays in its box and the refusal stands at the day", async () => {
    await as("coord", "FACULTY");
    dom = await setUpDom("http://localhost:3000/duties/teaching-practice");
    vi.stubGlobal("self", dom.window);
    const { host } = await dom.mount(await TeachingPracticePage({ searchParams: Promise.resolve({ lesson }) }));
    const form = host.querySelector<HTMLFormElement>(`#lesson-${lesson} form`)!;
    const type = (input: HTMLInputElement, value: string) =>
      dom.act(() => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
    await type(form.querySelector<HTMLInputElement>('input[name="note"]')!, "ZZ a whole new sentence");
    await type(form.querySelector<HTMLInputElement>('input[placeholder="field.datePlaceholder"]')!, "30/10/2026");
    await dom.act(async () => void form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe("The lesson must be on a day of the posting, and not in the future."));
    const still = host.querySelector<HTMLFormElement>(`#lesson-${lesson} form`)!;
    expect(still.querySelector<HTMLInputElement>('input[name="note"]')!.value).toBe("ZZ a whole new sentence");
    expect(still.querySelector<HTMLInputElement>('input[aria-invalid="true"]')!.value).toBe("30/10/2026");
  });
});

describe("the hostel's rooms", () => {
  beforeAll(async () => {
    const warden = await as("warden", "WARDEN");
    ids.place1 = (await allotBed(warden, { membershipId: ids.boarderM!, roomId: ids.houseRoom!, bed: 1, fromDate: addDaysToKey(TODAY, -30), feeDemandId: null, confirmed: true } as never)).allotmentId;
    // Out for a trip home that ended two days ago, and never signed in.
    const day = 86_400_000;
    await db.hostelLeave.create({ data: { schoolId: ids.college!, allotmentId: ids.place1, membershipId: ids.boarderM!, kind: "HOME", fromAt: new Date(Date.now() - 4 * day), toAt: new Date(Date.now() - 2 * day), outAt: new Date(Date.now() - 4 * day), destination: "ZZ Town", status: "APPROVED", requestedByUserId: ids.boarder! } });
  });

  it("CAM-11: a boarder late back from leave is due back since that day, not on leave, by the roll call's rule", async () => {
    const warden = await as("warden", "WARDEN");
    const late = { allotmentId: ids.place1, onLeave: false, overdueSince: expect.any(String) };
    expect((await hostelsView(warden)).hostels[0]!.rooms[0]!.boarders[0]).toMatchObject(late);
    expect((await listBoarders(warden)).items[0]).toMatchObject(late);
    const page = await html(RoomsPage as Page);
    expect(page).toMatch(/was due back \d\d\/\d\d\/\d{4}, [^<]* and has not been signed in/);
    expect(page).not.toContain("On leave");
  });

  it("CAM-10: with no gender on record the question reads as a sentence and names no place for the yes", async () => {
    const warden = await as("warden", "WARDEN");
    const asked = await allotBed(warden, { membershipId: ids.bedlessM!, roomId: ids.houseRoom!, bed: 2, fromDate: TODAY, feeDemandId: null } as never).then(() => null, (e: { key: string; vars: Record<string, string> }) => e);
    const said = translator("en")(asked!.key as never, asked!.vars);
    expect(said).toContain("Gender in the student's record: not recorded.");
    for (const lang of ["en", "hi", "mr"] as const) expect(translator(lang)("hostel.askBedFits", { gender: "g", hostel: "h" })).not.toMatch(/below|नीचे|खाली/);
  });

  it("CAM-20: a college's page says student, a school's page keeps pupil, and neither names a module", async () => {
    await as("warden", "WARDEN");
    const college = await html(RoomsPage as Page);
    expect(college).toContain("Give a student a bed");
    expect(college).not.toMatch(/\b[Pp]upils?\b/);
    await as("schoolWarden", "WARDEN", ids.school);
    const school = await html(RoomsPage as Page);
    expect(school).toContain("Give a pupil a bed");
    expect(school).toContain("a free bed for a pupil");
    expect(school).toContain("ZZ Walk House: room G-14, bed 1");
    for (const page of [college, school]) {
      expect(page).toContain("The hostel fee is charged under Fees.");
      expect(page).not.toContain("module");
    }
  });

  it("CAM-28 and CAM-29: what tells two choices apart comes before what a narrow box cuts off", async () => {
    await as("warden", "WARDEN");
    const rooms = await html(RoomsPage as Page);
    expect(rooms).toContain("Room G-14, bed 2 · ZZ Walk House");
    expect(rooms).toContain("ZZ Walk bedless · gender not on record");
    expect(await html(SquadPage as Page)).toMatch(/<option[^>]*>G-14 · ZZ Walk House<\/option>/);
  });

  it("CAM-15: no page of the hostel draws the browser's own day box", async () => {
    await as("warden", "WARDEN");
    for (const page of [RoomsPage, SquadPage, VisitorsPage]) {
      const drawn = await html(page as Page);
      expect(drawn).not.toContain("datetime-local");
      // DateField keeps one native box out of sight, behind the calendar button.
      expect((drawn.match(/<input[^>]*type="date"[^>]*>/g) ?? []).filter((x) => !x.includes("sr-only"))).toEqual([]);
    }
  });
});

describe("the squad's rounds and the duties' words", () => {
  const AT = new Date("2026-09-25T16:30:00Z");
  beforeAll(async () => {
    await db.hostelSquadRound.create({ data: { schoolId: ids.college!, hostelId: ids.house!, at: AT, members: "ZZ Dixit", note: "", flagged: false, loggedByUserId: ids.warden! } });
    await db.academicYear.createMany({ data: [2025, 2026].map((y) => ({ schoolId: ids.college!, name: `${y}-${y - 1999}`, startDate: new Date(`${y}-06-01T00:00:00Z`), endDate: new Date(`${y + 1}-05-31T00:00:00Z`) })) });
  });

  it("CAM-9: with a past year chosen the page does not call its numbers this year's, and says the rounds are of any year", async () => {
    await as("warden", "WARDEN");
    const page = await html(SquadPage as Page, { year: "2025-26" });
    expect(page).not.toContain("this year&#x27;s numbers");
    expect(page).toContain("25/09/2026");
    expect(page).toContain("The newest rounds of every year.");
  });

  it("CAM-16: the squad member reads a round's time as the warden's page writes it", async () => {
    await as("coord", "FACULTY");
    vi.setSystemTime(new Date("2026-09-30T06:30:00Z"));
    try {
      expect(await html(AntiRaggingPage as Page)).toContain("25/09/2026, 10:00 PM");
    } finally {
      vi.useRealTimers();
    }
  });

  it("CAM-17: only a reader who is shown the API scores is told that they are there", async () => {
    await as("coord", "FACULTY");
    expect(await html(ResearchDeskPage as Page)).not.toContain("API-score inputs");
    await as("admin", "ADMIN");
    expect(await html(ResearchDeskPage as Page)).toContain("API-score inputs");
  });

  it("CAM-19: one of a thing is not written as many on the duties' desks", () => {
    const t = translator("en");
    expect(t("duties.teachingPractice.postingsN", { count: 1 })).toBe("Postings: 1");
    const one = { count: 1, year: 2026, publications: 1, projects: 1, lakhs: 1, hours: 1, visits: 1, weeks: 1, planned: 1, observed: 1, day: "d", from: "a", to: "b", session: "s", when: "w", halls: "h" };
    for (const key of ["duties.teachingPractice.postingsN", "duties.teachingPractice.spanLine", "duties.teachingPractice.refusePostingObserved", "duties.clinical.postingsN", "duties.clinical.bedsN", "duties.clinical.refuseWardMoved", "duties.clinical.refusePostingHasEntries", "duties.research.yearLine", "duties.research.lakhsN", "duties.lab.seats", "duties.corps.activityLine", "duties.examSquad.paperLine"] as const) expect(t(key, one), key).not.toMatch(/\b1 [a-z]+ ?[a-z]*s\b/);
  });

  it("CAM-25: the clinical desk calls a posting by one word in Hindi and in Marathi", () => {
    for (const [lang, other] of [["hi", /नियुक्ति/], ["mr", /नियुक्ती|नियुक्त्या/]] as const) {
      const t = translator(lang);
      for (const key of ["postingsShown", "postingsOnDay", "fieldOnDay", "correctPostings", "refuseWardMoved", "refusePostingHasEntries"] as const) {
        const said = t(`duties.clinical.${key}` as never, { day: "d", shown: 1, total: 2, count: 1 });
        expect(said, key).not.toMatch(other);
        expect(said, key).toContain("पोस्टिंग");
      }
    }
  });
});

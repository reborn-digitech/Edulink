/**
 * Mends of the joined second wave as the walkers saw it, the student's and the guardian's pages: the undertaking against
 * ragging asked for on the first page of whoever gives it, the house's date box, the last day before the first, the short
 * name of a council's seat, and the credits of the required courses before the first save.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const HOISTED = vi.hoisted(() => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) process.env.DATABASE_URL = app;
  } catch {
    // One role alone: the cases run without row security.
  }
  return { admin };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/headers", async (importOriginal) => {
  const real = await importOriginal<{ cookies: () => Promise<{ get: (name: string) => unknown }> }>();
  // A home page asks whether a cookie is there at all.
  return { ...real, cookies: async () => { const jar = await real.cookies(); return { ...jar, has: (name: string) => jar.get(name) !== undefined }; } };
});
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { PrismaClient } from "@prisma/client";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as c from "@edulink/contracts";
import { db } from "@/lib/db";
import { createSession, type ActiveContext } from "@/lib/session";
import { ROUTE_HEADER } from "@/lib/route-header";
import { FORM_IDLE, refusalOf } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { AttendanceTable } from "@/components/academics/parts";
import { UndertakingAsks } from "@/components/undertakings/state";
import { saveCouncilAction } from "@/app/(app)/bulletin/council/actions";
import CouncilPage from "@/app/(app)/bulletin/council/page";
import ParentPage from "@/app/(app)/parent/page";
import StudentPage from "@/app/(app)/student/page";
import PointsPage from "@/app/(app)/student/points/page";
import RegistrationPage from "@/app/(app)/student/registration/page";
import { GET as studentHome } from "@/app/api/v1/family/student/overview/route";
import { GET as parentHome } from "@/app/api/v1/family/overview/route";
import { GET as registration, POST as register } from "@/app/api/v1/academics/registration/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

// The page is compiled here with the classic JSX call, which reads React from the global scope.
(globalThis as { React?: typeof React }).React = React;

const owner = new PrismaClient(HOISTED.admin ? { datasourceUrl: HOISTED.admin } : undefined);
const STAMP = Date.now();
const TODAY = "2026-12-24";
const YEAR = 2026;
const MAIL = (who: string) => `zz-gap-mend4-student-${who.toLowerCase()}-${STAMP}@test.invalid`;
/** ASHA and RAVI are under eighteen, MEERA and NEHA are not; NEHA lets her guardian see her attendance and MEERA does not. */
const BORN = { ASHA: "2009-06-01", RAVI: "2009-06-01", MEERA: "2005-06-01", NEHA: "2005-06-01", OFFICE: null, FATHER: null, PUPIL: "2016-06-01", AUNT: null } as const;
type Who = keyof typeof BORN;
const PLACE: Partial<Record<Who, { at: "college" | "school"; role: ActiveContext["role"] }>> = { ASHA: { at: "college", role: "STUDENT" }, RAVI: { at: "college", role: "STUDENT" }, MEERA: { at: "college", role: "STUDENT" }, NEHA: { at: "college", role: "STUDENT" }, OFFICE: { at: "college", role: "ADMIN" }, PUPIL: { at: "school", role: "STUDENT" } };
const people = {} as Record<Who, { user: string; membership: string | null }>;
const users: string[] = [];
const id: Record<string, string> = {};
const en = translator("en");

const at = (day: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T10:00:00+05:30`) });
const signIn = async (who: Who, route: string) => {
  __resetCookies();
  __setHeaders({ [ROUTE_HEADER]: route });
  await createSession(people[who].user, (PLACE[who] ? { schoolId: id[PLACE[who]!.at]!, role: PLACE[who]!.role } : { schoolId: null, role: "PARENT" }) as never);
};
/** A page as HTML, its async parts awaited in place, which a static render cannot. */
async function drawn(page: React.ReactNode | Promise<React.ReactNode>): Promise<string> {
  const settle = async (node: React.ReactNode): Promise<React.ReactNode> => {
    if (Array.isArray(node)) return Promise.all(node.map(settle)) as unknown as React.ReactNode;
    if (!React.isValidElement(node)) return node;
    const el = node as React.ReactElement<Record<string, unknown>>;
    if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return settle(await (el.type as unknown as (p: unknown) => Promise<React.ReactNode>)(el.props));
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(el.props)) if (k === "children" || React.isValidElement(v)) props[k] = await settle(v as React.ReactNode);
    return React.cloneElement(el, props);
  };
  const said = await settle(await page);
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, said))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
}
const asks = (html: string) => html.split('data-testid="undertaking-ask"').slice(1).map((x) => x.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").slice(0, 260));
const given = (who: Who, on: { studentOn?: string; parentOn?: string; livesWhere?: string; lodgingOn?: string }) =>
  owner.raggingUndertaking.create({ data: { schoolId: id.college!, studentMembershipId: people[who].membership!, year: YEAR, how: "PAPER", byUserId: people.OFFICE.user, ...on } });
const get = async (door: (r: Request, c: never) => Promise<Response>, path: string) => {
  const answer = await door(new Request(`http://localhost${path}`), { params: Promise.resolve({}) } as never);
  expect(answer.status, path).toBe(200);
  return answer.json();
};

beforeAll(async () => {
  at(TODAY);
  const place = async (key: "college" | "school", kind: string) => {
    id[key] = (await owner.school.create({ data: { name: `ZZ Gap mend4 student ${key} ${STAMP}`, slug: `zz-gap-mend4-student-${key}-${STAMP}`, code: `ZM4${key[0]!.toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind, region: "Maharashtra", isTestFixture: true, verifiedAt: new Date(), ...(kind === "COLLEGE" ? { streamsJson: JSON.stringify(["ENGINEERING"]) } : {}) }, select: { id: true } })).id;
  };
  await place("college", "COLLEGE");
  await place("school", "SCHOOL");
  const schoolId = id.college!;
  await owner.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId, module })) });
  for (const who of Object.keys(BORN) as Who[]) {
    const born = BORN[who];
    const user = (await owner.user.create({ data: { name: `ZZ ${who}`, email: MAIL(who), prefs: "{}", isTestFixture: true, isMinor: born !== null && born > "2008-12-24", birthdate: born ? new Date(`${born}T00:00:00Z`) : null }, select: { id: true } })).id;
    users.push(user);
    const p = PLACE[who];
    people[who] = { user, membership: p ? (await owner.membership.create({ data: { userId: user, schoolId: id[p.at]!, role: p.role!, status: "ACTIVE", joinedAt: new Date("2026-07-01T06:00:00Z"), studentCode: p.role === "STUDENT" ? `ZZ-${who}` : null }, select: { id: true } })).id : null };
  }
  const link = async (parent: Who, child: Who) => (await owner.guardianship.create({ data: { parentUserId: people[parent].user, studentMembershipId: people[child].membership!, studentSchoolId: id[PLACE[child]!.at]!, relation: "PARENT", status: "ACTIVE" }, select: { id: true } })).id;
  await link("FATHER", "ASHA");
  await link("FATHER", "RAVI");
  await link("FATHER", "MEERA");
  const toNeha = await link("FATHER", "NEHA");
  await link("AUNT", "PUPIL");
  await owner.studentConsent.create({ data: { schoolId, studentMembershipId: people.NEHA.membership!, guardianshipId: toNeha, grant: "ATTENDANCE" } });

  const departmentId = (await owner.department.create({ data: { schoolId, code: "ZZA", name: "ZZ Computing" }, select: { id: true } })).id;
  const programmeId = (await owner.programme.create({ data: { schoolId, departmentId, code: "ZZBT", name: "ZZ B.Tech.", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  const schemeId = (await owner.scheme.create({ data: { schoolId, programmeId, name: "ZZ 2026", effectiveYear: 2026, passingRules: JSON.stringify({}) }, select: { id: true } })).id;
  for (const who of ["ASHA", "RAVI", "MEERA", "NEHA"] as const) await owner.studentProgramme.create({ data: { schoolId, studentMembershipId: people[who].membership!, programmeId, schemeId, entryYear: 2026 } });
  id.term = (await owner.academicTerm.create({ data: { schoolId, name: "ZZ Winter", academicYear: "2026–27", startsOn: "2026-12-01", endsOn: "2027-04-30", registrationOpensOn: "2026-12-20", registrationClosesOn: "2026-12-30" }, select: { id: true } })).id;
  // Two courses that must be taken and three to choose, four credits each; one of the two is offered to everybody in two classes.
  for (const [code, kind, classes] of [["ZZ101", "CORE", 1], ["ZZ102", "CORE", 2], ["ZZ201", "ELECTIVE", 1], ["ZZ202", "ELECTIVE", 1], ["ZZ203", "ELECTIVE", 1]] as const) {
    const courseId = (await owner.course.create({ data: { schoolId, schemeId, code, name: `ZZ ${code}`, semester: 1, creditsL: 4, kind }, select: { id: true } })).id;
    for (let i = 0; i < classes; i += 1) id[`${code}${i || ""}`] = (await owner.courseOffering.create({ data: { schoolId, termId: id.term, courseId, lectureHours: 4 }, select: { id: true } })).id;
  }
  const claim = { schoolId, studentMembershipId: people.ASHA.membership!, programmeId, kind: "WATER", asked: 10 };
  await owner.activityPoint.create({ data: { ...claim, title: "ZZ Refused", onDay: "2026-12-20", status: "REFUSED" } });
}, 120_000);

beforeEach(() => void at(TODAY));

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await owner.session.deleteMany({ where: { userId: { in: users } } });
    await owner.notification.deleteMany({ where: { userId: { in: users } } });
    await owner.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
    await owner.guardianship.deleteMany({ where: { parentUserId: { in: users } } });
  }
  for (const school of [id.college, id.school]) if (school) await owner.school.delete({ where: { id: school } });
  if (users.length) await owner.user.deleteMany({ where: { id: { in: users } } });
  await owner.$disconnect();
  await db.$disconnect();
});

describe("the undertaking against ragging is asked for on the first page of whoever gives it (vstudent1, vstudent8)", () => {
  const student = async (who: Who) => (await signIn(who, "GET /api/v1/family/student/overview"), c.familyStudentOverviewSchema.parse(await get(studentHome as never, "/api/v1/family/student/overview")).undertakings);
  const guardian = async (who: Who, child?: Who) => (await signIn(who, "GET /api/v1/family/overview"), c.familyParentOverviewSchema.parse(await get(parentHome as never, `/api/v1/family/overview${child ? `?childId=${people[child].membership}` : ""}`)).undertakings);
  const web = async (who: Who, child?: Who) => {
    await signIn(who, PLACE[who] ? "GET /student" : "GET /parent");
    return drawn(PLACE[who] ? StudentPage() : ParentPage({ searchParams: Promise.resolve(child ? { child: people[child].membership! } : {}) }));
  };
  const of = (who: Who, missing: string[]) => ({ studentMembershipId: people[who].membership, name: expect.any(String), year: YEAR, missing });
  afterAll(() => owner.raggingUndertaking.deleteMany({ where: { schoolId: id.college! } }));

  it("both are missing: the student and the guardian are asked, on the web and in the answer the phone draws, and the card says whose", async () => {
    expect(await student("ASHA")).toEqual([of("ASHA", ["STUDENT", "PARENT"])]);
    const [own] = asks(await web("ASHA"));
    expect(own).toContain("Undertaking not complete");
    expect(own).toContain("2026-27. Not recorded yet: the student's, a parent's.");
    // Each child at the college, whichever is on the page; not MEERA, who is an adult and has not let them see it.
    expect(await guardian("FATHER")).toEqual([of("ASHA", ["STUDENT", "PARENT"]), of("RAVI", ["STUDENT", "PARENT"]), of("NEHA", ["STUDENT", "PARENT"])]);
    const page = await web("FATHER");
    expect(asks(page).map((x) => /ZZ [A-Z]+/.exec(x)?.[0])).toEqual(["ZZ ASHA", "ZZ RAVI", "ZZ NEHA"]);
    expect(page).toContain(`/parent/academics?child=${people.RAVI.membership}`);
  });

  it("is asked whichever child is on the page: an adult's page, and that of a child who has left, who is asked for nothing", async () => {
    expect(asks(await web("FATHER", "MEERA"))).toHaveLength(3);
    await owner.membership.update({ where: { id: people.RAVI.membership! }, data: { leftAt: new Date("2026-12-01T06:00:00Z") } });
    try {
      expect((await guardian("FATHER", "RAVI"))?.map((x) => x.studentMembershipId)).toEqual([people.ASHA.membership, people.NEHA.membership]);
      expect(asks(await web("FATHER", "RAVI"))).toHaveLength(2);
    } finally {
      await owner.membership.update({ where: { id: people.RAVI.membership! }, data: { leftAt: null } });
    }
  });

  it("goes when it is given: the guardian's with the parent's, the student's when nothing is missing", async () => {
    await given("ASHA", { parentOn: "2026-12-10" });
    await given("RAVI", { studentOn: "2026-12-10", livesWhere: "LODGING" });
    await given("NEHA", { studentOn: "2026-12-10", parentOn: "2026-12-10" });
    expect(await student("ASHA")).toEqual([of("ASHA", ["STUDENT"])]);
    expect(await student("NEHA")).toBeUndefined();
    expect(asks(await web("NEHA"))).toEqual([]);
    expect(await guardian("FATHER")).toEqual([of("RAVI", ["PARENT", "LODGING"])]);
    const [one, ...more] = asks(await web("FATHER"));
    expect(more).toEqual([]);
    expect(one).toContain("Not recorded yet: a parent's, the further one for the hostel or lodging.");
  });

  it("a school's pupil and their guardian are asked for nothing, and their answers hold no such field", async () => {
    await signIn("PUPIL", "GET /api/v1/family/student/overview");
    expect(await get(studentHome as never, "/api/v1/family/student/overview")).not.toHaveProperty("undertakings");
    await signIn("AUNT", "GET /api/v1/family/overview");
    expect(await get(parentHome as never, "/api/v1/family/overview")).not.toHaveProperty("undertakings");
    expect(asks(await web("AUNT"))).toEqual([]);
  });

  it("the title says the thing itself in few enough letters for a phone's width, in each language", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const html = renderToStaticMarkup(React.createElement(React.Fragment, null, UndertakingAsks({ t: translator(locale), asks: [{ studentMembershipId: "x", name: "ZZ", year: YEAR, missing: ["STUDENT"] }] })));
      const title = /<h2[^>]*>([^<]*)<\/h2>/.exec(html)![1]!;
      expect(title.length, locale).toBeLessThanOrEqual(26);
      expect(title).not.toContain("2026");
      expect(html).toContain("2026-27");
    }
  });
});

describe("the days are typed and shown the college's way (vstudent2)", () => {
  it("the day of an activity stands as day, month and year, with today the last allowed and the old day in the box", async () => {
    await signIn("ASHA", "GET /student/points");
    const html = await drawn(PointsPage());
    expect(html).toContain('placeholder="dd/mm/yyyy"');
    expect(html).toContain('value="20/12/2026"');
    expect(html).toMatch(/<input type="date" max="2026-12-24"[^>]*class="sr-only" name="onDay" value="2026-12-20"/);
  });

  it("no page has the browser's own date box but the operator's (src/app/root), which only the platform's staff open", () => {
    const src = join(process.cwd(), "src");
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : name.endsWith(".tsx") ? [join(dir, name)] : []));
    const own = files(src).filter((f) => /<(?:TextField|input)\b(?:[^<>]|=>)*\btype="date"/.test(readFileSync(f, "utf8"))).map((f) => relative(src, f));
    // The house's DateField (components/ui/field.tsx) keeps one, hidden, for the calendar it opens.
    expect(own.filter((f) => !f.startsWith("app/root/") && f !== "components/ui/field.tsx")).toEqual([]);
  });
});

describe("a last day before the first is said to be so (vstudent3)", () => {
  const LAST = "The last day is before the first day.";
  it("the council's: at its last day, in the three languages, and what was typed stays", async () => {
    await signIn("OFFICE", "POST /bulletin/council");
    const form = new FormData();
    for (const [k, v] of Object.entries({ name: "ZZ Council", seats: "1", termFrom: "2027-08-01", termTo: "2027-07-31", seat_CLASS: "ZZ-ASHA", postRows: "0", heldOn: "" })) form.set(k, v);
    const said = await saveCouncilAction(FORM_IDLE, form);
    expect(said).toMatchObject({ ok: false, field: "termTo", message: LAST });
    expect(said.values).toMatchObject({ termFrom: "2027-08-01", termTo: "2027-07-31", seat_CLASS: "ZZ-ASHA" });
    for (const locale of ["hi", "mr"] as const) expect(translator(locale)("refusal.lastBeforeFirst")).not.toBe(LAST);
  });

  it("and wherever else this part asks for a first and a last day", () => {
    const days = { joinedOn: "2026-08-02", termEndsOn: "2026-08-01" };
    const said = (schema: { safeParse: (x: unknown) => { success: boolean; error?: unknown } }, input: object) => refusalOf(schema.safeParse(input).error, en);
    expect(said(c.committeeMemberPickSchema, { name: "ZZ Member", seat: "MEMBER", ...days })).toEqual({ field: "termEndsOn", message: LAST });
    expect(said(c.committeeMemberChangeSchema, { name: "ZZ Member", seat: "MEMBER", version: "v", seen: "v", ...days })).toEqual({ field: "termEndsOn", message: LAST });
    expect(said(c.caseOrderProposeSchema, { actionCode: c.CASE_ACTIONS.RAGGING.STUDENT[0], fromOn: "2026-08-02", toOn: "2026-08-01" })).toEqual({ field: "toOn", message: LAST });
    expect(said(c.appraisalRoundSaveSchema, { form: c.APPRAISAL_FORMS[0], year: 2026, opensOn: "2026-08-02", closesOn: "2026-08-01" })).toEqual({ field: "closesOn", message: LAST });
    expect(said(c.auditSaveSchema, { kind: c.REVIEWED_KINDS[0], title: "ZZ Audit", at: "2026-08-02", audit: { from: "2026-08-02", to: "2026-08-01" } })).toMatchObject({ message: LAST });
    expect(said(c.familyHostelLeaveCreateSchema, { kind: c.HOSTEL_LEAVE_KINDS[0], fromAt: "2026-08-02T10:00:00.000Z", toAt: "2026-08-01T10:00:00.000Z", destination: "ZZ Home" })).toEqual({ field: "toAt", message: en("hostel.refuseLeaveDates") });
  });

  it("a letter that ends before its own date, and a point due before it was received, say that and not only that a day is not valid", () => {
    const said = (schema: { safeParse: (x: unknown) => { success: boolean; error?: unknown } }, input: object) => refusalOf(schema.safeParse(input).error, en);
    expect(said(c.approvalSaveSchema, { kind: "LEASE", body: "OTHER", purpose: "OTHER", state: "GRANTED", title: "ZZ Land", letterDate: "2026-08-02", validUntil: "2026-08-01" })).toEqual({ field: "validUntil", message: "The last day is before the date of the letter or certificate. Put one of them right." });
    for (const sessions of [{ fromSession: 2027, toSession: 2026 }, { toSession: 2026 }]) {
      expect(said(c.approvalSaveSchema, { kind: "LEASE", body: "OTHER", purpose: "OTHER", state: "GRANTED", title: "ZZ Land", ...sessions })).toEqual({ field: "toSession", message: "The last session needs a first one, and cannot be before it." });
    }
    expect(said(c.pointsAddSchema, { approvalId: "czz0000000000000000000000", kind: c.POINT_KINDS[0], texts: ["ZZ Point"], receivedOn: "2026-08-02", dueOn: "2026-08-01" })).toEqual({ field: "dueOn", message: "The last day cannot be before the day it was received." });
  });
});

describe("a council's list names a seat shortly, and not beside a role that says it (vstudent4)", () => {
  it("on the members' list and in the record of the years; the form keeps the long words", async () => {
    await signIn("OFFICE", "POST /bulletin/council");
    const form = new FormData();
    for (const [k, v] of Object.entries({ name: "ZZ Council", seats: "1", termFrom: "2026-08-01", termTo: "2027-07-31", seat_OFFICE_BEARER: "ZZ-ASHA, President\nZZ-RAVI", seat_CLASS: "ZZ-NEHA, Class representative", seat_NSS: "ZZ-MEERA, Treasurer", postRows: "0", heldOn: "" })) form.set(k, v);
    expect(await saveCouncilAction(FORM_IDLE, form)).toMatchObject({ ok: true });
    const lines = async (who: Who) => {
      await signIn(who, "GET /bulletin/council");
      const html = await drawn(CouncilPage({ searchParams: Promise.resolve({}) }));
      return { html, lines: [...html.matchAll(/<li[^>]*>(?:(?!<\/li>).)*<\/li>/gs)].map((m) => m[0].replace(/<\/span>\s*<span[^>]*>/g, " · ").replace(/<[^>]*>/g, "")) };
    };
    const student = await lines("ASHA");
    expect(student.lines).toEqual(expect.arrayContaining(["ZZ ASHA · President", "ZZ RAVI · Office bearer", "ZZ NEHA · Class representative", "ZZ MEERA · Treasurer · NSS volunteer"]));
    expect(student.html).not.toContain("Office bearers (president");
    const office = await lines("OFFICE");
    expect(office.lines.filter((l) => l === "ZZ ASHA · President")).toHaveLength(2);
    expect(office.html).toContain("Office bearers (president, secretary, women's representative)");
  });
});

describe("no marked lecture yet (vstudent5)", () => {
  it("is said for the student and for their guardian alike", () => {
    expect(renderToStaticMarkup(AttendanceTable({ t: en, rows: [] }))).toContain("The percentage appears once lectures are marked.");
  });
});

describe("the credits of a registration (vstudent6)", () => {
  const view = async () => c.registrationViewSchema.parse(await get(registration as never, "/api/v1/academics/registration"));
  const send = (offeringIds: string[]) => register(new Request("http://localhost/api/v1/academics/registration", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ termId: id.term, offeringIds }) }));
  const page = async () => (await drawn(RegistrationPage({ searchParams: Promise.resolve({}) } as never))).replace(/<[^>]*>/g, " ");

  it("before the first save the two required courses count, one of them once though it has two classes, and the refusal says the same figure", async () => {
    await signIn("NEHA", "GET /student/registration");
    expect((await view()).chosenCredits).toBe(8);
    expect(await page()).toContain("8 credits chosen; 16 to 26 allowed");
    const refused = await send([]);
    expect(refused.status).toBe(422);
    expect(JSON.stringify(await refused.json())).toContain("That is 8 credits");
  });

  it("after the save the figure is the saved one, and once registration has closed what was never saved counts for nothing", async () => {
    await signIn("NEHA", "GET /student/registration");
    const saved = await send([id.ZZ201!, id.ZZ202!, id.ZZ203!]);
    expect(saved.status).toBe(200);
    expect((await view()).chosenCredits).toBe(20);
    expect(await page()).toContain("20 credits chosen; 16 to 26 allowed");
    at("2026-12-31");
    expect((await view()).chosenCredits).toBe(20);
    await signIn("RAVI", "GET /student/registration");
    expect(await view()).toMatchObject({ open: false, chosenCredits: 0 });
  });

  it("one count: a class attended again and a course of a minor stand beside the term's, and a course waiting for its save is counted once", () => {
    const row = (courseCode: string, over: object = {}) => ({ courseCode, credits: 4, chosen: false, required: false, ...over });
    const rows = [row("A", { required: true }), row("A", { required: true }), row("B", { chosen: true, creditsTenths: 15 }), row("A", { chosen: true, again: true }), row("M", { chosen: true }), row("X")];
    expect(c.registrationTenths(rows, true, (o) => o.courseCode === "M")).toEqual({ term: 55, again: 40, beside: 40 });
    expect(c.registrationTenths(rows, false, (o) => o.courseCode === "M")).toEqual({ term: 15, again: 40, beside: 40 });
  });
});

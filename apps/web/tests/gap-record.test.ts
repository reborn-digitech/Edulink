/**
 * The student's record at a college (22 December 2026): the school's year-end page is not a college's (EXTRA-P03), the seat
 * form opens on the seat the student holds (ACAD-10), a guardian's search leaves out an adult student's certificates
 * (EXTRA-P15), and the credits of an early exit are the ones the office typed (ACAD-28).
 *
 * One ZZ college and one ZZ school of this file's own, removed at the end by the ids collected.
 */
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession } from "@/lib/session";
import { NotForThisKindError } from "@/lib/access-error";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");

vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/" }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/components/ui/toast")>()), useToast: () => ({ toast() {} }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/app/(app)/admin/promotion/planner", () => ({ PromotionPlanner: () => "THE PLANNER" }));

import { promoteSchool, promotionPlan } from "@/lib/promotion";
import { promoteSchoolAction } from "@/app/(app)/admin/promotion/actions";
import PromotionPage from "@/app/(app)/admin/promotion/page";
import ClassesPage from "@/app/(app)/admin/classes/page";
import { YearPanel } from "@/app/(app)/admin/calendar/year-panel";
import { GET as planGet, POST as promotePost } from "@/app/api/v1/admin/classes/promotion/route";
import { GET as searchGet } from "@/app/api/v1/search/route";
import { listSeats } from "@/lib/academics";
import { registrationView } from "@/lib/academics-registration";
import { RegistrationForm } from "@/components/academics/registration-form";
import StudentsPage from "@/app/(app)/admin/academics/students/page";
import ProgrammesPage from "@/app/(app)/admin/academics/programmes/page";
import { saveProgrammeAction, saveSeatAction } from "@/app/(app)/admin/academics/actions";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const users: string[] = [];
const schools: string[] = [];
const id: Record<string, string> = {};
const PASS = JSON.stringify({ minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 16, maxTermCredits: 26 });

async function person(who: string, role: string | null, schoolId: string, extra: { name?: string; birthdate?: Date; isMinor?: boolean } = {}) {
  const user = await db.user.create({ data: { name: extra.name ?? `ZZ Gap record ${who}`, email: `zz-gap-record-${who}-${STAMP}@test.invalid`, isMinor: extra.isMinor ?? false, ...(extra.birthdate ? { birthdate: extra.birthdate } : {}) }, select: { id: true } });
  users.push(user.id);
  if (!role) return { userId: user.id, membershipId: "" };
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGR-${who}-${TAIL}` } : {}) }, select: { id: true } });
  return { userId: user.id, membershipId: m.id };
}
async function division(name: string, programmeId: string, year: number, academicYear: string) {
  const klass = await db.class.create({ data: { schoolId: id.college!, name, gradeLevel: String(year), joinCode: `ZG${randomUUID().slice(0, 6).toUpperCase()}` }, select: { id: true } });
  const d = await db.division.create({ data: { schoolId: id.college!, classId: klass.id, programmeId, yearOfStudy: year, academicYear }, select: { id: true } });
  return { id: d.id, classId: klass.id };
}
const as = async (userId: string, role: string, schoolId: string | null) => {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, { schoolId, role: role as never });
};
const office = () => as(id.admin!, "ADMIN", id.college!);
const schoolOffice = () => as(id.schoolAdmin!, "ADMIN", id.school!);
const html = async (node: unknown) => renderToStaticMarkup((await node) as React.ReactElement).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
const none = { searchParams: Promise.resolve({}) };

/** A document of its own. */
function dom(markup: string): Window & typeof globalThis {
  // jsdom is borrowed from the phone app's jest, as tests/ta-offline-page-owner.test.ts does: apps/web declares none.
  const jest = createRequire(createRequire(resolve(__dirname, "../../mobile/package.json")).resolve("jest-expo/package.json"));
  const { JSDOM } = createRequire(jest.resolve("jest-environment-jsdom/package.json"))("jsdom") as { JSDOM: new (h: string) => { window: Window & typeof globalThis } };
  return new JSDOM(markup).window;
}
/** The fields a browser would send of the form holding `name`, as the page drew them. */
async function fieldsOf(markup: string, name: string): Promise<FormData> {
  const window = dom(markup);
  const form = window.document.querySelector(`[name="${name}"]`)?.closest("form");
  const out = new FormData();
  if (form) for (const [k, v] of new window.FormData(form as HTMLFormElement).entries()) out.append(k, String(v));
  return out;
}
/** A form action, and the address it went back to. */
async function press(action: (form: FormData) => Promise<unknown>, form: FormData): Promise<string> {
  try {
    await action(form);
  } catch (error) {
    const digest = String((error as { digest?: string }).digest ?? "");
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2] ?? "";
    throw error;
  }
  return "";
}
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeAll(async () => {
  const make = async (tag: string, kind: string) => {
    const s = await db.school.create({ data: { name: `ZZ Gap record ${tag} ${STAMP}`, slug: `zz-gap-record-${tag}-${STAMP}`, code: `ZG${tag[0]!.toUpperCase()}${TAIL}`, contactEmail: `zz-gap-record-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, gradeHigh: "3" }, select: { id: true } });
    schools.push(s.id);
    return s.id;
  };
  id.college = await make("college", "COLLEGE");
  id.school = await make("school", "SCHOOL");
  await db.schoolModule.create({ data: { schoolId: id.college, module: "ACADEMICS" } });
  id.admin = (await person("admin", "ADMIN", id.college)).userId;
  id.schoolAdmin = (await person("school-admin", "ADMIN", id.school)).userId;
  const dept = (await db.department.create({ data: { schoolId: id.college, code: "COM", name: "ZZ Commerce" }, select: { id: true } })).id;
  id.dept = dept;
  const programme = async (code: string) => (await db.programme.create({ data: { schoolId: id.college!, departmentId: dept, code, name: `ZZ ${code}`, level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75 }, select: { id: true } })).id;
  const scheme = async (programmeId: string, name: string) => (await db.scheme.create({ data: { schoolId: id.college!, programmeId, name, effectiveYear: 2024, passingRules: PASS }, select: { id: true } })).id;
  id.bcom = await programme("BCOM");
  id.ba = await programme("BA");
  id.bcomScheme = await scheme(id.bcom, "ZZ BCom 2024");
  await scheme(id.ba, "ZZ BA 2024");
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  await db.academicTerm.create({ data: { schoolId: id.college, name: "ZZ Now", academicYear: "2026–27", startsOn: day(-60), endsOn: day(60), registrationOpensOn: day(-5), registrationClosesOn: day(5) } });

  // First-year commerce, 60 students with roll numbers 1 to 60; next year's second-year arts division, made early and empty.
  const fy = await division("ZZ FYBCom A", id.bcom, 1, "2026–27");
  const sy = await division("ZZ SYBA A", id.ba, 2, "2027–28");
  const ty = await division("ZZ TYBCom A", id.bcom, 3, "2026–27");
  Object.assign(id, { fyClass: fy.classId, syClass: sy.classId, tyClass: ty.classId, ty: ty.id });
  const sixty = Array.from({ length: 60 }, (_, i) => ({ user: randomUUID(), member: randomUUID(), roll: i + 1 }));
  users.push(...sixty.map((s) => s.user));
  await db.user.createMany({ data: sixty.map((s) => ({ id: s.user, name: `ZZ Gap record FY ${s.roll}`, email: `zz-gap-record-fy${s.roll}-${STAMP}@test.invalid`, birthdate: new Date("2008-01-01T00:00:00.000Z") })) });
  await db.membership.createMany({ data: sixty.map((s) => ({ id: s.member, userId: s.user, schoolId: id.college!, role: "STUDENT", status: "ACTIVE", studentCode: `ZGF${s.roll}-${TAIL}` })) });
  await db.enrollment.createMany({ data: sixty.map((s) => ({ schoolId: id.college!, classId: fy.classId, studentMembershipId: s.member, rollNumber: s.roll })) });
  await db.studentProgramme.createMany({ data: sixty.map((s) => ({ schoolId: id.college!, studentMembershipId: s.member, programmeId: id.bcom!, schemeId: id.bcomScheme!, entryYear: 2026, yearOfStudy: 1, semester: 1, divisionId: fy.id })) });

  // The third-year student: entered in 2024, semester 5, division A, roll 12.
  const third = await person("third", "STUDENT", id.college, { birthdate: new Date("2005-01-01T00:00:00.000Z") });
  Object.assign(id, { third: third.membershipId, thirdUser: third.userId });
  await db.enrollment.create({ data: { schoolId: id.college, classId: ty.classId, studentMembershipId: third.membershipId, rollNumber: 12 } });
  await db.studentProgramme.create({ data: { schoolId: id.college, studentMembershipId: third.membershipId, programmeId: id.bcom, schemeId: id.bcomScheme, entryYear: 2024, yearOfStudy: 3, semester: 5, divisionId: ty.id, prn: `ZGP${TAIL}` } });

  // Rohan, 21 and at the college, his brother of 15 there, and a sister at the school: one mother of the three.
  const years = (n: number) => new Date(Date.UTC(new Date().getUTCFullYear() - n, 0, 1));
  const rohan = await person("rohan", "STUDENT", id.college, { name: "ZZ Rohan Patil", birthdate: years(21) });
  const minor = await person("minor", "STUDENT", id.college, { name: "ZZ Nikhil Patil", birthdate: years(15), isMinor: true });
  const sister = await person("sister", "STUDENT", id.school, { name: "ZZ Asha Patil", birthdate: years(18) });
  Object.assign(id, { rohan: rohan.membershipId, rohanUser: rohan.userId, mother: (await person("mother", null, id.college)).userId });
  await db.guardianship.createMany({ data: [[rohan, id.college], [minor, id.college], [sister, id.school]].map(([s, schoolId]) => ({ parentUserId: id.mother!, studentMembershipId: (s as { membershipId: string }).membershipId, studentSchoolId: schoolId as string, relation: "PARENT", status: "ACTIVE" })) });
  const paper = (schoolId: string, studentMembershipId: string, studentName: string, serial: string) => db.issuedCertificate.create({ data: { schoolId, studentMembershipId, kind: "LEAVING", serial, number: Number(serial.slice(-1)), locale: "en", title: "Leaving certificate", code: randomUUID().slice(0, 12).toUpperCase(), studentName, issuedByUserId: id.admin! } });
  await paper(id.college, rohan.membershipId, "ZZ Rohan Patil", `ZZ/LC/${TAIL}/1`);
  await paper(id.college, minor.membershipId, "ZZ Nikhil Patil", `ZZ/LC/${TAIL}/2`);
  await paper(id.school, sister.membershipId, "ZZ Asha Patil", `ZZ/LC/${TAIL}/3`);

  // The school: one class of grade 1 with one pupil.
  const klass = await db.class.create({ data: { schoolId: id.school, name: "ZZ Class 1", gradeLevel: "1", joinCode: `ZG${randomUUID().slice(0, 6).toUpperCase()}` }, select: { id: true } });
  id.schoolClass = klass.id;
  const pupil = await person("pupil", "STUDENT", id.school, { birthdate: years(7), isMinor: true });
  id.pupil = pupil.membershipId;
  await db.enrollment.create({ data: { schoolId: id.school, classId: klass.id, studentMembershipId: pupil.membershipId, rollNumber: 1 } });
});

afterAll(async () => {
  __resetCookies();
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("EXTRA-P03: the school's year-end page is not a college's", () => {
  const rolls = async () => (await listSeats((await getSession())!, { programmeId: id.bcom })).seats.filter((s) => s.yearOfStudy === 1 && s.rollNumber !== null).length;

  it("60 first-year commerce students are not moved into the arts division, and keep their roll numbers", async () => {
    await office();
    const ctx = (await getSession())!;
    expect(await rolls()).toBe(60);
    const refusal = await promoteSchool(ctx, [{ fromClassId: id.fyClass!, to: { kind: "CLASS", classId: id.syClass! }, holdBack: [] }]).catch((e: unknown) => e);
    expect(await rolls()).toBe(60);
    expect(refusal).toBeInstanceOf(NotForThisKindError);
    expect((await db.class.findUniqueOrThrow({ where: { id: id.fyClass! }, select: { archivedAt: true } })).archivedAt).toBeNull();
    expect(await db.notification.count({ where: { userId: { in: users } } })).toBe(0);
    await expect(promotionPlan(ctx)).rejects.toBeInstanceOf(NotForThisKindError);
  });

  it("a final year is not closed from it: the student is still on the roll", async () => {
    await office();
    const answer = await promoteSchoolAction([{ fromClassId: id.tyClass!, to: { kind: "LEAVE" }, holdBack: [] }], "");
    const row = await db.membership.findUniqueOrThrow({ where: { id: id.third! }, select: { leftAt: true, status: true } });
    expect(row).toEqual({ leftAt: null, status: "ACTIVE" });
    expect(answer).toMatchObject({ ok: false, errorKey: "promotion.refuseCollege" });
  });

  it("the door answers 404 at a college, reading and writing, and as before at a school", async () => {
    const body = () => new Request("http://localhost/api/v1/admin/classes/promotion", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ moves: [{ fromClassId: id.fyClass, to: { kind: "STAY" }, holdBack: [] }] }) });
    await office();
    expect((await planGet()).status).toBe(404);
    expect((await promotePost(body())).status).toBe(404);
    await schoolOffice();
    expect((await planGet()).status).toBe(200);
  });

  it("the page says where a college does it, with a way to each place, and offers no plan", async () => {
    await office();
    const page = await html(PromotionPage());
    expect(page).not.toContain("THE PLANNER");
    for (const href of ["/admin/academics/terms", "/admin/academics/students", "/accounts/students", "/admin/calendar"]) expect(page).toContain(`href="${href}"`);
    expect(page).toContain(t("promotion.collegeTitle"));
    expect(await html(ClassesPage(none))).not.toContain(t("promotion.link"));
  });

  it("the calendar's year panel does not offer it to a college, and a school's pages are as they were", async () => {
    const years = [{ id: "a", name: "2026–27", startDateKey: "2026-06-01", endDateKey: "2027-04-30", isCurrent: true, closedAt: null }, { id: "b", name: "2027–28", startDateKey: "2027-06-01", endDateKey: "2028-04-30", isCurrent: false, closedAt: null }];
    const Panel = YearPanel as unknown as (p: Record<string, unknown>) => React.ReactElement;
    expect(renderToStaticMarkup(React.createElement(Panel, { years, today: "2027-04-01", college: true }))).not.toContain(t("promotion.link"));
    expect(renderToStaticMarkup(React.createElement(Panel, { years, today: "2027-04-01" }))).toContain(t("promotion.link"));
    await schoolOffice();
    expect(await html(PromotionPage())).toContain("THE PLANNER");
    expect(await html(ClassesPage(none))).toContain(t("promotion.link"));
    const moved = await promoteSchool((await getSession())!, [{ fromClassId: id.schoolClass!, to: { kind: "NEW", name: "ZZ Class 2", gradeLevel: "2" }, holdBack: [] }]);
    expect(moved).toMatchObject({ ok: true, moved: 1, created: 1, archived: 1 });
  });
});

describe("ACAD-10: the seat form opens on the seat the student holds", () => {
  const seat = () => db.studentProgramme.findUniqueOrThrow({ where: { studentMembershipId: id.third! }, select: { entryYear: true, yearOfStudy: true, semester: true, divisionId: true, prn: true } });

  it("a new roll number, 17, changes the roll number alone", async () => {
    await office();
    const fields = await fieldsOf(await html(StudentsPage({ searchParams: Promise.resolve({ student: id.third! }) })), "studentMembershipId");
    // What the office does: picks the student and types 17.
    fields.set("studentMembershipId", id.third!);
    fields.set("programmeId", id.bcom!);
    fields.set("schemeId", id.bcomScheme!);
    fields.set("rollNumber", "17");
    expect(await press(saveSeatAction, fields)).toContain("done=academics.saved");
    expect(await seat()).toEqual({ entryYear: 2024, yearOfStudy: 3, semester: 5, divisionId: id.ty, prn: `ZGP${TAIL}` });
    expect(await db.enrollment.findFirst({ where: { studentMembershipId: id.third!, status: "ACTIVE" }, select: { classId: true, rollNumber: true } })).toEqual({ classId: id.tyClass, rollNumber: 17 });
  });

  it("an emptied PRN is not erased, as the form says, for a student with no record of admission either", async () => {
    await office();
    const fields = await fieldsOf(await html(StudentsPage({ searchParams: Promise.resolve({ student: id.third! }) })), "studentMembershipId");
    fields.set("studentMembershipId", id.third!);
    fields.set("prn", "");
    expect(await press(saveSeatAction, fields)).toContain("done=academics.saved");
    expect((await seat()).prn).toBe(`ZGP${TAIL}`);
  });

  it("choosing a student opens their seat, and what will change is said before it is saved", async () => {
    const seats = [{ studentMembershipId: "one", name: "ZZ One", studentCode: null, programmeId: "bcom", programmeCode: "BCOM", schemeId: "s", entryYear: 2024, yearOfStudy: 3, semester: 5, divisionId: "a", divisionName: "ZZ A", rollNumber: 12, prn: null, status: "ACTIVE" }];
    const window = dom("<!doctype html><html><body><div id=host></div></body></html>");
    vi.stubGlobal("window", window);
    vi.stubGlobal("document", window.document);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    try {
      const { createRoot } = await import("react-dom/client");
      const { SeatForm } = await import("@/app/(app)/admin/academics/students/seat-form");
      const host = window.document.getElementById("host")!;
      const root = createRoot(host);
      const Form = SeatForm as unknown as (p: Record<string, unknown>) => React.ReactElement;
      const value = (name: string) => (host.querySelector(`[name="${name}"]`) as HTMLInputElement | null)?.value;
      const type = (name: string, to: string) =>
        React.act(async () => {
          const field = host.querySelector(`[name="${name}"]`) as HTMLInputElement;
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, to);
          field.dispatchEvent(new window.Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
        });
      await React.act(async () => root.render(React.createElement(Form, { student: "", seats, unseated: [], programmes: [{ id: "ba", code: "BA" }, { id: "bcom", code: "BCOM" }], schemes: [{ id: "s", name: "ZZ 2024", programmeId: "bcom" }, { id: "s2", name: "ZZ BA 2024", programmeId: "ba" }], divisions: [{ id: "a", name: "ZZ A", programmeId: "bcom" }], year: 2026 })));
      expect(value("entryYear")).toBeUndefined();
      await type("studentMembershipId", "one");
      expect(["programmeId", "schemeId", "entryYear", "yearOfStudy", "semester", "divisionId", "rollNumber", "seatShown"].map(value)).toEqual(["bcom", "s", "2024", "3", "5", "a", "12", "one"]);
      expect(host.textContent).toContain(t("academics.seatNoChange"));
      await type("rollNumber", "17");
      expect([...host.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Roll number: 12 → 17"]);
      await type("programmeId", "ba");
      expect([value("schemeId"), value("divisionId")]).toEqual(["s2", ""]);
      expect([...host.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Programme: BCOM → BA", "Scheme: ZZ 2024 → ZZ BA 2024", "Division: ZZ A → None", "Roll number: 12 → None"]);
      await React.act(async () => root.unmount());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a form still showing another student's seat is refused, and nothing is saved", async () => {
    await office();
    const before = await seat();
    const fields = await fieldsOf(await html(StudentsPage({ searchParams: Promise.resolve({ student: id.rohan! }) })), "studentMembershipId");
    fields.set("studentMembershipId", id.third!);
    fields.set("programmeId", id.bcom!);
    fields.set("schemeId", id.bcomScheme!);
    expect(await press(saveSeatAction, fields)).toContain("error=academics.refuseSeatNotShown");
    expect(await seat()).toEqual(before);
  });
});

describe("EXTRA-P15: a guardian's search leaves out an adult student's certificates", () => {
  const titles = async (q: string) => {
    const res = await searchGet(new Request(`http://localhost/api/v1/search?q=${encodeURIComponent(q)}`));
    expect(res.status).toBe(200);
    return ((await res.json()) as { papers: { subtitle: string | null }[] }).papers.map((p) => p.subtitle);
  };

  it("the mother of Rohan, 21, who has shared nothing, finds none of his, by name, by word or by number", async () => {
    await as(id.mother!, "PARENT", null);
    expect(await titles("Rohan")).toEqual([]);
    expect(await titles(`ZZ/LC/${TAIL}/1`)).toEqual([]);
    const leaving = await titles("Leaving");
    expect(leaving.some((s) => s?.includes("Rohan"))).toBe(false);
    // The brother of 15 at the college and the sister at a school, whatever her age, are found as before.
    expect(leaving.some((s) => s?.includes("Nikhil"))).toBe(true);
    expect(leaving.some((s) => s?.includes("Asha"))).toBe(true);
  });

  it("Rohan and the office still find it", async () => {
    await as(id.rohanUser!, "STUDENT", id.college!);
    expect(await titles("Leaving")).toHaveLength(1);
    await office();
    expect(await titles("Rohan")).toHaveLength(1);
  });
});

describe("ACAD-28: the credits of an early exit are the ones the office typed", () => {
  const programmeForm = (code: string, more: Record<string, string>) => form({ departmentId: id.dept!, code, name: `ZZ ${code}`, level: "UG", durationYears: "3", intake: "60", regulator: "UGC", attendanceThreshold: "75", exit1: "CERTIFICATE", exit2: "DIPLOMA", ...more });
  const stored = async (code: string) => (await db.programme.findFirst({ where: { schoolId: id.college!, code }, select: { exitPoints: true } }))?.exitPoints ?? null;
  const seen = async () => {
    await as(id.thirdUser!, "STUDENT", id.college!);
    const view = await registrationView((await getSession())!, {});
    return renderToStaticMarkup(RegistrationForm({ t, view, action: async (before) => before }));
  };

  it("an exit with no credits typed is refused, and no 40 or 80 is written in their place", async () => {
    await office();
    const went = await saveProgrammeAction(FORM_IDLE, programmeForm("ZZNONE", {}));
    expect(await stored("ZZNONE")).toBeNull();
    expect(went).toMatchObject({ ok: false, message: t("academics.refuseExitCredits", { year: "1" }), field: "exitCredits1" });
  });

  it("40 and 4, and 80 and 4, as typed, are kept and shown to the student as 44 and 84", async () => {
    await office();
    expect(await saveProgrammeAction(FORM_IDLE, programmeForm("ZZTYPED", { exitCredits1: "40", exitExtra1: "4", exitCredits2: "80", exitExtra2: "4" }))).toMatchObject({ ok: true, message: t("academics.saved") });
    const raw = await stored("ZZTYPED");
    await db.programme.update({ where: { id: id.bcom! }, data: { exitPoints: raw! } });
    const page = await seen();
    expect(page).toContain("44");
    expect(page).toContain("84");
    expect(JSON.parse(raw!)).toEqual([{ afterYear: 1, award: "CERTIFICATE", credits: 40, extraCredits: 4 }, { afterYear: 2, award: "DIPLOMA", credits: 80, extraCredits: 4 }]);
  });

  it("a figure the page wrote by itself before is not shown to a student, and the office is asked for it", async () => {
    await db.programme.update({ where: { id: id.bcom! }, data: { exitPoints: JSON.stringify([{ afterYear: 1, award: "CERTIFICATE", credits: 40 }, { afterYear: 2, award: "DIPLOMA", credits: 80 }]) } });
    expect(await seen()).not.toContain("40 credits");
    await office();
    const page = await html(ProgrammesPage(none));
    expect(page).not.toContain("40 credits");
    expect(page).toContain(t("academics.exitNotEntered", { year: 1, award: t("academics.awardCERTIFICATE") }));
  });
});

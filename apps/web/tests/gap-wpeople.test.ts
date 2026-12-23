/**
 * What a reader saw wrong on the pages of the office's people, papers and academic set-up (walk of 23 December 2026):
 *  - credits by the end of a later year lower than by an earlier one were saved without a word;
 *  - a refused programme, scheme or setting lost what was typed and was told at the top of a very long page;
 *  - the question on ragging was answered with the phone's advice; a blank last working day was "not a date";
 *  - a college's record, leaving paper, public page and staff record spoke of grades, pupils and a school.
 *
 * One ZZ college and one ZZ school of this file's own, removed at the end by the ids collected.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
/** Who the pages and the form actions read as signed in, and what the panels sent. */
const who = vi.hoisted(() => ({ ctx: null as unknown, sent: [] as unknown[] }));
const router = { refresh() {}, push() {}, replace() {}, prefetch() {} };
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<object>()), useRouter: () => router, usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/navigation", async (importOriginal) => ({ ...(await importOriginal<object>()), useRouter: () => router, usePathname: () => "/" }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<object>()), requireRole: async () => who.ctx, requireUser: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/components/ui/toast", async (importOriginal) => ({ ...(await importOriginal<object>()), useToast: () => ({ toast: () => undefined }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<object>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/app/(app)/admin/certificates/actions", async (importOriginal) => ({ ...(await importOriginal<object>()), issueAction: async (input: unknown) => (who.sent.push(input), { ok: false, errorKey: "common.tryAgain" }) }));
vi.mock("@/app/(app)/admin/people/actions", async (importOriginal) => ({ ...(await importOriginal<object>()), recordStaffLeavingAction: async (...input: unknown[]) => (who.sent.push(input), { ok: true }) }));

import { saveProgrammeAction, saveProgrammeExitsAction, saveProgrammeIntakeAction, saveProgrammeRegulatorAction, saveSchemeAction, saveSettingsAction } from "@/app/(app)/admin/academics/actions";
import { saveProgramme } from "@/lib/academics";
import { recordFor } from "@/lib/student-record";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const users: string[] = [];
const schools: string[] = [];
const id: Record<string, string> = {};
const PASS = { minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 16, maxTermCredits: 26 };

async function person(tag: string, role: string, schoolId: string, extra: Record<string, unknown> = {}) {
  const user = await db.user.create({ data: { name: `ZZ Gap wpeople ${tag}`, email: `zz-gap-wpeople-${tag}-${STAMP}@test.invalid`, birthdate: new Date("2005-01-01T00:00:00Z") }, select: { id: true } });
  users.push(user.id);
  id[`${tag}User`] = user.id;
  id[tag] = (await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGW-${tag}-${TAIL}` } : {}), ...extra }, select: { id: true } })).id;
}
const as = (tag: string, role: string, schoolId: string) => (who.ctx = { user: { id: id[`${tag}User`], name: "ZZ", email: "", isMinor: false, isSuperuser: false }, schoolId, role, membershipId: id[tag] }) as unknown as ActiveContext;
const office = () => as("admin", "ADMIN", id.college!);
const words = (page: unknown) => renderToStaticMarkup(page as React.ReactElement).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

beforeAll(async () => {
  for (const kind of ["COLLEGE", "SCHOOL"] as const) {
    const tag = kind.toLowerCase();
    id[tag] = (await db.school.create({ data: { name: `ZZ Gap wpeople ${tag} ${STAMP}`, slug: `zz-gap-wpeople-${tag}-${STAMP}`, code: `ZGW${kind[0]}${TAIL}`, contactEmail: `zz-gap-wpeople-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, profilePublishedAt: new Date() }, select: { id: true } })).id;
    schools.push(id[tag]!);
  }
  await db.schoolModule.create({ data: { schoolId: id.college!, module: "ACADEMICS" } });
  await person("admin", "ADMIN", id.college!);
  await person("iqac", "IQAC", id.college!);
  await person("accounts", "ACCOUNTS", id.college!);
  await person("head", "ADMIN", id.school!);
  id.dept = (await db.department.create({ data: { schoolId: id.college!, code: "ZZBUS", name: "ZZ Business" }, select: { id: true } })).id;
  id.bba = (await db.programme.create({ data: { schoolId: id.college!, departmentId: id.dept, code: "ZZBBA", name: "ZZ Bachelor of Business", level: "UG", durationYears: 3, intake: 60, regulator: "UGC", attendanceThreshold: 75 }, select: { id: true } })).id;
  id.scheme = (await db.scheme.create({ data: { schoolId: id.college!, programmeId: id.bba, name: "ZZ BBA 2024", effectiveYear: 2024, passingRules: JSON.stringify(PASS) }, select: { id: true } })).id;

  // One student of the college and one pupil of the school, each with a published card of no marked day and a leaving paper.
  for (const [tag, schoolId, grade] of [["student", id.college!, "1"], ["pupil", id.school!, "12"]] as const) {
    await person(tag, "STUDENT", schoolId, { gradeLevel: grade });
    const klass = await db.class.create({ data: { schoolId, name: `ZZ ${tag}`, gradeLevel: grade, joinCode: `ZW${randomUUID().slice(0, 6).toUpperCase()}` }, select: { id: true } });
    await db.reportCard.create({ data: { schoolId, classId: klass.id, studentMembershipId: id[tag]!, title: "ZZ Card", status: "PUBLISHED", publishedAt: new Date(), fromDateKey: "2026-06-01", toDateKey: "2026-10-31" } });
    id[`${tag}Paper`] = (await db.schoolRecord.create({ data: { schoolId, studentUserId: id[`${tag}User`]!, studentMembershipId: id[tag]!, schoolName: `ZZ ${tag} place`, gradeLevel: grade, joinedAt: new Date("2025-06-02T00:00:00Z"), leftAt: new Date("2026-12-01T00:00:00Z"), serial: `ZZ/${TAIL}/${tag}`, studentName: `ZZ ${tag}`, reason: "GRADUATED", issuedByMembershipId: null }, select: { id: true } })).id;
  }
  await db.studentProgramme.create({ data: { schoolId: id.college!, studentMembershipId: id.student!, programmeId: id.bba, schemeId: id.scheme, entryYear: 2026, yearOfStudy: 1, semester: 1 } });
});

afterAll(async () => {
  if (users.length) await db.notification.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

const exit = (afterYear: number, credits: number) => ({ afterYear, award: afterYear === 1 ? "CERTIFICATE" : "DIPLOMA", credits, extraCredits: 4 });
const falling = [exit(1, 40), exit(2, 30)];
const storedExits = async (code = "ZZBBA") => JSON.parse((await db.programme.findFirst({ where: { schoolId: id.college!, code }, select: { exitPoints: true } }))?.exitPoints ?? "null") as unknown;
const keepExits = (exits: unknown[]) => db.programme.update({ where: { id: id.bba! }, data: { exitPoints: JSON.stringify(exits) } });
const FALL = t("academics.refuseExitCreditsFall", { year: 2, credits: 30, before: 1, earlier: 40 });

describe("OFF-7: the credits of a later exit are never lower than those of an earlier one", () => {
  const programme = (code: string, exitPoints: unknown[]) => ({ departmentId: id.dept!, code, name: `ZZ ${code}`, level: "UG", durationYears: 3, intake: 10, regulator: "UGC", exitPoints }) as never;

  it("40 by the end of year 1 and 30 by the end of year 2 is refused, whatever order they are sent in, and nothing is stored", async () => {
    for (const exits of [falling, [...falling].reverse()]) await expect(saveProgramme(office(), programme("ZZFALL", exits))).rejects.toMatchObject({ key: "academics.refuseExitCreditsFall", vars: { year: 2, credits: 30, before: 1, earlier: 40 } });
    expect(await storedExits("ZZFALL")).toBeNull();
    await saveProgramme(office(), programme("ZZRISE", [exit(1, 40), exit(2, 80)]));
    expect(await storedExits("ZZRISE")).toHaveLength(2);
  });

  it("the form says so at the later year's box and keeps the figures; it says it again for exits stored so before", async () => {
    office();
    const typed = { id: id.bba!, exit1: "CERTIFICATE", exitCredits1: "40", exitExtra1: "4", exit2: "DIPLOMA", exitCredits2: "30", exitExtra2: "4" };
    const refused = { ok: false, message: FALL, field: "exitCredits2", values: typed };
    expect(await saveProgrammeExitsAction(FORM_IDLE, form(typed))).toMatchObject(refused);
    expect(await storedExits()).toEqual([]);
    await keepExits(falling);
    expect(await saveProgrammeExitsAction(FORM_IDLE, form(typed))).toMatchObject(refused);
    expect(await saveProgrammeExitsAction(FORM_IDLE, form({ ...typed, exitCredits2: "80" }))).toMatchObject({ ok: true });
  });

  it("a regulator is corrected although the stored exits fall", async () => {
    office();
    await keepExits(falling);
    expect(await saveProgrammeRegulatorAction(FORM_IDLE, form({ id: id.bba!, regulator: "AICTE", attendanceThreshold: "75" }))).toMatchObject({ ok: true });
    expect(await storedExits()).toEqual(falling);
  });
});

describe("OFF-8: a refusal stands at its own box and what was typed stays", () => {
  let dom: Dom;
  beforeAll(async () => {
    dom = await setUpDom("http://localhost:3000/admin/academics/programmes");
    // Next's link reads it as the page is drawn in a document.
    vi.stubGlobal("self", dom.window);
  });
  beforeEach(() => void (who.sent.length = 0));
  afterAll(async () => {
    await dom.unmountAll();
    dom.window.close();
    vi.unstubAllGlobals();
    (globalThis as { React?: typeof React }).React = React;
  });
  const submit = (f: HTMLFormElement) => dom.act(async () => void f.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));

  it("44 credits typed for an exit with no extra ones are still in the form, the refusal under the empty box", async () => {
    office();
    await keepExits([]);
    const { default: Page } = await import("@/app/(app)/admin/academics/programmes/page");
    const { host } = await dom.mount(await Page({ searchParams: Promise.resolve({}) }));
    const box = (name: string) => theForm.elements.namedItem(name) as HTMLInputElement;
    const theForm = host.querySelector<HTMLInputElement>(`form input[name="id"][value="${id.bba}"]`)!.closest("form")!;
    box("exit1").value = "CERTIFICATE";
    box("exitCredits1").value = "44";
    await submit(theForm);
    await vi.waitFor(() => expect(theForm.querySelector('[role="alert"]')?.textContent).toBe(t("academics.refuseExitCredits", { year: 1 })));
    expect(box("exitExtra1").getAttribute("aria-invalid")).toBe("true");
    expect(dom.window.document.activeElement).toBe(box("exitExtra1"));
    expect([box("exit1").value, box("exitCredits1").value]).toEqual(["CERTIFICATE", "44"]);
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
    await dom.unmountAll();
  });

  it("each form names the box a refusal is about: a setting, a year's seats, a scheme's figure, an exit of a new programme", async () => {
    office();
    expect(await saveSettingsAction(FORM_IDLE, form({ loadMinHours: "30", loadMaxHours: "20", studentsPerFaculty: "20", menteesPerMentor: "20" }))).toMatchObject({ ok: false, field: "loadMinHours", message: t("academics.refuseLoadRange"), values: { loadMaxHours: "20" } });
    // The second year alone is typed, so the schema's first row is the form's second.
    const seats = form({ programmeId: id.bba!, year: "2025", seats2025: "", seats2026: "9999" });
    seats.append("year", "2026");
    expect(await saveProgrammeIntakeAction(FORM_IDLE, seats)).toMatchObject({ ok: false, field: "seats2026" });
    const scheme = { id: id.scheme!, programmeId: id.bba!, name: "ZZ BBA 2024", effectiveYear: "2024", gradingTable: "P 4 40\nF 0 0", ...Object.fromEntries(Object.entries(PASS).map(([k, v]) => [k, String(v)])) };
    expect(await saveSchemeAction(FORM_IDLE, form({ ...scheme, internalMax: "999" }))).toMatchObject({ ok: false, field: "internalMax" });
    expect(await saveSchemeAction(FORM_IDLE, form({ ...scheme, minTermCredits: "30" }))).toMatchObject({ ok: false, field: "minTermCredits", message: t("academics.refuseCreditRange") });
    const programme = { departmentId: id.dept!, code: "ZZNEW", name: "ZZ New", level: "UG", durationYears: "3", intake: "10", regulator: "UGC", exit2: "DIPLOMA", exitCredits2: "999", exitExtra2: "0" };
    expect(await saveProgrammeAction(FORM_IDLE, form(programme))).toMatchObject({ ok: false, field: "exitCredits2", values: { name: "ZZ New" } });
  });

  it("OFF-12: each unanswered question, on ragging and on violent behaviour, is said under its own question, without the phone's advice", async () => {
    const { IssueForm } = await import("@/app/(app)/admin/certificates/issue/issue-form");
    const { host } = await dom.mount(dom.React.createElement(IssueForm, { pupils: [{ id: "m", name: "ZZ", code: null, className: null }], templates: [{ id: "tc", name: "ZZ TC", kind: "TC" }], selectedId: "m", templateId: "tc", query: "", asksRagging: true }));
    await submit(host.querySelector("form")!);
    const alerts = [...host.querySelectorAll('[role="alert"]')];
    expect(alerts.map((a) => a.textContent)).toEqual(["Say whether this student was punished for ragging. The certificate must state it.", "Say whether this student showed persistent violent or aggressive behaviour, or an inclination to harm others, during the course. The certificate must state it."]);
    const question = host.querySelector<HTMLSelectElement>('[data-testid="issue-ragging"]')!;
    expect(question.getAttribute("aria-describedby")).toContain(alerts[0]!.id);
    expect(dom.window.document.activeElement).toBe(question);
    expect(who.sent).toEqual([]);
    // What the door answers a phone that does not ask still sends the office to the website.
    expect(t("certificates.refuseRaggingUnanswered")).toContain("issue it on the website");
    await dom.unmountAll();
  });

  it("OFF-28: with no last working day the leaving panel asks for one, and sends nothing", async () => {
    const { StaffLeavingPanel } = await import("@/app/(app)/admin/people/staff-leaving-panel");
    const { host } = await dom.mount(dom.React.createElement(StaffLeavingPanel, { membershipId: "m", name: "ZZ Medha", government: false, onClose: () => undefined }));
    await dom.click([...host.querySelectorAll("button")].find((b) => b.textContent === t("people.staffLeavingRecord")));
    expect([...host.querySelectorAll('[role="alert"]')].map((a) => a.textContent)).toEqual(["Choose the last working day."]);
    expect(who.sent).toEqual([]);
    await dom.unmountAll();
  });
});

describe("a college's pages speak of a college, a school's of a school", () => {
  it("OFF-25: the record names the programme and its year, no grade and no '0 of 0 days'; a school's is as it was; the foot is one sentence", async () => {
    const { RecordView } = await import("@/app/record/record-view");
    const view = async (tag: string, schoolId: string) => words(await RecordView({ record: (await recordFor(as(tag, "STUDENT", schoolId), id[`${tag}User`]!))!, self: true }));
    const college = await view("student", id.college!);
    expect(college).toContain("ZZ Bachelor of Business, year 1");
    expect(college).toContain("Completed the programme here");
    expect(college).not.toMatch(/Grade 1|0 of 0|Finished school|this school left it/);
    const school = await view("pupil", id.school!);
    expect(school).toContain("Grade 12");
    expect(school).toContain("Finished school here");
    expect(school).toContain("0 of 0 days");
    for (const page of [college, school]) {
      expect(page).not.toContain(t("login.title"));
      expect(page).toContain(t("record.nextPart"));
    }
  });

  it("OFF-26: the leaving paper", async () => {
    const { default: Page } = await import("@/app/certificate/[recordId]/page");
    const paper = async (tag: string, schoolId: string) => {
      as(tag, "STUDENT", schoolId);
      return words(await Page({ params: Promise.resolve({ recordId: id[`${tag}Paper`]! }) }));
    };
    const college = await paper("student", id.college!);
    for (const said of ["was a student of", "as recorded by the college", "Student's name", "Programme and year at leaving Year 1", "Completed the programme here", "Principal", "as the college recorded them"]) expect(college).toContain(said);
    expect(college).not.toMatch(/pupil|Head of school|schooling|the school|Grade/i);
    const school = await paper("pupil", id.school!);
    for (const said of ["was a pupil of", "as recorded by the school", "Pupil's name", "Class at leaving Grade 12", "Completed schooling here", "Head of school", "as the school recorded them"]) expect(school).toContain(said);
  });

  it("OFF-27: the public page", async () => {
    const { default: Page } = await import("@/app/(app)/explore/[schoolId]/page");
    const page = async (tag: string, schoolId: string) => (as(tag, "ADMIN", schoolId), words(await Page({ params: Promise.resolve({ schoolId }) })));
    const college = await page("admin", id.college!);
    for (const said of ["Students", "Faculty", "About the college", "The college has not written about itself yet.", "Your college"]) expect(college).toContain(said);
    expect(college).not.toMatch(/Pupils|Teachers|the school/i);
    const school = await page("head", id.school!);
    for (const said of ["Pupils", "Teachers", "Classes", "About the school", "Your school"]) expect(school).toContain(said);
  });

  it("OFF-28: the staff record", async () => {
    const { StaffRecordPanel } = await import("@/app/(app)/admin/people/staff-record-panel");
    const blank = { staffNumber: "", designation: "", qualification: "", joinedOnKey: "", birthdateKey: "", serviceJoinedOnKey: "", leaveDaysPerYear: "", gender: "", socialCategory: "", academicQualification: "", professionalQualification: "", appointmentType: "", appointedSubject: "" };
    const panel = (college: boolean) => renderToStaticMarkup(React.createElement(StaffRecordPanel, { membershipId: "m", name: "ZZ Medha", onClose: () => undefined, initial: { ...blank, ...(college ? { college: { checkInMinute: null, facultyRecord: null } } : {}) } })).replace(/<option[\s\S]*?<\/option>/g, "");
    expect(panel(true)).not.toMatch(/school|PGT|DCF|UDISE/);
    expect(panel(true)).toContain("Joined the college on");
    for (const said of ["Joined the school on", "PGT Mathematics", "DCF", "UDISE+ teacher profile"]) expect(panel(false)).toContain(said);
  });

  it("OFF-29: the count of people keeps initials as they are and counts one of the accounts staff", async () => {
    office();
    const { default: Page } = await import("@/app/(app)/admin/people/page");
    const page = words(await Page({ searchParams: Promise.resolve({}) }));
    expect(page).toContain("Accounts staff: 1");
    expect(page).toContain("IQAC coordinators: 1");
    expect(page).toContain("Students: 1");
  });
});

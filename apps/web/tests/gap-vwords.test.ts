/**
 * What the reader who walked the words saw on 23 December 2026 (WOR-1 to WOR-14, LIST-1 to LIST-21): labels and lists
 * made in code for a school and drawn at a college, codes and year-first days in a sentence, counts of one and of none,
 * a form that forgot what was typed, and a receipt that drew no school and no pupil.
 *
 * A ZZ college and a ZZ school of this suite's own, removed by their ids.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { setUpDom } from "./ta-web-shell-ui-dom";
import { addDaysToKey, todayKey, weekdayOfKey } from "@/lib/dates";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { bareDash } from "@/lib/certificate-rules";
import { templatesView } from "@/lib/certificates";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider, loadDictionary } from "@/lib/i18n/provider";
import { localiseVars } from "@/lib/notice-dates";
import { publishCards } from "@/lib/report-cards";
import { tallyReceipts } from "@/lib/tally-export";
import { ToastProvider } from "@/components/ui/toast";
import { attendedText } from "@/components/academics/parts";
import { payPostKey } from "@/app/(app)/admin/payroll/shared";
import StructuresPage from "@/app/(app)/admin/fees/structures/page";
import NewStructurePage from "@/app/(app)/admin/fees/structures/new/page";
import StructurePage from "@/app/(app)/admin/fees/structures/[structureId]/page";
import PeoplePage from "@/app/(app)/admin/people/page";
import { LeavingPanel } from "@/app/(app)/admin/people/leaving-actions";
import { StaffRecordPanel } from "@/app/(app)/admin/people/staff-record-panel";
import StaffAttendancePage from "@/app/(app)/admin/staff-attendance/page";
import PrincipalLeavePage from "@/app/(app)/principal/leave/page";
import ExamsLayout from "@/app/(app)/exams/layout";
import FeeReceiptPage from "@/app/fees/receipts/[receiptId]/page";
import { saveOfferingAction } from "@/app/(app)/admin/academics/actions";

vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const TZ = "Asia/Kolkata";
const STAMP = Date.now();
const TODAY = todayKey(TZ);
const D = (n: number) => addDaysToKey(TODAY, n);
const at = (key: string) => new Date(`${key}T00:00:00Z`);
const schools: string[] = [];
const users: string[] = [];
const ids: Record<string, string> = {};

const wrap = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const words = async (page: Promise<React.ReactElement>) => plain(wrap(await page));
const asks = (p: Record<string, string> = {}) => ({ searchParams: Promise.resolve(p) }) as never;
/** Where a page sends its reader, or "drawn"; the app's 404 is its digest. */
const answer = async (page: () => Promise<unknown>): Promise<string> =>
  page().then(() => "drawn", (e: { digest?: string }) => {
    if (!e.digest) throw e;
    return e.digest.startsWith("NEXT_REDIRECT") ? e.digest.split(";")[2]! : e.digest;
  });

async function as(who: string, role: string, school: string | null = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: school ? ids[school]! : null, role: role as never });
  return (await getSession())!;
}
async function person(who: string, role: string | null, school = "college", birthdate = "1985-01-01"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Vwords ${who}`, email: `zz-gap-vwords-${who}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, birthdate: at(birthdate), isMinor: false }, select: { id: true } })).id;
  users.push(ids[who]!);
  if (role) ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { joinedAt: at("2024-06-15"), studentCode: `ZZVW${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}
async function place(key: string, kind: string): Promise<void> {
  ids[key] = (await db.school.create({ data: { name: `ZZ Gap vwords ${key} ${STAMP}`, slug: `zz-gap-vwords-${key}-${STAMP}`, code: `ZV${key.slice(0, 1).toUpperCase()}${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-vwords-${key}-${STAMP}@test.invalid`, timezone: TZ, kind, isTestFixture: true, verifiedAt: new Date(), pupilFeeViewAge: 14 }, select: { id: true } })).id;
  schools.push(ids[key]!);
  ids[`${key}Year`] = (await db.academicYear.create({ data: { schoolId: ids[key]!, name: `ZZ now ${STAMP}`, startDate: at(D(-150)), endDate: at(D(210)), isCurrent: true }, select: { id: true } })).id;
  ids[`${key}Class`] = (await db.class.create({ data: { schoolId: ids[key]!, name: `ZZ Class ${key}`, gradeLevel: "1", joinCode: `ZZVW${key}${STAMP}` }, select: { id: true } })).id;
}

beforeAll(async () => {
  await place("college", "COLLEGE");
  await place("school", "SCHOOL");
  await db.schoolModule.createMany({ data: ["ACADEMICS"].map((module) => ({ schoolId: ids.college!, module })) });
  for (const [who, role, school] of [["admin", "ADMIN", "college"], ["accounts", "ACCOUNTS", "college"], ["principal", "PRINCIPAL", "college"], ["faculty", "FACULTY", "college"], ["head", "ADMIN", "school"]] as const) await person(who, role, school);
  await person("meera", "STUDENT", "college", "2010-01-01");
  await person("pupil", "STUDENT", "school", "2014-01-01");
  await person("mother", null);
  await db.guardianship.create({ data: { parentUserId: ids.mother!, studentMembershipId: ids.meeraM!, studentSchoolId: ids.college!, status: "ACTIVE", relation: "PARENT" } });
  await db.guardianship.create({ data: { parentUserId: ids.mother!, studentMembershipId: ids.pupilM!, studentSchoolId: ids.school!, status: "ACTIVE", relation: "PARENT" } });
  for (const [who, key] of [["meera", "college"], ["pupil", "school"]] as const) await db.enrollment.create({ data: { schoolId: ids[key]!, classId: ids[`${key}Class`]!, studentMembershipId: ids[`${who}M`]!, status: "ACTIVE" } });
  for (const key of ["college", "school"]) await db.feeHead.create({ data: { schoolId: ids[key]!, name: "ZZ Tuition", code: "TUI", kind: "TUITION" } });
  ids.department = (await db.department.create({ data: { schoolId: ids.college!, code: "GEN", name: "ZZ Vwords Department" }, select: { id: true } })).id;
  ids.programme = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: ids.department, code: "ZZVWBE", name: "ZZ Vwords BE", level: "UG", durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  ids.collegeStructure = (await db.feeStructure.create({ data: { schoolId: ids.college!, academicYearId: ids.collegeYear!, name: "ZZ Vwords college fee", programmeId: ids.programme, yearOfStudy: 2, category: "OPEN" }, select: { id: true } })).id;
  await db.feeStructure.create({ data: { schoolId: ids.school!, academicYearId: ids.schoolYear!, name: "ZZ Vwords school fee" } });
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("WOR-1: the office's fee structures", () => {
  it("at a college a structure is read by its programme and year of study, and a new one starts from the form that asks for them", async () => {
    await as("admin", "ADMIN");
    const html = wrap(await StructuresPage(asks()));
    expect(plain(html)).toContain("ZZVWBE · Year 2");
    expect(plain(html)).not.toContain(t("fees.structureAllGrades"));
    expect(html).toContain('href="/accounts/structures#new-structure"');
    expect(await words(StructurePage({ params: Promise.resolve({ structureId: ids.collegeStructure! }), ...(asks() as object) } as never))).toContain("ZZVWBE · Year 2");
    expect(await answer(() => NewStructurePage())).toBe("/accounts/structures");
  });

  it("at a school both stay as they were", async () => {
    await as("head", "ADMIN", "school");
    const html = wrap(await StructuresPage(asks()));
    expect(plain(html)).toContain(t("fees.structureAllGrades"));
    expect(html).toContain('href="/admin/fees/structures/new"');
    expect(await answer(() => NewStructurePage())).toBe("drawn");
  });
});

describe("WOR-4, LIST-20: the certificates a college is offered", () => {
  it("are a college's own, with a student of a programme in the sample; a school's are a school's", async () => {
    const college = await templatesView(await as("admin", "ADMIN"));
    const kinds = (v: typeof college) => v.presets.map((p) => p.kind);
    expect(kinds(college)).not.toContain("NIRGAM");
    const sample = Object.fromEntries(college.placeholders.map((p) => [p.key, p.sample]));
    expect(sample["student.class"] ?? "").not.toContain("4");
    expect(sample["staff.designation"]).toBe("Assistant professor");
    const school = await templatesView(await as("head", "ADMIN", "school"));
    expect(kinds(school)).toContain("NIRGAM");
    expect(Object.fromEntries(school.placeholders.map((p) => [p.key, p.sample]))["staff.designation"]).toBe(t("role.teacher"));
  });

  it("a detail and the same detail in words, neither held, is one dash", () => {
    expect(bareDash("Born on — (—).")).toBe("Born on —.");
    expect(bareDash("Born on 10/03/2016 (tenth of March).")).toBe("Born on 10/03/2016 (tenth of March).");
  });
});

describe("WOR-7: the staff pages", () => {
  it("a weekly day off that is not a Sunday is named by its own day", async () => {
    const last = D(-1);
    const off = weekdayOfKey(last);
    await db.school.update({ where: { id: ids.college! }, data: { teachingDays: [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== off).join(",") } });
    await as("admin", "ADMIN");
    const name = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" }).format(at(last));
    const page = await words(StaffAttendancePage(asks({ date: last })));
    await db.school.update({ where: { id: ids.college! }, data: { teachingDays: "1,2,3,4,5,6" } });
    expect(page).toContain(t("staffAttendance.closedDay", { name }));
  });

  it("the name beside a decided leave is said to be the one who decided it", async () => {
    await db.leaveRequest.create({ data: { schoolId: ids.college!, teacherMembershipId: ids.facultyM!, fromDateKey: D(-3), toDateKey: D(-3), kind: "CASUAL", reason: "ZZ Vwords leave", status: "APPROVED", decidedByMembershipId: ids.principalM!, decidedAt: new Date() } });
    await as("principal", "PRINCIPAL");
    expect(await words(PrincipalLeavePage(asks({ tab: "decided" })))).toContain(t("principal.decidedBy", { name: "ZZ Vwords principal" }));
  });
});

describe("WOR-12: the notice of a published card", () => {
  const card = (who: string, key: string) => db.reportCard.create({ data: { schoolId: ids[key]!, classId: ids[`${key}Class`]!, studentMembershipId: ids[`${who}M`]!, academicYearId: ids[`${key}Year`]!, title: "ZZ Vwords card", fromDateKey: D(-90), toDateKey: D(-10), overallPercentMilli: 71_000, status: "DRAFT" }, select: { id: true } });
  const urls = async (who: string) => (await db.notification.findMany({ where: { userId: ids[who]!, titleKey: { contains: "eportCardReady" } }, select: { url: true } })).map((n) => n.url).sort();

  it("a student who has no card yet finds no page at the school's address", async () => {
    await as("meera", "STUDENT");
    expect(await answer(() => ExamsLayout({ children: null }))).toContain("404");
  });

  it("opens the card itself at a college, and an older notice that points at the school's page is taken to it", async () => {
    ids.collegeCard = (await card("meera", "college")).id;
    ids.schoolCard = (await card("pupil", "school")).id;
    expect(await publishCards(await as("admin", "ADMIN"), ids.collegeClass!, "ZZ Vwords card")).toMatchObject({ ok: true, published: 1 });
    expect(await publishCards(await as("head", "ADMIN", "school"), ids.schoolClass!, "ZZ Vwords card")).toMatchObject({ ok: true, published: 1 });
    expect(await urls("meera")).toEqual([`/report-cards/${ids.collegeCard}`]);
    expect(await urls("pupil")).toEqual(["/exams?tab=cards"]);
    expect(await urls("mother")).toEqual(["/exams?tab=cards", `/report-cards/${ids.collegeCard}`].sort());
    await as("meera", "STUDENT");
    expect(await answer(() => ExamsLayout({ children: null }))).toBe(`/report-cards/${ids.collegeCard}`);
    // The school's own pupil, and a guardian of one, read the page as before.
    await as("pupil", "STUDENT", "school");
    expect(await answer(() => ExamsLayout({ children: null }))).toBe("drawn");
    await as("mother", "PARENT", null);
    expect(await answer(() => ExamsLayout({ children: null }))).toBe("drawn");
    // The office has no card of its own: the page is a school's.
    await as("admin", "ADMIN");
    expect(await answer(() => ExamsLayout({ children: null }))).toContain("404");
  });
});

describe("WOR-13: adding an offering", () => {
  it("a refusal is an answer that holds every box as it was typed", async () => {
    await as("admin", "ADMIN");
    const typed = { termId: "zz-no-term", courseId: "zz-no-course", divisionId: "", facultyMembershipId: "", roomId: "", lectureHours: "4", tutorialHours: "1", practicalHours: "0", capacity: "55" };
    const form = new FormData();
    for (const [k, v] of Object.entries(typed)) form.set(k, v);
    const save = saveOfferingAction as unknown as (previous: FormState, form: FormData) => Promise<FormState>;
    const said = await save(FORM_IDLE, form);
    expect(said).toMatchObject({ ok: false, values: { lectureHours: "4", tutorialHours: "1", capacity: "55" } });
    expect(said.message).toBeTruthy();
  });
});

describe("WOR-14: small words made for a school", () => {
  it("a head paid at a college is its principal on the payroll pages", () => {
    expect(translator("mr")(payPostKey("PRINCIPAL", true))).toBe("प्राचार्य");
    expect(translator("mr")(payPostKey("PRINCIPAL", false))).toBe("मुख्याध्यापक");
    expect(payPostKey("OFFICE", true)).toBe("payroll.deptOFFICE");
  });

  it("a student who leaves a college goes to another college or completes the programme", () => {
    const panel = (college: boolean) => plain(wrap(React.createElement(LeavingPanel, { membershipId: "zz", name: "ZZ", college, onClose: () => undefined })));
    expect(panel(true)).toContain("Transferred to another college");
    expect(panel(true)).toContain("Completed the programme here");
    expect(panel(true)).not.toContain("another school");
    expect(panel(false)).toContain("Transferred to another school");
  });

  it("a college is not offered a diploma for teaching small children, but one on record stays", () => {
    const panel = (college: boolean, professionalQualification: string | null) =>
      plain(wrap(React.createElement(StaffRecordPanel, { membershipId: "zz", name: "ZZ", initial: { professionalQualification, ...(college ? { college: { checkInMinute: null, facultyRecord: null } } : {}) }, onClose: () => undefined } as never)));
    const [infants, second] = [t("staff.pq1"), t("staff.pq2")];
    expect(panel(false, null)).toContain(infants);
    expect(panel(true, null)).not.toContain(infants);
    expect(panel(true, null)).toContain(second);
    expect(panel(true, "1")).toContain(infants);
  });
});

describe("LIST: counts of one and of none", () => {
  it("the office's people are counted by role in a line that holds for one", async () => {
    await as("admin", "ADMIN");
    const page = await words(PeoplePage(asks()));
    expect(page).toContain(`${t("role.studentPlural")}: 1`);
    expect(page).not.toMatch(/\b1 (Students|Principals|students|principals)\b/);
  });

  it("a course with no class held yet says so, never 0 of 0", () => {
    expect(attendedText(t, { attended: 0, held: 0 })).toBe(t("academics.notYet"));
    expect(attendedText(t, { attended: 3, held: 4 })).toBe(t("academics.attendedOf", { attended: 3, held: 4 }));
  });
});

describe("LIST-13, LIST-14, LIST-15, LIST-17, LIST-18: codes and days inside a sentence", () => {
  it("a designation stored as its rank's code is read as the rank, and one the office typed as it was typed", async () => {
    const { designationOnPaper, designationText } = await import("@/lib/said");
    expect(designationText(t, "ASSISTANT_PROFESSOR")).toBe("Assistant professor");
    expect(designationText(translator("mr"), "PROFESSOR")).toBe("प्राध्यापक");
    expect(designationText(t, "Head of Laboratory")).toBe("Head of Laboratory");
    expect(designationText(t, null)).toBeNull();
    expect(designationOnPaper("LECTURER")).toBe("Lecturer");
  });

  it("the office's people page draws the rank's name for a code on file", async () => {
    await db.staffRecord.create({ data: { schoolId: ids.college!, membershipId: ids.facultyM!, designation: "ASSOCIATE_PROFESSOR" } as never });
    await as("admin", "ADMIN");
    const page = await words(PeoplePage(asks({ q: "faculty" })));
    expect(page).toContain("Associate professor");
    expect(page).not.toContain("ASSOCIATE_PROFESSOR");
  });

  it("the staff record's form shows the rank's name and, saved with the box as it was, keeps the code; a changed box is kept as typed", async () => {
    await db.staffRecord.upsert({ where: { membershipId: ids.facultyM! }, create: { schoolId: ids.college!, membershipId: ids.facultyM!, designation: "ASSOCIATE_PROFESSOR" } as never, update: { designation: "ASSOCIATE_PROFESSOR" } });
    await as("admin", "ADMIN");
    // The browser's provider waits for the dictionary's file: here it is handed over before the form is drawn.
    await loadDictionary(dictionaryAsset("mr").href, async () => ({ ok: true, json: async () => JSON.parse(dictionaryAsset("mr").json) }));
    const mr = translator("mr");
    const said = mr("iqac.designation.ASSOCIATE_PROFESSOR");
    const dom = await setUpDom("http://localhost:3000/admin/people");
    try {
      const blank = { staffNumber: "", qualification: "", joinedOnKey: "", birthdateKey: "", serviceJoinedOnKey: "", leaveDaysPerYear: "", gender: "", socialCategory: "", academicQualification: "", professionalQualification: "", appointmentType: "", appointedSubject: "" };
      const form = React.createElement(StaffRecordPanel, { membershipId: ids.facultyM!, name: "ZZ", initial: { ...blank, designation: said, designationStored: "ASSOCIATE_PROFESSOR", staffNumber: "ZZ-7" }, onClose: () => undefined });
      const { host } = await dom.mount(React.createElement(I18nProvider, { locale: "mr", href: dictionaryAsset("mr").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, form)));
      const save = async () => {
        const button = [...host.querySelectorAll("button")].find((b) => b.textContent === mr("common.save"))!;
        await vi.waitFor(() => dom.act(async () => undefined).then(() => expect(button.disabled).toBe(false)), { timeout: 10_000 });
        await dom.click(button);
      };
      const stored = () => db.staffRecord.findUniqueOrThrow({ where: { membershipId: ids.facultyM! }, select: { staffNumber: true, designation: true } });
      const box = host.querySelector<HTMLInputElement>('input[data-testid="staff-designation"]')!;
      expect(box.value).toBe(said);
      await save();
      await vi.waitFor(async () => expect(await stored()).toEqual({ staffNumber: "ZZ-7", designation: "ASSOCIATE_PROFESSOR" }), { timeout: 10_000 });
      await dom.act(() => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(box, "ZZ Head of Laboratory");
        box.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      });
      await save();
      await vi.waitFor(async () => expect((await stored()).designation).toBe("ZZ Head of Laboratory"), { timeout: 10_000 });
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
      (globalThis as { React?: typeof React }).React = React;
    }
  });

  it("a filing's and a cycle's label are read in words, the days day first", async () => {
    const { labelSaid } = await import("@/lib/said");
    expect(labelSaid(t, "AICTE_DISCLOSURE 2026 · DRAFT", "en")).toBe(`${t("iqac.filingKind.AICTE_DISCLOSURE")} 2026 · ${t("iqac.filingStatus.DRAFT")}`);
    const cycle = labelSaid(t, "AFFILIATED_UG 2022-06-01–2027-05-31", "en");
    expect(cycle).toBe(`${t("iqac.framework.AFFILIATED_UG")} 01/06/2022–31/05/2027`);
    // What a person typed is theirs.
    expect(labelSaid(t, "NAAC visit to the LAB", "en")).toBe("NAAC visit to the LAB");
  });

  it("a cell of a disclosure frozen with a code or a year-first day is read in words", async () => {
    const { paperCell } = await import("@/lib/said");
    expect(paperCell("AUTONOMOUS_COLLEGE")).toBe(t("institution.kind.AUTONOMOUS_COLLEGE"));
    expect(paperCell("2026-06-15")).toBe("15/06/2026");
    expect(paperCell("AICTE")).toBe("AICTE");
    expect(paperCell(120)).toBe("120");
  });

  it("a day a notice was given without a mark is read day first, in the reader's language", () => {
    expect(localiseVars({ day: "2027-01-22", name: "ZZ 2027" }, "en")).toEqual({ day: localiseVars({ day: "@date:plain:2027-01-22" }, "en")!.day, name: "ZZ 2027" });
    expect(localiseVars({ day: "2027-01-22" }, "en")!.day).toMatch(/^22/);
  });
});

describe("LIST-21: a receipt frozen in the older shape", () => {
  it("draws the college, the student, how it was paid and what it paid for, and reaches the Tally file under a head", async () => {
    const paidAt = new Date(Date.now() - 86_400_000);
    const payment = await db.feePayment.create({ data: { schoolId: ids.college!, studentMembershipId: ids.meeraM!, amountPaise: 1234500, method: "UPI", status: "PAID", reference: "ZZREF77", paidAt }, select: { id: true } });
    const receipt = await db.feeReceipt.create({ data: { schoolId: ids.college!, paymentId: payment.id, academicYearId: ids.collegeYear!, number: 1, serial: "ZZ/0001", issuedAt: paidAt, snapshotJson: JSON.stringify({ school: "ZZ Old College", pupil: "ZZ Old Meera", lines: [{ label: "ZZ Term 1", amountPaise: 1234500 }] }) }, select: { id: true } });
    const ctx = await as("accounts", "ACCOUNTS");
    const page = await words(FeeReceiptPage({ params: Promise.resolve({ receiptId: receipt.id }) } as never));
    for (const part of ["ZZ Old College", "ZZ Old Meera", "ZZREF77", "ZZ Term 1", "12,345"]) expect(page).toContain(part);
    expect(page).not.toMatch(/undefined|NaN/);
    const file = await tallyReceipts(ctx, D(-5), D(1), "CSV");
    const text = file.content;
    expect(text).toContain("ZZ Old Meera");
    expect(text).not.toContain("undefined");
  });
});

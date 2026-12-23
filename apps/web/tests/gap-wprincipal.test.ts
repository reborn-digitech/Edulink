/**
 * The principal's pages, the placement cell and the operator's calendar, as a reader who opened them found them on
 * 23 December 2026: a pay box that could not be used, sentences that were untrue at a college, counts of one written as
 * many, dates written year first, and a refusal that marked no field. At a ZZ college of this suite's own, with a ZZ
 * school beside it, which reads what it always read.
 */
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import type { DriveApplicationView, OfferKind } from "@edulink/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createSession, getSession } from "@/lib/session";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { FORM_IDLE } from "@/lib/form-state";
import { setHeadDuty } from "@/lib/duties";
import { translator, type TranslationKey } from "@/lib/i18n/dictionary";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

/** What the college page draws beside what the database gives, for the parts that would take a whole payroll or alumni desk to make. */
const beside = vi.hoisted(() => ({ college: {} as Record<string, unknown> }));
const reach = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
// The browser's page has no server to hand it the dictionary.
vi.mock("@/lib/i18n", async (original) => {
  const say = translator("en");
  return { ...(await original<object>()), useT: () => say, useLocale: () => "en" };
});
vi.mock("@/app/(app)/admin/messaging/actions", () => ({ previewBroadcastAction: reach, createBroadcastAction: vi.fn() }));
vi.mock("@/lib/college-principal", async (original) => {
  const real = await original<typeof import("@/lib/college-principal")>();
  return { ...real, principalCollege: async (ctx: Parameters<typeof real.principalCollege>[0]) => ({ ...(await real.principalCollege(ctx)), ...beside.college }) };
});
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const t = translator("en");
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];
const ISO_DAY = /\b20\d\d-\d\d-\d\d\b/;

async function person(who: string, role: string | null, school: string, isSuperuser = false) {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap wprincipal ${who}`, email: `zz-gapwpri-${who}-${STAMP}@test.invalid`, prefs: "{}", isSuperuser, birthdate: new Date("1990-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
  if (role) ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role: role as never, status: "ACTIVE" }, select: { id: true } })).id;
}
async function as(who: string, role: string, school: string) {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  return (await getSession())!;
}
/** What a page reads, its parts that wait for the database included. */
async function read(page: Promise<React.ReactNode>): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(React.Fragment, null, await page));
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
}
const nothing = { searchParams: Promise.resolve({}) };

beforeAll(async () => {
  for (const [key, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap wprincipal ${key} ${STAMP}`, slug: `zz-gap-wprincipal-${key}-${STAMP}`, code: `ZW${key[0]!.toUpperCase()}${TAIL}`, contactEmail: `zz-gapwpri-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, ...(key === "college" ? { streamsJson: JSON.stringify(["ENGINEERING"]), naacGrade: "B++", naacValidUntil: new Date("2029-03-31T00:00:00Z") } : {}) }, select: { id: true } })).id;
    schools.push(ids[key]!);
    await person(`${key}Head`, "PRINCIPAL", key);
    await person(`${key}Office`, "ADMIN", key);
  }
  await person("tpo", "TPO", "college");
  await person("operator", null, "college", true);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "PLACEMENT", "IQAC"].map((module) => ({ schoolId: ids.college!, module, ...(module === "PLACEMENT" ? { settingsJson: JSON.stringify({ seasonBatchYear: 2026 }) } : {}) })) });

  // One course taught to a division and to the rest of the year apart, and a department that has nobody yet.
  const departmentId = (await db.department.create({ data: { schoolId: ids.college!, code: "ZZC", name: "ZZ Civil" }, select: { id: true } })).id;
  const programmeId = (await db.programme.create({ data: { schoolId: ids.college!, departmentId, code: "ZZBE", name: "ZZ BE Civil", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId: ids.college!, programmeId, name: "ZZ 2024", effectiveYear: 2024 }, select: { id: true } })).id;
  const courseId = (await db.course.create({ data: { schoolId: ids.college!, schemeId, code: "CE301", name: "ZZ Structures", semester: 3, creditsL: 3, outcomes: JSON.stringify([{ code: "CO1", text: "ZZ" }]) }, select: { id: true } })).id;
  const termId = (await db.academicTerm.create({ data: { schoolId: ids.college!, name: "ZZ Now", academicYear: "2026-27", startsOn: addDaysToKey(TODAY, -30), endsOn: addDaysToKey(TODAY, 60), registrationOpensOn: TODAY, registrationClosesOn: TODAY }, select: { id: true } })).id;
  const classId = (await db.class.create({ data: { schoolId: ids.college!, name: "ZZ SE Civil A", joinCode: `ZZW${TAIL}` }, select: { id: true } })).id;
  const divisionId = (await db.division.create({ data: { schoolId: ids.college!, classId, programmeId, yearOfStudy: 2, academicYear: "2026-27" }, select: { id: true } })).id;
  await db.courseOffering.createMany({ data: [divisionId, null].map((division) => ({ schoolId: ids.college!, termId, courseId, divisionId: division })) });

  const committeeId = (await db.committee.create({ data: { schoolId: ids.college!, kind: "IQAC", name: "ZZ Quality cell" }, select: { id: true } })).id;
  await db.committeeMeeting.create({ data: { schoolId: ids.college!, committeeId, at: "2026-08-05" } });
  // Published at half past one at night in India, when the server's day was still the thirtieth.
  await db.placementSeason.create({ data: { schoolId: ids.college!, batchYear: 2025, finalYear: 0, placed: 1, higherStudies: 0, entrepreneurs: 1, offers: 1, computedAt: new Date("2025-03-30T20:00:00Z"), computedByUserId: "zz" } });

  ids.company = (await db.company.create({ data: { name: `ZZ Gap wprincipal Works ${STAMP}`, identifier: `ZZWPR${STAMP}`, sectors: "[]", pointOfContact: "ZZ", verifiedAt: new Date() }, select: { id: true } })).id;
  ids.drive = (await db.drive.create({ data: { schoolId: ids.college!, companyId: ids.company, kind: "ON_CAMPUS", title: "ZZ Graduate analyst", status: "CLOSED", packageMinRupees: 0, packageMaxRupees: 900_000, createdByUserId: "zz" }, select: { id: true } })).id;
  await person("student", "STUDENT", "college");
  ids.offer = (await db.offer.create({ data: { schoolId: ids.college!, driveId: ids.drive, studentMembershipId: ids.studentM!, packageRupees: 700_000, kind: "INTERNSHIP_TO_JOB", byUserId: "zz" }, select: { id: true } })).id;
}, 120_000);

afterAll(async () => {
  __resetCookies();
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  }
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (ids.company) await db.company.delete({ where: { id: ids.company } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("the principal's pages at a college, and at a school as before", () => {
  it("CAM-6: the leave page says at a college who names the substitute, and at a school that cover is arranged", async () => {
    const { default: LeavePage } = await import("@/app/(app)/principal/leave/page");
    await as("collegeHead", "PRINCIPAL", "college");
    const college = await read(LeavePage(nothing));
    expect(college).toContain("Approving puts the lectures the applicant will miss on the Substitutions board, where the head of department or the office names who takes each.");
    expect(college).not.toContain("Approving arranges cover");
    await as("schoolHead", "PRINCIPAL", "school");
    expect(await read(LeavePage(nothing))).toContain("Approving arranges cover for every class the applicant is due in");
  });

  it("CAM-8, CAM-21: the staff page names no teacher reviews at a college and calls the office by the menu's name; a school reads as before", async () => {
    const { default: StaffPage } = await import("@/app/(app)/principal/staff/page");
    await as("collegeHead", "PRINCIPAL", "college");
    const college = await read(StaffPage(nothing));
    expect(college).toContain("The principal's pages are leave approval, the trends and the safety centre.");
    expect(college).toContain("while the college has no principal");
    expect(college).not.toContain("teacher reviews");
    expect(college).toContain("College office");
    expect(college).not.toContain("School admin");
    await as("schoolHead", "PRINCIPAL", "school");
    const school = await read(StaffPage(nothing));
    expect(school).toContain("The head's pages are leave approval, the trends, the teacher reviews and the safety centre.");
    expect(school).toContain("School admin");
  });

  it("CAM-8: the answer to the head and the notice to the office name no teacher reviews at a college", async () => {
    const { headDutyAction } = await import("@/app/(app)/principal/staff/actions");
    const press = async (key: string, held: string) => {
      const form = new FormData();
      form.set("membershipId", ids[`${key}OfficeM`]!);
      form.set("held", held);
      return (await headDutyAction(FORM_IDLE, form)).message;
    };
    const told = async (key: string) => t((await db.notification.findFirstOrThrow({ where: { userId: ids[`${key}Office`]!, titleKey: "headDuty.notifyGivenTitle" } })).bodyKey as TranslationKey);
    await as("collegeHead", "PRINCIPAL", "college");
    const college = [await press("college", "true"), await press("college", "false"), await told("college")];
    for (const said of college) expect(said).not.toContain("teacher reviews");
    expect(college[2]).toBe("The head gave you leave approval, the trends and the safety centre.");
    const ctx = await as("schoolHead", "PRINCIPAL", "school");
    await setHeadDuty(ctx as never, ids.schoolOfficeM!, true);
    expect(await told("school")).toContain("the teacher reviews");
  });

  it("CAM-14, CAM-19, CAM-22, CAM-23, CAM-24: the college page's dates, counts of one, principal, divisions and a department with nobody", async () => {
    const { default: CollegePage } = await import("@/app/(app)/principal/college/page");
    beside.college = {
      approvals: [
        { key: "leave", count: 1, href: "/principal/leave" },
        { key: "refundException", count: 1, href: "/admin/college-admissions/refunds" },
      ],
      placement: { on: true, batchYear: 2026, drivesOpen: 1, drivesClosed: 0, offers: 1, placed: 1, finalYear: 1, placedPct: 100 },
      alumni: { total: 1, mentors: 1, listed: 1, gifts: 1, meets: 1 },
      money: { finance: [], latestPayrollMonth: "2026-11", payrollByDepartment: [{ department: "HOD", departmentName: null, grossPaise: 100, employerPaise: 0 }, { department: "PRINCIPAL", departmentName: null, grossPaise: 100, employerPaise: 0 }] },
    };
    await as("collegeHead", "PRINCIPAL", "college");
    const page = await read(CollegePage());
    beside.college = {};
    expect(page).not.toMatch(ISO_DAY);
    for (const day of [`The college at a glance · ${TODAY.split("-").reverse().join("/")}`, "met 05/08/2026", "valid until 31/03/2029"]) expect(page).toContain(day);
    expect(page).toContain("Leave requests from staff: 1");
    expect(page).toContain("Refunds other than the rule gives: 1");
    expect(page).toContain("Drives open: 1. Offers: 1.");
    expect(page).toContain("mentors: 1");
    expect(page).toMatch(/Research items on the IQAC's registers: \d+\. Activities: \d+\./);
    expect(page).not.toMatch(/\b1 (?:leave requests|drives|offers|mentors|gifts|meets|activities|students)\b/);
    expect(page).toMatch(/Heads of department ₹\S+ · Principal ₹/);
    expect(page).toContain("CE301 · ZZ SE Civil A");
    expect(page).toMatch(/CE301 (?!·)/);
    expect(page).toContain("Students: 0 · Faculty: 0 ·");
    expect(page).not.toContain("Over 1:20");
  });

  it("CAM-24: a department with students and no faculty keeps its warning", async () => {
    const { default: CollegePage } = await import("@/app/(app)/principal/college/page");
    beside.college = { faculty: { load: [], research: null, ratios: [{ departmentId: "zz", name: "ZZ", students: 40, faculty: 0, perFaculty: null, norm: 20, withinNorm: false }] } };
    await as("collegeHead", "PRINCIPAL", "college");
    const page = await read(CollegePage());
    beside.college = {};
    expect(page).toContain("Students: 40 · Faculty: 0 · Students to each: — Over 1:20");
  });
});

describe("the placement table", () => {
  it("CAM-14, CAM-30: a batch with no final-year student says so in each empty card, and a season's day is the college's own", async () => {
    const { default: AnalyticsPage } = await import("@/app/(app)/placement/analytics/page");
    await as("tpo", "TPO", "college");
    const page = await read(AnalyticsPage({ searchParams: Promise.resolve({ batch: "2031" }) }));
    expect(page.split("No final-year student of this batch is on record.")).toHaveLength(4);
    expect(page.split(t("placement.noOffersYet"))).toHaveLength(3);
    expect(page).toContain("Placed: 1, higher studies: 0, entrepreneurs: 1 · published 31/03/2025");
  });

  it("CAM-26, CAM-12: the word defined is the column's own in each language, and the Hindi asks what kind of offer it is", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const say = translator(locale);
      expect(say("risksWeb.placementDefPlaced").startsWith(`${say("placement.colX").replace(" (X)", "")}:`), locale).toBe(true);
    }
    const hi = translator("hi");
    for (const key of ["placement.offerKindsTitle", "placement.fieldOfferKind", "placement.chooseOfferKind", "placement.saveOfferKind", "audit.placementOfferKind"] as const) {
      expect(hi(key), key).toContain("प्रकार");
      expect(hi(key), key).not.toContain("किसके लिए");
    }
  });
});

describe("the operator's calendar", () => {
  it("CAM-13: every window of the councils' calendar reads day first", async () => {
    const { default: CalendarPage } = await import("@/app/root/colleges/calendar/page");
    const { regulatorCalendar } = await import("@/lib/operator-college");
    __resetCookies();
    await createSession(ids.operator!);
    const { items } = await regulatorCalendar((await getSession()) as never, { fixtures: true });
    const page = await read(CalendarPage({ searchParams: Promise.resolve({ test: "1" }) }));
    expect(page).not.toMatch(ISO_DAY);
    expect(page.match(/\d\d\/\d\d\/\d{4} to \d\d\/\d\d\/\d{4}/g) ?? []).toHaveLength(items.length);
  });
});

describe("the forms, in a browser's page", () => {
  let dom: Dom;
  beforeAll(async () => {
    dom = await setUpDom("http://localhost:3000/");
    // A press on a submit button asks the event who pressed it.
    vi.stubGlobal("SubmitEvent", (dom.window as unknown as Record<string, unknown>).SubmitEvent);
  });
  afterAll(async () => {
    await dom.unmountAll();
    vi.unstubAllGlobals();
  });
  const choose = (select: HTMLSelectElement, value: string) =>
    dom.act(() => {
      select.value = value;
      select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
  const type = (box: HTMLInputElement | HTMLTextAreaElement, value: string) =>
    dom.act(() => {
      const proto = box.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(box, value);
      box.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
  const settle = async (done: () => boolean) => {
    for (let i = 0; i < 100 && !done(); i += 1) await dom.act(() => new Promise<void>((r) => setTimeout(r, 50)));
  };

  it("CAM-3: an offer that may lead to a job, its pay on record, asks for a pay only while 'Job' is chosen, and then takes it", async () => {
    const { OfferKindForms } = await import("@/components/placement/rounds");
    const application = (kind: OfferKind | null, packageRupees: number) => ({ id: "a1", studentMembershipId: ids.studentM!, studentName: "ZZ Pooja", offer: { id: ids.offer!, kind, packageRupees, declinedAt: null } }) as unknown as DriveApplicationView;
    const draw = async (kind: OfferKind | null, packageRupees: number) => (await dom.mount(dom.React.createElement(OfferKindForms, { applications: [application(kind, packageRupees)], back: "/placement/drives", t }))).host;
    const pay = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[name="package"]');
    const kindOf = (host: HTMLElement) => host.querySelector<HTMLSelectElement>('select[name="kind"]')!;

    const host = await draw("INTERNSHIP_TO_JOB", 700_000);
    expect(pay(host), "a box that would be refused").toBeNull();
    await choose(kindOf(host), "INTERNSHIP");
    expect(pay(host)).toBeNull();
    await choose(kindOf(host), "JOB");
    expect(pay(host)).not.toBeNull();

    // A figure far above the drive's highest is refused under the box, which stays with what was typed.
    await as("tpo", "TPO", "college");
    await type(pay(host)!, "95");
    await dom.click(host.querySelector('button[type="submit"]'));
    await settle(() => Boolean(host.querySelector('[role="alert"]')));
    expect(pay(host)?.getAttribute("aria-invalid")).toBe("true");
    expect(pay(host)?.value).toBe("95");
    await type(pay(host)!, "9");
    await dom.click(host.querySelector('button[type="submit"]'));
    const stored = () => db.offer.findUniqueOrThrow({ where: { id: ids.offer! }, select: { kind: true, packageRupees: true } });
    await settle(() => !host.querySelector('[role="alert"]') && !host.querySelector('[aria-busy="true"]'));
    expect(await stored()).toEqual({ kind: "JOB", packageRupees: 900_000 });

    // Where the pay is an internship's, or none is on record, the box stands from the start; a job's own pay has none.
    expect(pay(await draw("INTERNSHIP", 120_000))).not.toBeNull();
    expect(pay(await draw("INTERNSHIP_TO_JOB", 0))).not.toBeNull();
    expect(pay(await draw("JOB", 700_000))).toBeNull();
    expect(t("placement.refuseJobPayStands")).toContain('choose "Job"');
  }, 60_000);

  it("CAM-19: before a notice is sent, one guardian and one segment are written as one", async () => {
    const { ComposeForm } = await import("@/app/(app)/admin/messaging/new/compose-form");
    const check = async (answer: Record<string, number>) => {
      reach.mockResolvedValue({ ok: true, preview: { withPhone: 1, whatsapp: 0, unreachable: 0, leftOut: 0, ...answer } });
      const { host } = await dom.mount(dom.React.createElement(ComposeForm, { school: "ZZ", classes: [], grades: [] }));
      await type(host.querySelector<HTMLInputElement>('input[maxlength="80"]')!, "ZZ meeting");
      await type(host.querySelector("textarea")!, "ZZ a meeting on Friday.");
      await dom.click([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Check reach")));
      return [...host.querySelectorAll('[aria-live="polite"] li')].map((li) => li.textContent);
    };
    expect(await check({ recipients: 1, sms: 1, estimatedSegments: 1 })).toEqual(["1 guardian", "0 by WhatsApp", "1 by SMS, about 1 segment", "0 cannot be texted"]);
    expect(await check({ recipients: 40, sms: 2, estimatedSegments: 4 })).toEqual(["40 guardians", "0 by WhatsApp", "2 by SMS, about 4 segments", "0 cannot be texted"]);
  });

  it("CAM-13, CAM-31: the operator's notices read day first, and a closing day before the opening one is refused at its field", async () => {
    const { RegulatorNotices } = await import("@/app/root/colleges/calendar/notices");
    __resetCookies();
    await createSession(ids.operator!);
    const notice = { id: "n1", code: "AICTE_EOA" as const, year: 2026, opensOn: "2026-11-01", closesOn: "2027-02-28", note: "", updatedAt: "2026-12-01T00:00:00.000Z" };
    const { host } = await dom.mount(dom.React.createElement(RegulatorNotices, { notices: [notice] }));
    expect(host.textContent).toContain("01/11/2026 to 28/02/2027");
    expect(host.innerHTML).not.toMatch(ISO_DAY);
    let asked = "";
    dom.window.confirm = (question?: string) => ((asked = question ?? ""), false);
    await dom.click([...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label")?.startsWith("Remove the notice")));
    expect(asked).toContain("01/11/2026 to 28/02/2027");

    const box = (label: string) => host.querySelector<HTMLInputElement>(`#${CSS_ID([...host.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label))!.htmlFor)}`)!;
    const CSS_ID = (id: string) => id.replace(/[^\w-]/g, (c) => `\\${c}`);
    await type(box(t("operatorCollege.noticeOpens")), "15/02/2027");
    await type(box(t("operatorCollege.noticeCloses")), "10/02/2027");
    await dom.click(host.querySelector('button[type="submit"]'));
    await settle(() => Boolean(host.querySelector('[role="alert"]')));
    const alerts = [...host.querySelectorAll('[role="alert"]')];
    expect(alerts.map((a) => a.textContent)).toEqual([t("operatorCollege.noticeRange")]);
    expect(box(t("operatorCollege.noticeCloses")).getAttribute("aria-invalid")).toBe("true");
    expect(box(t("operatorCollege.noticeCloses")).getAttribute("aria-describedby") ?? "").toContain(alerts[0]!.id);
    expect(box(t("operatorCollege.noticeOpens")).getAttribute("aria-invalid")).not.toBe("true");

    await type(box(t("operatorCollege.noticeCloses")), "31/03/2027");
    await dom.click(host.querySelector('button[type="submit"]'));
    await settle(() => Boolean(host.querySelector('[data-testid="notice-year"]')));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    const windows = [...host.querySelectorAll('[data-testid="notice-year"] option')].map((o) => o.textContent);
    expect(windows.length).toBeGreaterThan(0);
    for (const w of windows) expect(w).toMatch(/^\d\d\/\d\d\/\d{4} to \d\d\/\d\d\/\d{4}$/);
  }, 60_000);
});

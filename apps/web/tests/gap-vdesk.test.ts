/**
 * THE OFFICE'S AND THE PRINCIPAL'S DESKS, as a reader who walked the pages saw them (December 2026): the parts the
 * server and the web hold. The phone's own are in apps/mobile/test/screens/gap-vdesk.test.tsx.
 *
 *   - OFP-8: the office's home at a college counted "0 teachers" beside four faculty and two heads of department.
 *   - OFP-9: a college teacher's leave form promised that cover arranges itself.
 *   - OFP-19: "1 days approved this year", "1 mentors", "1 late registrations".
 *   - OFP-23: a wrong date on a staff record was refused without saying which of the three it was.
 *
 * At a ZZ college and a ZZ school of this suite's own, made here and removed after.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { adminOverviewSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { adminOverview } from "@/lib/api-reads/admin";
import { setStaffRecord, type StaffRecordInput } from "@/lib/staff-records";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider, loadDictionary } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { LeaveBalanceCard } from "@/components/leave-balance-card";
import { StaffRecordPanel, type StaffRecordInitial } from "@/app/(app)/admin/people/staff-record-panel";
import { setStaffRecordAction } from "@/app/(app)/admin/people/actions";
import MyLeavePage from "@/app/account/leave/page";
import { POST as staffRecordPost } from "@/app/api/v1/admin/people/[membershipId]/staff-record/route";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const provided = (node: React.ReactNode) => React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node));
const draw = (node: React.ReactNode) => renderToStaticMarkup(provided(node));

const db = new PrismaClient();
const STAMP = Date.now();
const ids: Record<string, string> = {};
const people: string[] = [];

async function as(who: string, role: string, school: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  return (await getSession())!;
}
async function person(who: string, role: string, school: string, over: object = {}): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Vdesk ${who}`, email: `zz-gap-vdesk-${who.toLowerCase()}-${STAMP}@test.invalid` }, select: { id: true } })).id;
  people.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2025-12-01T00:00:00.000Z"), ...over }, select: { id: true } })).id;
}
const RECORD: StaffRecordInput = { staffNumber: null, designation: null, qualification: null, joinedOnKey: null, birthdateKey: null, serviceJoinedOnKey: null, leaveDaysPerYear: null, gender: null, socialCategory: null, academicQualification: null, professionalQualification: null, appointmentType: null, appointedSubject: null };

beforeAll(async () => {
  const school = async (tag: string, kind: string) =>
    (await db.school.create({ data: { name: `ZZ Gap vdesk ${tag} ${STAMP}`, slug: `zz-gap-vdesk-${tag.toLowerCase()}-${STAMP}`, code: `ZGV${tag[0]}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-vdesk-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, teachingDays: "1,2,3,4,5,6" }, select: { id: true } })).id;
  ids.college = await school("College", "COLLEGE");
  ids.school = await school("School", "SCHOOL");
  await person("admin", "ADMIN", "college");
  await person("principal", "PRINCIPAL", "college");
  for (const who of ["rao", "iyer"]) await person(who, "FACULTY", "college");
  await person("head", "HOD", "college");
  await person("gone", "FACULTY", "college", { leftAt: new Date("2026-01-01T00:00:00.000Z") });
  await person("student", "STUDENT", "college");
  await person("sadmin", "ADMIN", "school");
  await person("steacher", "TEACHER", "school");
}, 60_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  for (const id of [ids.college, ids.school]) {
    if (!id) continue;
    await db.auditLog.deleteMany({ where: { schoolId: id } });
    await db.school.delete({ where: { id } });
  }
  if (people.length) {
    await db.session.deleteMany({ where: { userId: { in: people } } });
    await db.notification.deleteMany({ where: { userId: { in: people } } });
    await db.user.deleteMany({ where: { id: { in: people } } });
  }
  await db.$disconnect();
});

describe("OFP-8: who the office's home counts", () => {
  it("counts a college's faculty and heads of department who are there today", async () => {
    const seen = adminOverviewSchema.parse(await adminOverview((await as("admin", "ADMIN", "college")) as Parameters<typeof adminOverview>[0]));
    expect(seen.counts).toMatchObject({ faculty: 3, students: 1 });
  });

  it("sends a school the counts it always sent", async () => {
    const seen = adminOverviewSchema.parse(await adminOverview((await as("sadmin", "ADMIN", "school")) as Parameters<typeof adminOverview>[0]));
    expect(seen.counts).toMatchObject({ teachers: 1, students: 0 });
    expect(seen.counts).not.toHaveProperty("faculty");
  });
});

describe("OFP-9: a college teacher's own leave form", () => {
  it("says who names the cover, and does not promise that it arranges itself", async () => {
    await as("rao", "FACULTY", "college");
    const html = draw(await MyLeavePage());
    expect(html).toContain(t("teacher.leaveExplainerCollege"));
    expect(html).not.toContain("covered automatically");
  });
});

describe("OFP-19: one of a thing", () => {
  it("is counted as one on the leave card", () => {
    const card = (used: number) => draw(LeaveBalanceCard({ balance: { entitlement: null, used, pending: 0, remaining: null, yearName: null } as Parameters<typeof LeaveBalanceCard>[0]["balance"], t }));
    expect(card(1)).toContain("1 day approved this year");
    expect(card(2)).toContain("2 days approved this year");
  });

  it.each(["en", "hi", "mr"] as const)("has its own sentence in %s", (locale) => {
    const say = translator(locale);
    for (const key of ["staff.daysApprovedThisYearOne", "staff.noEntitlementOne", "staff.deskNoEntitlementOne", "deskParity.alumniMentorsOne"] as const) {
      const words = say(key as Parameters<typeof say>[0], { muted: 0 });
      expect(words, key).not.toBe(key);
      expect(words, key).toContain("1");
      expect(words, key).not.toMatch(/\{/);
    }
  });
});

describe("OFP-23: a date that is refused names itself", () => {
  const wrong: [keyof StaffRecordInput, Partial<StaffRecordInput>, string][] = [
    ["joinedOnKey", { joinedOnKey: "2019-13-01" }, "staff.badDate"],
    ["birthdateKey", { birthdateKey: "1988-02-30" }, "staff.badDate"],
    ["serviceJoinedOnKey", { serviceJoinedOnKey: "2015-06-31" }, "staff.badDate"],
    ["birthdateKey", { birthdateKey: "1899-12-31" }, "common.birthdateBefore1900"],
    ["birthdateKey", { birthdateKey: "2099-01-01" }, "admissions.refuseBirthdateFuture"],
    ["serviceJoinedOnKey", { serviceJoinedOnKey: "2099-01-01" }, "staff.joinedInFuture"],
    ["joinedOnKey", { joinedOnKey: "2099-01-01" }, "staff.joinedInFuture"],
    ["leaveDaysPerYear", { leaveDaysPerYear: 400 }, "staff.badLeaveDays"],
  ];
  it.each(wrong)("%s, by the library", async (field, over, errorKey) => {
    expect(await setStaffRecord(await as("admin", "ADMIN", "college"), ids.raoM!, { ...RECORD, ...over })).toEqual({ ok: false, field, errorKey });
    expect(await db.staffRecord.count({ where: { membershipId: ids.raoM! } })).toBe(0);
  });

  it("the door answers with the sentence at the field, as the phone reads it", async () => {
    await as("admin", "ADMIN", "college");
    const res = await staffRecordPost(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...RECORD, joinedOnKey: "2099-01-01" }) }), { params: Promise.resolve({ membershipId: ids.raoM! }) });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: t("staff.joinedInFuture"), issues: { joinedOnKey: t("staff.joinedInFuture") } });
  });

  it("the web's form marks the date that is wrong and no other, and keeps what was typed", async () => {
    await as("admin", "ADMIN", "college");
    expect(await setStaffRecordAction(ids.raoM!, { ...RECORD, birthdateKey: "2099-01-01" })).toMatchObject({ ok: false, field: "birthdateKey" });
    // The browser's provider waits for the dictionary's file: here it is handed over before the form is drawn.
    await loadDictionary(dictionaryAsset("en").href, async () => ({ ok: true, json: async () => JSON.parse(dictionaryAsset("en").json) }));
    const dom: Dom = await setUpDom("http://localhost:3000/admin/people");
    try {
      const blank = Object.fromEntries(Object.keys(RECORD).map((k) => [k, ""])) as unknown as StaffRecordInitial;
      const { host } = await dom.mount(provided(React.createElement(StaffRecordPanel, { membershipId: ids.raoM!, name: "ZZ", initial: { ...blank, joinedOnKey: "2020-06-01", birthdateKey: "2099-01-01" }, onClose() {} })));
      await dom.click([...host.querySelectorAll("button")].find((b) => b.textContent === t("common.save")));
      await vi.waitFor(() => expect(host.textContent).toContain(t("admissions.refuseBirthdateFuture")), { timeout: 10_000 });
      const marked = [...host.querySelectorAll('input[aria-invalid="true"]')].map((i) => (host.ownerDocument.querySelector(`label[for="${i.id}"]`)?.textContent ?? "").trim());
      expect(marked).toHaveLength(1);
      expect(marked[0]).toContain(t("staff.birthdate"));
      expect(host.textContent!.split(t("admissions.refuseBirthdateFuture"))).toHaveLength(2);
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
    }
  });
});

/**
 * Internships that say where, how and for what pay, are followed by several visits and confirmed days, are marked by
 * item, and can be corrected, extended, cancelled and given to another teacher (24 December 2026).
 *
 *   RESEARCH-11  city, mode, sector, stipend, the host's contact, certificate, days, visits, marks by item, on-the-job
 *                training, the link to the cell's list of companies
 *   RESEARCH-12  a wrong date, firm or teacher stayed for good; an extended internship refused its later diary days
 *
 * A ZZ college of this suite's own, on one fixed day, removed after by the ids collected.
 */
import React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { INTERNSHIP_KINDS, INTERNSHIP_STATUSES, familyPlacementSchema, internshipListSchema, markOfItems, studentPlacementSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { addDiaryEntry, attachInternshipFile, cancelInternship, childInternships, decideInternship, editInternship, evaluateInternship, listInternships, myInternships, proposeInternship, removeDiaryEntry } from "@/lib/placement-internships";
import { gatherFacts } from "@/lib/iqac-facts";
import { buildFiling } from "@/lib/iqac-filings";
import { authorizeFileRead } from "@/lib/files";
import { personExport } from "@/lib/person-export";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { cancelInternshipAction, changeInternshipTeacherAction, editInternshipAction, evaluateInternshipAction, extendInternshipAction, proposeInternshipAction, removeDiaryAction } from "@/app/(app)/placement/actions";
import CellPage from "@/app/(app)/placement/internships/page";
import StudentPage from "@/app/(app)/student/placement/page";
import SupervisionPage from "@/app/(app)/faculty/supervision/page";
import HeadPage from "@/app/(app)/hod/projects/page";
import FamilyPage from "@/app/(app)/parent/placement/page";
import { GET as listGet } from "@/app/api/v1/placement/internships/route";
import { POST as deskEdit } from "@/app/api/v1/placement/internships/[internshipId]/route";
import { POST as deskExtend } from "@/app/api/v1/placement/internships/[internshipId]/extend/route";
import { POST as deskCancel } from "@/app/api/v1/placement/internships/[internshipId]/cancel/route";
import { POST as deskTeacher } from "@/app/api/v1/placement/internships/[internshipId]/teacher/route";
import { GET as mineGet } from "@/app/api/v1/student/placement/route";
import { POST as ownEdit } from "@/app/api/v1/student/internships/[internshipId]/route";
import { POST as diaryRemove } from "@/app/api/v1/student/internships/[internshipId]/diary/remove/route";
import { POST as ownCancel } from "@/app/api/v1/student/internships/[internshipId]/cancel/route";
import { GET as familyGet } from "@/app/api/v1/family/placement/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const TODAY = "2026-07-20";
const schools: string[] = [];
const users: string[] = [];
const companies: string[] = [];
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};
const HOST = { name: "ZZ Rao", role: "ZZ Works manager", phone: "9000000001", email: "zz-host@test.invalid" };

async function draw(page: React.ReactElement): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));
  const parts: Buffer[] = [];
  for await (const part of prelude) parts.push(Buffer.from(part as Buffer));
  return Buffer.concat(parts).toString("utf8").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("<!-- -->", "");
}
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const asked = (params: Record<string, string> = {}) => ({ searchParams: Promise.resolve(params) });
async function as(who: string, role: string, schoolId = id.college!): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId, role: role as never });
  return (await getSession())!;
}
async function person(who: string, role: string, more: object = {}): Promise<string> {
  u[who] = (await db.user.create({ data: { name: `ZZ Training ${who}`, email: `zz-gap-training-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } })).id;
  users.push(u[who]!);
  m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id.college!, role, status: "ACTIVE", joinedAt: new Date("2025-06-01T00:00:00Z"), ...more }, select: { id: true } })).id;
  return m[who]!;
}
const on = (day: string, time = "06:00:00Z") => vi.setSystemTime(new Date(`${day}T${time}`));
const row = (key: string) => db.internship.findUniqueOrThrow({ where: { id: id[key]! } });
const params = (key: string) => ({ params: Promise.resolve({ internshipId: id[key]! }) });
const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (path = "") => new Request(`http://localhost/x${path}`);
const form = (fields: Record<string, string | number>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ back: "/placement/internships", ...fields })) f.set(k, String(v));
  return f;
};
const told = (who: string, key: string) => db.notification.count({ where: { userId: u[who]!, title: { startsWith: key } } });
/** An internship as it stands after the approval, written straight to the table. */
async function approved(key: string, who = "asha", more: object = {}): Promise<string> {
  id[key] = (await db.internship.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, companyName: `ZZ ${key}`, kind: "INDUSTRY", fromKey: "2026-07-01", toKey: "2026-08-15", hours: 240, windowSemester: 4, supervisorName: "ZZ Rao", facultyMembershipId: m.teacher!, status: "APPROVED", decidedAt: new Date(), decidedByUserId: u.cell!, ...more }, select: { id: true } })).id;
  return id[key]!;
}
const proposal = (company: string, more: object = {}) => ({ companyName: company, kind: "INDUSTRY" as const, from: "2026-07-01", to: "2026-08-15", hours: 240, windowSemester: 4, supervisorName: "ZZ Rao", ...more });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T06:00:00Z`) });
  id.college = (await db.school.create({ data: { name: `ZZ Gap training ${STAMP}`, slug: `zz-gap-training-${STAMP}`, code: `ZT${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-training-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  schools.push(id.college);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS", "PLACEMENT", "IQAC"].map((module) => ({ schoolId: id.college!, module })) });
  for (const [who, role] of [["cell", "TPO"], ["head", "HOD"], ["otherHead", "HOD"], ["teacher", "FACULTY"], ["second", "FACULTY"], ["office", "ADMIN"], ["asha", "STUDENT"], ["bina", "STUDENT"], ["guardian", "PARENT"]] as const) await person(who, role);
  for (const [code, head, who] of [["ZCE", "head", "asha"], ["ZME", "otherHead", "bina"]] as const) {
    const departmentId = (await db.department.create({ data: { schoolId: id.college, code, name: `ZZ ${code}`, hodMembershipId: m[head]! }, select: { id: true } })).id;
    const programmeId = (await db.programme.create({ data: { schoolId: id.college, departmentId, code, name: `ZZ B.Tech ${code}`, level: "UG", durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
    const schemeId = (await db.scheme.create({ data: { schoolId: id.college, programmeId, name: `ZZ ${code} 2025`, effectiveYear: 2025 }, select: { id: true } })).id;
    await db.studentProgramme.create({ data: { schoolId: id.college, studentMembershipId: m[who]!, programmeId, schemeId, entryYear: 2025 } });
  }
  await db.guardianship.create({ data: { parentUserId: u.guardian!, studentMembershipId: m.asha!, studentSchoolId: id.college, status: "ACTIVE" } });
  await db.user.update({ where: { id: u.asha! }, data: { isMinor: true } });
  for (const [key, linked] of [["listed", true], ["foreign", false]] as const) {
    id[key] = (await db.company.create({ data: { name: `ZZ Training ${key} ${STAMP}`, identifier: `ZZTR${key}${STAMP}`, pointOfContact: "ZZ" }, select: { id: true } })).id;
    companies.push(id[key]!);
    if (linked) await db.companyTenantLink.create({ data: { schoolId: id.college, companyId: id[key]! } });
  }
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  if (schools.length > 0) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.notification.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (companies.length > 0) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length > 0) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.uploadTicket.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  await db.$disconnect();
}, 300_000);

describe("RESEARCH-11: what an internship says", () => {
  it("is proposed with its city, mode, sector, stipend and contact, as on-the-job training, and every page says them to whom they are for", async () => {
    await as("asha", "STUDENT");
    const typed = { companyName: "ZZ Lathe Works", kind: "ON_THE_JOB", from: "2026-07-01", to: "2026-08-15", hours: 240, windowSemester: 4, supervisorName: "ZZ Rao", city: "Pune", mode: "ON_SITE", sector: "MANUFACTURING", stipend: "8000.50", contactAsked: 1, hostName: "", hostRole: HOST.role, hostPhone: HOST.phone, hostEmail: HOST.email };
    expect(await proposeInternshipAction(FORM_IDLE, form(typed))).toMatchObject({ ok: true });
    const made = await db.internship.findFirstOrThrow({ where: { studentMembershipId: m.asha!, companyName: "ZZ Lathe Works" } });
    id.lathe = made.id;
    // The contact with no name of its own is the supervisor named above it.
    expect(made).toMatchObject({ kind: "ON_THE_JOB", stipendPaise: 800_050, status: "PROPOSED" });
    expect(JSON.parse(made.detailJson!)).toEqual({ city: "Pune", mode: "ON_SITE", sector: "MANUFACTURING", host: HOST });
    expect(await told("cell", "An internship at ZZ Lathe Works")).toBe(1);
    // A telephone number that is none is refused under its own box, and nothing is written.
    expect(await proposeInternshipAction(FORM_IDLE, form({ ...typed, companyName: "ZZ Wrong", hostPhone: "call me" }))).toMatchObject({ ok: false, field: "hostPhone" });
    expect(await db.internship.count({ where: { studentMembershipId: m.asha!, companyName: "ZZ Wrong" } })).toBe(0);

    const mine = words(await draw(await StudentPage(asked())));
    for (const said of ["ZZ Lathe Works · On-the-job training", "Pune · At the place of work", "stipend ₹8,000.50 a month", `Contact there: ZZ Rao, ${HOST.role}, ${HOST.phone}, ${HOST.email}.`, "Correct this internship", "Withdraw the proposal"]) expect(mine).toContain(said);
    await decideInternship(await as("cell", "TPO"), id.lathe, { approve: true, facultyMembershipId: m.teacher!, reason: "" });
    expect(await told("teacher", "You supervise an internship at ZZ Lathe Works")).toBe(1);
    const cell = words(await draw(await CellPage(asked())));
    expect(cell).toContain(HOST.phone);
    expect(cell).toContain("On-the-job training");
    await as("teacher", "FACULTY");
    expect(words(await draw(await SupervisionPage(asked())))).toContain(HOST.phone);

    // The head of the department, the office and the family read the place and the pay, and never the contact.
    for (const [who, role, page] of [["head", "HOD", HeadPage], ["office", "ADMIN", CellPage], ["guardian", "PARENT", FamilyPage]] as const) {
      await as(who, role);
      const text = words(await draw(await page(asked())));
      expect(text).toContain("ZZ Lathe Works");
      expect(text).not.toContain(HOST.phone);
      expect(text).not.toContain(HOST.email);
    }
    await as("office", "ADMIN");
    expect(await (await listGet(get())).text()).not.toContain(HOST.phone);
    await as("guardian", "PARENT");
    const family = familyPlacementSchema.parse(await (await familyGet(get(`?childId=${m.asha}`))).json());
    expect(family.internships.find((i) => i.id === id.lathe)).toMatchObject({ city: "Pune", stipendPaise: 800_050 });
    expect(JSON.stringify(family)).not.toContain(HOST.phone);
    await as("asha", "STUDENT");
    expect(studentPlacementSchema.parse(await (await mineGet()).json()).internships.find((i) => i.id === id.lathe)?.host).toEqual(HOST);
    // The student's own copy of their record has the internship and not the other person's contact.
    const file = JSON.stringify((await personExport((await getSession()) as never)).document);
    expect(file).toContain("ZZ Lathe Works");
    expect(file).not.toContain(HOST.phone);
  });

  it("an installed phone is sent only the kinds and the states it knows, the new ones in fields of their own", async () => {
    await approved("gone", "asha", { kind: "ON_THE_JOB", status: "CANCELLED", cancelledAt: new Date("2026-07-10T20:00:00Z"), cancelledReason: "ZZ family matter", cancelledByUserId: u.cell! });
    await as("cell", "TPO");
    const list = internshipListSchema.parse(await (await listGet(get())).json());
    for (const i of list.internships) {
      expect(INTERNSHIP_KINDS).toContain(i.kind);
      expect(INTERNSHIP_STATUSES).toContain(i.status);
    }
    // The college's own day: half past one in the morning of the 11th.
    expect(list.internships.find((i) => i.id === id.gone)).toMatchObject({ kind: "INDUSTRY", kindNow: "ON_THE_JOB", status: "REFUSED", cancelledOn: "2026-07-11", cancelledReason: "ZZ family matter" });
    expect(list.internships[list.internships.length - 1]!.id).toBe(id.gone);
    // The family reads that it was cancelled, not the typed reason.
    expect((await childInternships(m.asha!)).find((i) => i.id === id.gone)).toMatchObject({ cancelledOn: "2026-07-11" });
    expect(JSON.stringify(await childInternships(m.asha!))).not.toContain("family matter");
  });

  it("the certificate is handed in beside the report, opens for those who open the report, and stays once credited", async () => {
    await approved("cert");
    const ctx = await as("asha", "STUDENT");
    for (const n of [1, 2, 3]) await db.uploadTicket.create({ data: { userId: u.asha!, fileId: `zz-training-${STAMP}-${n}.pdf`, mime: "application/pdf", size: 10 } });
    expect(await attachInternshipFile(ctx, id.cert!, { kind: "CERTIFICATE", fileId: `zz-training-${STAMP}-1.pdf` })).toMatchObject({ status: "APPROVED", certificateFileId: `zz-training-${STAMP}-1.pdf` });
    expect((await authorizeFileRead(`zz-training-${STAMP}-1.pdf`, await as("teacher", "FACULTY"))).allowed).toBe(true);
    expect((await authorizeFileRead(`zz-training-${STAMP}-1.pdf`, await as("second", "FACULTY"))).allowed).toBe(false);
    await db.internship.update({ where: { id: id.cert! }, data: { status: "CREDITED", credits: 2, creditedAt: new Date() } });
    const again = await as("asha", "STUDENT");
    await expect(attachInternshipFile(again, id.cert!, { kind: "CERTIFICATE", fileId: `zz-training-${STAMP}-2.pdf` })).rejects.toMatchObject({ key: "placement.refuseCertificateCredited" });
    // The refusal left the upload usable; one that came after the credits, where there was none, is taken.
    await db.internship.update({ where: { id: id.cert! }, data: { certificateFileId: null } });
    expect((await attachInternshipFile(again, id.cert!, { kind: "CERTIFICATE", fileId: `zz-training-${STAMP}-2.pdf` })).certificateFileId).toBe(`zz-training-${STAMP}-2.pdf`);
  });
});

describe("RESEARCH-11: visits, days and marks by item", () => {
  it("a teacher records several visits and the days while it runs, up to today and no further, and takes a wrong visit off", async () => {
    await approved("visits");
    const teacher = await as("teacher", "FACULTY");
    const visit = (day: string, mode: "ON_SITE" | "ONLINE" | "PHONE" = "ON_SITE", note = "") => evaluateInternship(teacher, id.visits!, { visit: { on: day, mode, note } });
    await visit("2026-07-14", "PHONE", "ZZ asked about the fixture");
    await visit(TODAY);
    // The same form pressed twice is one visit.
    const two = await visit(TODAY);
    expect(two.visits!.map((v) => [v.on, v.mode])).toEqual([["2026-07-14", "PHONE"], [TODAY, "ON_SITE"]]);
    expect(two).toMatchObject({ status: "APPROVED", facultyVisitAt: `${TODAY}T00:00:00.000Z` });
    await expect(visit("2026-07-21")).rejects.toMatchObject({ key: "placement.refuseVisitAhead" });
    await expect(visit("2026-06-30")).rejects.toMatchObject({ key: "placement.refuseVisitBefore" });
    // From 1 July to today, the 20th, are twenty days: twenty are taken, twenty-one not.
    expect((await evaluateInternship(teacher, id.visits!, { daysConfirmed: 20 })).daysConfirmed).toBe(20);
    await expect(evaluateInternship(teacher, id.visits!, { daysConfirmed: 21 })).rejects.toMatchObject({ key: "placement.refuseDaysConfirmed", vars: { max: 20, from: "01/07/2026", to: "20/07/2026" } });
    // The marks still wait for the report.
    await expect(evaluateInternship(teacher, id.visits!, { industryGrade: "A" })).rejects.toMatchObject({ key: "placement.refuseEvaluateState" });
    await expect(evaluateInternship(await as("second", "FACULTY"), id.visits!, { daysConfirmed: 3 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    // The teacher's note is the staff's; the student reads the day and how.
    const student = (await myInternships(m.asha!)).internships.find((i) => i.id === id.visits)!;
    expect(student.visits).toEqual([{ on: "2026-07-14", mode: "PHONE" }, { on: TODAY, mode: "ON_SITE" }]);

    await as("teacher", "FACULTY");
    const page = words(await draw(await SupervisionPage(asked())));
    for (const said of ["Visits and attendance", "ZZ asked about the fixture", "Days of attendance confirmed by the teacher: 20", "Teacher's visits: 14/07/2026 (phone call), 20/07/2026 (visit to the place)"]) expect(page).toContain(said);
    // The teacher follows; correcting and cancelling are the desk's.
    expect(page).not.toContain("Cancel this internship");
    const off = form({ internshipId: id.visits!, removeVisitAt: 1, removeVisitOn: TODAY });
    expect(await evaluateInternshipAction(FORM_IDLE, off)).toMatchObject({ ok: true, message: "The visit is taken off." });
    expect(await evaluateInternshipAction(FORM_IDLE, off)).toMatchObject({ ok: false });
    expect((await row("visits")).facultyVisitAt?.toISOString().slice(0, 10)).toBe("2026-07-14");
    // Two visits of one day: the removal of one, pressed twice, leaves the other.
    const again = await as("teacher", "FACULTY");
    await evaluateInternship(again, id.visits!, { visit: { on: TODAY, mode: "PHONE", note: "" } });
    await evaluateInternship(again, id.visits!, { visit: { on: TODAY, mode: "ONLINE", note: "" } });
    const first = { removeVisit: { at: 1, on: TODAY, mode: "PHONE" as const } };
    await evaluateInternship(again, id.visits!, first);
    await expect(evaluateInternship(again, id.visits!, first)).rejects.toMatchObject({ key: "placement.refuseVisitGone" });
    expect((await myInternships(m.asha!)).internships.find((i) => i.id === id.visits)!.visits!.map((v) => v.mode)).toEqual(["PHONE", "ONLINE"]);
    // No day is confirmed before the first one.
    await approved("early", "asha", { fromKey: "2026-08-01" });
    await expect(evaluateInternship(again, id.early!, { daysConfirmed: 1 })).rejects.toMatchObject({ key: "placement.refuseDaysEarly", vars: { date: "01/08/2026" } });
  });

  it("a teacher whose internship is handed over while they save no longer writes on it", async () => {
    await approved("handing");
    const teacher = await as("teacher", "FACULTY");
    const other = new PrismaClient();
    try {
      // The desk's change holds the row while the teacher's visit, already past its first check, waits for it.
      let visit: Promise<unknown> = Promise.resolve();
      await other.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Internship" WHERE "id" = ${id.handing!} FOR UPDATE`;
        visit = evaluateInternship(teacher, id.handing!, { visit: { on: TODAY, mode: "ON_SITE", note: "" } }).then(() => "written", (e: { code?: string }) => e.code);
        await new Promise((r) => setTimeout(r, 2500));
        await tx.internship.update({ where: { id: id.handing! }, data: { facultyMembershipId: m.second! } });
      }, { timeout: 30_000 });
      expect(await visit).toBe("NOT_FOUND");
      expect((await row("handing")).visitsJson).toBeNull();
    } finally {
      await other.$disconnect();
    }
  });

  it("the day an installed phone sends puts its own one day right, and is one more visit beside those written here", async () => {
    await approved("oldvisit", "asha", { status: "SUBMITTED", facultyVisitAt: new Date("2026-07-05T00:00:00Z") });
    const teacher = await as("teacher", "FACULTY");
    const send = async (facultyVisitOn: string | null, more = {}) => (await evaluateInternship(teacher, id.oldvisit!, { facultyVisitOn, ...more })).visits!.map((v) => v.on);
    // Its box holds the one day on record and is sent when it was changed: the day of the old record, then the one it wrote, were wrong.
    expect(await send("2026-07-12")).toEqual(["2026-07-12"]);
    expect(await send("2026-07-13", { vivaMarks: 70 })).toEqual(["2026-07-13"]);
    expect(await send("2026-07-13")).toEqual(["2026-07-13"]);
    expect(await send(null)).toEqual([]);
    expect(await send("2026-07-14")).toEqual(["2026-07-14"]);
    // One written on the page is not that phone's to replace; of two it cannot say which is wrong, and says where to go.
    await evaluateInternship(teacher, id.oldvisit!, { visit: { on: "2026-07-16", mode: "PHONE", note: "" } });
    expect(await send("2026-07-18")).toEqual(["2026-07-14", "2026-07-16", "2026-07-18"]);
    expect(await send("2026-07-19")).toEqual(["2026-07-14", "2026-07-16", "2026-07-19"]);
    await expect(send(null)).rejects.toMatchObject({ key: "placement.refuseVisitWhich", status: 409 });
    expect((await myInternships(m.asha!)).internships.find((i) => i.id === id.oldvisit)!.visits).toHaveLength(3);
  });

  it("a page left open writes no older mark, list or number of days over what somebody else saved since", async () => {
    await approved("stale", "asha", { status: "SUBMITTED", reportFileId: "zz-report" });
    const teacher = await as("teacher", "FACULTY");
    const report = { item: "Report", marks: 10, outOf: 50 };
    await evaluateInternship(teacher, id.stale!, { itemMarks: [report], daysConfirmed: 10 });
    // Yesterday's page, as it is drawn: what it read goes back with what is typed.
    const drawnPage = await draw(await SupervisionPage(asked()));
    const hidden = [...drawnPage.matchAll(/name="was" value="([^"]*)"/g)].map((x) => x[1]!.replaceAll("&quot;", '"'));
    const read = JSON.stringify({ itemMarks: [report], vivaMarks: 20 });

    const better = [{ item: "Report", marks: 40, outOf: 50 }, { item: "Viva", marks: 45, outOf: 50 }];
    await evaluateInternship(await as("cell", "TPO"), id.stale!, { itemMarks: better, daysConfirmed: 14, industryGrade: "B" });
    await as("teacher", "FACULTY");
    const typed = { internshipId: id.stale!, itemRows: 2, itemName0: "Report", itemMarks0: 10, itemOutOf0: 50, itemName1: "Seminar", itemMarks1: 20, itemOutOf1: 50, was: read };
    expect(await evaluateInternshipAction(FORM_IDLE, form(typed))).toMatchObject({ ok: false, message: expect.stringContaining("was changed after you opened it") });
    expect(await evaluateInternshipAction(FORM_IDLE, form({ internshipId: id.stale!, daysConfirmed: 11, was: JSON.stringify({ daysConfirmed: 10 }) }))).toMatchObject({ ok: false });
    // Sent as it was read, it changes nothing.
    expect(await evaluateInternshipAction(FORM_IDLE, form({ internshipId: id.stale!, daysConfirmed: 10, was: JSON.stringify({ daysConfirmed: 10 }) }))).toMatchObject({ ok: true });
    expect(await evaluateInternshipAction(FORM_IDLE, form({ internshipId: id.stale!, industryGrade: "C", vivaMarks: 20, was: JSON.stringify({ industryGrade: null, vivaMarks: 20 }) }))).toMatchObject({ ok: false });
    const now = await row("stale");
    expect(now).toMatchObject({ vivaMarks: 85, daysConfirmed: 14, industryGrade: "B" });
    expect(JSON.parse(now.itemMarksJson!)).toEqual(better);
    // The page of before carried what it read, in each of its three forms.
    expect(hidden).toContain(read);
    expect(hidden).toContain(JSON.stringify({ daysConfirmed: 10 }));
    expect(hidden).toContain(JSON.stringify({ industryGrade: null, vivaMarks: 20 }));
    // The page as it stands now goes through, and pressing it twice is no conflict.
    const more = { ...typed, itemRows: 3, itemMarks0: 40, itemName1: "Viva", itemMarks1: 45, itemName2: "Seminar", itemMarks2: 20, itemOutOf2: 50, was: JSON.stringify({ itemMarks: better, vivaMarks: 85 }) };
    for (let press = 0; press < 2; press += 1) expect(await evaluateInternshipAction(FORM_IDLE, form(more))).toMatchObject({ ok: true });
    expect(await row("stale")).toMatchObject({ vivaMarks: 70 });
    // A mark typed by somebody since is not replaced by a first list either.
    await approved("typed", "asha", { status: "SUBMITTED", reportFileId: "zz-report", vivaMarks: 85 });
    expect(await evaluateInternshipAction(FORM_IDLE, form({ ...typed, internshipId: id.typed!, was: JSON.stringify({ itemMarks: [], vivaMarks: null }) }))).toMatchObject({ ok: false });
    expect(await row("typed")).toMatchObject({ vivaMarks: 85, itemMarksJson: null });
  });

  it("42 of 50 by item is a mark of 84 of 100, which no typed mark contradicts, and an empty list leaves it to be typed", async () => {
    expect(markOfItems([{ marks: 20, outOf: 25 }, { marks: 22, outOf: 25 }])).toBe(84);
    await approved("items", "asha", { status: "SUBMITTED", reportFileId: "zz-report" });
    await as("teacher", "FACULTY");
    const fields = { internshipId: id.items!, itemRows: 5, itemName0: "Report", itemMarks0: 20, itemOutOf0: 25, itemName1: "", itemMarks1: "", itemOutOf1: "", itemName2: "Diary", itemMarks2: 22, itemOutOf2: 25 };
    expect(await evaluateInternshipAction(FORM_IDLE, form({ ...fields, itemMarks2: 26 }))).toMatchObject({ ok: false, field: "itemMarks2", message: "The marks are more than the marks they are out of." });
    expect(await evaluateInternshipAction(FORM_IDLE, form(fields))).toMatchObject({ ok: true });
    expect(await row("items")).toMatchObject({ vivaMarks: 84, status: "SUBMITTED" });
    const teacher = (await getSession())!;
    await expect(evaluateInternship(teacher, id.items!, { vivaMarks: 90 })).rejects.toMatchObject({ key: "placement.refuseMarkOfItems", vars: { marks: 84 } });
    await expect(evaluateInternship(teacher, id.items!, { itemMarks: [{ item: "Viva", marks: 1, outOf: 2 }, { item: "viva", marks: 1, outOf: 2 }] })).rejects.toMatchObject({ key: "placement.refuseItemTwice" });
    // The page's own form carries no mark box beside the items, and leaves the mark they gave.
    expect(await evaluateInternshipAction(FORM_IDLE, form({ internshipId: id.items!, industryGrade: "A" }))).toMatchObject({ ok: true });
    expect(await row("items")).toMatchObject({ status: "EVALUATED", vivaMarks: 84 });
    expect(words(await draw(await SupervisionPage(asked())))).toContain("Marks by item: Report 20/25, Diary 22/25. Mark of 100: 84");
    expect(await evaluateInternship(teacher, id.items!, { itemMarks: [], vivaMarks: 90 })).toMatchObject({ vivaMarks: 90, itemMarks: [] });
  });
});

describe("the diary", () => {
  it("takes today and refuses tomorrow, by the college's own clock", async () => {
    await approved("diary");
    const ctx = await as("asha", "STUDENT");
    await addDiaryEntry(ctx, id.diary!, { on: TODAY, hours: 6, text: "ZZ at the lathe" });
    await expect(addDiaryEntry(ctx, id.diary!, { on: "2026-07-21", hours: 6, text: "ZZ tomorrow" })).rejects.toMatchObject({ key: "placement.refuseDiaryAhead" });
    // Half past eleven at night in London is already tomorrow at the college.
    on(TODAY, "23:30:00Z");
    try {
      await addDiaryEntry(ctx, id.diary!, { on: "2026-07-21", hours: 6, text: "ZZ tomorrow" });
    } finally {
      on(TODAY);
    }
    expect(JSON.parse((await row("diary")).diary)).toHaveLength(2);
  });

  it("two days written at one moment are both kept, a second press of one is not, and the hours of a day hold for both", async () => {
    await approved("race");
    const ctx = await as("asha", "STUDENT");
    await Promise.all(["2026-07-02", "2026-07-03", "2026-07-06", "2026-07-07"].map((day) => addDiaryEntry(ctx, id.race!, { on: day, hours: 6, text: `ZZ ${day}` })));
    expect(JSON.parse((await row("race")).diary).map((d: { on: string }) => d.on)).toEqual(["2026-07-02", "2026-07-03", "2026-07-06", "2026-07-07"]);
    await addDiaryEntry(ctx, id.race!, { on: "2026-07-02", hours: 6, text: "ZZ 2026-07-02" });
    expect(JSON.parse((await row("race")).diary)).toHaveLength(4);
    const both = await Promise.allSettled(["ZZ morning", "ZZ evening"].map((text) => addDiaryEntry(ctx, id.race!, { on: "2026-07-08", hours: 9, text })));
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("the student reads it and takes a wrong day off, once, until the internship is evaluated; the dates are then free", async () => {
    await approved("slip");
    const ctx = await as("asha", "STUDENT");
    for (const [day, text] of [["2026-07-01", "ZZ wrong day"], ["2026-07-06", "ZZ morning"], ["2026-07-06", "ZZ evening"]] as const) await addDiaryEntry(ctx, id.slip!, { on: day, hours: 4, text });
    const page = await draw(await StudentPage(asked()));
    expect(words(page)).toContain("01/07/2026 · 4 hours · ZZ wrong day");
    expect(page).toContain("Take off the diary entry of 01/07/2026");
    await expect(editInternship(await as("cell", "TPO"), id.slip!, { from: "2026-07-06" })).rejects.toMatchObject({ key: "placement.refuseDatesDiary" });
    await as("asha", "STUDENT");
    const wrong = form({ internshipId: id.slip!, on: "2026-07-01", hours: 4, text: "ZZ wrong day" });
    expect(await removeDiaryAction(FORM_IDLE, wrong)).toMatchObject({ ok: true, message: "The day is taken off the diary." });
    expect(await removeDiaryAction(FORM_IDLE, wrong)).toMatchObject({ ok: false });
    expect((await diaryRemove(post({ on: "2026-07-06", hours: 4, text: "ZZ evening" }), params("slip"))).status).toBe(200);
    expect(JSON.parse((await row("slip")).diary)).toEqual([{ on: "2026-07-06", hours: 4, text: "ZZ morning" }]);
    expect((await editInternship(await as("cell", "TPO"), id.slip!, { from: "2026-07-06" })).from).toBe("2026-07-06");
    // Another student's is not there, and once it is evaluated the diary stays as it was judged.
    const entry = { on: "2026-07-06", hours: 4, text: "ZZ morning" };
    await expect(removeDiaryEntry(await as("bina", "STUDENT"), id.slip!, entry)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await db.internship.update({ where: { id: id.slip! }, data: { status: "EVALUATED" } });
    await expect(removeDiaryEntry(await as("asha", "STUDENT"), id.slip!, entry)).rejects.toMatchObject({ key: "placement.refuseDiaryState" });
  });
});

describe("RESEARCH-12: a wrong internship is put right", () => {
  it("the student corrects and withdraws a proposal, and nothing of it once it is decided", async () => {
    const ctx = await as("bina", "STUDENT");
    id.own = (await proposeInternship(ctx, proposal("ZZ Forge", { city: "Nashik", host: HOST }))).id;
    const page = await StudentPage(asked()).then(draw);
    expect(words(page)).toContain("Correct this internship");
    const seen = (await row("own")).updatedAt.toISOString();
    expect(await editInternshipAction(FORM_IDLE, form({ internshipId: id.own, seen, companyName: "ZZ Forge and Sons", kind: "INDUSTRY", from: "2026-07-01", to: "2026-08-20", hours: 260, windowSemester: 4, supervisorName: "ZZ Rao", city: "Nashik", mode: "", sector: "", stipend: 0, contactAsked: 1 }))).toMatchObject({ ok: true });
    // What was left blank in the form is cleared, the contact among it; a stipend of nothing is said as none.
    expect(await row("own")).toMatchObject({ companyName: "ZZ Forge and Sons", toKey: "2026-08-20", hours: 260, stipendPaise: 0, detailJson: JSON.stringify({ city: "Nashik" }) });
    // A form opened before that is refused.
    await expect(editInternship(ctx, id.own, { seen, hours: 100 })).rejects.toMatchObject({ key: "placement.refuseInternshipChanged" });
    await expect(editInternship(ctx, id.own, { to: "2026-06-01" })).rejects.toMatchObject({ key: "placement.refuseInternshipDates" });
    await expect(editInternship(ctx, id.own, { windowSemester: 9 })).rejects.toMatchObject({ key: "placement.refuseInternshipSemester" });
    await expect(editInternship(ctx, id.own, { companyId: id.listed! })).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Another student's is not there at all.
    await expect(editInternship(await as("asha", "STUDENT"), id.own, { hours: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });

    await as("bina", "STUDENT");
    expect((await ownCancel(post({}), params("own"))).status).toBe(422);
    expect((await ownCancel(post({ reason: "ZZ chose another firm" }), params("own"))).status).toBe(200);
    expect((await ownCancel(post({ reason: "ZZ again" }), params("own"))).status).toBe(200);
    expect(await row("own")).toMatchObject({ status: "CANCELLED", cancelledReason: "ZZ chose another firm", cancelledByUserId: u.bina });
    expect(await told("cell", "A student withdrew their internship proposal at ZZ Forge and Sons")).toBe(1);
    expect((await ownEdit(post({ hours: 10 }), params("own"))).status).toBe(409);
    // What the student took back the desk does not put back.
    await expect(cancelInternship(await as("cell", "TPO"), id.own, { reason: "", undo: true })).rejects.toMatchObject({ key: "placement.refuseUndoWithdrawn" });

    // An account joined into another since then is still the student's.
    const shell = await db.user.create({ data: { name: "ZZ Training shell", email: `zz-gap-training-shell-${STAMP}@test.invalid`, prefs: "{}", isMinor: false, mergedIntoUserId: u.bina! }, select: { id: true } });
    users.unshift(shell.id);
    await db.internship.update({ where: { id: id.own }, data: { cancelledByUserId: shell.id } });
    const desk = await as("cell", "TPO");
    expect((await listInternships(desk)).internships.find((i) => i.id === id.own)).toMatchObject({ cancelledByStudent: true });
    await expect(cancelInternship(desk, id.own, { reason: "", undo: true })).rejects.toMatchObject({ key: "placement.refuseUndoWithdrawn" });

    // A form pressed twice is one proposal, told once.
    const pressed = await as("bina", "STUDENT");
    const two = await Promise.all([1, 2].map(() => proposeInternship(pressed, proposal("ZZ Twice"))));
    expect(two[0]!.id).toBe(two[1]!.id);
    expect(await told("cell", "An internship at ZZ Twice")).toBe(1);

    await approved("decided", "bina");
    const after = await as("bina", "STUDENT");
    await expect(editInternship(after, id.decided!, { hours: 1 })).rejects.toMatchObject({ key: "placement.refuseEditDecided" });
    await expect(cancelInternship(after, id.decided!, { reason: "ZZ no" })).rejects.toMatchObject({ key: "placement.refuseWithdrawState" });
  });

  it("the firm gives two more weeks: the cell extends it and the later diary days are taken", async () => {
    await approved("longer", "asha", { toKey: "2026-07-15", status: "SUBMITTED" });
    const student = await as("asha", "STUDENT");
    await expect(addDiaryEntry(student, id.longer!, { on: "2026-07-18", hours: 6, text: "ZZ late" })).rejects.toMatchObject({ key: "placement.refuseDiaryDate" });
    await as("cell", "TPO");
    const fields = { internshipId: id.longer!, to: "2026-07-29", hours: 300 };
    expect(await extendInternshipAction(FORM_IDLE, form(fields))).toMatchObject({ ok: true, message: "The internship now ends on 29/07/2026." });
    expect(await extendInternshipAction(FORM_IDLE, form(fields))).toMatchObject({ ok: true });
    expect(await told("asha", "Your internship at ZZ longer now ends on")).toBe(1);
    expect(await told("teacher", "The internship you supervise at ZZ longer")).toBe(1);
    const logged = await db.auditLog.findMany({ where: { schoolId: id.college!, targetId: id.longer!, action: "placement.internship.extend" } });
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged[0])).toContain("2026-07-15");
    await addDiaryEntry(await as("asha", "STUDENT"), id.longer!, { on: "2026-07-18", hours: 6, text: "ZZ late" });
    await as("cell", "TPO");
    expect((await deskExtend(post({ to: "2026-07-20" }), params("longer"))).status).toBe(422);
    await as("teacher", "FACULTY");
    expect((await deskExtend(post({ to: "2026-08-20" }), params("longer"))).status).toBe(403);
  });

  it("the cell corrects a wrong firm and date and says which company of its list it is; what the diary and the days hold stays inside", async () => {
    await approved("wrong", "asha", { diary: JSON.stringify([{ on: "2026-07-02", hours: 6, text: "ZZ" }]), daysConfirmed: 15, detailJson: JSON.stringify({ host: HOST }) });
    const cell = await as("cell", "TPO");
    await expect(editInternship(cell, id.wrong!, { from: "2026-07-03" })).rejects.toMatchObject({ key: "placement.refuseDatesDiary", vars: { date: "02/07/2026" } });
    await expect(editInternship(cell, id.wrong!, { to: "2026-07-14" })).rejects.toMatchObject({ key: "placement.refuseDatesConfirmed" });
    expect((await editInternship(cell, id.wrong!, { to: "2026-07-15", companyId: id.listed! })).to).toBe("2026-07-15");
    expect((await row("wrong")).companyId).toBe(id.listed);
    await expect(editInternship(cell, id.wrong!, { companyId: id.foreign! })).rejects.toMatchObject({ key: "placement.refuseCompanyNotListed" });
    expect(await told("asha", "Your internship at ZZ wrong was corrected")).toBe(1);
    // Nothing changed, nothing told and nothing logged.
    await editInternship(cell, id.wrong!, { to: "2026-07-15" });
    expect(await db.auditLog.count({ where: { schoolId: id.college!, targetId: id.wrong!, action: "placement.internship.edit" } })).toBe(1);
    expect((await deskEdit(post({}), params("wrong"))).status).toBe(422);
    // A visit made before a later first day stops it too, and not a correction of something else.
    await db.internship.update({ where: { id: id.wrong! }, data: { diary: "[]", daysConfirmed: null, facultyVisitAt: new Date("2026-07-03T00:00:00Z") } });
    await expect(editInternship(cell, id.wrong!, { from: "2026-07-04" })).rejects.toMatchObject({ key: "placement.refuseDatesVisit", vars: { date: "03/07/2026" } });
    const page = await draw(await CellPage(asked()));
    expect(words(page)).toContain(`On the cell's list as ZZ Training listed ${STAMP}`);
    // The head of the student's department corrects too, without reading or losing the contact; another department's does not.
    const head = await as("head", "HOD");
    const seen = await editInternship(head, id.wrong!, { city: "Pune" });
    expect(seen.host).toBeUndefined();
    expect(JSON.parse((await row("wrong")).detailJson!)).toEqual({ host: HOST, city: "Pune" });
    await expect(editInternship(head, id.wrong!, { host: null })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(editInternship(await as("otherHead", "HOD"), id.wrong!, { city: "Delhi" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Another firm named by the head is no longer the one of the cell's list.
    await editInternship(await as("head", "HOD"), id.wrong!, { companyName: "ZZ Another firm" });
    expect((await row("wrong")).companyId).toBeNull();
    // The log names the fields and none of the facts.
    const log = JSON.stringify(await db.auditLog.findMany({ where: { schoolId: id.college!, targetId: id.wrong! } }));
    expect(log).not.toContain("Pune");
    expect(log).not.toContain(HOST.phone);
  });

  it("once the credits are given the firm and the dates stay, and the place and the stipend may still be written", async () => {
    await approved("credited", "asha", { status: "CREDITED", credits: 1, creditedAt: new Date(), toKey: "2026-07-10" });
    const cell = await as("cell", "TPO");
    await expect(editInternship(cell, id.credited!, { companyName: "ZZ Other" })).rejects.toMatchObject({ key: "placement.refuseEditCredited" });
    await expect(evaluateInternship(cell, id.credited!, { daysConfirmed: 2 })).rejects.toMatchObject({ key: "placement.refuseEvaluateCredited" });
    expect(await editInternship(cell, id.credited!, { companyName: "ZZ credited", city: "Nagpur", stipendPaise: 500_000 })).toMatchObject({ city: "Nagpur", stipendPaise: 500_000, status: "CREDITED" });
    await expect(cancelInternship(cell, id.credited!, { reason: "ZZ late" })).rejects.toMatchObject({ key: "placement.refuseCancelState" });
  });

  it("another teacher takes over: they read it and the one before does not, and all three are told once", async () => {
    await approved("handed");
    await as("head", "HOD");
    const fields = form({ back: "/hod/projects", internshipId: id.handed!, facultyMembershipId: m.second! });
    expect(await changeInternshipTeacherAction(FORM_IDLE, fields)).toMatchObject({ ok: true });
    expect(await changeInternshipTeacherAction(FORM_IDLE, fields)).toMatchObject({ ok: true });
    expect([await told("second", "You supervise an internship at ZZ handed"), await told("teacher", "An internship at ZZ handed"), await told("asha", "Your internship at ZZ handed has a new")]).toEqual([1, 1, 1]);
    const read = async (who: string) => (await listInternships(await as(who, "FACULTY"))).internships.map((i) => i.id);
    expect(await read("second")).toContain(id.handed);
    expect(await read("teacher")).not.toContain(id.handed);
    // One who has left is not named.
    await person("gone", "FACULTY", { leftAt: new Date("2026-07-01T00:00:00Z"), status: "INACTIVE" });
    await as("cell", "TPO");
    expect((await deskTeacher(post({ facultyMembershipId: m.gone }), params("handed"))).status).toBe(422);
  });

  it("a cancelled internship says why, takes nothing more, and goes back where it stood when the desk was mistaken", async () => {
    await approved("off", "asha", { status: "SUBMITTED", reportFileId: "zz-report" });
    await as("cell", "TPO");
    expect((await deskCancel(post({ reason: "" }), params("off"))).status).toBe(422);
    expect(await cancelInternshipAction(FORM_IDLE, form({ internshipId: id.off!, reason: "ZZ The firm closed" }))).toMatchObject({ ok: true });
    expect([await told("asha", "Your internship at ZZ off is cancelled"), await told("teacher", "The internship you supervise at ZZ off is cancelled")]).toEqual([1, 1]);
    expect(words(await draw(await CellPage(asked())))).toMatch(/ZZ off .*?Cancelled Report Cancelled on 20\/07\/2026: ZZ The firm closed Put it back/);
    const student = await as("asha", "STUDENT");
    expect(words(await draw(await StudentPage(asked())))).toContain("Cancelled on 20/07/2026: ZZ The firm closed");
    await expect(addDiaryEntry(student, id.off!, { on: "2026-07-02", hours: 1, text: "ZZ no" })).rejects.toMatchObject({ key: "placement.refuseDiaryState" });
    const cell = await as("cell", "TPO");
    await expect(evaluateInternship(cell, id.off!, { daysConfirmed: 1 })).rejects.toMatchObject({ key: "placement.refuseEvaluateState" });
    expect(await cancelInternship(cell, id.off!, { reason: "", undo: true })).toMatchObject({ status: "SUBMITTED" });
    expect(await row("off")).toMatchObject({ status: "SUBMITTED", cancelledReason: null, cancelledAt: null, cancelledByUserId: null });
  });

  it("a cancellation and an evaluation at one moment leave one of the two, never a cancelled internship with a mark's state", async () => {
    await approved("both", "asha", { status: "SUBMITTED", reportFileId: "zz-report" });
    const cell = await as("cell", "TPO");
    const done = await Promise.allSettled([cancelInternship(cell, id.both!, { reason: "ZZ closed" }), evaluateInternship(cell, id.both!, { industryGrade: "B", vivaMarks: 60 })]);
    expect(done.map((d) => d.status).sort()).toEqual(["fulfilled", "rejected"]);
    const end = await row("both");
    expect(end.status === "CANCELLED" ? end.industryGrade === null : end.status === "EVALUATED" && end.cancelledAt === null).toBe(true);
  });

  it("two internships of one student credited at one moment never pass the twenty of the rule", async () => {
    const more = { status: "EVALUATED", reportFileId: "zz-report", industryGrade: "A", vivaMarks: 80, toKey: "2026-07-10" };
    await approved("first", "bina", more);
    await approved("other", "bina", more);
    const cell = await as("cell", "TPO");
    const done = await Promise.allSettled(["first", "other"].map((key) => evaluateInternship(cell, id[key]!, { credits: 12 })));
    expect(done.map((d) => d.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await db.internship.aggregate({ where: { studentMembershipId: m.bina!, status: "CREDITED" }, _sum: { credits: true } }))._sum.credits).toBe(12);
  });
});

describe("a cancelled internship is counted nowhere", () => {
  it("not in the national survey's interns, not in NAAC's project figure, and it counts again once it is put back", async () => {
    // The year is alone in the count: every other internship of this suite is out of the way.
    await db.internship.deleteMany({ where: { schoolId: id.college! } });
    await approved("ashas", "asha", { status: "APPROVED" });
    await approved("binas", "bina", { status: "APPROVED" });
    const counts = async () => {
      const facts = await gatherFacts(id.college!, "2026-07-01", "2027-06-30", {});
      const survey = await buildFiling(id.college!, "AISHE", 2026, null);
      return [facts.facts.projectStudents, survey.body.split("\r\n").filter((l) => /interns?/i.test(l) && /: ?/.test(l)).join("\n")] as const;
    };
    const [before, sheet] = await counts();
    expect(before).toBe(2);
    const cell = await as("cell", "TPO");
    await cancelInternship(cell, id.binas!, { reason: "ZZ The firm closed" });
    const [after, without] = await counts();
    expect(after).toBe(1);
    expect(without).not.toBe(sheet);
    await cancelInternship(cell, id.binas!, { reason: "", undo: true });
    expect(await counts()).toEqual([before, sheet]);
  });
});

describe("a long list", () => {
  it("five hundred internships, sixty teachers and a hundred companies are a page that opens: the forms are drawn for the one opened", async () => {
    await db.internship.deleteMany({ where: { schoolId: id.college! } });
    await db.user.createMany({ data: Array.from({ length: 60 }, (_, n) => ({ id: `zztrn${STAMP}u${n}`, name: `ZZ Teacher ${n}`, email: `zz-gap-training-t${n}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false })) });
    users.push(...Array.from({ length: 60 }, (_, n) => `zztrn${STAMP}u${n}`));
    await db.membership.createMany({ data: Array.from({ length: 60 }, (_, n) => ({ userId: `zztrn${STAMP}u${n}`, schoolId: id.college!, role: "FACULTY", status: "ACTIVE", joinedAt: new Date("2025-06-01T00:00:00Z") })) });
    companies.push(...Array.from({ length: 100 }, (_, n) => `zztrn${STAMP}c${n}`));
    await db.company.createMany({ data: Array.from({ length: 100 }, (_, n) => ({ id: `zztrn${STAMP}c${n}`, name: `ZZ Training firm ${n}`, identifier: `ZZTRF${n}X${STAMP}`, pointOfContact: "ZZ" })) });
    await db.companyTenantLink.createMany({ data: Array.from({ length: 100 }, (_, n) => ({ schoolId: id.college!, companyId: `zztrn${STAMP}c${n}` })) });
    await db.internship.createMany({ data: Array.from({ length: 500 }, (_, n) => ({ schoolId: id.college!, studentMembershipId: m.asha!, companyName: `ZZ many ${n}`, kind: "INDUSTRY", fromKey: "2026-07-01", toKey: "2026-08-15", hours: 240, windowSemester: 4, supervisorName: "ZZ Rao", facultyMembershipId: m.teacher!, status: "APPROVED" })) });
    await as("cell", "TPO");
    const page = await draw(await CellPage(asked()));
    expect(page.split("<option").length).toBeLessThan(1000);
    const one = await db.internship.findFirstOrThrow({ where: { schoolId: id.college!, companyName: "ZZ many 7" }, select: { id: true } });
    expect(page).toContain(`/placement/internships?open=${one.id}#internship-${one.id}`);
    expect(words(page)).not.toContain("Cancel this internship");
    for (const [who, role, Page] of [["cell", "TPO", CellPage], ["head", "HOD", HeadPage]] as const) {
      await as(who, role);
      const opened = words(await draw(await Page(asked({ open: one.id }))));
      for (const said of ["Correct this internship", "Visits and attendance"]) expect(opened.split(said)).toHaveLength(2);
      for (const said of ["Extend the dates", "Change the supervising teacher", "Cancel this internship"]) expect(opened).toContain(said);
    }
  });
});

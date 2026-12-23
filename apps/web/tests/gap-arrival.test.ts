/**
 * HOW A STUDENT ENTERED, AND TWO FACTS ON A TEACHER'S RECORD (nba-report.md, piece "arrival", 23 December 2026), at a
 * ZZ college, a second one and a ZZ school of this suite's own, made here and removed after.
 *
 *   - The way of entry and the year of study joined, on the seat form, at its door and at admission. "Not said" is an
 *     answer of its own and is never read as first year; a save without the two, as an older phone sends, leaves them
 *     alone (case 27 of the paper); a year beyond the length of the programme is refused.
 *   - The office is told of how many students it is not said, with a list that fills in blanks and changes no answer.
 *   - Whether a teacher's master's degree is an M.E. or M.Tech, and whether other duties lower the hours: written by the
 *     office alone, read by the teacher of themself, and the reason asked nowhere.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { ENTRY_LIST_PAGE, facultyRecordSaveSchema, facultyRecordsSchema, myFacultyProfileSchema, seatSaveSchema, seatsSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { listSeats, saveSeat, saveSeatEntries } from "@/lib/academics";
import { admitStudent } from "@/lib/college-admissions";
import { facultyRecords, saveFacultyRecord } from "@/lib/iqac";
import { personExport, type Reader } from "@/lib/person-export";
import { snapshotOf } from "@/lib/faculty-profile";
import { actionKey } from "@/lib/safety-labels";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import StudentsPage from "@/app/(app)/admin/academics/students/page";
import FacultyRecordsPage from "@/app/(app)/admin/faculty-records/page";
import ResearchPage from "@/app/(app)/faculty/research/page";
import IqacPage from "@/app/(app)/iqac/page";
import { saveSeatAction, saveSeatEntriesAction } from "@/app/(app)/admin/academics/actions";
import { saveFacultyRecordAction } from "@/app/(app)/iqac/actions";
import { GET as seatsGet, POST as seatPost } from "@/app/api/v1/academics/students/route";
import { POST as entryPost } from "@/app/api/v1/academics/students/entry/route";
import { GET as recordsGet, POST as recordPost } from "@/app/api/v1/iqac/faculty-records/route";
import { GET as mineGet } from "@/app/api/v1/iqac/faculty-records/mine/route";

vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const ids: Record<string, string> = {};
const schools: string[] = [];
const people: string[] = [];

async function as(who: string, role: string, at = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[at]!, role: role as never });
  return (await getSession())!;
}
const office = () => as("office", "ADMIN");
async function person(who: string, role: string, at = "college"): Promise<string> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Arrival ${who}`, email: `zz-gap-arrival-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("2004-05-20T00:00:00Z") }, select: { id: true } })).id;
  people.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[at]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGA${who.toUpperCase()}${SUFFIX}` } : {}) }, select: { id: true } })).id;
  return ids[`${who}M`]!;
}
/** A student with a seat in a programme; how they entered is not said unless the case says it. */
async function student(who: string, more: { programme?: string; at?: string; entryKind?: string; entryYearOfStudy?: number; yearOfStudy?: number } = {}): Promise<string> {
  const { programme = "BE", at = "college", ...seat } = more;
  const m = await person(who, "STUDENT", at);
  await db.studentProgramme.create({ data: { schoolId: ids[at]!, studentMembershipId: m, programmeId: ids[programme]!, schemeId: ids[`${programme}Scheme`]!, entryYear: 2026, yearOfStudy: 2, semester: 3, ...seat } });
  return m;
}
const seatOf = (who: string) => db.studentProgramme.findUniqueOrThrow({ where: { studentMembershipId: ids[`${who}M`] } });
const entryOf = async (who: string) => { const s = await seatOf(who); return [s.entryKind, s.entryYearOfStudy]; };
/** The seat form as a phone or a browser from before this change sends it: neither of the two fields. */
const old = (who: string, programme = "BE") => ({ studentMembershipId: ids[`${who}M`]!, programmeId: ids[programme]!, schemeId: ids[`${programme}Scheme`]!, entryYear: 2026, yearOfStudy: 2, semester: 3, divisionId: null, rollNumber: null, prn: null });
const save = async (who: string, more: Record<string, unknown> = {}, programme = "BE") => saveSeat(await office(), seatSaveSchema.parse({ ...old(who, programme), ...more }));
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "went through";
  } catch (e) {
    return (e as { key?: string }).key ?? String(e);
  }
}
const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const form = (fields: Record<string, string | string[]>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const one of [v].flat()) f.append(k, one);
  return f;
};
const draw = async (node: React.ReactNode) => {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
  const parts: Buffer[] = [];
  for await (const part of prelude) parts.push(Buffer.from(part));
  return Buffer.concat(parts).toString("utf8").replaceAll("&#x27;", "'").replaceAll("<!-- -->", "");
};
const seatsPage = async (params: Record<string, string> = {}) => await draw(await StudentsPage({ searchParams: Promise.resolve(params) }));
const rowOf = (html: string, who: string) => html.split(`ZZ Arrival ${who}</span>`)[1]!.split("</tr>")[0]!;

beforeAll(async () => {
  const school = async (tag: string, kind: string) => {
    ids[tag] = (await db.school.create({ data: { name: `ZZ Gap arrival ${tag} ${STAMP}`, slug: `zz-gap-arrival-${tag}-${STAMP}`, code: `ZGA${tag[0]!.toUpperCase()}${SUFFIX}`, contactEmail: `zz-gap-arrival-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", region: "Maharashtra", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[tag]!);
  };
  await school("college", "COLLEGE");
  await school("other", "COLLEGE");
  await school("school", "SCHOOL");
  await db.schoolModule.createMany({ data: [["college", "ACADEMICS"], ["college", "IQAC"], ["college", "ADMISSIONS"], ["other", "ACADEMICS"], ["other", "IQAC"]].map(([at, module]) => ({ schoolId: ids[at!]!, module: module! })) });
  await person("office", "ADMIN");
  await person("head", "PRINCIPAL");
  await person("hod", "HOD");
  await person("cell", "IQAC");
  await person("teacher", "FACULTY");
  await person("colleague", "FACULTY");
  await person("office2", "ADMIN", "other");
  await person("office3", "ADMIN", "school");
  const programme = async (code: string, at: string, years: number, hod?: string) => {
    const dept = (await db.department.create({ data: { schoolId: ids[at]!, code: `ZZ${code}`, name: `ZZ Arrival ${code}`, hodMembershipId: hod ?? null }, select: { id: true } })).id;
    ids[code] = (await db.programme.create({ data: { schoolId: ids[at]!, departmentId: dept, code: `ZZ${code}`, name: `ZZ Arrival ${code}`, level: years < 3 ? "PG" : "UG", durationYears: years, regulator: "AICTE" }, select: { id: true } })).id;
    ids[`${code}Scheme`] = (await db.scheme.create({ data: { schoolId: ids[at]!, programmeId: ids[code]!, name: "ZZ scheme", effectiveYear: 2026 }, select: { id: true } })).id;
  };
  await programme("BE", "college", 4, ids.hodM);
  await programme("MT", "college", 2);
  await programme("LIST", "college", 4);
  await programme("FAR", "other", 4);
  await db.academicYear.create({ data: { schoolId: ids.college!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true } });
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  for (const id of schools) {
    const members = await db.membership.findMany({ where: { schoolId: id }, select: { userId: true } });
    people.push(...members.map((m) => m.userId));
    await db.notification.deleteMany({ where: { schoolId: id } });
    await db.auditLog.deleteMany({ where: { schoolId: id } });
    await db.school.delete({ where: { id } });
  }
  if (people.length) {
    await db.session.deleteMany({ where: { userId: { in: people } } });
    await db.user.deleteMany({ where: { id: { in: people } } });
  }
  await db.$disconnect();
}, 60_000);

describe("the way of entry and the year joined, on the seat", () => {
  it("case 27: a save without the two fields, as an old phone sends it, leaves both as they were", async () => {
    await student("asha");
    await save("asha", { entryKind: "LATERAL", entryYearOfStudy: 2 });
    expect(await entryOf("asha")).toEqual(["LATERAL", 2]);
    await office();
    const answer = await seatPost(post({ ...old("asha"), semester: 4 }));
    expect(answer.status).toBe(200);
    expect(await entryOf("asha")).toEqual(["LATERAL", 2]);
    expect((await seatOf("asha")).semester).toBe(4);
    // An old browser's form too.
    await saveSeatAction(form({ seatShown: ids.ashaM!, ...Object.fromEntries(Object.entries(old("asha")).map(([k, v]) => [k, v === null ? "" : String(v)])) })).catch(() => undefined);
    expect([(await seatOf("asha")).semester, ...(await entryOf("asha"))]).toEqual([3, "LATERAL", 2]);
  });

  it("a form opened before a colleague said the way of entry does not take it back; what the form changes is saved", async () => {
    await person("chandu", "STUDENT");
    await save("chandu", { yearOfStudy: 2, semester: 3 });
    await office();
    const typed = (over: Record<string, string>) => form({ seatShown: ids.chanduM!, ...Object.fromEntries(Object.entries(old("chandu")).map(([k, v]) => [k, v === null ? "" : String(v)])), entryShown: "|", entryKind: "", entryYearOfStudy: "", ...over });
    // Meanwhile another colleague fills in the list.
    await save("chandu", { yearOfStudy: 2, semester: 3, entryKind: "LATERAL", entryYearOfStudy: 2 });
    await office();
    await saveSeatAction(typed({ semester: "4" })).catch(() => undefined);
    expect([(await seatOf("chandu")).semester, ...(await entryOf("chandu"))]).toEqual([4, "LATERAL", 2]);
    await saveSeatAction(typed({ entryShown: "LATERAL|2" })).catch(() => undefined);
    expect(await entryOf("chandu")).toEqual([null, null]);
  });

  it("not said stays not said, also on a new seat in year 1, and can be said again to be unknown", async () => {
    await person("binod", "STUDENT");
    await save("binod", { yearOfStudy: 1, semester: 1 });
    expect(await entryOf("binod")).toEqual([null, null]);
    await save("binod", { entryKind: "TRANSFER", entryYearOfStudy: 3 });
    expect(await entryOf("binod")).toEqual(["TRANSFER", 3]);
    await save("binod", { entryKind: null, entryYearOfStudy: null });
    expect(await entryOf("binod")).toEqual([null, null]);
  });

  it("refuses a year joined beyond the length of the programme, at the field, and writes nothing", async () => {
    await student("chitra", { programme: "MT", yearOfStudy: 2 });
    await expect(save("chitra", { entryKind: "TRANSFER", entryYearOfStudy: 3 }, "MT")).rejects.toMatchObject({ key: "academics.refuseEntryYear", field: "entryYearOfStudy", vars: { year: 3, years: 2 } });
    expect(await entryOf("chitra")).toEqual([null, null]);
    await save("chitra", { entryKind: "TRANSFER", entryYearOfStudy: 2 }, "MT");
    expect(await entryOf("chitra")).toEqual(["TRANSFER", 2]);
  });

  it("a way that leads into one year alone gives that year, and is refused with another", async () => {
    await student("devika");
    await save("devika", { entryKind: "LATERAL" });
    expect(await entryOf("devika")).toEqual(["LATERAL", 2]);
    await save("devika", { entryKind: "FIRST_YEAR", entryYearOfStudy: null });
    expect(await entryOf("devika")).toEqual(["FIRST_YEAR", 1]);
    expect(await refusal(save("devika", { entryKind: "SECOND_YEAR_VACANT", entryYearOfStudy: 1 }))).toBe("academics.refuseEntryYearOfKind");
    expect(await refusal(save("devika", { entryYearOfStudy: 3 }))).toBe("academics.refuseEntryYearOfKind");
    expect(await entryOf("devika")).toEqual(["FIRST_YEAR", 1]);
  });

  it("a diploma entrant who goes on to the master's does not take the old way in along; one moved within the year does", async () => {
    const seat = { programme: "BE", entryKind: "LATERAL", entryYearOfStudy: 2 };
    const later = { entryYear: 2029, yearOfStudy: 1, semester: 1 };
    // The form sends back what stands there; an old phone sends neither field; the office may say it.
    for (const [who, sent, want] of [["onward", { entryKind: "LATERAL", entryYearOfStudy: 2 }, [null, null]], ["onphone", {}, [null, null]], ["said", { entryKind: "FIRST_YEAR", entryYearOfStudy: null }, ["FIRST_YEAR", 1]]] as const) {
      await student(who, seat);
      await save(who, { ...later, ...sent }, "MT");
      expect([who, await entryOf(who)]).toEqual([who, want]);
    }
    await student("branch", seat);
    await save("branch", { entryKind: "LATERAL", entryYearOfStudy: 2 }, "LIST");
    expect(await entryOf("branch")).toEqual(["LATERAL", 2]);
    await db.membership.deleteMany({ where: { id: { in: ["onward", "onphone", "said", "branch"].map((who) => ids[`${who}M`]!) } } });
  });

  it("whoever has left is not among the seats to change, and stays on the list to fill in", async () => {
    await student("gone");
    await db.membership.update({ where: { id: ids.goneM! }, data: { leftAt: new Date("2026-11-15T00:00:00Z") } });
    const seats = async (query: { entry?: "NOT_SAID" }) => (await listSeats(await office(), { programmeId: ids.BE!, ...query })).seats.map((x) => x.studentMembershipId);
    expect(await seats({})).not.toContain(ids.goneM);
    expect(await seats({ entry: "NOT_SAID" })).toContain(ids.goneM);
    await db.membership.delete({ where: { id: ids.goneM! } });
  });

  it("is the office's to write: the head, a head of department, a teacher and a student are refused, and another college finds nobody", async () => {
    await student("esha");
    const body = { ...old("esha"), entryKind: "LATERAL" };
    for (const [who, role] of [["head", "PRINCIPAL"], ["hod", "HOD"], ["teacher", "FACULTY"], ["esha", "STUDENT"]] as const) {
      const ctx = await as(who, role);
      expect((await seatPost(post(body))).status, role).toBe(403);
      expect((await entryPost(post({ studentMembershipIds: [ids.eshaM], entryKind: "LATERAL" }))).status, role).toBe(403);
      expect(await refusal(saveSeatEntries(ctx, { studentMembershipIds: [ids.eshaM!], entryKind: "LATERAL" })), role).toBe("access.wrongRoleForThisAction");
    }
    await as("office2", "ADMIN", "other");
    expect((await entryPost(post({ studentMembershipIds: [ids.eshaM], entryKind: "LATERAL" }))).status).toBe(404);
    expect((await seatPost(post(body))).status).toBe(422);
    // A school has no such desk.
    await as("office3", "ADMIN", "school");
    expect([403, 404]).toContain((await entryPost(post({ studentMembershipIds: [ids.eshaM], entryKind: "LATERAL" }))).status);
    expect(await entryOf("esha")).toEqual([null, null]);
  });

  it("admission writes first year, joined in year 1", async () => {
    const round = await db.admissionRound.create({ data: { schoolId: ids.college!, programmeId: ids.BE!, intakeYear: 2026, kind: "MERIT", name: `ZZ Arrival round ${STAMP}`, opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2030-05-31T00:00:00Z") }, select: { id: true } });
    const a = await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId: round.id, programmeId: ids.BE!, number: 7001, applicantName: "ZZ Fresh Arrival Applicant", category: "OPEN", quota: "INSTITUTE", status: "FEE_DUE", birthdate: new Date("2006-05-20T00:00:00Z"), socialCategory: "GENERAL", seatKind: "OPEN" } as never, select: { id: true } });
    ids.freshM = (await admitStudent(await office(), a.id)).studentMembershipId;
    expect(await entryOf("fresh")).toEqual(["FIRST_YEAR", 1]);
  });
});

describe("the office is told of how many it is not said, with a list to fill in", () => {
  const names = ["farah", "gauri", "harsh", "indra"];
  it("counts them and lists them alone; a first-year answer and a cancelled admission are not among them", async () => {
    for (const who of names) await student(who, { programme: "LIST" });
    await student("jatin", { programme: "LIST", entryKind: "FIRST_YEAR", entryYearOfStudy: 1 });
    await student("kavya", { programme: "LIST" });
    await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: ids.kavyaM!, programmeId: ids.LIST!, yearOfEntry: 2026, category: "OPEN", quota: "CAP", status: "CANCELLED" } });
    // Left one programme and studying in another: still asked.
    await db.programmeEnrolment.createMany({ data: [["BE", "CANCELLED"], ["LIST", "ACTIVE"]].map(([p, status]) => ({ schoolId: ids.college!, studentMembershipId: ids.farahM!, programmeId: ids[p!]!, yearOfEntry: 2026, category: "OPEN", quota: "CAP", status: status! })) });
    await office();
    const get = async (q: string) => { const r = await seatsGet(new Request(`http://localhost/x?programmeId=${ids.LIST}${q}`)); expect(r.status).toBe(200); return seatsSchema.parse(await r.json()); };
    const all = await get("");
    expect([all.seats.length, all.entryNotSaid]).toEqual([6, 4]);
    const list = await get("&entry=NOT_SAID");
    expect(list.seats.map((s) => s.name)).toEqual(names.map((n) => `ZZ Arrival ${n}`));
    expect(list.seats.every((s) => s.entryKind === null)).toBe(true);
    // Past the end, as the list grows shorter, is the last page.
    expect((await get("&entry=NOT_SAID&page=9")).seats).toHaveLength(4);
  });

  it("the table says 'not said' and never first year; the count leads to the list, which the head reads without ticks", async () => {
    await office();
    const html = await seatsPage({ programme: ids.LIST! });
    expect(html).toContain(t("academics.entryCount", { n: 4 }));
    expect(html).toContain(`programme=${ids.LIST}&amp;entry=NOT_SAID`);
    expect(rowOf(html, "gauri")).toContain("Not said");
    expect(rowOf(html, "gauri")).not.toContain("First year");
    expect(rowOf(html, "jatin")).toContain("First year, year 1");
    const list = await seatsPage({ programme: ids.LIST!, entry: "NOT_SAID" });
    expect(list.match(/name="studentMembershipIds"/g)).toHaveLength(4);
    expect(list).not.toContain("ZZ Arrival jatin");
    await as("head", "PRINCIPAL");
    const read = await seatsPage({ programme: ids.LIST!, entry: "NOT_SAID" });
    expect(read).toContain("ZZ Arrival gauri");
    expect(read).not.toContain('type="checkbox"');
    expect(read).not.toContain(t("academics.entryListBody"));
  });

  it("the seat form opens a student with nothing on record at 'not said', and one with a lateral entry at year 2 alone", async () => {
    await office();
    const fields = async (who: string) => (await seatsPage({ student: ids[`${who}M`]! })).split('id="seat"')[1]!;
    const select = (html: string, name: string) => html.split(`name="${name}"`)[1]!.split("</select>")[0]!;
    const blank = await fields("gauri");
    expect(select(blank, "entryKind")).toContain('<option value="" selected="">Not said</option>');
    const lateral = await fields("asha");
    expect(select(lateral, "entryKind")).toMatch(/value="LATERAL" selected=""/);
    expect(select(lateral, "entryYearOfStudy").match(/<option/g)).toHaveLength(1);
  });

  it("fills in the students ticked, leaves an answer that stands, and the second of two presses fills nobody", async () => {
    const wanted = { studentMembershipIds: [ids.farahM!, ids.gauriM!, ids.jatinM!], entryKind: "LATERAL" as const };
    const ctx = await office();
    const both = await Promise.all([saveSeatEntries(ctx, wanted), saveSeatEntries(ctx, wanted)]);
    expect(both.map((r) => r.saved).sort()).toEqual([0, 2]);
    expect(both.map((r) => r.kept).sort()).toEqual([1, 3]);
    expect([await entryOf("farah"), await entryOf("gauri"), await entryOf("jatin")]).toEqual([["LATERAL", 2], ["LATERAL", 2], ["FIRST_YEAR", 1]]);
    const log = await db.auditLog.findMany({ where: { schoolId: ids.college!, action: "academics.seat.entry" }, select: { targetId: true } });
    expect(log.map((l) => l.targetId).sort()).toEqual([ids.farahM, ids.gauriM].sort());
    expect(actionKey("academics.seat.entry")).toBe("audit.academicsSeatEntry");
    expect((await listSeats(await office(), { programmeId: ids.LIST })).entryNotSaid).toBe(2);
  });

  it("the form's answer: nobody ticked or no way chosen is refused; a year past the shortest programme among them is said at the field", async () => {
    await student("lalit", { programme: "MT", yearOfStudy: 1 });
    await office();
    expect(await saveSeatEntriesAction(FORM_IDLE, form({ entryKind: "TRANSFER", entryYearOfStudy: "1" }))).toMatchObject({ ok: false });
    expect(await saveSeatEntriesAction(FORM_IDLE, form({ studentMembershipIds: [ids.lalitM!], entryKind: "", entryYearOfStudy: "" }))).toMatchObject({ ok: false });
    expect(await saveSeatEntriesAction(FORM_IDLE, form({ studentMembershipIds: [ids.lalitM!, ids.harshM!], entryKind: "TRANSFER", entryYearOfStudy: "3" }))).toMatchObject({ ok: false, field: "entryYearOfStudy", message: "The programme ends with year 2, so nobody can have joined it in year 3." });
    expect([await entryOf("lalit"), await entryOf("harsh")]).toEqual([[null, null], [null, null]]);
    expect(await saveSeatEntriesAction(FORM_IDLE, form({ studentMembershipIds: [ids.lalitM!, ids.harshM!], entryKind: "TRANSFER", entryYearOfStudy: "" }))).toMatchObject({ ok: true, message: "Way of entry saved: 2." });
    expect(await entryOf("harsh")).toEqual(["TRANSFER", null]);
    // A year that stands beside a way not said is not wiped by an answer that leaves the year open.
    await student("omkar", { programme: "LIST", entryYearOfStudy: 3 });
    await saveSeatEntries(await office(), { studentMembershipIds: [ids.omkarM!], entryKind: "TRANSFER" });
    expect(await entryOf("omkar")).toEqual(["TRANSFER", 3]);
    // One of another college among them: nobody is filled in.
    await student("far", { programme: "FAR", at: "other" });
    expect(await refusal(saveSeatEntries(await office(), { studentMembershipIds: [ids.indraM!, ids.farM!], entryKind: "FIRST_YEAR" }))).toBe("collegeOffice.notFound");
    expect(await entryOf("indra")).toEqual([null, null]);
  });

  it("a head of department's count and list are of their own department", async () => {
    const own = await listSeats(await as("hod", "HOD"), { entry: "NOT_SAID" });
    expect(own.seats.length).toBe(own.entryNotSaid);
    expect(own.seats.every((s) => s.programmeId === ids.BE)).toBe(true);
    expect(own.seats.map((s) => s.name)).toContain("ZZ Arrival esha");
  });

  it("a longer list goes page by page, everybody on one page once", async () => {
    const many = Array.from({ length: ENTRY_LIST_PAGE + 5 }, (_, i) => ({ user: `zzgau${i}x${STAMP}`, member: `czzgaparrivalm${String(i).padStart(4, "0")}x${STAMP}` }));
    await db.user.createMany({ data: many.map((p) => ({ id: p.user, name: "ZZ Arrival same name", email: `${p.user}@test.invalid`, prefs: "{}" })) });
    people.push(...many.map((p) => p.user));
    await db.membership.createMany({ data: many.map((p) => ({ id: p.member, userId: p.user, schoolId: ids.other!, role: "STUDENT", status: "ACTIVE" })) });
    await db.studentProgramme.createMany({ data: many.map((p) => ({ schoolId: ids.other!, studentMembershipId: p.member, programmeId: ids.FAR!, schemeId: ids.FARScheme!, entryYear: 2025 })) });
    const ctx = await as("office2", "ADMIN", "other");
    const [one, two] = [await listSeats(ctx, { entry: "NOT_SAID" }), await listSeats(ctx, { entry: "NOT_SAID", page: 2 })];
    expect([one.entryNotSaid, one.seats.length, two.seats.length]).toEqual([ENTRY_LIST_PAGE + 6, ENTRY_LIST_PAGE, 6]);
    expect(new Set([...one.seats, ...two.seats].map((s) => s.studentMembershipId)).size).toBe(ENTRY_LIST_PAGE + 6);
    expect(await seatsPage({ entry: "NOT_SAID" })).toContain("Page 1 of 2");
    // Everybody answered: the page says so, and the seats' own page no longer asks.
    await db.studentProgramme.updateMany({ where: { schoolId: ids.other! }, data: { entryKind: "FIRST_YEAR", entryYearOfStudy: 1 } });
    expect(await seatsPage({ entry: "NOT_SAID" })).toContain(t("academics.entryListNone"));
    expect(await seatsPage()).not.toContain('data-testid="entry-not-said"');
  });
});

describe("the student's own data", () => {
  it("holds the way of entry and the year joined, also with no enrolment on record; a student without a seat has no such section", async () => {
    const mine = async (who: string) => (await personExport((await as(who, "STUDENT")) as Reader)).document as unknown as { sections: string[]; academicSeat?: unknown };
    const asha = await mine("asha");
    expect(asha.sections).toContain("academicSeat");
    expect(asha.academicSeat).toEqual({ programme: "ZZ Arrival BE", entryYear: 2026, yearOfStudy: 2, entryKind: "LATERAL", entryYearOfStudy: 2 });
    expect((await mine("esha")).academicSeat).toMatchObject({ entryKind: null, entryYearOfStudy: null });
    await person("mohan", "STUDENT");
    expect((await mine("mohan")).sections).not.toContain("academicSeat");
  });
});

describe("the teacher's record: the master's degree, and other duties", () => {
  const record = (who: string, over: Record<string, unknown> = {}) => facultyRecordSaveSchema.parse({ membershipId: ids[`${who}M`], designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PG", ...over });
  const twoOf = async (who: string) => { const r = await db.facultyRecord.findUniqueOrThrow({ where: { membershipId: ids[`${who}M`] } }); return [r.masterInEngineering, r.loadRelief]; };

  it("is yes, no or not said; a save that leaves both out leaves them alone", async () => {
    await saveFacultyRecord(await office(), record("teacher"));
    expect(await twoOf("teacher")).toEqual([null, null]);
    await saveFacultyRecord(await office(), record("teacher", { masterInEngineering: true, loadRelief: true }));
    await saveFacultyRecord(await office(), record("teacher", { designation: "PROFESSOR" }));
    expect(await twoOf("teacher")).toEqual([true, true]);
    await saveFacultyRecord(await office(), record("teacher", { masterInEngineering: null, loadRelief: false }));
    expect(await twoOf("teacher")).toEqual([null, false]);
  });

  it("the office's form saves both, and asks for no reason", async () => {
    await office();
    const fields = { back: "/admin/faculty-records", membershipId: ids.teacherM!, designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PG" };
    expect(await saveFacultyRecordAction(FORM_IDLE, form({ ...fields, masterInEngineering: "NO", loadRelief: "YES" }))).toMatchObject({ ok: true });
    expect(await twoOf("teacher")).toEqual([false, true]);
    // The form of a page opened before the change names neither.
    await saveFacultyRecordAction(FORM_IDLE, form(fields));
    expect(await twoOf("teacher")).toEqual([false, true]);
    await saveFacultyRecordAction(FORM_IDLE, form({ ...fields, masterInEngineering: "", loadRelief: "YES" }));
    expect(await twoOf("teacher")).toEqual([null, true]);
    const html = await draw(await FacultyRecordsPage({ searchParams: Promise.resolve({}) }));
    // Somebody with no designation yet is named by the role's word, not by its code.
    expect(html).not.toMatch(/(PRINCIPAL|FACULTY|HOD) · API/);
    const card = html.split(`data-testid="faculty-${ids.teacherM}"`)[1]!.split("</form>")[0]!;
    expect(card).toContain(t("iqac.masterField"));
    expect(card).toContain(t("iqac.loadReliefHint"));
    const named = [...card.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
    expect(named.filter((n) => /relief|dut|reason|note|why/i.test(n!))).toEqual(["loadRelief"]);
  });

  it("the office alone writes: the head, the quality cell and the teacher are refused; the head and the cell read", async () => {
    for (const [who, role] of [["head", "PRINCIPAL"], ["cell", "IQAC"], ["hod", "HOD"], ["teacher", "FACULTY"]] as const) {
      await as(who, role);
      expect((await recordPost(post(record("teacher", { loadRelief: false })))).status, role).toBe(403);
    }
    await as("office2", "ADMIN", "other");
    expect((await recordPost(post(record("teacher", { loadRelief: false })))).status).toBe(422);
    expect(await twoOf("teacher")).toEqual([null, true]);
    for (const [who, role] of [["head", "PRINCIPAL"], ["cell", "IQAC"]] as const) {
      const item = facultyRecordsSchema.parse(await facultyRecords(await as(who, role))).items.find((i) => i.membershipId === ids.teacherM)!;
      expect([item.masterInEngineering, item.loadRelief]).toEqual([null, true]);
      const html = await draw(await FacultyRecordsPage({ searchParams: Promise.resolve({}) }));
      expect(html).toContain("M.E. or M.Tech: Not said · Other duties");
    }
    await as("teacher", "FACULTY");
    expect((await recordsGet()).status).toBe(403);
  });

  it("the teacher sees both on their own profile, and nobody else's; the public page holds neither", async () => {
    await saveFacultyRecord(await office(), record("teacher", { masterInEngineering: true, loadRelief: true }));
    await as("teacher", "FACULTY");
    const mine = myFacultyProfileSchema.parse(await (await mineGet()).json())!;
    expect([mine.membershipId, mine.masterInEngineering, mine.loadRelief]).toEqual([ids.teacherM, true, true]);
    const html = await draw(await ResearchPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("M.E. or M.Tech: Yes · Other duties that lower the teaching hours: Yes");
    await as("colleague", "FACULTY");
    const other = await draw(await ResearchPage({ searchParams: Promise.resolve({}) }));
    expect(other).not.toContain("M.E. or M.Tech");
    expect(JSON.stringify(await snapshotOf(ids.college!, ids.teacherM!, new Date()))).not.toMatch(/masterInEngineering|loadRelief/);
  });
});

describe("the year a form proposes, from January to May", () => {
  afterEach(() => vi.useRealTimers());
  const proposed = async (day: string) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T06:30:00Z`) });
    await office();
    const page = await seatsPage({ student: ids.unplacedM! });
    const seat = (/name="entryYear"[^>]*value="(\d+)"/.exec(page) ?? /value="(\d+)"[^>]*name="entryYear"/.exec(page))?.[1];
    await as("cell", "IQAC");
    const cycle = await draw(await IqacPage({ searchParams: Promise.resolve({}) }));
    const day_ = (name: string) => new RegExp(`name="${name}"[^>]*value="([^"]+)"|value="([^"]+)"[^>]*name="${name}"`).exec(cycle)?.slice(1).find(Boolean);
    vi.useRealTimers();
    return [seat, day_("windowFrom"), day_("windowTo")];
  };

  beforeAll(async () => {
    await person("unplaced", "STUDENT");
  });
  it("is the academic year that is running: a new seat enters in 2026 until 31 May 2027, and a cycle takes the five years that are over", async () => {
    expect(await proposed("2026-12-31")).toEqual(["2026", "2021-06-01", "2026-05-31"]);
    expect(await proposed("2027-01-05")).toEqual(["2026", "2021-06-01", "2026-05-31"]);
    expect(await proposed("2027-05-31")).toEqual(["2026", "2021-06-01", "2026-05-31"]);
    expect(await proposed("2027-06-02")).toEqual(["2027", "2022-06-01", "2027-05-31"]);
  });
});

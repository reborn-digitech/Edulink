/**
 * EACH TEACHER'S DEGREES, PAST POSTS, SUBJECTS AND RANKS (gap STAFF-03 of the college side, 24 December 2026): one highest
 * degree, one rank and a typed number of years were all that was held, so the same certificates were collected again for
 * every council's teacher table.
 *
 * And their university approvals, AICTE numbers and council registrations (STAFF-02, STAFF-10): none was held, and a
 * clock-hour approval lapsed unseen.
 *
 * And the list of teachers the survey and the ranking ask for row by row, with the three numbers of each return side by
 * side (RANK-10, RANK-16): the sheet gave one number for the staff who do not teach, and no page set the returns together.
 *
 * ZZ colleges and a ZZ school of this suite's own, removed by the ids collected here. The clock stands at 24 December 2026.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { facultyRecordSaveSchema, teacherCredentialSaveSchema, teacherCredentialsSchema, teacherHistoriesSchema, teacherHistoryDecideSchema, teacherHistorySaveSchema, type TeacherHistory, type TeacherRowKind } from "@edulink/contracts";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { facultyRecords, myFacultyProfile, saveFacultyRecord } from "@/lib/iqac";
import { setStaffRecord } from "@/lib/staff-records";
import { decideTeacherRow, saveTeacherHistory, teacherHistories } from "@/lib/teacher-history";
import { recordFrom, yearsBefore, type DegreeRow, type PostRow } from "@/lib/teacher-history-record";
import FacultyRecordsPage from "@/app/(app)/admin/faculty-records/page";
import FacultyProfilePage from "@/app/(app)/faculty/profile/page";
import { decideTeacherRowAction, saveTeacherDegreeAction, saveTeachesAction } from "@/app/(app)/faculty/profile/actions";
import { GET, POST } from "@/app/api/v1/iqac/faculty-records/history/route";
import { POST as postDecide } from "@/app/api/v1/iqac/faculty-records/history/decide/route";
import { auditTeacherRecords } from "./data-audit-teacher";
import { remindCredentials, saveTeacherCredential, teacherCredentials } from "@/lib/teacher-credentials";
import { JOBS, runJob } from "@/lib/jobs";
import { authorizeFileRead } from "@/lib/files";
import { isActive, NAV } from "@/lib/nav";
import CredentialsPage from "@/app/(app)/admin/faculty-records/credentials/page";
import { addCredentialAction, renewCredentialAction } from "@/app/(app)/admin/faculty-records/credentials/actions";
import { GET as getCredentials, POST as postCredentials } from "@/app/api/v1/iqac/faculty-records/credentials/route";
import { buildFiling } from "@/lib/iqac-filings";
import { teacherList, teacherListFile } from "@/lib/teacher-list";
import { returnsSideBySide } from "@/lib/returns-side-by-side";
import { parseCsvRecords } from "@/lib/csv";
import { translator } from "@/lib/i18n/dictionary";
import { TeacherResearch } from "@/components/iqac/teacher-research";
import SurveyPage from "@/app/(app)/iqac/documents/survey/page";
import ComparePage from "@/app/(app)/iqac/documents/compare/page";
import { GET as getListFile } from "@/app/(app)/iqac/documents/teachers/route";
import { GET as getTeacherList } from "@/app/api/v1/iqac/teacher-list/route";

const db = new PrismaClient();
const STAMP = Date.now();
const schools: string[] = [];
const users: string[] = [];
const companies: string[] = [];
const mail = (who: string) => `zz-gapteacher-${who}-${STAMP}@test.invalid`;

async function college(label: string, kind = "COLLEGE", modules = ["IQAC", "ACADEMICS"]): Promise<string> {
  const { id } = await db.school.create({ data: { name: `ZZ Gap teacher ${label} ${STAMP}`, slug: `zz-gap-teacher-${schools.length}-${STAMP}`, code: `ZGT${schools.length}${String(STAMP).slice(-7)}`, contactEmail: mail(`office-${schools.length}`), timezone: "Asia/Kolkata", kind }, select: { id: true } });
  schools.push(id);
  await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: id, module })) });
  return id;
}
type Person = { userId: string; membershipId: string; schoolId: string; role: string };
async function person(schoolId: string, name: string, role: string): Promise<Person> {
  const user = await db.user.create({ data: { name: `ZZ Teacher ${name}`, email: mail(`${name.toLowerCase().replace(/[^a-z0-9]/g, "")}-${users.length}`) }, select: { id: true } });
  users.push(user.id);
  const m = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
  return { userId: user.id, membershipId: m.id, schoolId, role };
}
async function as(p: Person) {
  __resetCookies();
  __setHeaders({});
  await createSession(p.userId, { schoolId: p.schoolId, role: p.role as never });
  const ctx = await getSession();
  if (!ctx) throw new Error("no session");
  return ctx;
}
const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const saving = (p: Promise<unknown>) => p.then(() => "saved", (e: unknown) => (e as { key?: string }).key ?? String(e));
const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost" }, body: JSON.stringify(body) });
const form = (of: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(of)) f.set(k, v);
  return f;
};

const degree = (level: string, title: string, more: object = {}) => ({ level, title, subject: "Physics", university: "ZZ University", year: 2010, ...more });
const elsewhere = (postHeld: string, fromKey: string, toKey: string | null, more: object = {}) => ({ kind: "TEACHING", employer: "ZZ Other College", post: postHeld, fromKey, toKey, ...more });
const rank = (code: string, fromKey: string, toKey: string | null = null) => ({ kind: "HERE", post: code, fromKey, toKey });
const save = async (p: Person, body: object) => (await saveTeacherHistory(await as(p), teacherHistorySaveSchema.parse(body))).items[0]!;
const of = async (p: Person, reader = p): Promise<TeacherHistory> => (await teacherHistories(await as(reader), { membershipId: p.membershipId })).items[0]!;
const rowOf = (h: TeacherHistory, name: string) => h.degrees.find((d) => d.title === name) ?? h.posts.find((p) => p.post === name)!;
const whatOf = (h: TeacherHistory, name: string): TeacherRowKind => (h.degrees.some((d) => d.title === name) ? "DEGREE" : "POST");
async function decide(by: Person, teacher: Person, name: string, confirm = true, reason = "") {
  const h = await of(teacher, by);
  const row = rowOf(h, name);
  return decideTeacherRow(await as(by), teacherHistoryDecideSchema.parse({ what: whatOf(h, name), id: row.id, version: row.version, confirm, reason }));
}
const record = (p: Person) => db.facultyRecord.findUnique({ where: { membershipId: p.membershipId }, select: { highestQualification: true, degreeSubject: true, designation: true, experienceBeforeYears: true } });
const notices = (p: Person) => db.notification.findMany({ where: { userId: p.userId }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, url: true } });
const typed = (p: Person, more: object = {}) => facultyRecordSaveSchema.parse({ membershipId: p.membershipId, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PG", joinedOn: "2020-07-01", ...more });

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T06:00:00Z"));
});
afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  for (const id of schools) await db.school.delete({ where: { id } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  if (companies.length) await db.company.deleteMany({ where: { id: { in: companies } } });
  await db.$disconnect();
}, 120_000);

let s = "";
let office: Person, principal: Person, iqac: Person, asha: Person, bala: Person;
beforeAll(async () => {
  s = await college("College");
  [office, principal, iqac, asha, bala] = [await person(s, "Office", "ADMIN"), await person(s, "Principal", "PRINCIPAL"), await person(s, "Desk", "IQAC"), await person(s, "Asha", "FACULTY"), await person(s, "Bala", "HOD")];
}, 60_000);

describe("the rows' own arithmetic", () => {
  const when = new Date("2026-01-01T00:00:00Z");
  const d = (level: string, year: number, more: object = {}): DegreeRow => ({ id: `${level}${year}`, level, subject: `${level} subject`, year, confirmedAt: when, returnedReason: null, ...more });
  const p = (kind: string, fromKey: string, toKey: string | null, more: object = {}): PostRow => ({ id: `${kind}${fromKey}`, kind, post: "Lecturer", fromKey, toKey, confirmedAt: when, returnedReason: null, ...more });
  const PG = { highestQualification: "PG", designation: "ASSISTANT_PROFESSOR" };
  const waiting = { confirmedAt: null };

  it("days held in two posts at once count once, and nothing counts from the joining day on", () => {
    expect(yearsBefore([p("TEACHING", "2010-07-01", "2015-06-30")], "2020-07-01")).toBe(5);
    expect(yearsBefore([p("TEACHING", "2010-07-01", "2015-06-30"), p("TEACHING", "2012-07-01", "2015-06-30"), p("TEACHING", "2015-07-01", "2016-06-30")], "2020-07-01")).toBe(6);
    expect(yearsBefore([p("TEACHING", "2019-07-01", "2020-07-01")], "2020-07-01"), "relieved on the morning of joining").toBe(yearsBefore([p("TEACHING", "2019-07-01", "2020-06-30")], "2020-07-01"));
    expect(yearsBefore([p("TEACHING", "2019-07-01", null)], "2020-07-01"), "still held elsewhere").toBe(1);
    expect(yearsBefore([p("TEACHING", "2020-07-01", "2022-06-30")], "2020-07-01"), "all of it after joining").toBe(0);
  });

  it("nothing confirmed answers nothing; the newest of the highest level does", () => {
    expect(recordFrom([d("PHD", 2015, waiting)], [p("TEACHING", "2010-07-01", "2015-06-30", waiting)], "2020-07-01", PG)).toEqual({});
    expect(recordFrom([d("PG", 2005), d("PG", 2008, { subject: "Law" }), d("UG", 2020)], [], null, PG)).toEqual({ highestQualification: "PG", degreeSubject: "Law" });
  });

  it("while the office still has to look at the degree the record names, a lower one confirmed first does not take its place", () => {
    const doctor = { ...PG, highestQualification: "PHD" };
    expect(recordFrom([d("PHD", 2015, waiting), d("PG", 2008)], [], null, doctor)).toEqual({});
    expect(recordFrom([d("PHD", 2015, { ...waiting, returnedReason: "No certificate" }), d("PG", 2008)], [], null, doctor)).toMatchObject({ highestQualification: "PG" });
  });

  it("the rank is the confirmed one still held, a headship first", () => {
    const here = (post: string, from: string, to: string | null = null, more: object = {}) => ({ ...p("HERE", from, to, more), id: post, post });
    expect(recordFrom([], [here("ASSISTANT_PROFESSOR", "2015-01-01", "2020-12-31"), here("ASSOCIATE_PROFESSOR", "2021-01-01")], null, PG)).toEqual({ designation: "ASSOCIATE_PROFESSOR" });
    expect(recordFrom([], [here("PRINCIPAL", "2020-01-01"), here("PROFESSOR", "2022-01-01")], null, PG)).toEqual({ designation: "PRINCIPAL" });
    expect(recordFrom([], [here("ASSISTANT_PROFESSOR", "2015-01-01", "2020-12-31")], null, PG), "none is held now").toEqual({});
  });

  it("the years wait until no teaching post waits, and research or industry never counts", () => {
    const [one, two] = [p("TEACHING", "2010-07-01", "2012-06-30"), p("TEACHING", "2014-07-01", "2015-06-30", waiting)];
    expect(recordFrom([], [one, two], "2020-07-01", PG)).toEqual({});
    expect(recordFrom([], [one, { ...two, returnedReason: "Not the letter" }, p("INDUSTRY", "2016-07-01", "2018-06-30"), p("RESEARCH", "2018-07-01", "2019-06-30", waiting)], "2020-07-01", PG)).toEqual({ experienceBeforeYears: 2 });
    expect(recordFrom([], [one], null, PG), "no joining day to count up to").toEqual({});
  });
});

describe("STAFF-03: the teacher enters, the office confirms, the returns read it", () => {
  it("a doctor recorded as a master's holder becomes one once the certificate is confirmed", async () => {
    await saveFacultyRecord(await as(office), typed(asha));
    await save(asha, { degree: degree("PG", "M.Sc.", { year: 2009, division: "First class" }) });
    await save(asha, { degree: degree("PHD", "Ph.D.", { subject: "Solid state physics", year: 2016 }) });
    await save(asha, { post: elsewhere("Lecturer", "2010-07-01", "2015-06-30") });
    await save(asha, { post: rank("ASSOCIATE_PROFESSOR", "2023-07-01") });
    const mine = await of(asha);
    expect(mine).toMatchObject({ mayWrite: true, mayDecide: false, waiting: 4, record: {} });
    expect(await record(asha), "nothing is confirmed").toEqual({ highestQualification: "PG", degreeSubject: null, designation: "ASSISTANT_PROFESSOR", experienceBeforeYears: 0 });
    expect((await notices(office)).map((n) => n.title), "four entries, one notice").toEqual(["ZZ Teacher Asha has changed their degrees, past posts or ranks"]);
    expect(await notices(principal), "the office is there to do it").toEqual([]);

    for (const name of ["M.Sc.", "Ph.D.", "Lecturer"]) await decide(office, asha, name);
    expect(await notices(asha)).toEqual([]);
    await decide(principal, asha, "ASSOCIATE_PROFESSOR");
    expect(await record(asha)).toEqual({ highestQualification: "PHD", degreeSubject: "Solid state physics", designation: "ASSOCIATE_PROFESSOR", experienceBeforeYears: 5 });
    const item = (await facultyRecords(await as(office))).items.find((i) => i.membershipId === asha.membershipId)!;
    expect(item, "what every return reads").toMatchObject({ highestQualification: "PHD", designation: "ASSOCIATE_PROFESSOR", experienceBeforeYears: 5 });
    expect((await notices(asha)).map((n) => [n.title, n.url]), "told once, at the end").toEqual([["Your degrees, posts and ranks have been looked at", "/faculty/profile"]]);
    expect(rowOf(await of(asha), "Ph.D.")).toMatchObject({ state: "CONFIRMED", confirmedByName: "ZZ Teacher Office", confirmedOn: "2026-12-24" });
  });

  it("an answer typed over a confirmed entry is refused; the years follow a corrected joining day from either record", async () => {
    const now = { designation: "ASSOCIATE_PROFESSOR", highestQualification: "PHD", experienceBeforeYears: 5 };
    expect(await saving(saveFacultyRecord(await as(office), typed(asha, { ...now, highestQualification: "UG" })))).toBe("teacherHistory.refuseFromConfirmed");
    expect(await saving(saveFacultyRecord(await as(office), typed(asha, { ...now, designation: "LECTURER" })))).toBe("teacherHistory.refuseFromConfirmed");
    expect(await saving(saveFacultyRecord(await as(office), typed(asha, { ...now, experienceBeforeYears: 12 })))).toBe("teacherHistory.refuseFromConfirmed");
    expect(await saving(saveFacultyRecord(await as(office), typed(asha, { ...now, netSetQualified: true })))).toBe("saved");
    expect(await saving(saveFacultyRecord(await as(office), typed(asha, { ...now, joinedOn: "2013-07-01" })))).toBe("saved");
    expect((await record(asha))!.experienceBeforeYears).toBe(3);
    const staff = await setStaffRecord(await as(office), asha.membershipId, { staffNumber: null, designation: null, qualification: null, joinedOnKey: "2014-07-01", birthdateKey: null, serviceJoinedOnKey: null, leaveDaysPerYear: null, gender: null, socialCategory: null, academicQualification: null, professionalQualification: null, appointmentType: null, appointedSubject: null } as Parameters<typeof setStaffRecord>[2]);
    expect(staff).toMatchObject({ ok: true });
    expect((await record(asha))!.experienceBeforeYears, "the staff record's form").toBe(4);
    expect(await auditTeacherRecords(db, s)).toMatchObject({ found: [] });
  });

  it("sent back with a reason it leaves the record; the teacher reads why, the quality cell does not", async () => {
    await decide(principal, asha, "Ph.D.", false, "The certificate shows another year");
    expect(await record(asha)).toMatchObject({ highestQualification: "PG", degreeSubject: "Physics" });
    expect(rowOf(await of(asha), "Ph.D.")).toMatchObject({ state: "RETURNED", returnedReason: "The certificate shows another year", confirmedOn: null });
    expect(rowOf(await of(asha, iqac), "Ph.D.")).toMatchObject({ state: "RETURNED", returnedReason: null });
    const last = (await notices(asha)).at(-1)!;
    expect(last.title).toBe("An entry about your degrees or posts was sent back");
    expect(JSON.stringify(last), "the reason stays on the page").not.toContain("another year");

    // Corrected, it waits again; the office's page from before the correction confirms nothing.
    const old = rowOf(await of(asha, office), "Ph.D.");
    const mine = rowOf(await of(asha), "Ph.D.");
    await save(asha, { degree: degree("PHD", "Ph.D.", { subject: "Solid state physics", year: 2017, id: mine.id, version: mine.version }) });
    const late = async (confirm: boolean) => decideTeacherRow(await as(office), { what: "DEGREE", id: old.id, version: old.version, confirm, reason: confirm ? "" : "Not readable" });
    expect(await saving(late(true))).toBe("teacherHistory.refuseChanged");
    expect(await saving(late(false))).toBe("teacherHistory.refuseChanged");
    await decide(office, asha, "Ph.D.");
    expect(await record(asha)).toMatchObject({ highestQualification: "PHD" });
  });

  it("the teacher corrects or removes a confirmed entry: the office is told, and the record goes by what is left", async () => {
    const before = (await notices(office)).length;
    let row = rowOf(await of(asha), "Ph.D.");
    await save(asha, { degree: degree("PHD", "Ph.D.", { subject: "Solid state physics", year: 2017, university: "ZZ Other University", id: row.id, version: row.version }) });
    expect(await record(asha), "the degree itself still waits to be looked at").toMatchObject({ highestQualification: "PHD" });
    expect((await notices(office)).length).toBe(before + 1);
    expect(await saving(save(asha, { remove: { what: "DEGREE", id: row.id, version: row.version } })), "from the page of before").toBe("teacherHistory.refuseChanged");
    row = rowOf(await of(asha), "Ph.D.");
    await save(asha, { remove: { what: "DEGREE", id: row.id, version: row.version } });
    expect(await record(asha)).toMatchObject({ highestQualification: "PG", degreeSubject: "Physics" });
    expect(await saving(save(asha, { remove: { what: "DEGREE", id: row.id, version: row.version } })), "pressed twice").toBe("saved");
    expect(await auditTeacherRecords(db, s)).toMatchObject({ found: [] });
  });

  it("the data audit sees a record that no longer says what the entries say", async () => {
    await db.facultyRecord.update({ where: { membershipId: asha.membershipId }, data: { designation: "PROFESSOR", experienceBeforeYears: 9 } });
    const { found } = await auditTeacherRecords(db, s);
    expect(found).toEqual([expect.stringContaining("designation is PROFESSOR, the confirmed entries give ASSOCIATE_PROFESSOR"), expect.stringContaining("experienceBeforeYears is 9, the confirmed entries give 4")]);
    await db.facultyRecord.update({ where: { membershipId: asha.membershipId }, data: { designation: "ASSOCIATE_PROFESSOR", experienceBeforeYears: 4 } });
  });
});

describe("who may, twice, and two at once", () => {
  it("nobody confirms their own, not under a joined account either; the principal's are the office's to confirm", async () => {
    await save(principal, { degree: degree("PHD", "Ph.D. of the head") });
    expect((await notices(office)).at(-1)).toMatchObject({ title: "ZZ Teacher Principal has changed their degrees, past posts or ranks", url: `/admin/faculty-records?teacher=${principal.membershipId}#faculty-${principal.membershipId}` });
    expect(await saving(decide(principal, principal, "Ph.D. of the head"))).toBe("teacherHistory.refuseOwn");
    expect(await of(principal)).toMatchObject({ mayWrite: true, mayDecide: false, hasRecord: false });
    await decide(office, principal, "Ph.D. of the head");
    expect((await notices(principal)).at(-1)!.url).toBe(`/admin/faculty-records?teacher=${principal.membershipId}#faculty-${principal.membershipId}`);

    // A clerk who is also the teacher, by an account that was joined into theirs.
    const clerk = await person(s, "Clerk", "ADMIN");
    const teacher = await person(s, "Clerk as teacher", "FACULTY");
    await save(teacher, { degree: degree("UG", "B.Sc.") });
    await db.user.update({ where: { id: teacher.userId }, data: { mergedIntoUserId: clerk.userId } });
    expect(await saving(decide(clerk, teacher, "B.Sc."))).toBe("teacherHistory.refuseOwn");
    await db.user.update({ where: { id: teacher.userId }, data: { mergedIntoUserId: null } });
    await decide(office, teacher, "B.Sc.");
    await db.membership.update({ where: { id: clerk.membershipId }, data: { status: "LEFT", leftAt: new Date() } });
  });

  it("a teacher reads and writes their own alone, the quality cell writes nothing, a student opens nothing", async () => {
    expect(await saving(teacherHistories(await as(bala), { membershipId: asha.membershipId }))).toBe("teacherHistory.refuseOwnOnly");
    expect((await teacherHistories(await as(bala))).items.map((i) => i.membershipId)).toEqual([bala.membershipId]);
    const theirs = rowOf(await of(asha), "M.Sc.");
    expect(await saving(save(bala, { degree: degree("PHD", "Stolen", { id: theirs.id, version: theirs.version }) }))).toBe("teacherHistory.refuseChanged");
    await save(bala, { remove: { what: "DEGREE", id: theirs.id, version: theirs.version } });
    expect(rowOf(await of(asha), "M.Sc."), "still there").toBeTruthy();
    for (const p of [iqac, office]) expect(await saving(save(p, { degree: degree("PHD", "Ph.D.") }))).toBe("access.wrongRoleForThisAction");
    expect(await saving(decideTeacherRow(await as(iqac), { what: "DEGREE", id: theirs.id, version: theirs.version, confirm: true, reason: "" }))).toBe("access.wrongRoleForThisAction");
    const student = await person(s, "Student", "STUDENT");
    await as(student);
    expect((await GET(new Request("http://localhost/api"))).status).toBe(403);
    // Another college's office finds nothing of it.
    const other = await college("Other");
    const stranger = await person(other, "Stranger", "ADMIN");
    expect(await saving(decideTeacherRow(await as(stranger), { what: "DEGREE", id: theirs.id, version: theirs.version, confirm: true, reason: "" }))).toBe("teacherHistory.refuseGone");
    expect(await saving(teacherHistories(await as(stranger), { membershipId: asha.membershipId }))).toBe("iqac.refuseNotTeacher");
  });

  it("the same entry sent twice is one; another with the same name and year is refused at its box", async () => {
    await save(bala, { degree: degree("PG", "M.Tech.", { year: 2012 }) });
    await save(bala, { degree: degree("PG", "M.Tech.", { year: 2012 }) });
    expect((await of(bala)).degrees).toHaveLength(1);
    expect(await saving(save(bala, { degree: degree("PG", "M.Tech.", { year: 2012, university: "ZZ Elsewhere" }) }))).toBe("teacherHistory.refuseTwice");
    const both = await Promise.all([1, 2].map(async () => saveTeacherHistory(await as(bala), { post: { ...elsewhere("Engineer", "2013-01-01", "2014-12-31"), kind: "INDUSTRY" } })));
    expect(both).toHaveLength(2);
    expect((await of(bala)).posts).toHaveLength(1);
  });

  it("two in the office at once: one confirms, the other's sending back finds it changed, or the other way round", async () => {
    const row = rowOf(await of(bala, office), "M.Tech.");
    const [a, b] = [await as(office), await as(principal)];
    const answers = await Promise.all([saving(decideTeacherRow(a, { what: "DEGREE", id: row.id, version: row.version, confirm: true, reason: "" })), saving(decideTeacherRow(b, { what: "DEGREE", id: row.id, version: row.version, confirm: false, reason: "Not the original" }))]);
    expect(answers.sort()).toEqual(["saved", "teacherHistory.refuseChanged"]);
    expect(await saving(decideTeacherRow(await as(office), { what: "DEGREE", id: row.id, version: row.version, confirm: answers[0] === "saved" && (await of(bala)).degrees[0]!.state === "CONFIRMED", reason: "Not the original" })), "the same answer pressed again").toBe("saved");
  });

  it("days and years that cannot be are refused at their boxes; today is allowed", async () => {
    const at = (body: object) => save(bala, body).then(() => "saved", (e: { key?: string; field?: string }) => `${e.key} ${e.field}`);
    expect(await at({ degree: degree("PHD", "Ph.D.", { year: 2027 }) })).toBe("teacherHistory.refuseYear year");
    expect(await at({ post: rank("PROFESSOR", "2026-12-25") })).toBe("teacherHistory.refuseFuture fromKey");
    expect(await at({ post: elsewhere("Lecturer", "2010-01-01", "2026-12-25") })).toBe("teacherHistory.refuseFutureEnd toKey");
    expect(await at({ post: elsewhere("Lecturer", "2010-01-01", "2009-12-31") })).toBe("teacherHistory.refuseOrder toKey");
    expect(await at({ post: rank("PROFESSOR", "2026-12-24") })).toBe("saved");
    expect(teacherHistorySaveSchema.safeParse({ post: rank("Reader", "2020-01-01") }).success, "a rank here is a coded one").toBe(false);
    expect(teacherHistorySaveSchema.safeParse({ post: elsewhere("Lecturer", "2010-01-01", null, { employer: "" }) }).success).toBe(false);
    expect(teacherHistoryDecideSchema.safeParse({ what: "POST", id: "x", version: "x", confirm: false, reason: "" }).success, "no reason").toBe(false);
  });

  it("rows confirmed before the office has made the record stand in it when it is made", async () => {
    const gita = await person(s, "Gita", "FACULTY");
    await save(gita, { degree: degree("PHD", "Ph.D.", { subject: "Chemistry" }) });
    await save(gita, { post: elsewhere("Reader", "2015-07-01", "2020-06-30") });
    await decide(office, gita, "Ph.D.");
    await decide(office, gita, "Reader");
    expect(await record(gita)).toBeNull();
    expect((await of(gita)).record).toEqual({ highestQualification: "PHD", degreeSubject: "Chemistry" });
    expect(await saving(saveFacultyRecord(await as(office), typed(gita)))).toBe("teacherHistory.refuseFromConfirmed");
    expect(await saving(saveFacultyRecord(await as(office), typed(gita, { highestQualification: "PHD" })))).toBe("saved");
    expect(await record(gita)).toEqual({ highestQualification: "PHD", degreeSubject: "Chemistry", designation: "ASSISTANT_PROFESSOR", experienceBeforeYears: 5 });
  });

  it("of a teacher who has left nothing is confirmed any more, and the list leaves them out", async () => {
    const left = await person(s, "Left", "FACULTY");
    const h = await save(left, { degree: degree("PHD", "Ph.D.") });
    await db.membership.update({ where: { id: left.membershipId }, data: { leftAt: new Date("2026-12-01T00:00:00Z") } });
    expect(await saving(decideTeacherRow(await as(office), { what: "DEGREE", id: h.degrees[0]!.id, version: h.degrees[0]!.version, confirm: true, reason: "" }))).toBe("teacherHistory.refuseLeft");
    expect((await teacherHistories(await as(office))).items.map((i) => i.name)).not.toContain("ZZ Teacher Left");
  });
});

/** What the second reading found, 29 December 2026. */
describe("what a confirmation does to the record is seen, and nobody waits for ever", () => {
  it("a higher degree whose entry names no subject does not take the subject of the degree before", async () => {
    const t = await person(s, "Hari", "FACULTY");
    await saveFacultyRecord(await as(office), typed(t, { degreeSubject: "Physics" }));
    await save(t, { degree: degree("PHD", "Ph.D.", { subject: "" }) });
    await decide(office, t, "Ph.D.");
    expect(await record(t)).toMatchObject({ highestQualification: "PHD", degreeSubject: null });
    expect(await auditTeacherRecords(db, s)).toMatchObject({ found: [] });
  });

  it("where a confirmation leaves the record with less than the office had typed, the page says so and it stays", async () => {
    const t = await person(s, "Indu", "FACULTY");
    await saveFacultyRecord(await as(office), typed(t, { highestQualification: "PHD", experienceBeforeYears: 10 }));
    await save(t, { degree: degree("PG", "M.Sc.") });
    await save(t, { degree: degree("UG", "B.Sc.", { year: 2008 }) });
    await save(t, { post: elsewhere("Lecturer", "2010-07-01", "2015-06-30") });
    const press = async (name: string) => {
      const row = rowOf(await of(t, office), name);
      return decideTeacherRowAction(FORM_IDLE, form({ what: whatOf(await of(t, office), name), id: row.id, version: row.version, confirm: "1" }));
    };
    const first = await press("M.Sc.");
    expect(first).toMatchObject({ ok: true, message: "The entry is confirmed." });
    expect(first.note).toContain("The faculty record said: Ph.D. · teaching years before joining: 10. It now says:");
    expect(first.note).toContain("have them entered and confirm them before you make a return");
    expect((await press("B.Sc.")).note, "nothing changed").toBeUndefined();
    expect((await press("Lecturer")).note).toContain("teaching years before joining: 5.");
  });

  it("a confirmed entry taken away is told to the office though something else waits already", async () => {
    const t = await person(s, "Jaya", "FACULTY");
    await save(t, { degree: degree("PHD", "Ph.D.") });
    await decide(office, t, "Ph.D.");
    await save(t, { degree: degree("PG", "M.Sc.") });
    const before = (await notices(office)).length;
    const row = rowOf(await of(t), "Ph.D.");
    await save(t, { remove: { what: "DEGREE", id: row.id, version: row.version } });
    expect((await notices(office)).length).toBe(before + 1);
  });

  it("a joining day saved while an entry is being confirmed waits its turn, from either record", async () => {
    const t = await person(s, "Kiran", "FACULTY");
    await saveFacultyRecord(await as(office), typed(t));
    await db.staffRecord.upsert({ where: { membershipId: t.membershipId }, create: { schoolId: s, membershipId: t.membershipId, joinedOn: new Date("2020-07-01T00:00:00Z") }, update: { joinedOn: new Date("2020-07-01T00:00:00Z") } });
    const ctx = await as(office);
    const blank = { staffNumber: null, designation: null, qualification: null, birthdateKey: null, serviceJoinedOnKey: null, leaveDaysPerYear: null, gender: null, socialCategory: null, academicQualification: null, professionalQualification: null, appointmentType: null, appointedSubject: null };
    const forms = [() => setStaffRecord(ctx, t.membershipId, { ...blank, joinedOnKey: "2020-08-01" } as Parameters<typeof setStaffRecord>[2]), () => saveFacultyRecord(ctx, typed(t, { joinedOn: "2020-09-01" }))];
    for (const saveDay of forms) {
      let saved: Promise<string> | null = null;
      // As decideTeacherRow does: the teacher's lock first, the faculty record after it.
      const confirming = db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Membership" WHERE id = ${t.membershipId} FOR UPDATE`;
        saved = saving(saveDay());
        await new Promise((r) => setTimeout(r, 1500));
        await tx.facultyRecord.update({ where: { membershipId: t.membershipId }, data: { degreeSubject: "Physics" } });
      }, { timeout: 30_000 }).then(() => "confirmed", (e: unknown) => String(e));
      expect(await confirming).toBe("confirmed");
      expect(await saved).toBe("saved");
    }
    expect(await db.facultyRecord.findUnique({ where: { membershipId: t.membershipId }, select: { joinedOn: true } })).toEqual({ joinedOn: "2020-09-01" });
  });
});

describe("subjects and eligibility tests", () => {
  it("the teacher and the office write them once the record is there, and neither undoes the other's unseen", async () => {
    const list = (version: string, subjects: string[], more: object = {}) => ({ teaches: { version, subjects, eligibility: [{ test: "NET", subject: "Physics", year: 2011 }, { test: "GATE", subject: "Physics" }], ...more } });
    expect(await saving(save(bala, list("x", ["Thermodynamics"])))).toBe("teacherHistory.refuseNoRecord");
    const v = (await of(asha)).teachesVersion;
    const h = await save(asha, list(v, ["Mechanics", "Optics", "optics"]));
    expect(h).toMatchObject({ subjects: ["Mechanics", "Optics"], eligibility: [{ test: "NET", subject: "Physics", year: 2011 }, { test: "GATE", subject: "Physics" }] });
    expect((await db.facultyRecord.findUniqueOrThrow({ where: { membershipId: asha.membershipId } })).netSetQualified, "the returns' own answer is the office's tick").toBe(false);
    expect(await saving(save(office, list(v, ["Optics"], { membershipId: asha.membershipId })))).toBe("teacherHistory.refuseChanged");
    await save(office, list(h.teachesVersion, ["Optics"], { membershipId: asha.membershipId }));
    expect((await of(asha)).subjects).toEqual(["Optics"]);
    expect(await saving(save(bala, list("x", ["Optics"], { membershipId: asha.membershipId })))).toBe("iqac.refuseNotTeacher");
    expect(await saving(save(principal, list("x", ["Optics"], { membershipId: asha.membershipId })))).toBe("iqac.refuseNotTeacher");
  });

  it("a form refused keeps what was typed and points at the box", async () => {
    await as(asha);
    const version = (await of(asha)).teachesVersion;
    const f = { version, membershipId: asha.membershipId, subjects: "Optics\nWaves", "test.0": "", "subject.0": "", "year.0": "", "test.1": "", "subject.1": "Physics", "year.1": "" };
    expect(await saveTeachesAction(FORM_IDLE, form(f))).toMatchObject({ ok: false, field: "test.1", values: { subjects: "Optics\nWaves" } });
    expect(await saveTeachesAction(FORM_IDLE, form({ ...f, "test.1": "SET", "year.1": "2030" }))).toMatchObject({ ok: false, field: "year.1" });
    expect(await saveTeachesAction(FORM_IDLE, form({ ...f, "test.1": "SET", "year.1": "2012" }))).toMatchObject({ ok: true });
    expect(await saveTeacherDegreeAction(FORM_IDLE, form({ level: "PHD", title: "Ph.D.", subject: "", university: "", year: "2017" }))).toMatchObject({ ok: false, field: "university", values: { title: "Ph.D." } });
  });
});

describe("as each of them opens it", () => {
  const officePage = async (p: Person) => {
    await as(p);
    return draw(await FacultyRecordsPage({ searchParams: Promise.resolve({}) }));
  };
  const cardOf = (html: string, p: Person) => words(html.split(`data-testid="faculty-${p.membershipId}"`)[1]!.split('data-testid="faculty-')[0]!);

  it("the office sees what waits with its two buttons, and the confirmed answers as they stand, not as boxes to type in", async () => {
    const html = await officePage(office);
    const gita = html.split("ZZ Teacher Gita")[1]!.split('data-testid="faculty-')[0]!;
    expect(gita).not.toMatch(/<select[^>]*name="highestQualification"/);
    expect(gita).toMatch(/<select[^>]*name="designation"/);
    expect(words(gita)).toContain("From the confirmed entries below.");
    expect(words(gita)).toContain("From the confirmed entries the returns read: Ph.D. · teaching years before joining: 5.");
    const bal = cardOf(html, bala);
    expect(bal).toContain("Confirm: I have seen the paper");
    expect(bal).toContain("Engineer, ZZ Other College");
    expect(bal).toContain("Industry · 01/01/2013 to 31/12/2014");
    expect(bal).not.toContain("Add a degree");
  });

  it("the principal confirms others' and enters their own; the quality cell only reads", async () => {
    const html = await officePage(principal);
    expect(cardOf(html, principal)).toContain("Add a degree");
    expect(cardOf(html, principal)).not.toContain("Confirm: I have seen the paper");
    expect(cardOf(html, bala)).toContain("Confirm: I have seen the paper");
    const read = words(await officePage(iqac));
    expect(read).toContain("Engineer, ZZ Other College");
    expect(read).not.toMatch(/Confirm: I have seen the paper|Add a degree|Save the subjects/);
  });

  it("the teacher finds the list on their own page, before the office has made a record too", async () => {
    await as(bala);
    const page = words(draw(await FacultyProfilePage({ searchParams: Promise.resolve({}) })));
    expect(page).toContain("Add a post held elsewhere");
    expect(page).toMatch(/Nothing here is in the returns yet: the office has not made the faculty record\.|The office has not made it yet\./);
    expect(page).toContain("The subjects and tests can be written once the office has made the faculty record.");
  });

  it("the doors answer the same, and the confirm button of the page works", async () => {
    await as(bala);
    const mine = teacherHistoriesSchema.parse(await (await GET(new Request("http://localhost/api"))).json()).items[0]!;
    const row = rowOf(mine, "Engineer");
    expect((await postDecide(post({ what: "POST", id: row.id, version: row.version, confirm: true }))).status, "a teacher confirms nothing").toBe(403);
    expect((await POST(post({ degree: degree("UG", "B.E."), remove: { what: "POST", id: row.id, version: row.version } }))).status, "one change at a time").toBe(422);
    expect((await POST(post({ degree: degree("UG", "B.E.") }))).status).toBe(200);
    await as(office);
    expect(await decideTeacherRowAction(FORM_IDLE, form({ what: "POST", id: row.id, version: row.version, confirm: "0", reason: "" }))).toMatchObject({ ok: false, field: "reason" });
    expect(await decideTeacherRowAction(FORM_IDLE, form({ what: "POST", id: row.id, version: row.version, confirm: "1" }))).toMatchObject({ ok: true, message: "The entry is confirmed." });
    const logged = await db.auditLog.findMany({ where: { schoolId: s, action: { startsWith: "iqac.facultyRecord.entry" } }, select: { meta: true } });
    expect(JSON.stringify(logged)).not.toMatch(/ZZ Other|Ph\.D\.|another year/);
  });

  it("a school has none of it", async () => {
    const school = await college("School", "SCHOOL", []);
    const head = await person(school, "School office", "ADMIN");
    const refused = await saving(teacherHistories(await as(head)));
    expect(refused).not.toBe("saved");
  });
});

describe("university approvals, AICTE numbers and council registrations", () => {
  let c = "";
  let desk: Person, head: Person, cell: Person, anil: Person, bina: Person, gone: Person;
  beforeAll(async () => {
    c = await college("Approvals");
    await db.school.update({ where: { id: c }, data: { affiliatingUniversity: "ZZ Pune University" } });
    [desk, head, cell, anil, bina, gone] = [await person(c, "Cdesk", "ADMIN"), await person(c, "Chead", "PRINCIPAL"), await person(c, "Ccell", "IQAC"), await person(c, "Anil", "FACULTY"), await person(c, "Bina", "HOD"), await person(c, "Gone", "FACULTY")];
  }, 60_000);

  const approval = (more: object = {}) => ({ kind: "UNIVERSITY_APPROVAL", body: "ZZ Pune University", subject: "Physics", approvalType: "CLOCK_HOUR", number: "CCO/101", issuedOn: "2026-07-01", validUntil: "2027-02-22", ...more });
  const write = async (body: object, by = desk) => saveTeacherCredential(await as(by), teacherCredentialSaveSchema.parse(body));
  const add = (p: Person, body: object) => write({ add: { membershipId: p.membershipId, ...body } });
  const list = async (p: Person, by = desk) => (await teacherCredentials(await as(by), { membershipId: p.membershipId })).items[0]!;
  const one = async (p: Person, number: string | null) => (await list(p)).rows.find((r) => r.number === number)!;
  const named = async (p: Person, number: string | null) => ({ id: (await one(p, number)).id, version: (await one(p, number)).version });
  const letterOf = (r: { number: string | null; approvalType: string | null; issuedOn: string | null; validUntil: string | null; proposalSentOn: string | null }, more: object = {}) => ({ number: r.number, approvalType: r.approvalType, issuedOn: r.issuedOn, validUntil: r.validUntil, proposalSentOn: r.proposalSentOn, ...more });
  const correct = async (p: Person, number: string | null, more: object) => {
    const r = await one(p, number);
    return { change: { id: r.id, version: r.version, body: r.body, subject: r.subject, portalJoinedOn: r.portalJoinedOn, ...letterOf(r), ...more } };
  };
  const wipe = () => db.teacherCredential.deleteMany({ where: { schoolId: c } });
  const told = async (p: Person, titleKey: string) => db.notification.count({ where: { userId: p.userId, schoolId: c, titleKey: `teacherCredential.${titleKey}` } });

  it("who holds an approval today is counted by person, and a year's clock-hour approval is seen to end and to have ended", async () => {
    await wipe();
    const none = await teacherCredentials(await as(desk));
    expect(none.counts).toEqual({ teachers: 4, unapproved: 4, ending: 0, lapsed: 0, joiningNotEntered: 0, leavingNotEntered: 0 });
    await add(anil, approval());
    await add(bina, approval({ approvalType: "FULL", validUntil: null, number: "F/7" }));
    // 22 February 2027 is 60 days off, the next day 61; the last day itself still counts.
    expect(await one(anil, "CCO/101")).toMatchObject({ state: "ENDING", replaced: false });
    await write(await correct(anil, "CCO/101", { validUntil: "2027-02-23" }));
    expect((await one(anil, "CCO/101")).state).toBe("HOLDS");
    await write(await correct(anil, "CCO/101", { validUntil: "2026-12-24" }));
    expect(await list(anil)).toMatchObject({ approved: true, rows: [{ state: "ENDING" }] });
    await write(await correct(anil, "CCO/101", { validUntil: "2026-12-23" }));
    expect(await list(anil)).toMatchObject({ approved: false, rows: [{ state: "LAPSED" }] });
    expect((await teacherCredentials(await as(head))).counts).toEqual({ teachers: 4, unapproved: 3, ending: 0, lapsed: 1, joiningNotEntered: 0, leavingNotEntered: 0 });
  });

  it("a proposal is no approval; its answer keeps the row, and takes the place of the older letter", async () => {
    await wipe();
    await add(anil, approval({ validUntil: "2027-01-10" }));
    await add(anil, approval({ body: "zz  pune university", number: null, issuedOn: null, validUntil: null, proposalSentOn: "2026-12-01" }));
    expect(await saving(add(anil, approval({ number: null, issuedOn: null, validUntil: null, proposalSentOn: "2026-12-05" })))).toBe("teacherCredential.refuseProposed");
    const sent = await one(anil, null);
    expect(sent.state).toBe("PROPOSED");
    await write(await correct(anil, null, { number: "CCO/202", issuedOn: "2026-12-20", validUntil: "2027-12-31" }));
    const rows = (await list(anil)).rows;
    expect(rows.map((r) => [r.number, r.state, r.endedReason])).toEqual([["CCO/202", "HOLDS", null], ["CCO/101", "ENDED", "RENEWED"]]);
    expect(rows[0]).toMatchObject({ id: sent.id, proposalSentOn: "2026-12-01" });
  });

  it("a renewal closes the old one and opens the new in one step, with the same number too, and the days entered on the council's site go with it", async () => {
    await wipe();
    const card = { kind: "COUNCIL_REGISTRATION", body: "ZZ State Council", number: "R-55", validUntil: "2026-12-31", portalJoinedOn: "2020-07-10" };
    await add(anil, card);
    const old = await named(anil, "R-55");
    expect(await saving(write({ renew: { ...old, number: "R-55", validUntil: "2026-12-31" } }))).toBe("teacherCredential.refuseNotLater");
    expect(await saving(write({ renew: { ...old, number: null, proposalSentOn: "2026-12-01" } }))).toBe("teacherCredential.refuseRenewNumber");
    const renew = { renew: { ...old, number: "R-55", issuedOn: "2026-12-20", validUntil: "2031-12-31" } };
    // Pressed twice at once: one new row, and the second press is not told that something is wrong.
    expect(await Promise.all([saving(write(renew)), saving(write(renew))])).toEqual(["saved", "saved"]);
    const rows = (await list(anil)).rows;
    expect(rows.map((r) => [r.validUntil, r.state, r.portalJoinedOn])).toEqual([["2031-12-31", "HOLDS", "2020-07-10"], ["2026-12-31", "ENDED", "2020-07-10"]]);
    // The old one comes back only once the new one is closed.
    const closed = rows[1]!;
    expect(await saving(write({ reopen: { id: closed.id, version: closed.version } }))).toBe("teacherCredential.refuseReopen");
    await write({ end: { id: rows[0]!.id, version: rows[0]!.version, reason: "MISTAKE" } });
    await write({ reopen: { id: closed.id, version: closed.version } });
    expect((await one(anil, "R-55")).validUntil).toBe("2026-12-31");
    // The same where the renewed letter has a number of its own.
    await write({ renew: { ...(await named(anil, "R-55")), number: "R-56", validUntil: "2031-12-31" } });
    const before = (await list(anil)).rows.find((r) => r.number === "R-55" && r.endedReason === "RENEWED")!;
    expect(await saving(write({ reopen: { id: before.id, version: before.version } }))).toBe("teacherCredential.refuseReopen");
  });

  it("a number that may be an Aadhaar number is refused however it is typed, in the other boxes too; a council's own id of eleven or twelve digits is not", async () => {
    await wipe();
    for (const number of ["234567890123", "2345 6789 0123", "2345-6789-0123", "२३४५ ६७८९ ०१२३", "2345\u200b67890123"]) expect(await saving(add(anil, approval({ number })))).toBe("teacherCredential.refuseTwelve");
    expect(await saving(add(anil, approval({ subject: "Physics 2345 6789 0123" })))).toBe("teacherCredential.refuseTwelve");
    expect(await db.teacherCredential.count({ where: { schoolId: c } })).toBe(0);
    expect(await saving(add(anil, { kind: "AICTE_FACULTY_ID", number: "1-1234567890" }))).toBe("saved");
    expect(await one(anil, "1-1234567890")).toMatchObject({ body: "AICTE", validUntil: null, state: "HOLDS" });
    // AICTE's portal gives ids of twelve digits in all, the first a 1, as the application id of an approval letter of 13 May 2024 is.
    await wipe();
    expect(await saving(add(anil, { kind: "AICTE_FACULTY_ID", number: "1-43665373271" }))).toBe("saved");
    expect(await one(anil, "1-43665373271")).toMatchObject({ number: "1-43665373271", state: "HOLDS" });
  });

  it("what a letter cannot say is refused at its box", async () => {
    await wipe();
    const refused = async (more: object) => write({ add: { membershipId: anil.membershipId, ...approval(more) } }).then(() => null, (e: { key: string; field?: string }) => [e.key.split(".")[1], e.field]);
    expect(await refused({ approvalType: null })).toEqual(["refuseType", "approvalType"]);
    expect(await refused({ body: "" })).toEqual(["refuseBody", "body"]);
    expect(await refused({ number: " " })).toEqual(["refuseNothing", "number"]);
    expect(await refused({ number: null, proposalSentOn: "2026-12-01" })).toEqual(["refuseNumberFirst", "number"]);
    expect(await refused({ issuedOn: "2026-12-25" })).toEqual(["refuseFuture", "issuedOn"]);
    expect(await refused({ validUntil: "2026-06-30" })).toEqual(["refuseOrder", "validUntil"]);
    expect(await refused({ portalJoinedOn: "2026-07-01" })).toEqual(["refuseNotThis", "portalJoinedOn"]);
    expect(await refused({ kind: "COUNCIL_REGISTRATION" })).toEqual(["refuseNotThis", "approvalType"]);
  });

  it("the same letter sent twice is one, the same number typed otherwise is refused, and an older page does not undo a newer save", async () => {
    await wipe();
    expect(await Promise.all([saving(add(anil, approval())), saving(add(anil, approval()))])).toEqual(["saved", "saved"]);
    expect((await list(anil)).rows).toHaveLength(1);
    expect(await saving(add(anil, approval({ number: "cco/101", validUntil: "2028-01-01" })))).toBe("teacherCredential.refuseTwice");
    const older = await correct(anil, "CCO/101", { subject: "Chemistry" });
    await write(await correct(anil, "CCO/101", { validUntil: "2027-03-31" }));
    expect(await saving(write(older))).toBe("teacherHistory.refuseChanged");
    expect(await one(anil, "CCO/101")).toMatchObject({ subject: "Physics", validUntil: "2027-03-31" });
  });

  it("the office alone writes; a teacher reads their own, the principal everybody's, and another college nothing", async () => {
    await wipe();
    await add(anil, approval());
    for (const who of [anil, bina, head, cell]) expect(await saving(write({ add: { membershipId: anil.membershipId, ...approval({ number: "X" }) } }, who))).toBe("access.wrongRoleForThisAction");
    const own = await teacherCredentials(await as(anil));
    expect(own).toMatchObject({ canWrite: false, counts: null, left: [], items: [{ membershipId: anil.membershipId, rows: [{ number: "CCO/101" }] }] });
    expect(own.items).toHaveLength(1);
    expect(await saving(teacherCredentials(await as(anil), { membershipId: bina.membershipId } as never))).toBe("teacherHistory.refuseOwnOnly");
    expect(await saving(teacherCredentials(await as(cell)))).toBe("access.wrongRoleForThisAction");
    const row = await named(anil, "CCO/101");
    expect(await saving(saveTeacherCredential(await as(office), teacherCredentialSaveSchema.parse({ end: { ...row, reason: "MISTAKE" } })))).toBe("teacherCredential.refuseGone");
    expect(await saving(saveTeacherCredential(await as(office), teacherCredentialSaveSchema.parse({ add: { membershipId: anil.membershipId, ...approval() } })))).toBe("iqac.refuseNotTeacher");
    // The log names the kind and never the number.
    const lines = await db.auditLog.findMany({ where: { schoolId: c, action: { startsWith: "iqac.credential." } }, select: { meta: true, targetId: true } });
    expect(lines.length).toBeGreaterThan(0);
    expect(JSON.stringify(lines)).not.toMatch(/CCO|R-55/);
  });

  it("a teacher who is head of a department as well has one list, whichever place it is written on", async () => {
    await wipe();
    const second = await db.membership.create({ data: { userId: anil.userId, schoolId: c, role: "HOD", status: "ACTIVE", joinedAt: new Date("2022-06-15T00:00:00Z") }, select: { id: true } });
    try {
      await add(anil, approval());
      expect(await saving(add({ ...anil, membershipId: second.id }, approval({ validUntil: "2028-01-01" })))).toBe("teacherCredential.refuseTwice");
      const all = await teacherCredentials(await as(desk));
      expect(all.counts).toMatchObject({ teachers: 4, unapproved: 3, ending: 1 });
      expect(all.items.filter((p) => p.name === "ZZ Teacher Anil")).toHaveLength(1);
      // Leaving one of the two places is not leaving the college.
      await db.membership.update({ where: { id: second.id }, data: { leftAt: new Date("2026-12-01T00:00:00Z") } });
      expect((await teacherCredentials(await as(desk))).left).toEqual([]);
    } finally {
      await db.membership.delete({ where: { id: second.id } });
    }
  });

  it("whoever has left is not counted or written for, and the leaving is still entered on the council's site", async () => {
    await wipe();
    await add(gone, { kind: "AICTE_FACULTY_ID", number: "1-777" });
    await add(gone, approval());
    expect((await teacherCredentials(await as(desk))).counts).toMatchObject({ teachers: 4, joiningNotEntered: 1 });
    const id = await named(gone, "1-777");
    await db.membership.update({ where: { id: gone.membershipId }, data: { leftAt: new Date("2026-12-10T06:00:00Z") } });
    try {
      const after = await teacherCredentials(await as(desk));
      expect(after.counts).toEqual({ teachers: 3, unapproved: 3, ending: 0, lapsed: 0, joiningNotEntered: 0, leavingNotEntered: 1 });
      // The university's approval has no site to be told of.
      expect(after.left).toMatchObject([{ name: "ZZ Teacher Gone", leftOn: "2026-12-10", rows: [{ number: "1-777" }] }]);
      expect(after.left[0]!.rows).toHaveLength(1);
      expect(await saving(add(gone, approval({ number: "NEW" })))).toBe("teacherCredential.refuseLeft");
      expect(await saving(write({ end: { ...id, reason: "MISTAKE" } }))).toBe("teacherCredential.refuseLeft");
      expect(await saving(write({ leaving: { ...id, portalLeftOn: "2026-12-25" } }))).toBe("teacherCredential.refuseFuture");
      const done = await write({ leaving: { ...id, portalLeftOn: "2026-12-20" } });
      expect(done).toMatchObject({ items: [], counts: { leavingNotEntered: 0 }, left: [{ rows: [{ portalLeftOn: "2026-12-20" }] }] });
      const r = done.left[0]!.rows[0]!;
      expect((await write({ leaving: { id: r.id, version: r.version, portalLeftOn: null } })).counts).toMatchObject({ leavingNotEntered: 1 });
      // A council whose site never had the joining: the day of the leaving may be written there all the same, and taken back.
      const card = await db.teacherCredential.create({ data: { schoolId: c, membershipId: gone.membershipId, kind: "COUNCIL_REGISTRATION", body: "ZZ Council", number: "R-9", portalLeftOn: "2026-12-20" }, select: { id: true } });
      await db.teacherCredential.deleteMany({ where: { schoolId: c, number: "1-777" } });
      const shown = (await teacherCredentials(await as(desk), { membershipId: gone.membershipId })).left[0]!.rows[0]!;
      expect((await write({ leaving: { id: card.id, version: shown.version, portalLeftOn: null } })).left).toEqual([]);
    } finally {
      await db.membership.update({ where: { id: gone.membershipId }, data: { leftAt: null } });
    }
  });

  it("the teacher and the office are told 60 and 15 days before and once after, and nobody of one that is replaced or of somebody who left", async () => {
    await wipe();
    await db.notification.deleteMany({ where: { schoolId: c } });
    await add(anil, approval());
    await add(bina, approval({ number: "B/1" }));
    await add(bina, approval({ number: "B/2", approvalType: "FULL", validUntil: null }));
    await add(gone, approval({ number: "G/1" }));
    await db.membership.update({ where: { id: gone.membershipId }, data: { leftAt: new Date("2026-12-10T06:00:00Z") } });
    const morning = (day: string) => remindCredentials(new Date(`${day}T03:00:00Z`), { schoolIds: [c] });
    try {
      expect(await morning("2026-12-23"), "61 days before").toMatchObject({ rows: 0, people: 0 });
      expect(await morning("2026-12-24"), "60 days before").toMatchObject({ colleges: 1, rows: 1, people: 2 });
      expect(await morning("2026-12-25"), "told already").toMatchObject({ rows: 0 });
      expect(await morning("2027-02-07"), "15 days before").toMatchObject({ rows: 1 });
      expect(await morning("2027-02-22"), "the last day itself").toMatchObject({ rows: 0 });
      expect(await morning("2027-02-23"), "ended").toMatchObject({ rows: 1 });
      expect(await morning("2027-02-24")).toMatchObject({ rows: 0 });
      expect([await told(anil, "notifySoon"), await told(anil, "notifyEnded"), await told(desk, "notifyOffice")]).toEqual([2, 1, 3]);
      expect([await told(bina, "notifySoon"), await told(gone, "notifySoon"), await told(head, "notifyOffice")]).toEqual([0, 0, 0]);
      const words = await db.notification.findFirstOrThrow({ where: { userId: anil.userId, titleKey: "teacherCredential.notifySoon" }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, url: true } });
      expect(words).toMatchObject({ title: "ZZ Pune University: your registration or approval ends soon", url: "/faculty/profile#credentials" });
      expect(words.body).toContain("2027");
      expect(JSON.stringify(words)).not.toContain("CCO/101");
      // A last day put right is told afresh.
      await write(await correct(anil, "CCO/101", { validUntil: "2027-02-20" }));
      expect(await morning("2026-12-24")).toMatchObject({ rows: 1 });
      // One typed in long after it ended is on the page, and nobody is reminded of it.
      await write(await correct(anil, "CCO/101", { validUntil: "2026-11-20" }));
      expect(await morning("2026-12-24")).toMatchObject({ rows: 0 });
      const run = await runJob("credentials:remind", new Date("2026-12-24T03:00:00Z"), { schoolIds: [c] });
      expect(run).toBeTruthy();
      expect(JOBS["credentials:remind"]).toMatchObject({ schedule: "30 8 * * *", describeKey: "root.jobDescCredentialsRemind", narrows: ["schoolIds"] });
    } finally {
      await db.membership.update({ where: { id: gone.membershipId }, data: { leftAt: null } });
    }
  });

  it("the teacher is told once that the office has written, however many letters it types in a row", async () => {
    await wipe();
    await db.notification.deleteMany({ where: { schoolId: c } });
    await add(anil, approval());
    await add(anil, { kind: "AICTE_FACULTY_ID", number: "1-9" });
    await write(await correct(anil, "1-9", { number: "1-90" }));
    expect(await told(anil, "notifyWritten")).toBe(1);
  });

  it("the letter is taken from the office's own upload, read by the teacher and the principal, and by no colleague", async () => {
    await wipe();
    const fileId = `zz-gapteacher-letter-${STAMP}`;
    expect(await saving(add(anil, approval({ fileId })))).toBe("iqac.refuseFile");
    await db.uploadTicket.create({ data: { userId: desk.userId, fileId, mime: "application/pdf", size: 10 } });
    await add(anil, approval({ fileId }));
    expect((await one(anil, "CCO/101")).fileId).toBe(fileId);
    const may = async (p: Person) => (await authorizeFileRead(fileId, await as(p))).allowed;
    expect([await may(anil), await may(head), await may(desk), await may(bina), await may(cell)]).toEqual([true, true, true, false, false]);
    // Left alone it stays; taken away it is gone from the row.
    await write(await correct(anil, "CCO/101", { validUntil: "2027-04-01" }));
    expect((await one(anil, "CCO/101")).fileId).toBe(fileId);
    await write(await correct(anil, "CCO/101", { dropFile: true }));
    expect((await one(anil, "CCO/101")).fileId).toBeNull();
    await db.uploadTicket.deleteMany({ where: { fileId } });
  });

  it("the office's page, the principal's and the teacher's, and a refused form keeps what was typed", async () => {
    await wipe();
    await add(anil, approval({ validUntil: "2027-01-10" }));
    await add(anil, { kind: "AICTE_FACULTY_ID", number: "1-9" });
    await add(bina, approval({ approvalType: "TEMPORARY", validUntil: null, number: "T/1" }));
    const page = async (show?: string) => draw(await CredentialsPage({ searchParams: Promise.resolve(show ? { show } : {}) }));
    await as(desk);
    const html = await page();
    const text = words(html);
    expect(text).toContain("With a university's approval that holds today: 2 of 4");
    expect(text).toContain("Joinings not yet entered on AICTE's site: 1.");
    expect(text).toContain("University approval, ZZ Pune University, Physics Clock-hour approval · No. CCO/101 · letter of");
    expect(text).toContain("No last day is written, so nobody will be told when it ends.");
    expect(html).toContain('value="ZZ Pune University"');
    const only = words(await page("unapproved"));
    expect(only).toContain("ZZ Teacher Chead");
    expect(only).not.toContain("CCO/101");
    expect(words(await page("left"))).toContain("Nobody is on this list");
    await as(head);
    const read = await page();
    expect(words(read)).toContain("No. CCO/101");
    expect(read).not.toMatch(/name="number"|<form/);
    await as(anil);
    const mine = words(draw(await FacultyProfilePage({ searchParams: Promise.resolve({}) })));
    expect(mine).toContain("No. CCO/101");
    expect(mine).not.toContain("T/1");
    await as(desk);
    const typedIn = form({ membershipId: anil.membershipId, kind: "UNIVERSITY_APPROVAL", body: "ZZ Pune University", subject: "Optics", approvalType: "FULL", number: "2345 6789 0123" });
    expect(await addCredentialAction(FORM_IDLE, typedIn)).toMatchObject({ ok: false, field: "number", values: { subject: "Optics", number: "2345 6789 0123" } });
    const { id, version } = await one(anil, "CCO/101");
    expect(await renewCredentialAction(FORM_IDLE, form({ id, version, approvalType: "CLOCK_HOUR", number: "CCO/303", issuedOn: "2026-12-20", validUntil: "2027-12-31" }))).toMatchObject({ ok: true });
    expect((await list(anil)).rows.map((r) => r.number)).toEqual(["CCO/303", "1-9", "CCO/101"]);
  });

  it("the door answers whole, refuses two changes at once, and the page is in the office's and the principal's menu alone", async () => {
    await wipe();
    await as(desk);
    const added = await postCredentials(post({ add: { membershipId: anil.membershipId, ...approval() } }));
    expect(added.status).toBe(200);
    const body = teacherCredentialsSchema.parse(await added.json());
    const { id, version } = body.items[0]!.rows[0]!;
    expect((await postCredentials(post({ end: { id, version, reason: "MISTAKE" }, reopen: { id, version } }))).status).toBe(422);
    expect((await postCredentials(post({ add: { membershipId: anil.membershipId, ...approval({ validUntil: "2028-01-01" }) } }))).status).toBe(409);
    await as(head);
    expect((await postCredentials(post({ end: { id, version, reason: "MISTAKE" } }))).status).toBe(403);
    expect((await getCredentials(new Request("http://localhost/api"))).status).toBe(200);
    await as(cell);
    expect((await getCredentials(new Request("http://localhost/api"))).status).toBe(403);
    const inMenu = Object.entries(NAV).filter(([, items]) => items.some((i) => i.href === "/admin/faculty-records/credentials")).map(([r]) => r);
    expect(inMenu.sort()).toEqual(["ADMIN", "PRINCIPAL"]);
  });

  it("a large college's teachers come twenty-five to a page, the filter kept, and a link to one teacher opens the page they stand on", async () => {
    const big = await college("Large");
    const clerk = await person(big, "Clerk", "ADMIN");
    const crowd: Person[] = [];
    for (let i = 10; i < 40; i++) crowd.push(await person(big, `Row${i}`, "FACULTY"));
    await as(clerk);
    const on = async (q: { show?: string; page?: string; teacher?: string }) => {
      const html = draw(await CredentialsPage({ searchParams: Promise.resolve(q) }));
      return { html, ids: [...html.matchAll(/data-testid="teacher-([^"]+)"/g)].map((m) => m[1]!) };
    };
    const ids = crowd.map((p) => p.membershipId);
    const first = await on({ show: "unapproved" });
    expect(first.ids).toEqual(ids.slice(0, 25));
    expect(words(first.html)).toContain("Showing 1–25 of 30");
    expect(first.html).toContain('href="/admin/faculty-records/credentials?show=unapproved&amp;page=2"');
    expect((await on({ page: "2" })).ids).toEqual(ids.slice(25));
    expect((await on({ page: "99" })).ids, "past the end is the last page").toEqual(ids.slice(25));
    expect((await on({ page: "x" })).ids).toEqual(ids.slice(0, 25));
    expect((await on({ teacher: ids[27]! })).ids).toEqual(ids.slice(25));
    // A principal who teaches is sent to their own card, whichever page it is on.
    const zara = await person(big, "Zara", "PRINCIPAL");
    await saveTeacherCredential(await as(clerk), teacherCredentialSaveSchema.parse({ add: { membershipId: zara.membershipId, kind: "AICTE_FACULTY_ID", number: "1-77" } }));
    expect((await notices(zara)).map((n) => n.url)).toContain(`/admin/faculty-records/credentials?teacher=${zara.membershipId}#teacher-${zara.membershipId}`);
  });

  it("on the approvals page the menu marks that page alone, not the faculty records as well", () => {
    for (const role of ["ADMIN", "PRINCIPAL"] as const) expect(NAV[role].filter((i) => isActive("/admin/faculty-records/credentials", i)).map((i) => i.href), role).toEqual(["/admin/faculty-records/credentials"]);
  });

  it("a school, and a college without the quality cell, have none of it", async () => {
    const [school, bare] = [await college("School", "SCHOOL", []), await college("Bare", "COLLEGE", ["ACADEMICS"])];
    for (const id of [school, bare]) {
      const [clerk, teacher] = [await person(id, "Clerk", "ADMIN"), await person(id, "Teacher", id === school ? "TEACHER" : "FACULTY")];
      expect(await saving(teacherCredentials(await as(clerk)))).not.toBe("saved");
      expect(await saving(saveTeacherCredential(await as(clerk), teacherCredentialSaveSchema.parse({ add: { membershipId: teacher.membershipId, ...approval() } })))).not.toBe("saved");
      await db.teacherCredential.create({ data: { schoolId: id, membershipId: teacher.membershipId, kind: "UNIVERSITY_APPROVAL", body: "ZZ", number: "1", approvalType: "FULL", validUntil: "2027-01-08" } });
    }
    expect(await remindCredentials(new Date("2026-12-24T03:00:00Z"), { schoolIds: [school, bare] })).toMatchObject({ rows: 0, people: 0 });
  });
});

describe("RANK-10 and RANK-16: the teachers row by row, the other staff by group, and the returns side by side", () => {
  const en = translator("en", "COLLEGE");
  const compare = async (p: Person, year?: number) => returnsSideBySide(await as(p), en, "en", year);
  const NAMES = { priya: "PRINCIPAL", asha2: "FACULTY", bala2: "HOD", chitra: "FACULTY", dev: "FACULTY", esha: "FACULTY", farid: "FACULTY", gita: "FACULTY", clerk: "ADMIN", cell: "IQAC", library: "LIBRARIAN", books: "ACCOUNTS", guard: "SUPPORT", driver: "DRIVER" } as const;
  const w = {} as Record<keyof typeof NAMES, Person>;
  let c = "";
  const staffRecord = (p: Person, data: object) => db.staffRecord.create({ data: { schoolId: c, membershipId: p.membershipId, ...data } });
  const facultyRecord = (p: Person, highestQualification: string, joinedOn: string, more: object = {}) => db.facultyRecord.create({ data: { schoolId: c, membershipId: p.membershipId, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification, joinedOn, ...more } });
  const left = (p: Person, day: string) => db.membership.update({ where: { id: p.membershipId }, data: { leftAt: new Date(`${day}T06:00:00Z`) } });

  beforeAll(async () => {
    c = await college("Returns", "COLLEGE", ["IQAC", "ACADEMICS", "PLACEMENT"]);
    for (const [name, role] of Object.entries(NAMES)) w[name as keyof typeof NAMES] = await person(c, name[0]!.toUpperCase() + name.slice(1), role);
    const department = (await db.department.create({ data: { schoolId: c, code: "CHE", name: "ZZ Chemistry", hodMembershipId: w.bala2.membershipId }, select: { id: true } })).id;
    await db.departmentFaculty.createMany({ data: [w.asha2, w.dev, w.chitra].map((p) => ({ schoolId: c, departmentId: department, membershipId: p.membershipId })) });
    await staffRecord(w.asha2, { gender: "F", socialCategory: "SC", birthdate: new Date("1983-01-26T00:00:00Z"), serviceJoinedOn: new Date("2017-07-01T00:00:00Z") });
    await facultyRecord(w.asha2, "PHD", "2020-07-01", { designation: "ASSOCIATE_PROFESSOR", experienceBeforeYears: 3, degreeSubject: "Organic chemistry", selectionMode: "CAS", netSetQualified: true, eligibilityJson: JSON.stringify([{ test: "NET", year: 2009, subject: "Chemistry" }]) });
    await facultyRecord(w.bala2, "PG", "2019-07-01", { designation: "PROFESSOR" });
    await facultyRecord(w.chitra, "PG", "2024-07-01", { appointment: "VISITING" });
    await facultyRecord(w.dev, "UG", "2021-07-01");
    await facultyRecord(w.esha, "PG", "2018-07-01");
    await left(w.esha, "2025-11-15");
    await facultyRecord(w.farid, "PG", "2026-01-10");
    await facultyRecord(w.gita, "PG", "2018-07-01");
    await left(w.gita, "2025-03-01");
    await staffRecord(w.library, { gender: "F", socialCategory: "OBC", staffGroup: "B" });
    await staffRecord(w.books, { gender: "M", socialCategory: "GENERAL", staffGroup: "C", appointmentType: "CONTRACT" });
    await staffRecord(w.driver, { gender: "M", staffGroup: "C", joinedOn: new Date("2026-02-01T00:00:00Z") });

    // Four students of a degree, one of them admitted in February, two doctoral ones, and one with no seat yet.
    const programme = async (code: string, level: string, durationYears: number) => {
      const { id } = await db.programme.create({ data: { schoolId: c, departmentId: department, code, name: `ZZ ${code}`, level, durationYears, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } });
      return { id, scheme: (await db.scheme.create({ data: { schoolId: c, programmeId: id, name: `ZZ scheme ${code}`, effectiveYear: 2020 }, select: { id: true } })).id, durationYears };
    };
    const [degreeOf, doctorate] = [await programme("BSC", "UG", 3), await programme("PHD", "DOCTORATE", 3)];
    const student = async (name: string, of: typeof degreeOf | null, entryYear: number, admissionDate?: string) => {
      const p = await person(c, name, "STUDENT");
      await db.pupilRecord.create({ data: { schoolId: c, studentMembershipId: p.membershipId, gender: "F", yearOfEntry: entryYear, ...(admissionDate ? { admissionDate: new Date(`${admissionDate}T00:00:00Z`) } : {}) } });
      if (of) await db.studentProgramme.create({ data: { schoolId: c, studentMembershipId: p.membershipId, programmeId: of.id, schemeId: of.scheme, entryYear, yearOfStudy: Math.min(of.durationYears, 2027 - entryYear) } });
      return p;
    };
    const finishing = await student("Finishing", degreeOf, 2023);
    await student("Second", degreeOf, 2024);
    await student("First", degreeOf, 2025);
    await student("Late", degreeOf, 2025, "2026-02-02");
    for (const n of ["Scholar one", "Scholar two"]) await student(n, doctorate, 2025);
    await student("Seatless", null, 2025);
    const company = await db.company.create({ data: { name: `ZZ Gap teacher company ${STAMP}`, identifier: `ZZGT${STAMP}`, pointOfContact: "ZZ" }, select: { id: true } });
    companies.push(company.id);
    const drive = await db.drive.create({ data: { schoolId: c, companyId: company.id, kind: "ON_CAMPUS", title: "ZZ drive", packageMinRupees: 0, packageMaxRupees: 0, createdByUserId: w.clerk.userId }, select: { id: true } });
    await db.offer.create({ data: { schoolId: c, driveId: drive.id, studentMembershipId: finishing.membershipId, packageRupees: 500_000, kind: "JOB", byUserId: w.clerk.userId, createdAt: new Date("2025-10-10T06:00:00Z") } });
  }, 60_000);

  it("a row for each teacher of the year, those of the survey's day first, with their degree, selection and months", async () => {
    const list = await teacherList(await as(w.clerk), 2025);
    expect(list.day).toBe("2025-12-31");
    expect(list.teachers.filter((r) => r.onTheDay).map((r) => r.name).sort()).toEqual(["ZZ Teacher Asha2", "ZZ Teacher Bala2", "ZZ Teacher Chitra", "ZZ Teacher Dev", "ZZ Teacher Priya"]);
    expect(list.teachers.slice(5).map((r) => [r.name, r.joinedOn, r.leftOn, r.onTheDay]).sort(), "left before the day, joined after it; who left the year before is in no row").toEqual([["ZZ Teacher Esha", "2018-07-01", "2025-11-15", false], ["ZZ Teacher Farid", "2026-01-10", null, false]]);
    const asha = list.teachers.find((r) => r.membershipId === w.asha2.membershipId)!;
    // Three years before, and from 1 July 2020 to 31 December 2025: 36 and 66 months.
    expect(asha).toMatchObject({ sex: "F", category: "SC", bornOn: "1983-01-26", department: "ZZ Chemistry", designation: "ASSOCIATE_PROFESSOR", appointment: "REGULAR", selectionMode: "CAS", qualification: "PHD", degreeSubject: "Organic chemistry", tests: ["NET"], serviceFrom: "2017-07-01", joinedOn: "2020-07-01", leftOn: null, experienceMonths: 102, missing: [] });
    expect(list.teachers.find((r) => r.membershipId === w.priya.membershipId), "no faculty record: nothing is made up").toMatchObject({ designation: "PRINCIPAL", experienceMonths: null, missing: expect.arrayContaining(["RECORD", "SEX", "CATEGORY", "BIRTH"]) });
    expect(list.teachers.filter((r) => r.onTheDay).length, "as many as the sheet prints").toBe((await buildFiling(c, "AISHE", 2025, null)).figures.teachers);
  });

  it("the other staff by the survey's group, sex and category, as many as the sheet's one number", async () => {
    const { others } = await teacherList(await as(w.priya), 2025);
    expect(others.total).toBe((await buildFiling(c, "AISHE", 2025, null)).figures.nonTeaching);
    expect(others.rows).toEqual([
      { library: true, group: "B", category: "OBC", men: 0, women: 1, transgender: 0, sexNotSaid: 0, total: 1, onContract: 0 },
      { library: false, group: "C", category: "GENERAL", men: 1, women: 0, transgender: 0, sexNotSaid: 0, total: 1, onContract: 1 },
      { library: false, group: null, category: null, men: 0, women: 0, transgender: 0, sexNotSaid: 3, total: 3, onContract: 0 },
    ]);
    expect(others.noGroup.map((p) => p.name).sort()).toEqual(["ZZ Teacher Cell", "ZZ Teacher Clerk", "ZZ Teacher Guard"]);
  });

  it("who joins or leaves on the survey's day itself is in service on it, and a teacher who keeps the library too is one person", async () => {
    const set = (joinedOn: string, leftAt: Date | null) => Promise.all([db.facultyRecord.update({ where: { membershipId: w.farid.membershipId }, data: { joinedOn } }), db.membership.update({ where: { id: w.gita.membershipId }, data: { leftAt } })]);
    const second = await db.membership.create({ data: { userId: w.library.userId, schoolId: c, role: "FACULTY", status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
    try {
      await set("2025-12-31", new Date("2025-12-31T06:00:00Z"));
      const { teachers, others } = await teacherList(await as(w.clerk), 2025);
      const row = (p: Person) => teachers.find((r) => r.name === `ZZ Teacher ${p === w.farid ? "Farid" : p === w.gita ? "Gita" : "Library"}`)!;
      expect(row(w.farid)).toMatchObject({ onTheDay: true, joinedOn: "2025-12-31", experienceMonths: 0 });
      // From 1 July 2018 to the leaving day: seven years and a half.
      expect(row(w.gita)).toMatchObject({ onTheDay: true, leftOn: "2025-12-31", experienceMonths: 90 });
      expect(row(w.library), "the sex and the category stand on her record as librarian").toMatchObject({ onTheDay: true, sex: "F", category: "OBC" });
      expect([others.total, others.rows.some((r) => r.library)]).toEqual([4, false]);
      const { figures } = await buildFiling(c, "AISHE", 2025, null);
      expect([teachers.filter((r) => r.onTheDay).length, others.total]).toEqual([figures.teachers, figures.nonTeaching]);
      await set("2026-01-01", new Date("2025-12-30T06:00:00Z"));
      const after = (await teacherList(await as(w.clerk), 2025)).teachers;
      expect(["Farid", "Gita"].map((n) => after.find((r) => r.name === `ZZ Teacher ${n}`)!.onTheDay), "a day later, a day sooner").toEqual([false, false]);
    } finally {
      await set("2026-01-10", new Date("2025-03-01T06:00:00Z"));
      await db.membership.delete({ where: { id: second.id } });
    }
  });

  it("the files leave religion and disability blank, print no tax number and say so; the log names nobody", async () => {
    await db.facultyRecord.update({ where: { membershipId: w.asha2.membershipId }, data: { panLast4: "234F" } });
    const { csv, filename } = await teacherListFile(await as(w.clerk), 2025, "TEACHERS");
    expect(filename).toContain("2025-26");
    const lines = csv.split("\r\n");
    const head = parseCsvRecords(lines[0]!).records[0]!;
    const asha = parseCsvRecords(lines.find((l) => l.includes("Asha2"))!).records[0]!;
    const cell = (name: string) => asha[head.indexOf(name)];
    expect([cell("Gender"), cell("Date of birth"), cell("Selection mode"), cell("Religious community"), cell("Person with benchmark disability (PwBD)"), cell("In service on 31 December 2025")]).toEqual(["Female", "26-Jan-1983", "Career Advancement Scheme (CAS)", "", "", "Yes"]);
    expect(csv).not.toContain("234F");
    expect(csv).toContain("The income tax number (PAN) is left out of this file");
    expect(csv).toContain("Religious community and disability are not kept on the platform");
    await as(w.clerk);
    const response = await getListFile(new Request("http://localhost/iqac/documents/teachers?year=2025&list=others"));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Library staff,B,Other Backward Class (OBC)");
    const book = await getListFile(new Request("http://localhost/iqac/documents/teachers?year=2025&format=xlsx"));
    expect([book.status, book.headers.get("content-disposition")]).toEqual([200, expect.stringContaining(".xlsx")]);
    const logged = await db.auditLog.findMany({ where: { schoolId: c, action: "iqac.teacherList.download" }, orderBy: { createdAt: "asc" }, select: { meta: true } });
    expect(logged).toHaveLength(3);
    expect(JSON.stringify(logged)).not.toContain("Asha2");
  });

  it("the three numbers of each return are the returns' own, and the page says who is in one and not in another", async () => {
    const view = await compare(w.cell, 2025);
    const of = Object.fromEntries(view.rows.map((r) => [r.kind, [r.students?.n, r.teachers?.n, r.placed?.n]]));
    // The survey: every student of the session's courses, every teacher of its day. The yearly report: the odd semester without the doctoral ones, full-time teachers without the principal, the two who served part of the year among them. The ranking: of those, a master's at least.
    expect(of).toEqual({ AISHE: [6, 5, 1], AQAR: [4, 5, 1], NIRF: [4, 4, 1], AICTE_DISCLOSURE: [6, 7, 1], AFFILIATION_RETURN: [6, 3, undefined] });
    const [survey, ranking, disclosed] = [(await buildFiling(c, "AISHE", 2025, null)).figures, (await buildFiling(c, "NIRF", 2025, null)).figures, (await buildFiling(c, "AICTE_DISCLOSURE", 2025, null)).figures];
    expect([survey.enrolled, survey.teachers, ranking.students, ranking.faculty, disclosed.faculty]).toEqual([of.AISHE![0], of.AISHE![1], of.NIRF![0], of.NIRF![1], of.AICTE_DISCLOSURE![1]]);
    expect(view.students).toEqual(["Students in the survey alone, of levels the yearly report leaves out (Doctorate): 2.", "Students in the survey alone, not on the rolls in the odd semester: 1.", "Students in the yearly report alone, with no programme the survey lists: 1."]);
    expect(view.teachers.find((p) => p.membershipId === w.dev.membershipId)!.in, "no master's degree").not.toContain("NIRF");
    expect(view.teachers.find((p) => p.membershipId === w.chitra.membershipId)!.in, "visiting").toEqual(["AISHE", "AICTE_DISCLOSURE", "AFFILIATION_RETURN"]);
  });

  it("a year with nothing on record says so, and no return prints it as 0", async () => {
    const past = await compare(w.cell, 2005);
    for (const r of past.rows) expect([r.kind, r.students?.n ?? null, r.placed?.n ?? null]).toEqual([r.kind, null, null]);
    await as(w.cell);
    const html = draw(await ComparePage({ searchParams: Promise.resolve({ year: "2005" }) }));
    expect(html).toMatch(/data-testid="side-AISHE-students"[^>]*><p[^>]*>Not recorded</);
    expect(past.rows.find((r) => r.kind === "AFFILIATION_RETURN")!.placed, "the university does not ask it").toBeNull();
  });

  it("says when the records have changed since the last file of the year", async () => {
    const { figures } = await buildFiling(c, "AISHE", 2025, null);
    await db.collegeFiling.create({ data: { schoolId: c, kind: "AISHE", year: 2025, format: "zz", hash: "0".repeat(64), figuresJson: JSON.stringify(figures), generatedByUserId: w.clerk.userId, body: "zz" } });
    const last = async () => (await compare(w.cell, 2025)).rows.find((r) => r.kind === "AISHE")!.last;
    expect(await last()).toMatchObject({ students: 6, teachers: 5, changed: false });
    await db.membership.update({ where: { id: w.dev.membershipId }, data: { leftAt: new Date("2025-12-30T06:00:00Z") } });
    expect(await last()).toMatchObject({ teachers: 5, changed: true });
    await db.membership.update({ where: { id: w.dev.membershipId }, data: { leftAt: null } });
  });

  it("the office and the principal open the names; the quality cell the numbers alone; a teacher, a school and a year not begun nothing", async () => {
    await as(w.cell);
    const cells = words(draw(await ComparePage({ searchParams: Promise.resolve({ year: "2025" }) })));
    expect(cells).toContain("Figures side by side");
    expect(cells).toContain("so the office and the principal open it");
    const survey = async () => draw(await SurveyPage({ searchParams: Promise.resolve({ year: "2025" }) }));
    const toNames = 'href="/iqac/documents/compare?year=2025#teacher-list"';
    expect(await survey(), "no way to a list the cell may not open").not.toContain(toNames);
    expect(words(await survey())).toContain("so the office and the principal open it");
    expect(cells).not.toContain("Date of birth");
    expect((await getTeacherList(new Request("http://localhost/api"))).status).toBe(403);
    expect((await getListFile(new Request("http://localhost/x?year=2025"))).status).toBe(403);
    for (const p of [w.clerk, w.priya]) {
      await as(p);
      const html = draw(await ComparePage({ searchParams: Promise.resolve({ year: "2025" }) }));
      expect(html).toContain('href="/iqac/documents/teachers?year=2025&amp;format=xlsx"');
      expect(await survey(), "the survey's own page leads to it").toContain(toNames);
      expect(html.includes(`/admin/people?member=${w.priya.membershipId}`), "the staff record is the office's to write").toBe(p === w.clerk);
      expect((await getTeacherList(new Request("http://localhost/api?year=2025"))).status).toBe(200);
      expect((await getTeacherList(new Request("http://localhost/api?year=2027"))).status).toBe(422);
    }
    expect(words(draw(await ComparePage({ searchParams: Promise.resolve({ year: "2027" }) })))).toContain("That academic year has not begun yet.");
    expect(await saving(teacherList(await as(w.asha2)))).not.toBe("saved");
    const school = await college("Plain school", "SCHOOL", []);
    expect(await saving(teacherList(await as(await person(school, "Head", "PRINCIPAL"))))).not.toBe("saved");
  });

  it("the faculty record keeps the way of selection and the subject; a caller that does not know them undoes neither", async () => {
    const saved = async () => db.facultyRecord.findUnique({ where: { membershipId: w.bala2.membershipId }, select: { selectionMode: true, degreeSubject: true } });
    const now = { designation: "PROFESSOR", joinedOn: "2019-07-01" };
    await saveFacultyRecord(await as(w.clerk), typed(w.bala2, { ...now, selectionMode: "PROMOTION", degreeSubject: "Physical chemistry" }));
    await saveFacultyRecord(await as(w.clerk), typed(w.bala2, now));
    expect(await saved()).toEqual({ selectionMode: "PROMOTION", degreeSubject: "Physical chemistry" });
    await saveFacultyRecord(await as(w.clerk), typed(w.bala2, { ...now, highestQualification: "PHD" }));
    expect(await saved(), "the subject was of the degree before").toEqual({ selectionMode: "PROMOTION", degreeSubject: null });
    expect(facultyRecordSaveSchema.safeParse({ ...typed(w.bala2, now), selectionMode: "FAVOUR" }).success).toBe(false);

    // The subject of a degree the office has confirmed is not typed over.
    const degree = await db.teacherDegree.create({ data: { schoolId: c, membershipId: w.bala2.membershipId, level: "PHD", title: "Ph.D.", subject: "Nuclear chemistry", university: "ZZ University", year: 2010, confirmedByUserId: w.clerk.userId, confirmedAt: new Date("2026-12-01T06:00:00Z") }, select: { id: true } });
    expect(await saving(saveFacultyRecord(await as(w.clerk), typed(w.bala2, { ...now, highestQualification: "PHD", degreeSubject: "Botany" })))).toBe("teacherHistory.refuseFromConfirmed");
    await saveFacultyRecord(await as(w.clerk), typed(w.bala2, { ...now, highestQualification: "PHD" }));
    expect(await saved()).toEqual({ selectionMode: "PROMOTION", degreeSubject: "Nuclear chemistry" });
    await db.teacherDegree.delete({ where: { id: degree.id } });

    // The office reads both in its form, the teacher on their own page.
    await as(w.clerk);
    const form = draw(await FacultyRecordsPage({ searchParams: Promise.resolve({}) }));
    expect(form.slice(form.indexOf(`faculty-${w.bala2.membershipId}`))).toMatch(/<option value="PROMOTION" selected="">/);
    expect(await myFacultyProfile(await as(w.asha2))).toMatchObject({ selectionMode: "CAS", degreeSubject: "Organic chemistry" });
    expect(words(draw(await TeacherResearch({ role: "FACULTY", back: "/faculty/research" })))).toContain("Selected by: Career Advancement Scheme (CAS)");
  });

  it("the survey's group is set for staff who do not teach, at a college alone, and stays where a caller does not send it", async () => {
    const blank = { staffNumber: null, designation: null, qualification: null, joinedOnKey: null, birthdateKey: null, serviceJoinedOnKey: null, leaveDaysPerYear: null, gender: null, socialCategory: null, academicQualification: null, professionalQualification: null, appointmentType: null, appointedSubject: null };
    const set = async (by: Person, p: Person, more: object) => setStaffRecord(await as(by), p.membershipId, { ...blank, ...more } as Parameters<typeof setStaffRecord>[2]);
    expect(await set(w.clerk, w.guard, { staffGroup: "D" })).toMatchObject({ ok: true });
    expect(await set(w.clerk, w.guard, { designation: null })).toMatchObject({ ok: true });
    expect((await db.staffRecord.findUnique({ where: { membershipId: w.guard.membershipId } }))!.staffGroup).toBe("D");
    expect(await set(w.clerk, w.guard, { staffGroup: "E" })).toMatchObject({ ok: false, errorKey: "staff.badCode" });
    expect(await set(w.clerk, w.dev, { staffGroup: "A" })).toMatchObject({ ok: false, errorKey: "staff.badCode" });
    const school = await college("Group school", "SCHOOL", []);
    const [clerk, guard] = [await person(school, "Clerk", "ADMIN"), await person(school, "Guard", "SUPPORT")];
    expect(await set(clerk, guard, { staffGroup: "D" })).toMatchObject({ ok: false, errorKey: "staff.badCode" });
  });
});

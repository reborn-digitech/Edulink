/**
 * CATEGORY AND SEAT FOR STUDENTS WHO ARE ALREADY HERE (RANK-02, RANK-03, ADMIT-09; 23 December 2026). The yearly raise
 * names who has no enrolment; the office gives them one, one by one, for many, or from a sheet; a caste is kept beside a
 * management seat's fee; and the record holds the college's own list, the student's phone and email.
 *
 * ZZ colleges and one ZZ school of this suite's own, removed by id in afterAll.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { recordChangeFileSchema, pupilRecordSaveSchema, pupilRecordViewSchema, raiseDemandsResultSchema, type PlacingResult, type SocialCategory } from "@edulink/contracts";
import { AccessError } from "@/lib/access-error";
import { NEVER_DOORS } from "@/lib/assistant/doors";
import { raiseDemands } from "@/lib/college-fees";
import { leaveCollege } from "@/lib/college-records";
import { personExport } from "@/lib/person-export";
import { pupilRecordFor, savePupilRecord } from "@/lib/pupil-records";
import { decideRecordChange, fileRecordChange } from "@/lib/record-changes";
import { copyPreviousRecord, recordCopyPreview } from "@/lib/record-copy";
import { translator } from "@/lib/i18n/dictionary";
import { RuleRefusal } from "@/lib/rule-refusal";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");

vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("@/lib/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/" }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/components/ui/toast")>()), useToast: () => ({ toast() {} }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));

type Page = (p: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
/** A page as it is sent to the reader, by the name of its file. */
async function drawn(path: string, searchParams: Record<string, string> = {}): Promise<string> {
  const page = (await import(/* @vite-ignore */ path)) as { default: Page };
  return renderToStaticMarkup(await page.default({ searchParams: Promise.resolve(searchParams) })).replace(/&#x27;/g, "'");
}

const db = new PrismaClient();
// Asked for by a name in a variable, so that the cases that need no new file still run on the code of the commit before.
const LIBRARY = "@/lib/college-placing";
const placing = () => import(/* @vite-ignore */ LIBRARY) as Promise<typeof import("@/lib/college-placing")>;

const STAMP = Date.now();
const MAIL = (who: string) => `zz-gapplacing-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];
const R = (rupees: number) => rupees * 100;

async function as(who: string, at: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[at]!, role: role as "ADMIN" });
  return (await getSession()) as ActiveContext;
}
const office = () => as("office", "college", "ADMIN");
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "went through";
  } catch (e) {
    return e instanceof AccessError || e instanceof RuleRefusal ? e.key : String(e);
  }
}

type New = { programme?: string; entry?: number; year?: number; enrolled?: { category: string; quota: string }; category?: string | null; at?: string };
let made = 0;
/** Students with an account, a membership and a seat in a programme, enrolled only where the line says so; their membership ids. */
async function students(lines: New[]): Promise<string[]> {
  const people = lines.map((l) => ({ ...l, at: l.at ?? "college", n: ++made })).map((l) => ({ ...l, user: `zzgpu${l.n}x${STAMP}`, member: `czzgapplacingm${String(l.n).padStart(5, "0")}x${STAMP}`, code: `ZZGP${l.n}X${STAMP}` }));
  await db.user.createMany({ data: people.map((p) => ({ id: p.user, name: `ZZ Gap placing ${String(p.n).padStart(5, "0")}`, email: MAIL(p.user), prefs: "{}", isMinor: false, birthdate: new Date("2006-01-01T00:00:00Z") })) });
  users.push(...people.map((p) => p.user));
  await db.membership.createMany({ data: people.map((p) => ({ id: p.member, userId: p.user, schoolId: ids[p.at]!, role: "STUDENT", status: "ACTIVE", studentCode: p.code, joinedAt: new Date("2025-06-15T00:00:00Z") })) });
  const seated = people.filter((p) => p.programme);
  await db.studentProgramme.createMany({ data: seated.map((p) => ({ schoolId: ids[p.at]!, studentMembershipId: p.member, programmeId: ids[p.programme!]!, schemeId: ids[`${p.programme}Scheme`]!, entryYear: p.entry ?? 2025, yearOfStudy: p.year ?? 2, semester: 3 })) });
  await db.programmeEnrolment.createMany({ data: people.filter((p) => p.enrolled).map((p) => ({ schoolId: ids[p.at]!, studentMembershipId: p.member, programmeId: ids[p.programme!]!, yearOfEntry: p.entry ?? 2025, ...p.enrolled! })) });
  await db.pupilRecord.createMany({ data: people.filter((p) => p.category !== undefined).map((p) => ({ schoolId: ids[p.at]!, studentMembershipId: p.member, category: p.category })) });
  return people.map((p) => p.member);
}
const codeOf = (member: string) => `ZZGP${Number(member.slice(14, 19))}X${STAMP}`;
const enrolmentOf = (studentMembershipId: string) => db.programmeEnrolment.findMany({ where: { studentMembershipId }, select: { programmeId: true, yearOfEntry: true, category: true, quota: true, seatKind: true, seatShare: true, status: true, placedAt: true } });
const categoryOf = async (studentMembershipId: string) => (await db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { category: true } }))?.category ?? null;
const counts = (r: PlacingResult) => ({ placed: r.placed, changed: r.changed, unchanged: r.unchanged, refused: r.refused.length });
const logged = async (action: string) => (await db.auditLog.findMany({ where: { schoolId: { in: schools }, action }, select: { targetId: true, meta: true } }));

beforeAll(async () => {
  const school = async (tag: string, data: Record<string, unknown>) => {
    const row = await db.school.create({ data: { name: `ZZ Gap placing ${tag} ${STAMP}`, slug: `zz-gap-placing-${tag}-${STAMP}`, code: `ZZGP${tag[0]!.toUpperCase()}${STAMP}`, contactEmail: MAIL(tag), timezone: "Asia/Kolkata", isTestFixture: true, ...data }, select: { id: true } });
    schools.push(row.id);
    ids[tag] = row.id;
  };
  await school("college", { kind: "COLLEGE", region: "Maharashtra" });
  await school("elsewhere", { kind: "COLLEGE", region: "Karnataka" });
  await school("blank", { kind: "COLLEGE", region: null });
  await school("school", { kind: "SCHOOL", region: "Maharashtra" });
  await db.schoolModule.createMany({ data: ["college", "elsewhere", "blank"].map((at) => ({ schoolId: ids[at]!, module: "ACADEMICS" })) });
  const person = async (who: string, name: string) => {
    ids[who] = (await db.user.create({ data: { name: `ZZ Gap placing ${name}`, email: MAIL(who), prefs: "{}" }, select: { id: true } })).id;
    users.push(ids[who]!);
  };
  await person("office", "office");
  await person("head", "head");
  for (const at of ["college", "elsewhere", "blank", "school"]) await db.membership.create({ data: { userId: ids.office!, schoolId: ids[at]!, role: "ADMIN", status: "ACTIVE" } });
  await db.membership.create({ data: { userId: ids.head!, schoolId: ids.college!, role: "PRINCIPAL", status: "ACTIVE" } });
  for (const at of ["college", "elsewhere", "blank"]) {
    const year = await db.academicYear.create({ data: { schoolId: ids[at]!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } });
    ids[`${at}Year`] = year.id;
    const dept = await db.department.create({ data: { schoolId: ids[at]!, code: "ZZ", name: "ZZ Gap placing department" }, select: { id: true } });
    for (const code of at === "college" ? ["BIG", "FEES", "OTHER"] : ["ONE"]) {
      const key = at === "college" ? code : `${at}${code}`;
      ids[key] = (await db.programme.create({ data: { schoolId: ids[at]!, departmentId: dept.id, code: `ZZ${code}`, name: `ZZ Gap placing ${code}`, level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
      ids[`${key}Scheme`] = (await db.scheme.create({ data: { schoolId: ids[at]!, programmeId: ids[key]!, name: "ZZ scheme", effectiveYear: 2025 }, select: { id: true } })).id;
    }
  }
  const head = await db.feeHead.create({ data: { schoolId: ids.college!, name: "ZZ Tuition", code: "TUI", kind: "TUITION" }, select: { id: true } });
  for (const [category, rupees] of [["OPEN", 1_00_000], ["SC", 10_000], ["MANAGEMENT", 2_50_000]] as const) {
    const s = await db.feeStructure.create({ data: { schoolId: ids.college!, academicYearId: ids.collegeYear!, name: `ZZ ${category}`, publishedAt: new Date(), programmeId: ids.FEES!, yearOfStudy: 2, category }, select: { id: true } });
    ids[`fee${category}`] = s.id;
    const term = await db.feeInstalment.create({ data: { schoolId: ids.college!, structureId: s.id, label: "ZZ Term 1", sortOrder: 0, dueDate: new Date("2026-07-15T00:00:00Z") }, select: { id: true } });
    await db.feeLine.create({ data: { schoolId: ids.college!, instalmentId: term.id, headId: head.id, amountPaise: R(rupees) } });
  }
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("RANK-03: a college joins with 900 students and admits 300 through the platform", () => {
  let joined: string[] = [];
  it("the raise reports 1,200 students and names the 900 who are still to be placed", async () => {
    await students(Array.from({ length: 300 }, () => ({ programme: "BIG", entry: 2026, year: 1, enrolled: { category: "OPEN", quota: "CAP" } })));
    joined = await students(Array.from({ length: 900 }, () => ({ programme: "BIG" })));
    const r = raiseDemandsResultSchema.parse(await raiseDemands(await office(), { programmeId: ids.BIG! }));
    expect({ students: r.students, notPlaced: r.notPlaced?.length }).toEqual({ students: 1200, notPlaced: 900 });
    expect(new Set(r.notPlaced!.map((s) => s.studentMembershipId))).toEqual(new Set(joined));
  }, 240_000);

  it("the fee structures page names them and leads the office to the list, which opens on the running year with what is missing", async () => {
    await office();
    const fees = await drawn("@/app/(app)/accounts/structures/page");
    expect(fees).toContain(t("collegeOffice.notPlacedTitle", { n: 900 }));
    expect(fees).toContain('href="/admin/academics/placing"');
    const list = await drawn("@/app/(app)/admin/academics/placing/page");
    expect(list).toContain(t("collegeOffice.placingCounts", { students: 1200, noEnrolment: 900, noCategory: 1200, noSeatKind: 1200, differs: 0 }));
    expect(list).toContain(t("collegeOffice.placingNotEnrolled"));
    expect(list).toContain("/api/v1/academics/placing/sheet?year=2026");
    expect(list).toContain('type="checkbox"');
    // The head reads the same list with nothing to tick.
    await as("head", "college", "PRINCIPAL");
    expect(await drawn("@/app/(app)/admin/academics/placing/page")).not.toContain('type="checkbox"');
  });

  it("the list shows the running year first, and the sheet, filled in and pasted back, enrols all 900 and leaves nobody out", async () => {
    const { placingDesk, placingSheet, placeFromSheet } = await placing();
    const ctx = await office();
    const before = await placingDesk(ctx, { programmeId: ids.BIG! });
    expect(before.year).toBe(2026);
    expect(before.counts).toMatchObject({ students: 1200, noEnrolment: 900, noCategory: 1200, noSeatKind: 1200 });
    expect(before.total).toBe(1200);

    const sheet = await placingSheet(ctx, { programmeId: ids.BIG! });
    const [code, , , , , category, seat, , round] = sheet.headers as [string, string, string, string, string, string, string, string, string];
    const mine = new Set(joined.map(codeOf));
    const rows = sheet.rows.filter((r) => mine.has(r[code]!)).map((r, i) => ({ ...r, [category]: i % 3 ? "General" : "SC", [seat]: "OPEN", [round]: "CAP" }));
    expect(rows).toHaveLength(900);
    const text = [sheet.headers.join("\t"), ...rows.map((r) => sheet.headers.map((h) => (r as Record<string, string>)[h] ?? "").join("\t"))].join("\n");

    const shown = await placeFromSheet(ctx, { text, preview: true });
    expect({ ...counts(shown), preview: shown.preview }).toEqual({ placed: 900, changed: 0, unchanged: 0, refused: 0, preview: true });
    expect(await db.programmeEnrolment.count({ where: { schoolId: ids.college!, programmeId: ids.BIG! } })).toBe(300);

    expect(counts(await placeFromSheet(ctx, { text }))).toEqual({ placed: 900, changed: 0, unchanged: 0, refused: 0 });
    expect(await db.programmeEnrolment.count({ where: { schoolId: ids.college!, programmeId: ids.BIG!, status: "ACTIVE" } })).toBe(1200);
    expect(await db.programmeEnrolment.groupBy({ by: ["category"], where: { studentMembershipId: { in: joined } }, _count: true, orderBy: { category: "asc" } })).toEqual([{ category: "OPEN", _count: 600 }, { category: "SC", _count: 300 }]);
    // The same sheet again is what is on record already.
    expect(counts(await placeFromSheet(ctx, { text }))).toEqual({ placed: 0, changed: 0, unchanged: 900, refused: 0 });
    const r = await raiseDemands(ctx, { programmeId: ids.BIG! });
    expect({ students: r.students, notPlaced: r.notPlaced }).toEqual({ students: 1200, notPlaced: [] });
  }, 300_000);

  it("a graduate among them is a completed enrolment when they leave", async () => {
    await leaveCollege(await office(), joined[0]!, { leftOn: "2026-12-01", reason: "GRADUATED" });
    expect(await enrolmentOf(joined[0]!)).toMatchObject([{ status: "COMPLETED", yearOfEntry: 2025 }]);
  });

  it("one whose enrolment the college closed is not named as still to be placed", async () => {
    const [closed] = await students([{ programme: "OTHER", enrolled: { category: "OPEN", quota: "CAP" } }]);
    await db.programmeEnrolment.updateMany({ where: { studentMembershipId: closed }, data: { status: "CANCELLED" } });
    expect((await raiseDemands(await office(), { programmeId: ids.OTHER! })).notPlaced).toEqual([]);
  });
});

describe("RANK-02: the caste stays on the record beside the seat's fee", () => {
  it("a Scheduled Caste student on a management seat: the fee is the management seat's 2,50,000, shown before it is saved, and the record says Scheduled Caste; on an open seat it is their own group's 10,000", async () => {
    const { placeStudents } = await placing();
    const [management, open] = (await students([{ programme: "FEES" }, { programme: "FEES" }])) as [string, string];
    const ctx = await office();
    const ask = { students: [{ studentMembershipId: management, socialCategory: "SC" as const, seatKind: "MANAGEMENT" as const }] };
    const shown = await placeStudents(ctx, { ...ask, preview: true });
    expect(shown.lines).toMatchObject([{ changes: ["ENROLMENT", "CATEGORY"], socialCategory: "SC", seatKind: "MANAGEMENT", feeGroup: "MANAGEMENT", feeName: "ZZ MANAGEMENT", feePaise: R(2_50_000), feeStays: false }]);
    expect(await enrolmentOf(management)).toEqual([]);
    await placeStudents(ctx, ask);
    expect(await enrolmentOf(management)).toMatchObject([{ programmeId: ids.FEES, yearOfEntry: 2025, category: "MANAGEMENT", quota: "MANAGEMENT", seatKind: "MANAGEMENT", status: "ACTIVE" }]);
    expect(await categoryOf(management)).toBe("SC");
    const own = await placeStudents(ctx, { students: [{ studentMembershipId: open, socialCategory: "SC", seatKind: "OPEN", quota: "CAP" }] });
    expect(own.lines).toMatchObject([{ feeGroup: "SC", feePaise: R(10_000) }]);
    await raiseDemands(ctx, { programmeId: ids.FEES! });
    const asked = await db.feeDemand.findMany({ where: { studentMembershipId: { in: [management, open] } }, orderBy: { netPaise: "asc" }, select: { netPaise: true } });
    expect(asked.map((d) => d.netPaise)).toEqual([R(10_000), R(2_50_000)]);
  });

  it("a student enrolled under the old word: the category and the seat are filled in, the fee group and the fee stay, and the one who differed leaves that list", async () => {
    const { placingDesk, placeStudents } = await placing();
    const [m] = (await students([{ programme: "FEES", enrolled: { category: "OPEN", quota: "CAP" }, category: "SC" }])) as [string];
    const ctx = await office();
    const differing = async () => (await placingDesk(ctx, { programmeId: ids.FEES!, show: "DIFFERS" })).rows.map((r) => r.studentMembershipId);
    expect(await differing()).toContain(m);
    const r = await placeStudents(ctx, { students: [{ studentMembershipId: m, seatKind: "OPEN", seatShare: "DEFENCE" }] });
    expect(r.lines).toMatchObject([{ changes: ["SEAT"], feeGroup: "OPEN", feePaise: R(1_00_000) }]);
    expect(await enrolmentOf(m)).toMatchObject([{ category: "OPEN", quota: "CAP", seatKind: "OPEN", seatShare: "DEFENCE" }]);
    expect(await categoryOf(m)).toBe("SC");
    expect(await differing()).not.toContain(m);
  });

  it("a fee already asked this year on another structure stays, and is said to stay", async () => {
    const { placeStudents } = await placing();
    const [m] = (await students([{ programme: "FEES" }])) as [string];
    await db.studentFeePlan.create({ data: { schoolId: ids.college!, studentMembershipId: m, structureId: ids.feeOPEN!, academicYearId: ids.collegeYear! } });
    const ctx = await office();
    const r = await placeStudents(ctx, { students: [{ studentMembershipId: m, socialCategory: "SC", seatKind: "SC", quota: "CAP" }] });
    expect(r.lines).toMatchObject([{ feeGroup: "SC", feeName: "ZZ OPEN", feeStays: true }]);
    await raiseDemands(ctx, { programmeId: ids.FEES! });
    expect((await db.studentFeePlan.findMany({ where: { studentMembershipId: m }, select: { structureId: true } }))).toEqual([{ structureId: ids.feeOPEN }]);
  });
});

describe("what is asked, refused and left alone", () => {
  it("the same press again changes nothing, and of two at one moment one enrolment stands and nobody meets a raw error", async () => {
    const { placeStudents } = await placing();
    const [m] = (await students([{ programme: "FEES" }])) as [string];
    const ctx = await office();
    const ask = { students: [{ studentMembershipId: m, socialCategory: "OBC" as const, seatKind: "OBC" as const, quota: "INSTITUTE" as const }] };
    const both = await Promise.all([1, 2].map(async () => refusal(placeStudents(ctx, ask))));
    for (const word of both) expect(["went through", "collegeOffice.refuseEnrolledAlready"]).toContain(word);
    expect(both).toContain("went through");
    expect(counts(await placeStudents(ctx, ask))).toEqual({ placed: 0, changed: 0, unchanged: 1, refused: 0 });
    expect(await enrolmentOf(m)).toHaveLength(1);
  });

  it("a second enrolment in one programme is refused in words", async () => {
    const { createEnrolment } = await import("@/lib/programme-enrolment");
    const [m] = (await students([{ programme: "FEES", enrolled: { category: "OPEN", quota: "CAP" } }])) as [string];
    const again = db.$transaction((tx) => createEnrolment(tx as unknown as Parameters<typeof createEnrolment>[0], { schoolId: ids.college!, studentMembershipId: m, programmeId: ids.FEES!, yearOfEntry: 2025, round: null, category: "SC", seatKind: "SC", seatShare: null }));
    expect(await refusal(again)).toBe("collegeOffice.refuseEnrolledAlready");
  });

  it("for several at once blanks are filled and an answer that stands is refused by name; alone it is corrected, and the fee group stays", async () => {
    const { placeStudents } = await placing();
    const [a, b] = (await students([{ programme: "FEES", enrolled: { category: "SC", quota: "CAP" }, category: "SC" }, { programme: "FEES", enrolled: { category: "OBC", quota: "CAP" } }])) as [string, string];
    const ctx = await office();
    const r = await placeStudents(ctx, { students: [a, b].map((studentMembershipId) => ({ studentMembershipId, socialCategory: "OBC" as const })) });
    expect({ ...counts(r), who: r.refused[0]?.studentMembershipId }).toEqual({ placed: 0, changed: 1, unchanged: 0, refused: 1, who: a });
    expect([await categoryOf(a), await categoryOf(b)]).toEqual(["SC", "OBC"]);
    await placeStudents(ctx, { students: [{ studentMembershipId: a, socialCategory: "ST" }] });
    expect([await categoryOf(a), (await enrolmentOf(a))[0]!.category]).toEqual(["ST", "SC"]);
  });

  it("the programme and the year must be the academic seat's; the round is asked; a student with no seat, and one who has left, is not enrolled", async () => {
    const { placeStudents } = await placing();
    const [m, seatless, gone] = (await students([{ programme: "FEES" }, {}, { programme: "FEES" }])) as [string, string, string];
    await db.membership.update({ where: { id: gone }, data: { leftAt: new Date("2026-09-01T06:00:00Z") } });
    const ctx = await office();
    const one = (studentMembershipId: string, more: object = {}) => refusal(placeStudents(ctx, { students: [{ studentMembershipId, socialCategory: "GENERAL", seatKind: "OPEN", quota: "CAP", ...more }] }));
    expect(await one(m, { programmeId: ids.OTHER })).toBe("collegeOffice.refusePlacingProgramme");
    expect(await one(m, { yearOfEntry: 2024 })).toBe("collegeOffice.refusePlacingYear");
    expect(await one(m, { quota: undefined })).toBe("collegeOffice.refuseRoundFirst");
    expect(await one(m, { socialCategory: undefined })).toBe("collegeOffice.refuseCategoryFirst");
    expect(await one(seatless)).toBe("collegeOffice.refusePlacingSeatFirst");
    expect(await one(gone)).toBe("collegeOffice.refusePlacingLeft");
    // A return for the year they were here still counts them by category.
    expect(await one(gone, { seatKind: undefined })).toBe("went through");
    expect(await one(m)).toBe("went through");
  });

  it("the list is the State's own; with no State it is asked for; another college's student is not found; the head reads and does not write; a school has no such door", async () => {
    const { placingDesk, placeStudents } = await placing();
    const [here] = (await students([{ programme: "FEES" }])) as [string];
    const [there] = (await students([{ at: "elsewhere", programme: "elsewhereONE" }])) as [string];
    const [blank] = (await students([{ at: "blank", programme: "blankONE" }])) as [string];
    const elsewhere = await as("office", "elsewhere", "ADMIN");
    const desk = await placingDesk(elsewhere, {});
    expect(desk.categories).toEqual(["GENERAL", "EWS", "SC", "ST", "OBC"]);
    expect(desk.seatKinds).not.toContain("SEBC");
    const say = (studentMembershipId: string, socialCategory: SocialCategory) => ({ students: [{ studentMembershipId, socialCategory }] });
    expect(await refusal(placeStudents(elsewhere, say(there, "NT_B")))).toBe("collegeOffice.refuseCategoryOfState");
    expect(await refusal(placeStudents(elsewhere, say(there, "SC")))).toBe("went through");
    expect(await refusal(placeStudents(elsewhere, say(here, "SC")))).toBe("collegeOffice.notFound");
    const unsaid = await as("office", "blank", "ADMIN");
    expect((await placingDesk(unsaid, {})).categories).toBeNull();
    expect(await refusal(placeStudents(unsaid, say(blank, "SC")))).toBe("collegeOffice.stateFirst");
    const head = await as("head", "college", "PRINCIPAL");
    expect((await placingDesk(head, { programmeId: ids.FEES! })).rows.length).toBeGreaterThan(0);
    expect(await refusal(placeStudents(head, say(here, "SC")))).toBe("access.wrongRoleForThisAction");
    expect(await refusal(placingDesk(await as("office", "school", "ADMIN"), {}))).not.toBe("went through");
  });

  it("a sheet's bad lines are refused by their number and the rest is written; the CET Cell's words are read; a blank cell and an answer that stands are left alone", async () => {
    const { placeFromSheet } = await placing();
    const [a, b, c, d] = (await students([{ programme: "FEES" }, { programme: "FEES" }, { programme: "FEES", enrolled: { category: "SC", quota: "CAP" }, category: "SC" }, { programme: "FEES", enrolled: { category: "OPEN", quota: "CAP" } }])) as [string, string, string, string];
    const line = (code: string, cells: string[]) => [code, "ZZ", "ZZFEES", "2025", "", ...cells].join(",");
    const text = [
      "Student code,Name,Programme,Year of entry,Fee group,Social category,Kind of seat,Set aside for,Who gave the seat",
      line(codeOf(a), ["NT 2 (NT-C)", "LNT2S", "", "CAP"]),
      line(codeOf(b), ["Martian", "OPEN", "", "CAP"]),
      line("ZZNOBODY", ["SC", "SC", "", "CAP"]),
      line(codeOf(c), ["OBC", "", "", ""]),
      line(codeOf(d), ["", "", "", ""]),
      line(codeOf(a), ["SC", "SC", "", "CAP"]),
    ].join("\n");
    const r = await placeFromSheet(await office(), { text });
    expect(counts(r)).toEqual({ placed: 1, changed: 0, unchanged: 1, refused: 4 });
    expect(r.refused.map((x) => x.line)).toEqual([3, 4, 5, 7]);
    expect(await enrolmentOf(a)).toMatchObject([{ category: "VJNT", quota: "CAP", seatKind: "NT_C", seatShare: "WOMEN" }]);
    expect([await categoryOf(a), await categoryOf(b), await categoryOf(c), await categoryOf(d)]).toEqual(["NT_C", null, "SC", null]);
    expect(await enrolmentOf(b)).toEqual([]);
  });

  it("a bare NT typed on the sheet is refused where the record does not say it already: it names none of the three groups", async () => {
    const { placeFromSheet } = await placing();
    const [blank, old] = (await students([{ programme: "FEES", enrolled: { category: "VJNT", quota: "CAP" } }, { programme: "FEES", enrolled: { category: "VJNT", quota: "CAP" }, category: "NT" }])) as [string, string];
    const r = await placeFromSheet(await office(), { text: [blank, old].map((m) => [codeOf(m), "ZZ", "ZZFEES", "2025", "", "NT", "", "", ""].join(",")).join("\n") });
    expect({ ...counts(r), who: r.refused[0]?.reason }).toEqual({ placed: 0, changed: 0, unchanged: 1, refused: 1, who: t("collegeOffice.sheetCategory", { word: "NT" }) });
    expect([await categoryOf(blank), await categoryOf(old)]).toEqual([null, "NT"]);
  });

  it("who gave the seat, entered wrong, is corrected for one student alone; for several it is left alone, and where a round says it nothing is asked", async () => {
    const { placingDesk, placeStudents } = await placing();
    const [m, admitted] = (await students([{ programme: "OTHER" }, { programme: "OTHER", enrolled: { category: "SC", quota: "CAP" }, category: "SC" }])) as [string, string];
    const round = await db.admissionRound.create({ data: { schoolId: ids.college!, programmeId: ids.OTHER!, intakeYear: 2025, kind: "CAP_1", name: "ZZ round", opensAt: new Date("2025-06-01T00:00:00Z"), closesAt: new Date("2025-06-30T00:00:00Z") }, select: { id: true } });
    await db.programmeEnrolment.updateMany({ where: { studentMembershipId: admitted }, data: { roundId: round.id } });
    const ctx = await office();
    const say = (studentMembershipId: string, quota: "CAP" | "INSTITUTE") => ({ studentMembershipId, socialCategory: "SC" as const, seatKind: "SC" as const, quota });
    await placeStudents(ctx, { students: [say(m, "INSTITUTE")] });
    expect(await enrolmentOf(m)).toMatchObject([{ quota: "INSTITUTE", seatKind: "SC" }]);
    expect(counts(await placeStudents(ctx, { students: [say(m, "CAP"), say(admitted, "INSTITUTE")] }))).toEqual({ placed: 0, changed: 1, unchanged: 1, refused: 0 });
    expect([(await enrolmentOf(m))[0]!.quota, (await enrolmentOf(admitted))[0]!.quota]).toEqual(["INSTITUTE", "CAP"]);
    expect(counts(await placeStudents(ctx, { students: [say(m, "CAP")] }))).toEqual({ placed: 0, changed: 1, unchanged: 0, refused: 0 });
    expect(await enrolmentOf(m)).toMatchObject([{ quota: "CAP", seatKind: "SC", category: "SC" }]);
    expect(counts(await placeStudents(ctx, { students: [say(m, "CAP")] }))).toEqual({ placed: 0, changed: 0, unchanged: 1, refused: 0 });
    const rows = (await placingDesk(ctx, { programmeId: ids.OTHER!, show: "ALL" })).rows;
    expect([m, admitted].map((id) => rows.find((r) => r.studentMembershipId === id)?.quotaOfRound)).toEqual([false, true]);
  });

  it("a fee asked before the enrolment and on the right structure is brought up to date by the next raise, as everybody's is", async () => {
    const { placeStudents } = await placing();
    const [m] = (await students([{ programme: "FEES" }])) as [string];
    await db.studentFeePlan.create({ data: { schoolId: ids.college!, studentMembershipId: m, structureId: ids.feeSC!, academicYearId: ids.collegeYear! } });
    const ctx = await office();
    const r = await placeStudents(ctx, { students: [{ studentMembershipId: m, socialCategory: "SC", seatKind: "SC", quota: "CAP" }] });
    expect(r.lines).toMatchObject([{ feeName: "ZZ SC", feeStays: false }]);
    await raiseDemands(ctx, { programmeId: ids.FEES! });
    expect((await db.feeDemand.findMany({ where: { studentMembershipId: m }, select: { netPaise: true } })).map((d) => d.netPaise)).toEqual([R(10_000)]);
  });

  it("the log says that something was filled in and never what; the assistant is given neither door", async () => {
    const rows = await logged("academics.placing");
    expect(rows.length).toBeGreaterThan(900);
    expect(new Set(rows.flatMap((r) => (JSON.parse(r.meta) as { changed: string[] }).changed))).toEqual(new Set(["enrolment", "category", "seat"]));
    for (const path of ["/api/v1/academics/placing", "/api/v1/academics/placing/sheet"]) expect(NEVER_DOORS.some((d) => d.path.test(path))).toBe(true);
  });
});

describe("LEAVING-4: a student who left and is back on the roll", () => {
  /** Left on 1 September by the office's own step, and taken back as an intake, an invitation or an admission does it. */
  async function returned(line: New): Promise<string> {
    const { closeLeavingRecord } = await import("@/lib/school-record");
    const [m] = (await students([line])) as [string];
    await leaveCollege(await office(), m, { leftOn: "2026-09-01", reason: "LEFT" });
    await closeLeavingRecord(db as never, ids.college!, m, "READMITTED");
    await db.membership.update({ where: { id: m }, data: { leftAt: null } });
    return m;
  }

  it("is named among those no fee can be asked of, is on the list with the reason, and one press opens the enrolment on the fee group it had", async () => {
    const { placeStudents, placingDesk } = await placing();
    const m = await returned({ programme: "FEES", enrolled: { category: "SC", quota: "CAP" }, category: "SC" });
    await db.programmeEnrolment.updateMany({ where: { studentMembershipId: m }, data: { seatKind: "OPEN" } });
    const ctx = await office();
    expect((await raiseDemands(ctx, { programmeId: ids.FEES! })).notPlaced.map((s) => s.studentMembershipId)).toContain(m);
    const row = async () => (await placingDesk(ctx, { programmeId: ids.FEES!, show: "ALL", q: codeOf(m) })).rows[0]!;
    expect(await row()).toMatchObject({ enrolled: false, back: true, left: false, feeGroup: "SC", missing: ["ENROLMENT"] });
    expect(await drawn("@/app/(app)/admin/academics/placing/page", { programmeId: ids.FEES!, q: codeOf(m) })).toContain("Left and is back. No fee is asked until they are enrolled again.");
    // Shown first, and nothing is written by the showing.
    const wanted = { students: [{ studentMembershipId: m, socialCategory: "SC" as const, seatKind: "OPEN" as const }] };
    const shown = await placeStudents(ctx, { ...wanted, preview: true });
    expect([counts(shown), shown.lines[0]]).toMatchObject([{ placed: 1, changed: 0, unchanged: 0, refused: 0 }, { changes: ["ENROLMENT"], feeGroup: "SC", feePaise: R(10_000) }]);
    expect((await enrolmentOf(m))[0]!.status).toBe("LEFT");
    expect(counts(await placeStudents(ctx, wanted))).toMatchObject({ placed: 1, refused: 0 });
    expect(await enrolmentOf(m)).toMatchObject([{ status: "ACTIVE", category: "SC", quota: "CAP", yearOfEntry: 2025, seatKind: "OPEN" }]);
    expect(await row()).toMatchObject({ enrolled: true, missing: [] });
    const raised = await raiseDemands(ctx, { programmeId: ids.FEES! });
    expect(raised.notPlaced.map((s) => s.studentMembershipId)).not.toContain(m);
    expect((await db.feeDemand.findMany({ where: { studentMembershipId: m }, select: { netPaise: true } })).map((d) => d.netPaise)).toEqual([R(10_000)]);
    expect(counts(await placeStudents(ctx, wanted))).toEqual({ placed: 0, changed: 0, unchanged: 1, refused: 0 });
  });

  it("a sheet sent back as it was downloaded opens nothing; a student who has left stays closed, and so does one with a programme running", async () => {
    const { placeFromSheet, placeStudents, placingSheet } = await placing();
    const m = await returned({ programme: "FEES", enrolled: { category: "OPEN", quota: "CAP" }, category: "GENERAL" });
    await db.programmeEnrolment.updateMany({ where: { studentMembershipId: m }, data: { seatKind: "OPEN" } });
    const ctx = await office();
    const sheet = await placingSheet(ctx, { programmeId: ids.FEES!, q: codeOf(m) });
    expect(sheet.rows).toHaveLength(1);
    const text = [sheet.headers, ...sheet.rows.map((r) => sheet.headers.map((h) => r[h]!))].map((cells) => cells.join("\t")).join("\n");
    expect(counts(await placeFromSheet(ctx, { text }))).toEqual({ placed: 0, changed: 0, unchanged: 1, refused: 0 });
    expect((await enrolmentOf(m))[0]!.status).toBe("LEFT");
    await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: m, programmeId: ids.OTHER!, yearOfEntry: 2026, category: "OPEN", quota: "CAP" } });
    const said = { students: [{ studentMembershipId: m, seatKind: "OPEN" as const }] };
    expect(counts(await placeStudents(ctx, said))).toMatchObject({ placed: 0 });
    await db.programmeEnrolment.deleteMany({ where: { studentMembershipId: m, programmeId: ids.OTHER } });
    await db.membership.update({ where: { id: m }, data: { leftAt: new Date("2026-10-01T06:00:00Z") } });
    expect(counts(await placeStudents(ctx, said))).toMatchObject({ placed: 0 });
    expect((await enrolmentOf(m)).map((e) => e.status)).toEqual(["LEFT"]);
  });
});

describe("a fee group the office filled in wrongly", () => {
  it("follows the corrected category where the office asks for it, one student alone, with the other fee shown first; this year's fee moves at the next raise", async () => {
    const { placeStudents, placingDesk } = await placing();
    const [m, other] = (await students([{ programme: "FEES" }, { programme: "FEES" }])) as [string, string];
    const ctx = await office();
    await placeStudents(ctx, { students: [m, other].map((studentMembershipId) => ({ studentMembershipId, socialCategory: "GENERAL" as const, seatKind: "OPEN" as const, quota: "CAP" as const })) });
    await raiseDemands(ctx, { programmeId: ids.FEES! });
    const asked = async () => (await db.feeDemand.findMany({ where: { studentMembershipId: m }, select: { netPaise: true } })).map((d) => d.netPaise);
    expect(await asked()).toEqual([R(1_00_000)]);
    expect((await placingDesk(ctx, { programmeId: ids.FEES!, show: "ALL", q: codeOf(m) })).rows[0]).toMatchObject({ enrolled: true, feeGroupOpen: true });
    // The category alone corrected leaves the fee group, as before.
    const right = { studentMembershipId: m, socialCategory: "SC" as const, seatKind: "OPEN" as const };
    const plain = await placeStudents(ctx, { students: [right], preview: true });
    expect(plain.lines[0]).toMatchObject({ changes: ["CATEGORY"], feeGroup: "OPEN" });
    // For two at once it is refused by name.
    const two = await placeStudents(ctx, { students: [{ studentMembershipId: m, seatKind: "OPEN", feeGroupToo: true }, { studentMembershipId: other, seatKind: "OPEN", feeGroupToo: true }] });
    expect(counts(two)).toMatchObject({ changed: 0, refused: 2 });
    const shown = await placeStudents(ctx, { students: [{ ...right, feeGroupToo: true }], preview: true });
    expect(shown.lines[0]).toMatchObject({ changes: ["CATEGORY", "FEE_GROUP"], feeGroup: "SC", feePaise: R(10_000), feeMoves: true });
    expect((await enrolmentOf(m))[0]!.category).toBe("OPEN");
    await placeStudents(ctx, { students: [{ ...right, feeGroupToo: true }] });
    expect([await categoryOf(m), (await enrolmentOf(m))[0]!.category]).toEqual(["SC", "SC"]);
    await raiseDemands(ctx, { programmeId: ids.FEES! });
    expect(await asked()).toEqual([R(10_000)]);
    expect((await logged("academics.placing")).filter((l) => l.targetId === m).map((l) => JSON.parse(l.meta).changed)).toContainEqual(["category", "feeGroup"]);
  });

  it("the fee a student was offered with an application stays: refused in words, and not offered on the list", async () => {
    const { placeStudents, placingDesk } = await placing();
    const [m] = (await students([{ programme: "FEES", enrolled: { category: "OPEN", quota: "CAP" }, category: "GENERAL" }])) as [string];
    const round = await db.admissionRound.create({ data: { schoolId: ids.college!, intakeYear: 2025, kind: "MERIT", name: "ZZ Gap placing merit", opensAt: new Date("2025-06-01T00:00:00Z"), closesAt: new Date("2025-07-01T00:00:00Z") }, select: { id: true } });
    await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId: round.id, programmeId: ids.FEES!, number: 9001, applicantName: "ZZ Gap Applicant", category: "OPEN", quota: "CAP", status: "ADMITTED", admittedMembershipId: m } as never });
    const ctx = await office();
    expect((await placingDesk(ctx, { programmeId: ids.FEES!, show: "ALL", q: codeOf(m) })).rows[0]).not.toHaveProperty("feeGroupOpen");
    expect(await refusal(placeStudents(ctx, { students: [{ studentMembershipId: m, socialCategory: "SC", seatKind: "OPEN", feeGroupToo: true }] }))).toBe("collegeOffice.refuseFeeGroupOffered");
    expect([await categoryOf(m), (await enrolmentOf(m))[0]!.category]).toEqual(["GENERAL", "OPEN"]);
  });
});

describe("ADMIT-09: the record holds the college's own category, the student's phone and email", () => {
  it("the office picks from the college's list; an old phone that sends the record back clears nothing; EWS has one answer", async () => {
    const [m] = (await students([{ programme: "FEES", enrolled: { category: "OPEN", quota: "CAP" } }])) as [string];
    const ctx = await office();
    const save = (body: object) => savePupilRecord(ctx, m, pupilRecordSaveSchema.parse(body));
    const view = pupilRecordViewSchema.parse(await save({ fatherName: "ZZ Father", socialCategory: "SEBC", studentPhone: "98765 43210", studentEmail: "zz.student@test.invalid" }));
    expect(view.record).toMatchObject({ category: "SEBC", studentEmail: "zz.student@test.invalid" });
    expect(view.record?.studentPhone).toMatch(/9876543210$/);
    expect(view.missingForFiling).not.toContain("category");
    expect(view.collegeCategories).toContain("NT_D");
    // The door a phone in use posts to: its whole record back, with the category it was shown.
    const { POST } = await import("@/app/api/v1/office/pupil-records/[membershipId]/route");
    const sent = await POST(new Request("http://zz.test/api/v1/office/pupil-records/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fatherName: "ZZ Father two", category: "SEBC" }) }), { params: Promise.resolve({ membershipId: m }) });
    expect(sent.status).toBe(200);
    expect(await db.pupilRecord.findUnique({ where: { studentMembershipId: m }, select: { fatherName: true, category: true, studentEmail: true } })).toEqual({ fatherName: "ZZ Father two", category: "SEBC", studentEmail: "zz.student@test.invalid" });
    await save({ socialCategory: "EWS" });
    expect(await db.pupilRecord.findUnique({ where: { studentMembershipId: m }, select: { category: true, ews: true } })).toEqual({ category: "EWS", ews: true });
    expect(await refusal(save({ ews: "no" }))).toBe("collegeOffice.refuseEwsNo");
    expect(await refusal(save({ studentPhone: "ring me" }))).toBe("pupilRecord.phoneNotANumber");
    const elsewhere = (await students([{ at: "elsewhere", programme: "elsewhereONE" }])) as [string];
    expect(await refusal(savePupilRecord(await as("office", "elsewhere", "ADMIN"), elsewhere[0], { socialCategory: "VJ" }))).toBe("collegeOffice.refuseCategoryOfState");
  });

  it("the student reads their own phone, takes seat, share, phone and email with their data, and asks for a category; phone and email are refused by name", async () => {
    const [m] = (await students([{ programme: "FEES" }])) as [string];
    const { placeStudents } = await placing();
    await placeStudents(await office(), { students: [{ studentMembershipId: m, socialCategory: "OBC", seatKind: "OPEN", seatShare: "ORPHAN", quota: "CAP" }] });
    await savePupilRecord(await office(), m, { studentPhone: "9876543211", studentEmail: "zz.own@test.invalid" });
    ids.self = `zzgpu${Number(m.slice(14, 19))}x${STAMP}`;
    const self = await as("self", "college", "STUDENT");
    expect((await pupilRecordFor(self, m)).record).toMatchObject({ studentEmail: "zz.own@test.invalid", category: "OBC" });
    const { document } = await personExport(self as Parameters<typeof personExport>[0]);
    expect(document.enrolments).toMatchObject([{ programme: "ZZ Gap placing FEES", yearOfEntry: 2025, seatKind: "OPEN", seatShare: "ORPHAN" }]);
    expect(document.record).toMatchObject({ record: { studentEmail: "zz.own@test.invalid" } });
    const ask = (changes: object) => fileRecordChange(self, m, recordChangeFileSchema.parse({ changes, reason: "ZZ it is wrong" }));
    expect(await refusal(ask({ studentPhone: "9876543212" }))).toBe("recordChanges.refuseOwnContact");
    expect(await refusal(ask({ city: "Pune", studentEmail: "zz@test.invalid" }))).toBe("recordChanges.refuseOwnContact");
    const asked = await ask({ socialCategory: "SEBC" });
    expect(asked.changes).toMatchObject([{ field: "category", from: "OBC", to: "SEBC" }]);
    await decideRecordChange(await office(), asked.id, { approve: true });
    expect(await categoryOf(m)).toBe("SEBC");
  });

  it("the copy from a previous place: a college takes its own list's code, and a school leaves out one that it does not have", async () => {
    const [before] = (await students([{ at: "college", programme: "OTHER", category: "SEBC" }])) as [string];
    const { userId } = await db.membership.findUniqueOrThrow({ where: { id: before }, select: { userId: true } });
    await db.membership.update({ where: { id: before }, data: { leftAt: new Date("2026-05-31T06:00:00Z") } });
    await db.schoolRecord.create({ data: { schoolId: ids.college!, studentUserId: userId, studentMembershipId: before, schoolName: "ZZ Gap placing before", reason: "TRANSFERRED", joinedAt: new Date("2025-06-15T00:00:00Z"), leftAt: new Date("2026-05-31T06:00:00Z") } });
    const next = async (at: string) => (await db.membership.create({ data: { userId, schoolId: ids[at]!, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
    const [toSchool, toCollege] = [await next("school"), await next("elsewhere")];
    await db.school.update({ where: { id: ids.elsewhere }, data: { region: "Maharashtra" } });
    try {
      expect((await recordCopyPreview(await as("office", "school", "ADMIN"), toSchool))?.lines).toEqual([]);
      const there = await as("office", "elsewhere", "ADMIN");
      expect((await recordCopyPreview(there, toCollege))?.lines).toMatchObject([{ field: "category", value: "SEBC", blankHere: true }]);
      expect((await copyPreviousRecord(there, toCollege)).copied).toEqual(["category"]);
      expect(await categoryOf(toCollege)).toBe("SEBC");
    } finally {
      await db.school.update({ where: { id: ids.elsewhere }, data: { region: "Karnataka" } });
    }
  });

  it("a school keeps its seven codes and holds none of the college's facts", async () => {
    const [m] = (await students([{ at: "school" }])) as [string];
    const ctx = await as("office", "school", "ADMIN");
    const view = await savePupilRecord(ctx, m, { category: "NT", ews: "no", socialCategory: "SEBC", studentPhone: "9876543210", studentEmail: "zz@test.invalid" });
    expect(view.record).toMatchObject({ category: "NT", ews: "no" });
    expect(view.record).not.toHaveProperty("studentPhone");
    expect(view).not.toHaveProperty("collegeCategories");
    expect(await db.pupilRecord.findUnique({ where: { studentMembershipId: m }, select: { category: true, studentPhone: true, studentEmail: true } })).toEqual({ category: "NT", studentPhone: null, studentEmail: null });
  });
});

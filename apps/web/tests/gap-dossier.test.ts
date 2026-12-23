/**
 * The engineering accreditation report as a working paper, and its doors (the piece "dossier", 24 December 2026; the
 * paper's cases 14, 15 as far as saving goes, 16 and 20): who may read and write which report, what a set-up and a typed
 * figure are refused for, that a sent report is read-only, that two people's saves both stand, that nothing open is
 * counted as nought, and that all the figures leave out is said in words.
 *
 * Two scratch ZZ colleges of this suite's own, removed after by the ids collected here. The report's year is 2024-25,
 * over whatever the day the suite runs. The seats' answers are stood in for: a letter's number where LETTERS names the
 * course and the year, else the number typed on the course.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { NBA_COLLEGE_SCOPE, NBA_COMPARISONS, NBA_FORMATS, NBA_FORMAT_FILES, NBA_ITEMS, councilOverviewSchema, councilViewSchema, nbaFiguresSaveSchema, nbaReportOpen, nbaSetUpSaveSchema, nbaTableHash, type CouncilView, type NbaFormat, type NbaReportItem } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { councilOverview, councilView, saveWorksheet, withOpenReturn } from "@/lib/council-filings";
import { nbaReportView, saveNbaFigures, saveNbaSetUp } from "@/lib/nba-report";
import { GET, POST } from "@/app/api/v1/iqac/council/nba/route";
import { POST as SETUP } from "@/app/api/v1/iqac/council/nba/set-up/route";
import { POST as FIGURES } from "@/app/api/v1/iqac/council/nba/figures/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const letters = vi.hoisted(() => new Map<string, number>());
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/approval-seats", async (original) => ({
  ...(await original<typeof import("@/lib/approval-seats")>()),
  approvedSeats: async () => (p: { id: string; intake: number }, year: number) => {
    const seats = letters.get(`${p.id}|${year}`);
    return { seats: seats ?? p.intake, letter: null, letterOn: null, typed: false, from: seats === undefined ? "typed" : "letter", approvalId: null, body: null, missing: seats === undefined ? ["AICTE"] : [] };
  },
}));

const db = new PrismaClient();
const STAMP = Date.now();
const YEAR = 2024;
const schools: string[] = [];
const users: string[] = [];
/** The first item of Criterion 1 the department judges, and the most it brings. */
const ONE = NBA_ITEMS.TIER2_2025.find((i) => i.code.startsWith("1.") && i.markedBy === "JUDGED")!;
const id = () => `zzgds${randomUUID().replaceAll("-", "").slice(0, 20)}`;
const at = (day: string) => new Date(`${day}T09:00:00.000Z`);

type Person = { user: string; membership: string; school: string; role: string };
type Course = { id: string; scheme: string };
const c = { school: "", other: "", mech: "", civil: "", be: {} as Course, mtech: {} as Course, bca: {} as Course, dip: {} as Course, civ: {} as Course, foreign: {} as Course, foreignDept: "" };
const P: Record<string, Person> = {};
const T: Record<string, string> = {};

async function college(name: string): Promise<string> {
  const slug = `zz-gap-dossier-${name.toLowerCase()}-${STAMP}`;
  const s = await db.school.create({ data: { name: `ZZ Gap dossier ${name} ${STAMP}`, slug, code: `ZDS${name.slice(0, 1)}${String(STAMP).slice(-6)}`, contactEmail: `${slug}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
async function person(school: string, role: string, name: string, leftOn?: string): Promise<Person> {
  const p = { user: id(), membership: id(), school, role };
  users.push(p.user);
  await db.user.create({ data: { id: p.user, name: `ZZ ${name}`, email: `${p.user}@test.invalid`, prefs: "{}" } });
  await db.membership.create({ data: { id: p.membership, userId: p.user, schoolId: school, role: role as never, status: "ACTIVE", leftAt: leftOn ? at(leftOn) : null } });
  return p;
}
async function programme(schoolId: string, departmentId: string, code: string, level: string, durationYears: number, intake: number): Promise<Course> {
  const p = await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ ${code}`, level, durationYears, intake, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } });
  const s = await db.scheme.create({ data: { schoolId, programmeId: p.id, name: `ZZ scheme ${code}`, effectiveYear: 2018 }, select: { id: true } });
  return { id: p.id, scheme: s.id };
}
async function student(p: Course, entryYear: number, name: string, o: { kind?: string | null; seatKind?: string | null } = {}): Promise<void> {
  const m = (await person(c.school, "STUDENT", name)).membership;
  await db.studentProgramme.create({ data: { schoolId: c.school, studentMembershipId: m, programmeId: p.id, schemeId: p.scheme, entryYear, entryKind: o.kind === undefined ? "FIRST_YEAR" : o.kind } });
  await db.programmeEnrolment.create({ data: { schoolId: c.school, studentMembershipId: m, programmeId: p.id, yearOfEntry: entryYear, category: "OPEN", quota: "CAP", seatKind: o.seatKind === undefined ? "OPEN" : o.seatKind, status: "ACTIVE" } });
}
async function teacher(name: string, o: { joinedOn?: string | null; leftOn?: string; designation?: string; master?: boolean | null; appointment?: string } = {}): Promise<string> {
  const { membership } = await person(c.school, "FACULTY", name, o.leftOn);
  await db.facultyRecord.create({ data: { schoolId: c.school, membershipId: membership, designation: o.designation ?? "ASSISTANT_PROFESSOR", appointment: o.appointment ?? "REGULAR", highestQualification: "PG", masterInEngineering: o.master === undefined ? true : o.master, joinedOn: o.joinedOn === undefined ? "2015-07-01" : o.joinedOn, departmentId: c.mech } });
  return membership;
}

async function as(who: string): Promise<ActiveContext> {
  const p = P[who]!;
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  return (await getSession())!;
}
/** What a call was refused with, by its key; "done" when it was not. */
const refusal = async (run: Promise<unknown>): Promise<string> => run.then(() => "done", (e: { key?: string; status?: number; message: string }) => e.key ?? e.message);
const view = async (who: string, programmeId: string, year = YEAR) => councilViewSchema.parse(await nbaReportView(await as(who), { programmeId, year }));
const answers = (items: { code: string; score?: number | null; note?: string }[], o: { programmeId?: string; year?: number } = {}) => ({ year: o.year ?? YEAR, departmentId: null, programmeId: o.programmeId ?? c.be.id, items: items.map((i) => ({ code: i.code, answer: null, score: i.score ?? null, note: i.note ?? "" })) });
const setUp = async (who: string, o: Partial<Parameters<typeof saveNbaSetUp>[1]> = {}) => saveNbaSetUp(await as(who), nbaSetUpSaveSchema.parse({ programmeId: c.be.id, year: YEAR, format: "TIER2_2025", ...o }));
const figures = async (who: string, xs: { item: string; figure: string; year: number; value: number | null; programmeId?: string }[], programmeId = c.be.id) => saveNbaFigures(await as(who), nbaFiguresSaveSchema.parse({ programmeId, year: YEAR, figures: xs }));
const item = (v: CouncilView, code: string): NbaReportItem => v.report!.items.find((i) => i.code === code)!;
const said = (v: CouncilView) => v.report!.said.map((l) => l.text).join("\n");
const missing = (v: CouncilView) => v.missing!.map((l) => l.text).join("\n");
const row = (scopeKey = c.be.id, year = YEAR) => db.nbaReport.findFirst({ where: { schoolId: c.school, year, scopeKey } });
const call = (path: string, body?: unknown) => new Request(`http://localhost/api/v1/iqac/council/nba${path}`, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeAll(async () => {
  c.school = await college("Main");
  c.other = await college("Other");
  for (const [who, role] of [["iqac", "IQAC"], ["admin", "ADMIN"], ["principal", "PRINCIPAL"], ["head", "HOD"], ["civilHead", "HOD"], ["faculty", "FACULTY"]] as const) P[who] = await person(c.school, role, who);
  P.stranger = await person(c.other, "IQAC", "stranger");
  c.mech = (await db.department.create({ data: { schoolId: c.school, code: "MECH", name: "ZZ Mechanical", hodMembershipId: P.head!.membership }, select: { id: true } })).id;
  c.civil = (await db.department.create({ data: { schoolId: c.school, code: "CIV", name: "ZZ Civil", hodMembershipId: P.civilHead!.membership }, select: { id: true } })).id;
  c.foreignDept = (await db.department.create({ data: { schoolId: c.other, code: "MECH", name: "ZZ Mechanical of another" }, select: { id: true } })).id;
  c.be = await programme(c.school, c.mech, "BE", "UG", 4, 120);
  c.mtech = await programme(c.school, c.mech, "MTECH", "PG", 2, 30);
  c.bca = await programme(c.school, c.mech, "BCA", "UG", 3, 60);
  c.dip = await programme(c.school, c.mech, "DIP", "DIPLOMA", 3, 60);
  c.civ = await programme(c.school, c.civil, "BECIV", "UG", 4, 60);
  c.foreign = await programme(c.other, c.foreignDept, "BE", "UG", 4, 60);
  // The college keeps its records here from 2023-24.
  for (const y of [2023, 2024, 2025]) await db.academicTerm.create({ data: { schoolId: c.school, name: `ZZ ${y}`, academicYear: `${y}–${String(y + 1).slice(2)}`, startsOn: `${y}-07-15`, endsOn: `${y + 1}-05-31`, registrationOpensOn: `${y}-07-15`, registrationClosesOn: `${y}-07-15` } });
  for (const y of [2020, 2021, 2022, 2023]) letters.set(`${c.be.id}|${y}`, 60);
  for (let i = 0; i < 40; i += 1) await student(c.be, 2023, `Entrant ${i}`);
  await student(c.be, 2024, "Known");
  await student(c.be, 2024, "No way of entry", { kind: null });
  await student(c.be, 2024, "No kind of seat", { seatKind: null });
  await student(c.bca, 2023, "Of the BCA");
  T.whole = await teacher("Whole");
  T.late = await teacher("Late", { joinedOn: "2024-10-01" });
  T.left = await teacher("Left early", { leftOn: "2025-01-15" });
  T.undated = await teacher("Undated", { joinedOn: null, master: null });
  T.visiting = await teacher("Visiting", { appointment: "VISITING" });
  T.first = await teacher("Of the first year");
}, 240_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    for (const s of schools) await db.school.delete({ where: { id: s } });
  }
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  await db.$disconnect();
}, 120_000);

/** Runs something as if a person had compared every file of these formats, and puts the record back. */
async function compared<X>(formats: readonly NbaFormat[], run: () => Promise<X>): Promise<X> {
  for (const f of formats) for (const key of NBA_FORMAT_FILES[f]) NBA_COMPARISONS[f][key] = { file: "zz.pdf", sha256: "0".repeat(64), day: "2026-12-24", by: "ZZ", tableHash: nbaTableHash(f) };
  try {
    return await run();
  } finally {
    for (const f of formats) for (const key of NBA_FORMAT_FILES[f]) NBA_COMPARISONS[f][key] = null;
  }
}
async function ordinary<X>(run: () => Promise<X>): Promise<X> {
  await db.school.update({ where: { id: c.school }, data: { isTestFixture: false } });
  try {
    return await run();
  } finally {
    await db.school.update({ where: { id: c.school }, data: { isTestFixture: true } });
  }
}

describe("the gate", () => {
  it("a college that is not a sample one is on the former format, and no door knows of the new one", async () => {
    await ordinary(async () => {
      const overview = councilOverviewSchema.parse(await councilOverview(await as("iqac")));
      expect(overview.nbaProgrammes).toBeUndefined();
      const old = await councilView(await as("head"), "NBA_SAR", { year: YEAR });
      expect(old).toMatchObject({ departmentId: c.mech, canEdit: true });
      expect(old.report).toBeUndefined();
      for (const asked of [c.be.id, NBA_COLLEGE_SCOPE, c.dip.id, "nothing"]) expect(await refusal(view("iqac", asked))).toBe("iqac.refuseNoItem");
      expect(await refusal(setUp("iqac"))).toBe("iqac.refuseNoItem");
      expect(await refusal(figures("iqac", [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 10 }]))).toBe("iqac.refuseNoItem");
      expect(await refusal(saveWorksheet(await as("iqac"), "NBA_SAR", answers([{ code: ONE.code, score: 1 }])))).toBe("iqac.refuseNoItem");
      // The former worksheet is still written.
      expect(await refusal(saveWorksheet(await as("head"), "NBA_SAR", { year: 2019, departmentId: null, items: [{ code: old.items.find((i) => !i.computed)!.code, answer: null, score: 1, note: "As before" }] }))).toBe("done");
    });
    expect(await row()).toBeNull();
  });

  it("a format compared by a person opens to every college, one format at a time, and the former is closed when both are", async () => {
    await ordinary(async () => {
      await compared(["TIER1_2024"], async () => {
        expect((await view("iqac", c.be.id)).report).toMatchObject({ formatChoices: ["TIER1_2024"] });
        expect(await refusal(setUp("iqac"))).toBe("nbaReport.refuseFormatShut");
        expect((await councilView(await as("head"), "NBA_SAR", { year: YEAR })).canEdit).toBe(true);
      });
      await compared(NBA_FORMATS, async () => {
        const former = await councilView(await as("head"), "NBA_SAR", { year: YEAR });
        expect(former.canEdit).toBe(false);
        expect(await refusal(saveWorksheet(await as("head"), "NBA_SAR", { year: YEAR, departmentId: null, items: [{ code: former.items.find((i) => !i.computed)!.code, answer: null, score: 1, note: "" }] }))).toBe("councilFilings.refuseFormer");
      });
    });
    expect(NBA_FORMATS.some(nbaReportOpen)).toBe(false);
  });

  it("a demonstration college is known by its people's address, and by nothing its office can set", async () => {
    await ordinary(async () => {
      const user = P.principal!.user;
      const before = await db.user.findUniqueOrThrow({ where: { id: user }, select: { email: true, emailVerifiedAt: true } });
      try {
        await db.user.update({ where: { id: user }, data: { email: `zz-gds-${STAMP}@demo.relay.test`, emailVerifiedAt: null } });
        expect(await refusal(view("iqac", c.be.id))).toBe("iqac.refuseNoItem");
        await db.user.update({ where: { id: user }, data: { emailVerifiedAt: new Date() } });
        expect((await view("iqac", c.be.id)).report!.compared).toBe(false);
      } finally {
        await db.user.update({ where: { id: user }, data: before });
      }
    });
  });
});

describe("before it is set up", () => {
  it("the overview names each programme, and says why a diploma or a master's has no report (case 16)", async () => {
    const none = "The Board has a separate format for this programme. Shalaghar does not hold it yet, so no report is made here.";
    const all = councilOverviewSchema.parse(await councilOverview(await as("iqac"))).nbaProgrammes!;
    expect(Object.fromEntries(all.map((p) => [p.code, p.none]))).toEqual({ BE: null, BCA: null, BECIV: null, MTECH: none, DIP: none });
    expect((await councilOverview(await as("civilHead"))).nbaProgrammes!.map((p) => p.code)).toEqual(["BECIV"]);
    for (const run of [() => view("head", c.dip.id), () => view("iqac", c.mtech.id), () => setUp("iqac", { programmeId: c.dip.id })]) expect(await refusal(run())).toBe("nbaReport.refuseNoFormat");
  });

  it("with no year asked it is the year of a report going in today", async () => {
    const v = councilViewSchema.parse(await nbaReportView(await as("iqac"), { programmeId: c.be.id }));
    expect(v.year).toBe(v.report!.suggestedYear);
    expect(v.report!.years).toEqual([]);
  });

  it("what is shown is suggested, the format is the coordinator's to choose, and nothing is written", async () => {
    const v = await view("head", c.be.id);
    expect(v).toMatchObject({ canEdit: false, format: null, items: [], total: null, updatedAt: null });
    expect(v.report).toMatchObject({ setUpDone: false, canSetUp: false, suggestedFormat: null, formatChoices: ["TIER1_2024", "TIER2_2025"] });
    // A BCA cannot be told from a B.E. by the records: it is suggested, and taken off by the coordinator.
    expect([...v.report!.setUp.engineeringProgrammeIds].sort()).toEqual([c.be.id, c.mtech.id, c.bca.id].sort());
    expect(missing(v)).toContain("The report is not set up yet.");
    expect(missing(v)).toContain("No letter of autonomy with its first session is on file");
    expect(await refusal(saveWorksheet(await as("head"), "NBA_SAR", answers([{ code: ONE.code, score: 5 }])))).toBe("nbaReport.refuseNotSetUp");
    expect(await refusal(figures("head", [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 10 }]))).toBe("nbaReport.refuseNotSetUp");
    expect(await row()).toBeNull();
  });
});

describe("the set-up", () => {
  it("is the coordinator's alone", async () => {
    for (const who of ["head", "admin", "principal", "faculty"]) expect(await refusal(setUp(who))).not.toBe("done");
    expect(await row()).toBeNull();
  });

  it("names only this college's own courses, departments and teachers", async () => {
    const refused: [Parameters<typeof setUp>[1], string][] = [
      [{ engineeringProgrammeIds: [c.be.id, c.foreign.id] }, "nbaReport.refuseCourse"],
      [{ engineeringProgrammeIds: [c.be.id, c.dip.id] }, "nbaReport.refuseCourse"],
      // Civil's course only with civil counted as an allied department.
      [{ engineeringProgrammeIds: [c.be.id, c.civ.id] }, "nbaReport.refuseCourse"],
      [{ alliedDepartmentIds: [c.foreignDept] }, "nbaReport.refuseDepartment"],
      [{ alliedDepartmentIds: [c.mech] }, "nbaReport.refuseDepartment"],
      [{ seatKindsAboveApproved: ["ZZ_NO_SUCH"] }, "nbaReport.refuseSeatKind"],
      [{ teachersTakenOff: [{ membershipId: P.stranger!.membership, year: 2024, reason: "NO_TEACHING" }] }, "nbaReport.refuseTeacher"],
      [{ teachersTakenOff: [{ membershipId: T.first!, year: 2024, reason: "NO_TEACHING" }, { membershipId: T.first!, year: 2024, reason: "VISITING" }] }, "nbaReport.refuseTeacher"],
      [{ firstSessions: [{ programmeId: c.foreign.id, year: 2023 }] }, "nbaReport.refuseFirstSession"],
      [{ firstSessions: [{ programmeId: c.bca.id, year: 2026 }] }, "nbaReport.refuseFirstYear"],
      [{ firstSessions: [{ programmeId: c.bca.id, year: 2024 }] }, "nbaReport.refuseFirstSessionRecords"],
    ];
    for (const [o, key] of refused) expect(await refusal(setUp("iqac", o)), JSON.stringify(o)).toBe(key);
    expect(await row()).toBeNull();
  });

  it("a teacher is taken off for a coded reason and never for words alone", async () => {
    await as("iqac");
    const off = (x: object) => SETUP(call("/set-up", { programmeId: c.be.id, year: YEAR, format: "TIER2_2025", teachersTakenOff: [{ membershipId: T.first, year: 2024, ...x }] }));
    for (const x of [{}, { reason: "She teaches the first year" }, { words: "She teaches the first year" }]) expect((await off(x)).status).toBe(422);
    expect(await row()).toBeNull();
    const made = await off({ reason: "FIRST_YEAR_ONLY" });
    expect(made.status).toBe(200);
    const v = councilViewSchema.parse(await made.json());
    expect(v.report).toMatchObject({ setUpDone: true, canSetUp: true, compared: false, format: "TIER2_2025" });
    // Parts not sent were taken as suggested.
    expect([...v.report!.setUp.engineeringProgrammeIds].sort()).toEqual([c.be.id, c.mtech.id, c.bca.id].sort());
    expect(await db.auditLog.count({ where: { schoolId: c.school, action: "iqac.nbaReport.setUp", actorUserId: P.iqac!.user } })).toBe(1);
  });

  it("a part left out stands as it is, and a set-up saved again unchanged keeps its hour", async () => {
    const v = await setUp("iqac", { engineeringProgrammeIds: [c.be.id, c.bca.id] });
    expect(v.report!.setUp).toMatchObject({ engineeringProgrammeIds: [c.be.id, c.bca.id], teachersTakenOff: [{ membershipId: T.first, year: 2024, reason: "FIRST_YEAR_ONLY" }] });
    const before = await row();
    await setUp("iqac", { engineeringProgrammeIds: [c.be.id, c.bca.id] });
    expect((await row())!.updatedAt).toEqual(before!.updatedAt);
  });
});

describe("who reads and writes a programme's report", () => {
  it("its own head and the coordinator write; the office and the principal read; another department's head and a teacher do neither", async () => {
    for (const [who, may] of [["head", true], ["iqac", true], ["admin", false], ["principal", false]] as const) expect((await view(who, c.be.id)).canEdit, who).toBe(may);
    expect(await refusal(view("civilHead", c.be.id))).toBe("nbaReport.refuseNotYourProgramme");
    expect(await refusal(view("faculty", c.be.id))).not.toBe("done");
    const stood = (await row())!.answersJson;
    expect(await refusal(saveWorksheet(await as("civilHead"), "NBA_SAR", answers([{ code: ONE.code, score: 5 }])))).toBe("nbaReport.refuseNotYourProgramme");
    expect(await refusal(figures("civilHead", [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 10 }]))).toBe("nbaReport.refuseNotYourProgramme");
    for (const who of ["admin", "principal", "faculty"]) {
      expect(await refusal(saveWorksheet(await as(who), "NBA_SAR", answers([{ code: ONE.code, score: 5 }]))), who).not.toBe("done");
      expect(await refusal(figures(who, [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 10 }])), who).not.toBe("done");
    }
    expect((await row())!.answersJson).toBe(stood);
  });

  it("another college's report is not found at any door (case 20)", async () => {
    await as("stranger");
    const asked = { programmeId: c.be.id, year: YEAR };
    const doors = [GET(call(`?programmeId=${c.be.id}&year=${YEAR}`)), POST(call("", answers([{ code: ONE.code, score: 5 }]))), SETUP(call("/set-up", { ...asked, format: "TIER2_2025" })), FIGURES(call("/figures", { ...asked, figures: [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 10 }] }))];
    expect((await Promise.all(doors)).map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(await db.nbaReport.count({ where: { schoolId: c.other } })).toBe(0);
  });
});

describe("the answers", () => {
  it("a mark and words are kept; one above the most, on a worked item or of the other format's numbering is refused", async () => {
    const v = await saveWorksheet(await as("head"), "NBA_SAR", answers([{ code: ONE.code, score: 2.5, note: "Stated on the website." }]));
    expect(item(v, ONE.code)).toMatchObject({ score: 2.5, words: "Stated on the website.", label: "JUDGED" });
    expect(v.report!.criteria.find((x) => x.code === "1")).toMatchObject({ judged: 2.5, worked: 0 });
    const alien = NBA_ITEMS.TIER1_2024.find((i) => !NBA_ITEMS.TIER2_2025.some((j) => j.code === i.code))!.code;
    for (const [i, key] of [[{ code: ONE.code, score: ONE.marks + 1 }, "councilFilings.refuseScore"], [{ code: "4.1", score: 5 }, "councilFilings.refuseComputed"], [{ code: alien, score: 1 }, "councilFilings.refuseItem"], [{ code: "99", score: 1 }, "councilFilings.refuseItem"], [{ code: "9.2", score: 1 }, "nbaReport.refuseCollegePart"]] as const) expect(await refusal(saveWorksheet(await as("iqac"), "NBA_SAR", answers([i]))), i.code).toBe(key);
    expect(JSON.parse((await row())!.answersJson)).toEqual({ [ONE.code]: { marks: 2.5, words: "Stated on the website." } });
  });

  it("words may stand on a worked item, which keeps no typed mark", async () => {
    const v = await saveWorksheet(await as("head"), "NBA_SAR", answers([{ code: "4.1", note: "One section fewer." }]));
    expect(item(v, "4.1")).toMatchObject({ words: "One section fewer.", markedBy: "WORKED" });
    expect((await row())!.answersJson).not.toMatch(/"4\.1":\{"marks":\d/);
  });

  it("two people who save different items at once keep both", async () => {
    const [head, iqac] = [await as("head"), await as("iqac")];
    const codes = NBA_ITEMS.TIER2_2025.filter((i) => i.markedBy === "JUDGED" && i.code.startsWith("2.")).slice(0, 6).map((i) => i.code);
    await Promise.all(codes.map((code, i) => saveWorksheet(i % 2 ? head : iqac, "NBA_SAR", answers([{ code, score: 1, note: code }]))));
    expect(Object.keys(JSON.parse((await row())!.answersJson))).toEqual(expect.arrayContaining([ONE.code, "4.1", ...codes]));
  });

  it("the format cannot change under answers written in it", async () => {
    expect(await refusal(setUp("iqac", { format: "TIER1_2024" }))).toBe("nbaReport.refuseFormatAnswered");
    expect((await row())!.format).toBe("TIER2_2025");
  });
});

describe("open is never nought (case 14)", () => {
  it("a year with nothing recorded leaves the item open and is named, and nothing is counted for it", async () => {
    const v = await view("iqac", c.be.id);
    const e = item(v, "4.1");
    expect(e.score).toBeNull();
    // No letter for 2024; the 120 typed on the course is a help and is not read.
    expect(e.open).toContain("Approved seats, 2024-25: not on record, so the item stays open.");
    expect(v.report!.seats.find((s) => s.programmeId === c.be.id && s.year === 2024)).toMatchObject({ known: false, seats: 120, missing: ["AICTE"] });
    expect(missing(v)).toMatch(/ZZ BE: no approval letter names the seats of 2024-25.*No letter on file gives this programme seats from: .*The number typed on the course is 120\. It is shown as a help and is not used\./);
    expect(v.report!.criteria.find((x) => x.code === "4")).toMatchObject({ worked: 0, typed: 0 });
    expect(v.report!.criteria.find((x) => x.code === "4")!.openItems).toBeGreaterThan(0);
    expect(v.report!.totals.openMarks).toBeGreaterThan(0);
    expect(v.items.find((i) => i.code === "4.1")).toMatchObject({ computed: true, score: null });
    expect(v.report!.totals.max).toBe(1000);
  });

  it("no worked mark is kept in the row", async () => {
    const kept = (await row())!;
    expect(Object.keys(kept).sort()).toEqual(["answersJson", "createdAt", "figuresJson", "format", "id", "programmeId", "schoolId", "scopeJson", "scopeKey", "updatedAt", "updatedByUserId", "year"]);
  });
});

describe("what the figures leave out is said", () => {
  it("students and teachers with a gap, teachers not counted with the reason and the day, and what the records never keep", async () => {
    const v = await view("iqac", c.be.id);
    const lines = missing(v);
    expect(lines).toContain("For 1 student the way of entry is not on record.");
    expect(lines).toContain("First-year entrants with no kind of seat on record: 1.");
    expect(lines).toContain("Teachers with no joining day on record: ZZ head, ZZ Undated. They are counted, with no length of service.");
    expect(lines).toMatch(/Teachers whose master's degree is not said.*ZZ Undated/);
    expect(lines).toMatch(/No teachers are on record for .*2022-23/);
    expect(lines).toContain("Criterion 9, is not begun for this year");
    const told = said(v);
    expect(told).toContain("Not yet compared");
    expect(told).toContain("Courses counted as engineering: ZZ BCA, ZZ BE.");
    expect(told).toMatch(/Teachers not counted in 2024-25: .*ZZ Late \(joined after 31\/08\/2024; joined 01\/10\/2024\)/);
    expect(told).toMatch(/ZZ Left early \(not here on 30\/04\/2025; .*left 15\/01\/2025\)/);
    expect(told).toMatch(/ZZ Visiting \(not full time/);
    expect(told).toMatch(/ZZ Of the first year \(taken off by the college: first-year courses only/);
    expect(told).toContain("a division approved separately");
    // Nothing is left as a key or an unfilled place.
    expect(`${lines}\n${told}\n${v.report!.items.flatMap((i) => [...i.open, ...i.notes, ...i.working.map((x) => x.words)]).join("\n")}`).not.toMatch(/nbaReport\.|\{\w+\}|undefined|NaN/);
  });

  it("two teachers of one name are both named", async () => {
    const twin = await teacher("Undated", { joinedOn: null });
    try {
      expect(missing(await view("iqac", c.be.id))).toContain("no joining day on record: ZZ head, ZZ Undated, ZZ Undated.");
    } finally {
      await db.membership.delete({ where: { id: twin } });
    }
  });

  it("a link is given only to a page its reader may open", async () => {
    const hrefs = async (who: string) => [...new Set((await view(who, c.be.id)).missing!.map((l) => l.href).filter(Boolean))].sort();
    expect(await hrefs("admin")).toEqual(["/admin/academics/students", "/admin/approvals", "/admin/faculty-records"]);
    expect(await hrefs("iqac")).toEqual(["/admin/approvals", "/admin/faculty-records"]);
    expect(await hrefs("head")).toEqual([]);
  });

  it("a course begun recently: its first session is named once, and nothing is asked of the years before", async () => {
    const asked = (v: CouncilView) => v.report!.seats.filter((s) => s.programmeId === c.bca.id && !s.known).map((s) => s.year);
    expect(asked(await view("iqac", c.be.id)).some((y) => y < 2023)).toBe(true);
    const v = await setUp("iqac", { firstSessions: [{ programmeId: c.bca.id, year: 2023 }] });
    expect(asked(v).every((y) => y >= 2023)).toBe(true);
    expect(said(v)).toContain("ZZ BCA began in 2023-24, by the college's own word.");
  });
});

describe("a report of a course that began recently", () => {
  it("nothing is asked of a batch before its own first session, and what it had then is a known nought", async () => {
    const fresh = await programme(c.school, c.civil, "BENEW", "UG", 4, 60);
    const own = (v: CouncilView) => v.report!.typable.filter((x) => x.programmeId === undefined && ["4.1", "4.2", "4.6"].includes(x.item)).map((x) => x.year);
    const lateral = (v: CouncilView) => item(v, "5.1").open.filter((x) => x.startsWith("ZZ BENEW: Second-year entrants"));
    const plain = await setUp("iqac", { programmeId: fresh.id });
    expect(own(plain).some((y) => y < 2023)).toBe(true);
    expect(lateral(plain).join()).toContain("2021-22");
    const v = await setUp("iqac", { programmeId: fresh.id, firstSessions: [{ programmeId: fresh.id, year: 2023 }] });
    expect(own(v).length).toBeGreaterThan(0);
    expect(own(v).every((y) => y >= 2023)).toBe(true);
    // The first year of study of 2023-24 is the batch of 2023; the second year of that session had nobody.
    expect(v.report!.typable.filter((x) => x.item === "4.4" && x.year < 2024)).toEqual([]);
    expect(lateral(v)).toEqual(["ZZ BENEW: Second-year entrants, batch that entered in 2023-24: not on record, so the item stays open."]);
    expect(item(v, "4.2")).toMatchObject({ score: null, label: "OPEN" });
    expect(item(v, "4.2").open.every((x) => x.includes("it is 0"))).toBe(true);
    expect(await refusal(figures("iqac", [{ item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2022, value: 5 }], fresh.id))).toBe("nbaReport.refuseFigure");
  });

  it("its first students are those the report counts: not a cancelled admission, but a graduate who is now in the master's", async () => {
    const p = await programme(c.school, c.civil, "BEFIRST", "UG", 4, 60);
    const first = { programmeId: p.id, firstSessions: [{ programmeId: p.id, year: 2023 }] };
    await student(p, 2022, "Cancelled");
    await db.programmeEnrolment.updateMany({ where: { schoolId: c.school, programmeId: p.id }, data: { status: "CANCELLED" } });
    expect(await refusal(setUp("iqac", first))).toBe("done");
    const { membership } = await person(c.school, "STUDENT", "Graduate");
    await db.studentProgramme.create({ data: { schoolId: c.school, studentMembershipId: membership, programmeId: c.mtech.id, schemeId: c.mtech.scheme, entryYear: 2022, entryKind: "FIRST_YEAR" } });
    await db.programmeEnrolment.create({ data: { schoolId: c.school, studentMembershipId: membership, programmeId: p.id, yearOfEntry: 2018, category: "OPEN", quota: "CAP", seatKind: "OPEN", status: "COMPLETED" } });
    expect(await refusal(setUp("iqac", first))).toBe("nbaReport.refuseFirstSessionRecords");
  });
});

describe("what the college types", () => {
  const typed = async () => JSON.parse((await row())!.figuresJson) as unknown[];

  it("a total for a year with no records here is taken and printed as typed; for a year with records it is refused", async () => {
    const may = (v: CouncilView, figure: string, year: number, programmeId?: string) => v.report!.typable.find((x) => x.figure === figure && x.year === year && x.programmeId === programmeId);
    expect(may(await view("head", c.be.id), "FIRST_YEAR_ENTRANTS", 2022)).toMatchObject({ item: "4.1", needsNoRecords: true, value: null });
    const none = { item: "4.1", figure: "SUPERNUMERARY_ENTRANTS", year: 2022, value: 0 };
    const v = await figures("head", [{ item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2022, value: 48 }, none]);
    expect(may(v, "FIRST_YEAR_ENTRANTS", 2022)!.value).toBe(48);
    expect(item(v, "4.1").notes).toContain("Typed by the college: First-year entrants on approved seats, batch that entered in 2022-23: 48; First-year entrants above the approved seats, batch that entered in 2022-23: 0.");
    expect(said(v)).toContain("Items that rest on totals typed by the college: 4.1");
    const refused = figures("head", [{ item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2023, value: 60 }]);
    await expect(refused).rejects.toMatchObject({ key: "nbaReport.refuseFigure", status: 422, vars: { year: "batch that entered in 2023-24" } });
    // One refused figure keeps none of its save.
    expect(await refusal(figures("head", [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 40 }, { item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2023, value: 60 }]))).toBe("nbaReport.refuseFigure");
    expect(await typed()).toEqual([{ item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2022, value: 48 }, none]);
  });

  it("the letter's 60 seats of 2024 and a typed year give a mark that wears the label typed", async () => {
    letters.set(`${c.be.id}|2024`, 60);
    try {
      const e = item(await view("head", c.be.id), "4.1");
      expect(e.score).not.toBeNull();
      expect(e.label).toBe("TYPED");
      expect(e.working.map((w) => w.words)).toContainEqual(expect.stringMatching(/^2023-24: .*Approved seats 60.*Result: 66\.67\.$/));
    } finally {
      letters.delete(`${c.be.id}|2024`);
    }
  });

  it("second-year entrants of the department's other course are typed for that course", async () => {
    const line = (await setUp("iqac", { firstSessions: [] })).report!.typable.find((x) => x.programmeId === c.bca.id)!;
    expect(line).toMatchObject({ item: "5.1", figure: "LATERAL_ENTRANTS" });
    const v = await figures("iqac", [{ item: "5.1", figure: "LATERAL_ENTRANTS", year: line.year, value: 3, programmeId: c.bca.id }]);
    expect(v.report!.typable.find((x) => x.programmeId === c.bca.id && x.year === line.year)!.value).toBe(3);
    expect(item(v, "5.1").notes.join()).toContain("ZZ BCA: Second-year entrants");
    expect(await refusal(figures("iqac", [{ item: "5.1", figure: "LATERAL_ENTRANTS", year: line.year, value: 3, programmeId: c.civ.id }]))).toBe("nbaReport.refuseFigure");
    await figures("iqac", [{ item: "5.1", figure: "LATERAL_ENTRANTS", year: line.year, value: null, programmeId: c.bca.id }]);
  });

  it("a typed total whose year the records come to hold is no longer read, and that is said", async () => {
    const r = (await row())!;
    const old = [...JSON.parse(r.figuresJson), { item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2023, value: 60 }];
    await db.nbaReport.update({ where: { id: r.id }, data: { figuresJson: JSON.stringify(old) } });
    const v = await view("head", c.be.id);
    expect(said(v)).toContain("Typed by the college and not read, as the records now hold them or this report does not ask them: First-year entrants on approved seats, batch that entered in 2023-24: 60.");
    expect(item(v, "4.1").working.find((x) => x.year === 2023)!.parts.FIRST_YEAR_ENTRANTS).toBe(40);
  });

  it("null takes a figure back, also one no longer asked, and leaves the rest", async () => {
    await figures("head", [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 40 }]);
    await figures("head", [{ item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2022, value: null }, { item: "4.1", figure: "SUPERNUMERARY_ENTRANTS", year: 2022, value: null }, { item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2023, value: null }]);
    expect(await typed()).toEqual([{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 40 }]);
  });
});

describe("the college's part, Criterion 9", () => {
  it("is set up and written by the coordinator once, and shown in every programme's report", async () => {
    expect(await refusal(setUp("iqac", { programmeId: NBA_COLLEGE_SCOPE, teachersTakenOff: [{ membershipId: T.first!, year: 2024, reason: "VISITING" }] }))).toBe("nbaReport.refuseProgrammePart");
    const v = await setUp("iqac", { programmeId: NBA_COLLEGE_SCOPE, engineeringProgrammeIds: [c.be.id, c.civ.id] });
    expect(v).toMatchObject({ programmeId: NBA_COLLEGE_SCOPE, departmentId: null, canEdit: true });
    expect(v.report!.items.every((i) => i.criterion === "9")).toBe(true);
    const code = NBA_ITEMS.TIER2_2025.find((i) => i.code.startsWith("9.") && i.markedBy === "JUDGED")!.code;
    const nine = answers([{ code, score: 2, note: "For the whole college." }], { programmeId: NBA_COLLEGE_SCOPE });
    expect(await refusal(saveWorksheet(await as("head"), "NBA_SAR", nine))).toBe("nbaReport.refuseCollegePart");
    expect(await refusal(figures("head", [{ item: "9.1", figure: "FIRST_YEAR_SCIENCE_TEACHERS", year: 2024, value: 6 }], NBA_COLLEGE_SCOPE))).toBe("nbaReport.refuseCollegePart");
    expect(await refusal(saveWorksheet(await as("iqac"), "NBA_SAR", answers([{ code: ONE.code, score: 1 }], { programmeId: NBA_COLLEGE_SCOPE })))).toBe("nbaReport.refuseProgrammePart");
    await saveWorksheet(await as("iqac"), "NBA_SAR", nine);
    await figures("iqac", [{ item: "9.1", figure: "FIRST_YEAR_SCIENCE_TEACHERS", year: 2024, value: 6 }], NBA_COLLEGE_SCOPE);
    // Both heads read it, neither writes it.
    for (const who of ["head", "civilHead"]) expect((await view(who, NBA_COLLEGE_SCOPE)).canEdit).toBe(false);
    const be = await view("head", c.be.id);
    expect(item(be, code)).toMatchObject({ score: 2, words: "For the whole college." });
    expect(missing(be)).not.toContain("Criterion 9, is not begun");
  });

  it("written in the other format it is open in this report, and said", async () => {
    await setUp("iqac", { programmeId: c.civ.id, format: "TIER1_2024" });
    const v = await view("civilHead", c.civ.id);
    expect(v.report!.items.filter((i) => i.criterion === "9").every((i) => i.score === null)).toBe(true);
    expect(missing(v)).toContain("The college's part of this year is written in the other format");
  });
});

describe("the format of the college's part", () => {
  it("is told by the year's reports once there are some, and the page does not lay it to a letter of autonomy", async () => {
    const reports = await db.nbaReport.findMany({ where: { schoolId: c.school, year: YEAR, NOT: { scopeKey: NBA_COLLEGE_SCOPE } }, select: { id: true, format: true } });
    const formats = async (of: (r: { format: string }, i: number) => string) => {
      for (const [i, r] of reports.entries()) await db.nbaReport.update({ where: { id: r.id }, data: { format: of(r, i) } });
      const v = await view("iqac", NBA_COLLEGE_SCOPE);
      return { ...v.report!, all: `${missing(v)}\n${said(v)}` };
    };
    try {
      const both = await formats((_, i) => (i ? "TIER1_2024" : "TIER2_2025"));
      expect(both.suggestedFormat).toBeNull();
      expect(both.all).toContain("This year's programme reports are in both formats.");
      const other = await formats(() => "TIER1_2024");
      expect(other).toMatchObject({ format: "TIER2_2025", suggestedFormat: "TIER1_2024" });
      expect(other.all).toContain("The programme reports of this year are in the other format: Tier I");
      for (const x of [both, other]) expect(x.all).not.toMatch(/letters? of autonomy/i);
    } finally {
      await formats((r) => r.format);
    }
  });
});

describe("a report that was sent (case 15)", () => {
  const paper = (o: { nbaReportId?: string; departmentId?: string; status: string }) => db.collegeFiling.create({ data: { schoolId: c.school, kind: "NBA_SAR", year: YEAR, format: "zz", body: "zz", hash: "zz", ...o }, select: { id: true } });

  it("is read-only at every door, and its programme's alone; returned, it opens again", async () => {
    const r = (await row())!;
    const { id: paperId } = await paper({ nbaReportId: r.id, departmentId: c.mech, status: "AWAITING_SIGNOFF" });
    try {
      for (const [status, flag] of [["AWAITING_SIGNOFF", "withPrincipal"], ["SIGNED_OFF", "signedOff"]] as const) {
        await db.collegeFiling.update({ where: { id: paperId }, data: { status } });
        expect(await view("iqac", c.be.id)).toMatchObject({ canEdit: false, [flag]: true, report: { canSetUp: false } });
        const refused = [saveWorksheet(await as("head"), "NBA_SAR", answers([{ code: ONE.code, score: 1 }])), setUp("iqac", { engineeringProgrammeIds: [c.be.id] }), figures("iqac", [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 1 }])];
        for (const x of await Promise.all(refused.map(refusal))) expect(x).toMatch(/^councilFilings\.refuse(WithPrincipal|SignedOff)/);
      }
      expect(await row()).toEqual(r);
      // The former worksheet of the same department, another programme's report and the college's part stay open.
      expect((await councilView(await as("head"), "NBA_SAR", { year: YEAR })).canEdit).toBe(true);
      expect((await view("iqac", c.bca.id)).report!.canSetUp).toBe(true);
      expect((await view("iqac", NBA_COLLEGE_SCOPE)).canEdit).toBe(true);
      await db.collegeFiling.update({ where: { id: paperId }, data: { status: "RETURNED" } });
      expect((await view("head", c.be.id)).canEdit).toBe(true);
    } finally {
      await db.collegeFiling.delete({ where: { id: paperId } });
    }
  });

  it("the former format's paper closes the former worksheet and not the report", async () => {
    const { id: paperId } = await paper({ departmentId: c.mech, status: "SIGNED_OFF" });
    try {
      expect((await councilView(await as("head"), "NBA_SAR", { year: YEAR })).canEdit).toBe(false);
      expect((await view("head", c.be.id)).canEdit).toBe(true);
    } finally {
      await db.collegeFiling.delete({ where: { id: paperId } });
    }
  });

  it("a save that waits while the report is sent is refused when its turn comes", async () => {
    const r = (await row())!;
    const head = await as("head");
    let begun = () => {};
    const locked = new Promise<void>((done) => (begun = done));
    const sending = withOpenReturn({ schoolId: c.school, kind: "NBA_SAR", year: YEAR, departmentId: c.mech, programmeId: c.be.id }, async (tx) => {
      begun();
      await new Promise((done) => setTimeout(done, 1500));
      await tx.collegeFiling.create({ data: { schoolId: c.school, kind: "NBA_SAR", year: YEAR, format: "zz", body: "zz", hash: "zz", nbaReportId: r.id, departmentId: c.mech, status: "AWAITING_SIGNOFF" } });
    });
    await locked;
    // Read as open, and waiting at the lock when the report goes.
    const saving = refusal(saveWorksheet(head, "NBA_SAR", answers([{ code: ONE.code, score: 1 }])));
    await sending;
    try {
      expect(await saving).toBe("councilFilings.refuseWithPrincipal");
      expect((await row())!.answersJson).toBe(r.answersJson);
    } finally {
      await db.collegeFiling.deleteMany({ where: { schoolId: c.school, nbaReportId: r.id } });
    }
  });
});

/**
 * The "what if" and the advice of the engineering report on the Board's present format (gaps of the college side, the
 * piece "whatif", 23 December 2026): with nothing changed it gives the report's own marks; a scenario saved before is
 * still worked by the former rules; marks that go in steps; what can no longer be changed; an open item; whose courses a
 * head sees; and the shut gate.
 *
 * Two scratch ZZ colleges of this suite's own, a sample one and one that is not, removed after by the ids collected here.
 * The clock is held at 20 July 2026. The seats' answers are stood in for: a letter's number where LETTERS names the course
 * and the year, else missing.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { NBA_COLLEGE_SCOPE, nbaInsightsSchema, nbaSetUpSchema, nbaSimulationSchema, nbaWhatIfSchema, scenarioCompareSchema, scenarioSaveSchema, scenariosSchema, type NbaFigure, type NbaInputs, type NbaWhatIf } from "@edulink/contracts";
import { nbaTotals } from "@/lib/accreditation-insights";
import { nbaAdviceOf, nbaFigureKey, nbaFigures, nbaWhatIfOver, nbaWhatIfTotals, withNbaFigure } from "@/lib/nba-what-if";
import { compareScenarios, listScenarios, nbaInsights, nbaWhatIfPage, removeScenario, saveScenario, simulateNbaDoor } from "@/lib/iqac-insights";
import { nbaCollegeFacts, nbaReportFacts, readNbaReport } from "@/lib/nba-facts";
import { firstYearTeachers, nbaProgrammeMarks } from "@/lib/nba-rules";
import { placementExport } from "@/lib/placement-analytics";
import { ToastProvider } from "@/components/ui/toast";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";

const letters = vi.hoisted(() => new Map<string, number>());
const gate = vi.hoisted(() => ({ open: false }));
vi.mock("@/lib/approval-seats", async (original) => ({
  ...(await original<typeof import("@/lib/approval-seats")>()),
  approvedSeats: async () => (p: { id: string; intake: number }, year: number) => {
    const seats = letters.get(`${p.id}|${year}`);
    return { seats: seats ?? p.intake, letter: null, letterOn: null, typed: false, from: seats === undefined ? "typed" : "letter", approvalId: null, body: null, missing: seats === undefined ? ["AICTE"] : [] };
  },
}));
vi.mock("@edulink/contracts", async (original) => ({ ...(await original<typeof import("@edulink/contracts")>()), nbaReportOpen: () => gate.open }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useRouter: () => ({ push: () => undefined, refresh: () => undefined }), useSearchParams: () => new URLSearchParams() }));

// The project keeps JSX for Next to compile; esbuild's own transform here asks for React by name.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const YEAR = 2026;
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgwi${randomUUID().replaceAll("-", "").slice(0, 20)}`;

type College = { school: string; mech: string; civil: string; be: string; mtech: string; beciv: string; dip: string; people: Record<string, ActiveContext> };
const c = {} as College;
const plain = {} as College;

async function college(name: string, isTestFixture: boolean): Promise<College> {
  const slug = `zz-gap-whatif-${name.toLowerCase()}-${STAMP}`;
  const school = (await db.school.create({ data: { name: `ZZ Gap whatif ${name} ${STAMP}`, slug, code: `ZWI${name.slice(0, 1)}${String(STAMP).slice(-6)}`, contactEmail: `${slug}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture, streamsJson: JSON.stringify(["ENGINEERING"]) }, select: { id: true } })).id;
  schools.push(school);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"].map((module) => ({ schoolId: school, module })) });
  const people: Record<string, ActiveContext> = {};
  for (const [who, role] of [["iqac", "IQAC"], ["admin", "ADMIN"], ["principal", "PRINCIPAL"], ["tpo", "TPO"], ["hodMech", "HOD"], ["hodCivil", "HOD"]] as const) {
    const user = id();
    users.push(user);
    await db.user.create({ data: { id: user, name: `ZZ ${who}`, email: `${user}@test.invalid`, prefs: "{}" } });
    const m = await db.membership.create({ data: { id: id(), userId: user, schoolId: school, role: role as never, status: "ACTIVE" }, select: { id: true } });
    people[who] = { user: { id: user, name: `ZZ ${who}` }, schoolId: school, membershipId: m.id, role } as unknown as ActiveContext;
  }
  const dept = async (code: string, hod: string) => (await db.department.create({ data: { schoolId: school, code, name: `ZZ ${code}`, hodMembershipId: people[hod]!.membershipId! }, select: { id: true } })).id;
  const [mech, civil] = [await dept("MECH", "hodMech"), await dept("CIV", "hodCivil")];
  const programme = async (departmentId: string, code: string, level: string, durationYears: number) => (await db.programme.create({ data: { schoolId: school, departmentId, code, name: `ZZ ${code}`, level, durationYears, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  return { school, mech, civil, people, be: await programme(mech, "BE", "UG", 4), mtech: await programme(mech, "MTECH", "PG", 2), beciv: await programme(civil, "BECIV", "UG", 4), dip: await programme(mech, "DIP", "DIPLOMA", 3) };
}

/** A figure of each kind for a department of 60 seats with twenty teachers: every item of the report has a mark. */
const VALUE: Record<string, number> = { VISITING_HOURS: 60, FIRST_YEAR_SCIENCE_TEACHERS: 4, FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS: 2, MOVED_OUT: 0, LEFT_WITH_CERTIFICATE: 0, FIRST_YEAR_ENTRANTS: 40, SUPERNUMERARY_ENTRANTS: 0, LATERAL_ENTRANTS: 4, MULTIPLE_ENTRANTS: 0, GRADUATED_IN_TIME: 25, APPEARED: 40, WENT_ON: 30, MEAN_GRADE_POINT: 7, FINAL_YEAR_STUDENTS: 40, PLACED: 20, HIGHER_STUDY: 3, OWN_BUSINESS: 1, TEACHERS: 12, DOCTORATES: 3, ENGINEERING_MASTERS: 8, PROFESSORS: 1, ASSOCIATE_PROFESSORS: 1, ASSISTANT_PROFESSORS: 10, SERVICE_UNDER_1: 2, SERVICE_1_TO_2: 2, SERVICE_2_TO_3: 2, SERVICE_3_TO_4: 2, SERVICE_OVER_4: 4 };
async function typedFigures(of: College, part: "programme" | "college"): Promise<NbaFigure[]> {
  const typable =
    part === "programme"
      ? (await nbaReportFacts(of.school, of.be, { year: YEAR, format: "TIER2_2025", setUp: nbaSetUpSchema.parse({ engineeringProgrammeIds: [of.be, of.mtech, of.beciv] }), figures: [] }))!.typable
      : (await nbaCollegeFacts(of.school, { year: YEAR, format: "TIER2_2025", engineeringProgrammeIds: [of.be, of.beciv], firstSessions: [], figures: [] })).typable;
  return typable.map((f) => ({ item: f.item, figure: f.figure, year: f.year, value: VALUE[f.figure]!, ...(f.programmeId ? { programmeId: f.programmeId } : {}) }) as NbaFigure);
}

async function report(of: College, programmeId: string | null, data: { figures: NbaFigure[]; answers?: Record<string, { marks: number }>; format?: string; year?: number }) {
  await db.nbaReport.create({ data: { schoolId: of.school, year: data.year ?? YEAR, scopeKey: programmeId ?? NBA_COLLEGE_SCOPE, programmeId, format: data.format ?? "TIER2_2025", scopeJson: JSON.stringify({ engineeringProgrammeIds: [of.be, of.mtech, of.beciv] }), answersJson: JSON.stringify(data.answers ?? {}), figuresJson: JSON.stringify(data.figures) } });
}

const former: NbaInputs = { S: 200, F: 12, intake: 60, admitted: 50, successNoBacklog: 0.5, successStipulated: 0.7, apiFirst: 7, apiSecond: 7, apiThird: 7, placement: 0.6, professors: 1, associates: 2, assistants: 9, phd: 4, masters: 8, firstYearStudents: 120, firstYearFaculty: 6, self: { "1": 40 } };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-20T06:00:00Z"));
  Object.assign(c, await college("Sample", true));
  Object.assign(plain, await college("Plain", false));
  for (const of of [c, plain]) {
    for (const p of [of.be, of.mtech, of.beciv]) for (let y = 2018; y <= YEAR; y += 1) letters.set(`${p}|${y}`, 60);
    await report(of, of.be, { figures: await typedFigures(of, "programme"), answers: { "1.1.1": { marks: 4 }, "9.2": { marks: 3 }, "9.3.1": { marks: 1 } } });
    await report(of, null, { figures: await typedFigures(of, "college"), answers: { "9.2": { marks: 2 } } });
  }
  // A course with its letters and nothing else.
  await report(c, c.beciv, { figures: [] });
}, 60_000);
beforeEach(() => {
  gate.open = false;
});

afterAll(async () => {
  vi.useRealTimers();
  await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

const today = async (ctx = c.people.iqac!, programmeId = c.be) => {
  const s = nbaSimulationSchema.parse(await simulateNbaDoor(ctx, { programmeId, year: YEAR }));
  return { ...s, inputs: s.inputs as NbaWhatIf };
};
const at = (w: NbaWhatIf, year: number, figure: string, value: number | null) => withNbaFigure(w, { of: "TEACHERS", year, figure: figure as never }, value);

describe("with nothing changed", () => {
  it("gives the report's own marks, item for item, and its total is their sum", async () => {
    const got = await today();
    const row = (await readNbaReport({ schoolId: c.school, departmentIds: null }, { year: YEAR, scopeKey: c.be }))!;
    const whole = (await readNbaReport({ schoolId: c.school, departmentIds: null }, { year: YEAR, scopeKey: NBA_COLLEGE_SCOPE }))!;
    const facts = (await nbaReportFacts(c.school, c.be, { year: YEAR, format: row.format, setUp: row.setUp, figures: row.figures }))!;
    const collegeFacts = await nbaCollegeFacts(c.school, { year: YEAR, format: row.format, engineeringProgrammeIds: whole.setUp.engineeringProgrammeIds, firstSessions: [], figures: whole.figures });
    const reports = { ...nbaProgrammeMarks(row.format, YEAR, facts.figures), "9.1": firstYearTeachers(row.format, YEAR, collegeFacts.programmes, collegeFacts.teachers) };
    const worked = nbaWhatIfTotals(YEAR, got.inputs, got.typedItems).items.filter((i) => i.worked);
    expect(worked.map((i) => i.code)).toEqual(["4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "5.1", "5.2", "5.3", "5.4", "5.5", "9.1"]);
    expect(worked.map((i) => [i.code, i.marks])).toEqual(Object.values(reports).map((i) => [i.item, i.marks]));
    expect(worked.every((i) => i.marks !== null)).toBe(true);
    expect(got).toMatchObject({ programmeId: c.be, format: "TIER2_2025", year: YEAR, max: 1000 });
    expect(got.total).toBeCloseTo(worked.reduce((n, i) => n + i.marks!, 0) + 4 + 2, 6);
    // The programme's own row may not mark the college's criterion: 9.2 is the college's 2, not its 3, and its own word on 9.3.1 is not read.
    expect(got.inputs.judged).toEqual({ "1.1.1": 4, "9.2": 2 });
    // The college typed whole years of these, and the item says so.
    expect(worked.find((i) => i.code === "5.1")!.label).toBe("TYPED");
  });

  it("a year after which the seats changed: the scenario starts from the letters of each year", async () => {
    letters.set(`${c.be}|2024`, 120);
    try {
      const { inputs } = await today();
      const own = inputs.programmes.find((p) => p.id === c.be)!;
      expect([own.batches["2024"]!.APPROVED_SEATS, own.batches["2025"]!.APPROVED_SEATS]).toEqual([120, 60]);
    } finally {
      letters.set(`${c.be}|2024`, 60);
    }
  });
});

describe("open items", () => {
  it("a course with only its letters: no marks and no total are guessed, and each missing figure is named with where to fill it in", async () => {
    const got = await today(c.people.iqac!, c.beciv);
    expect(Object.keys(got.marks)).toEqual(["9.1", "9.2"]);
    const shown = nbaInsightsSchema.parse(await nbaInsights(c.people.iqac!, { programmeId: c.beciv, year: YEAR }));
    expect(shown.ranked.map((r) => r.code)).not.toContain("5.1");
    expect(shown.open).toBe(got.open);
    expect(shown.missing!.find((m) => m.text.startsWith("Teachers counted ("))).toEqual({ text: "Teachers counted (BECIV, 2026-27, 2025-26, 2024-25) is not recorded. Type it in the report. Items waiting: 5.1.", href: `/iqac/documents/nba?year=2026&programmeId=${c.beciv}` });
    // Nobody has a page to type it on but the desk and the head.
    expect((await nbaInsights(c.people.admin!, { programmeId: c.beciv, year: YEAR })).missing!.find((m) => m.text.startsWith("Teachers counted ("))!.href).toBeNull();
  });

  it("a letter that is not on file is asked for, and is no number of zero seats", async () => {
    letters.delete(`${c.be}|2025`);
    try {
      const shown = await nbaInsights(c.people.admin!, { programmeId: c.be, year: YEAR });
      expect(shown.missing!.filter((m) => m.text.startsWith("Approved seats"))).toEqual([{ text: expect.stringContaining("Approved seats (BE, entered 2025-26): the letter is not on file."), href: "/admin/approvals" }]);
      expect(shown.missing![0]!.text).toMatch(/Items waiting: .*4\.1/);
      expect((await nbaInsights(c.people.hodMech!, { programmeId: c.be, year: YEAR })).missing!.find((m) => m.text.startsWith("Approved seats"))!.href).toBeNull();
      expect((await today()).marks["4.1"]).toBeUndefined();
    } finally {
      letters.set(`${c.be}|2025`, 60);
    }
  });
});

describe("the advice", () => {
  it("names only what can still be changed, and says of the rest that their years are over", async () => {
    const shown = await nbaInsights(c.people.iqac!, { programmeId: c.be, year: YEAR });
    // In July 2026: this year's admissions and teachers, and the batch that finished in May.
    expect([...shown.ranked].map((r) => r.code).sort()).toEqual(["4.1", "4.6", "5.1", "5.2", "5.3", "9.1"]);
    expect(shown.settled).toBe("These rest on years that are over, on a day the Board counts by that has passed, or on how long your teachers have already served, so nothing done now raises them: 4.2 (5.86 / 15), 4.3 (5.25 / 10), 4.4 (5.25 / 10), 4.5 (5.25 / 10), 5.5 (4.49 / 10).");
    expect(shown.ranked.find((r) => r.code === "4.1")!.sentence).toContain("2026-27");
    expect(shown.ranked.map((r) => r.sentence).join(" ")).not.toMatch(/2023-24|2024-25|2025-26/);
    expect(shown.ranked.find((r) => r.code === "5.2")!.sentence).toContain("30/04/2027");
  });

  it("no admissions, no new teachers and no more placements are advised for a year that is over", async () => {
    const w = (await today()).inputs;
    expect(nbaAdviceOf(YEAR, w, "2026-07-20").ranked.map((r) => r.kind).sort()).toEqual(expect.arrayContaining(["ENTRANTS", "PLACED", "TEACHERS"]));
    // After 31 August a teacher who joins is not counted for the year.
    expect(nbaAdviceOf(YEAR, w, "2026-09-01").ranked.map((r) => r.kind)).not.toContain("TEACHERS");
    expect(nbaAdviceOf(YEAR, w, "2027-06-01").ranked).toEqual([]);
    expect(nbaAdviceOf(YEAR, w, "2027-06-01").settled).toEqual(nbaWhatIfTotals(YEAR, w).items.filter((i) => i.worked && i.marks! < i.most).map((i) => i.code));
  });

  it("in December the item for teachers is not raised, and the reason given is true: the year runs on, the day has passed", async () => {
    vi.setSystemTime(new Date("2026-12-15T06:00:00Z"));
    try {
      const shown = await nbaInsights(c.people.iqac!, { programmeId: c.be, year: YEAR });
      expect(shown.ranked.map((r) => r.code)).not.toContain("5.1");
      expect(shown.settled).toMatch(/on a day the Board counts by that has passed.* 5\.1 \(/);
    } finally {
      vi.setSystemTime(new Date("2026-07-20T06:00:00Z"));
    }
  });

  it("students per teacher moves in steps: two more teachers change nothing, and the step that does is named", async () => {
    let w = (await today()).inputs;
    // Every year alike, so that the mean is one ratio: 14 teachers.
    for (const y of [2026, 2025, 2024]) w = at(w, y, "TEACHERS", 14);
    const before = nbaWhatIfTotals(YEAR, w).items.find((i) => i.code === "5.1")!;
    const step = nbaAdviceOf(YEAR, w, "2026-07-20").ranked.find((r) => r.code === "5.1")!;
    expect(step.inSteps).toBe(true);
    expect(step.next!.units).toBe(3);
    expect(nbaWhatIfTotals(YEAR, at(w, YEAR, "TEACHERS", 16)).marks["5.1"]).toBe(before.marks);
    expect(nbaWhatIfTotals(YEAR, at(w, YEAR, "TEACHERS", step.next!.toValue! - 1)).marks["5.1"]).toBe(before.marks);
    expect(nbaWhatIfTotals(YEAR, at(w, YEAR, "TEACHERS", step.next!.toValue!)).marks["5.1"]).toBe(step.next!.toScore);
    expect(step.next!.toScore).toBeGreaterThan(before.marks!);
    const said = (await nbaInsights(c.people.iqac!, { programmeId: c.be, year: YEAR })).ranked.find((r) => r.code === "5.1")!;
    expect(said.sentence).toContain(said.nextStep ? "The marks go in steps: a smaller change adds nothing." : "The marks go in steps, and no change");
  });

  it("a new doctorate is one of the teachers already here, and never more than their number", async () => {
    const w = (await today()).inputs;
    const a = nbaAdviceOf(YEAR, w, "2026-07-20").ranked.find((r) => r.kind === "DOCTORATES")!;
    expect(a.start + a.next!.units).toBeLessThanOrEqual(11);
    expect(nbaWhatIfOver(at(w, YEAR, "DOCTORATES", 9))).toMatchObject({ item: "5.2", year: YEAR, whole: "TEACHERS" });
    expect(nbaWhatIfOver(w)).toBeNull();
  });
});

describe("a course's figures by one address each", () => {
  it("every figure has its own key, and changing it changes it alone", async () => {
    const w = (await today()).inputs;
    const all = nbaFigures(w);
    expect(new Set(all.map((f) => nbaFigureKey(f.at))).size).toBe(all.length);
    for (const f of all) {
      const after = nbaFigures(withNbaFigure(w, f.at, 7.5));
      expect(after.filter((x, n) => x.value !== all[n]!.value).map((x) => nbaFigureKey(x.at)), nbaFigureKey(f.at)).toEqual([nbaFigureKey(f.at)]);
    }
  });
});

describe("another course whose teaching counts here", () => {
  it("its first-year seats of the running year, which 9.1 alone reads, can be seen and changed too", async () => {
    const base = (await today()).inputs;
    const w: NbaWhatIf = { ...base, programmes: [...base.programmes, { id: c.beciv, level: "UG", allied: true, batches: { "2025": { APPROVED_SEATS: 60, LATERAL_ENTRANTS: 0 }, "2024": { APPROVED_SEATS: 60, LATERAL_ENTRANTS: 0 } } }] };
    const all = nbaFigures(w);
    expect(new Set(all.map((f) => nbaFigureKey(f.at))).size).toBe(all.length);
    const seats = all.find((f) => nbaFigureKey(f.at) === `${c.beciv}:2026:APPROVED_SEATS`)!;
    expect(seats.value).toBe(60);
    const after = withNbaFigure(w, seats.at, 600);
    expect(nbaFigures(after).filter((f, n) => f.value !== all[n]!.value).map((f) => nbaFigureKey(f.at))).toEqual([`${c.beciv}:2026:APPROVED_SEATS`]);
    expect(nbaWhatIfTotals(YEAR, after).marks["9.1"]).toBeLessThan(nbaWhatIfTotals(YEAR, w).marks["9.1"]!);
  });
});

describe("saved scenarios", () => {
  const save = (name: string, inputs: NbaWhatIf, ctx = c.people.iqac!, year = YEAR) => saveScenario(ctx, scenarioSaveSchema.parse({ kind: "NBA", year, departmentId: c.mech, programmeId: inputs.programmeId, name, inputs }));

  it("a former one keeps its total by the former rules, beside a new one that keeps its format and its course", async () => {
    const old = (await saveScenario(c.people.iqac!, scenarioSaveSchema.parse({ kind: "NBA", year: YEAR, departmentId: c.mech, name: "ZZ before", inputs: former }))).items[0]!;
    expect(old).toMatchObject({ result: nbaTotals(former).total, savedResult: nbaTotals(former).total, format: null, programmeId: null });
    const w = (await today()).inputs;
    const better = at(w, YEAR, "DOCTORATES", 6);
    const list = scenariosSchema.parse(await save("ZZ now", { ...better, teachers: { ...better.teachers, "2026": { ...better.teachers["2026"], ENGINEERING_MASTERS: 5 } } }));
    expect(list.items.map((s) => [s.name, s.format ?? null, s.programmeId ?? null])).toEqual([["ZZ now", "TIER2_2025", c.be], ["ZZ before", null, null]]);
    const now = list.items[0]!;
    expect(now.today).toBe((await today()).total);
    expect(now.delta).toBeGreaterThan(0);
    const stored = await db.iqacScenario.findUniqueOrThrow({ where: { id: now.id } });
    expect(stored).toMatchObject({ programmeId: c.be, departmentId: c.mech, marks: now.result });
    expect(nbaWhatIfSchema.parse(JSON.parse(stored.inputsJson)).format).toBe("TIER2_2025");
    expect(stored.marks).toBe(nbaWhatIfTotals(YEAR, nbaWhatIfSchema.parse(JSON.parse(stored.inputsJson))).total);
    // Each opens on its own rules.
    expect((await simulateNbaDoor(c.people.iqac!, { scenarioId: old.id })).inputs).toEqual(former);
    expect(await simulateNbaDoor(c.people.iqac!, { scenarioId: now.id })).toMatchObject({ format: "TIER2_2025", total: now.result });
    expect((await nbaInsights(c.people.iqac!, { scenarioId: old.id })).format).toBeUndefined();
    await expect(compareScenarios(c.people.iqac!, old.id, now.id)).rejects.toMatchObject({ key: "insights.nbaNew.refuseCompare" });
  });

  it("the college moves to the other format: a scenario stays on the one it was made on", async () => {
    const saved = (await save("ZZ on Tier II", (await today()).inputs)).items[0]!;
    await db.nbaReport.updateMany({ where: { schoolId: c.school, scopeKey: { in: [c.be, NBA_COLLEGE_SCOPE] } }, data: { format: "TIER1_2024" } });
    try {
      const listed = (await listScenarios(c.people.iqac!, { kind: "NBA", programmeId: c.be })).items.find((s) => s.id === saved.id)!;
      expect(listed).toMatchObject({ format: "TIER2_2025", result: saved.result });
      // Beside today's figures worked on ITS format; the marks the college now gives (4 and 2) are the other format's.
      expect(listed.today).toBeCloseTo(saved.result - 6, 6);
      expect((await today()).format).toBe("TIER1_2024");
      await expect(save("ZZ wrong format", nbaWhatIfSchema.parse({ ...(await today()).inputs, format: "TIER2_2025" }))).rejects.toMatchObject({ key: "insights.nbaNew.refuseFormat", status: 409 });
    } finally {
      await db.nbaReport.updateMany({ where: { schoolId: c.school, scopeKey: { in: [c.be, NBA_COLLEGE_SCOPE] } }, data: { format: "TIER2_2025" } });
    }
  });

  it("compares two of one course: the figures that differ by name, and an open item with no difference", async () => {
    const w = (await today()).inputs;
    const a = (await save("ZZ a", w)).items[0]!;
    const b = (await save("ZZ b", at({ ...w, judged: { ...w.judged, "1.1.2": 5 } }, 2025, "VISITING_HOURS", null))).items[0]!;
    const both = scenarioCompareSchema.parse(await compareScenarios(c.people.iqac!, a.id, b.id));
    expect(both.inputs).toEqual([{ key: "TEACHERS:2025:VISITING_HOURS", label: "Hours taught by visiting teachers, 2025-26", a: 60, b: null, delta: null }, expect.objectContaining({ key: "self:1.1.2", a: null, b: 5, delta: null })]);
    expect(both.openScores!.find((s) => s.code === "5.4")).toMatchObject({ b: null });
    expect(both.scores.map((s) => s.code)).not.toContain("5.4");
    // One more open, 5.4, and one fewer, 1.1.2.
    expect(both.b.open).toBe(both.a.open);
  });

  it("refuses what cannot be: more doctorates than teachers, a mark above an item's, another college's course, a worked item typed in, a figure the report does not read, a year nobody studied", async () => {
    const w = (await today()).inputs;
    const refused = async (inputs: NbaWhatIf, key: string, year = YEAR) => expect(save("ZZ no", inputs, c.people.iqac!, year)).rejects.toMatchObject({ key });
    await refused(at(w, YEAR, "DOCTORATES", 9), "insights.refusePartsOverWhole");
    await refused({ ...w, judged: { "1.1.1": 6 } }, "councilFilings.refuseScore");
    await refused({ ...w, judged: { "5.1": 30 } }, "councilFilings.refuseScore");
    await refused({ ...w, programmes: [...w.programmes, { ...w.programmes[0]!, id: plain.be }] }, "insights.refuseScenarioInputs");
    await refused(at(w, YEAR, "STARS", 3), "insights.refuseScenarioInputs");
    await refused(at(w, YEAR, "TEACHERS", 12.5), "insights.refuseScenarioInputs");
    await refused(w, "riskDecisions.refuseScenarioYear", 2001);
    expect(await db.iqacScenario.count({ where: { schoolId: c.school, name: "ZZ no" } })).toBe(0);
  });
});

describe("whose course", () => {
  it("a head sees, saves, opens and removes their own courses' alone; another's is not found", async () => {
    expect((await nbaWhatIfPage(c.people.hodMech!)).map((p) => p.code)).toEqual(["BE"]);
    expect((await nbaWhatIfPage(c.people.hodCivil!)).map((p) => p.code)).toEqual(["BECIV"]);
    expect((await nbaWhatIfPage(c.people.iqac!)).map((p) => p.code)).toEqual(["BE", "BECIV"]);
    const w = (await today(c.people.hodMech!)).inputs;
    const mine = (await saveScenario(c.people.hodMech!, { kind: "NBA", year: YEAR, departmentId: c.mech, programmeId: c.be, name: "ZZ head's", inputs: w })).items[0]!;
    const NONE = { key: "insights.nbaNew.refuseProgramme", code: "NOT_FOUND" };
    for (const [ctx, p] of [[c.people.hodCivil!, c.be], [c.people.iqac!, plain.be], [c.people.iqac!, c.mtech], [c.people.iqac!, c.dip], [c.people.iqac!, "zz-none"]] as const) {
      await expect(simulateNbaDoor(ctx, { programmeId: p, year: YEAR })).rejects.toMatchObject(NONE);
      await expect(nbaInsights(ctx, { programmeId: p, year: YEAR })).rejects.toMatchObject(NONE);
    }
    await expect(saveScenario(c.people.hodCivil!, { kind: "NBA", year: YEAR, departmentId: c.mech, programmeId: c.be, name: "ZZ no", inputs: w })).rejects.toMatchObject(NONE);
    // Naming their own course outside and another's inside does not help.
    await expect(saveScenario(c.people.hodCivil!, { kind: "NBA", year: YEAR, departmentId: c.civil, programmeId: c.beciv, name: "ZZ no", inputs: w })).rejects.toMatchObject(NONE);
    const GONE = { key: "insights.refuseNoScenario", code: "NOT_FOUND" };
    await expect(simulateNbaDoor(c.people.hodCivil!, { scenarioId: mine.id })).rejects.toMatchObject(GONE);
    await expect(removeScenario(c.people.hodCivil!, mine.id)).rejects.toMatchObject(GONE);
    await expect(simulateNbaDoor(plain.people.iqac!, { scenarioId: mine.id })).rejects.toMatchObject(GONE);
    expect((await listScenarios(c.people.hodCivil!, {})).items.map((s) => s.name)).toEqual([]);
    expect((await listScenarios(c.people.hodCivil!, { programmeId: c.be })).items).toEqual([]);
    expect((await listScenarios(c.people.hodMech!, { programmeId: c.be })).items.map((s) => s.id)).toContain(mine.id);
    // The course moves to the other department: it and its scenarios go with it.
    await db.programme.update({ where: { id: c.be }, data: { departmentId: c.civil } });
    try {
      expect((await listScenarios(c.people.hodCivil!, {})).items.map((s) => s.id)).toContain(mine.id);
      await expect(simulateNbaDoor(c.people.hodMech!, { scenarioId: mine.id })).rejects.toMatchObject(GONE);
    } finally {
      await db.programme.update({ where: { id: c.be }, data: { departmentId: c.mech } });
    }
    expect((await removeScenario(c.people.hodMech!, mine.id)).items.map((s) => s.id)).not.toContain(mine.id);
  });
});

describe("the gate", () => {
  it("while the format is shut a college sees the former rules, and cannot save on the new ones", async () => {
    expect(await nbaWhatIfPage(plain.people.iqac!)).toEqual([]);
    const got = await simulateNbaDoor(plain.people.iqac!, { programmeId: plain.be, year: YEAR });
    expect(got.format).toBeUndefined();
    expect(got).toMatchObject({ departmentId: plain.mech, inputs: { self: {} } });
    expect((await nbaInsights(plain.people.hodMech!, { programmeId: plain.be, year: YEAR })).format).toBeUndefined();
    const w = nbaWhatIfSchema.parse({ format: "TIER2_2025", programmeId: plain.be, programmes: [{ id: plain.be, level: "UG", allied: false, batches: {} }], performance: { "4.3": {}, "4.4": {}, "4.5": {} }, teachers: {}, college: { programmes: [], teachers: {} }, judged: {} });
    await expect(saveScenario(plain.people.iqac!, { kind: "NBA", year: YEAR, departmentId: plain.mech, programmeId: plain.be, name: "ZZ early", inputs: w })).rejects.toMatchObject({ key: "insights.nbaNew.refuseFormat" });
    gate.open = true;
    expect(await simulateNbaDoor(plain.people.iqac!, { programmeId: plain.be, year: YEAR })).toMatchObject({ format: "TIER2_2025" });
  });

  it("the page: a sample college is told that the format has not been compared; a college with the gate shut has the former simulator", async () => {
    const { NbaSimulatorPage } = await import("@/components/iqac/nba-simulator-page");
    const draw = async (ctx: ActiveContext, query: object) => renderToStaticMarkup(React.createElement(ToastProvider, null, await NbaSimulatorPage({ ctx, t: translator("en"), locale: "en", query, here: "/iqac/simulator", header: null, canSave: true })));
    const sample = await draw(c.people.iqac!, { year: "2026" });
    expect(sample).toContain("nba-report-simulator");
    expect(sample).toContain("Tier II format, January 2025");
    expect(sample).toContain("This format has not yet been compared");
    expect(sample).toContain('name="programmeId"');
    const shut = await draw(plain.people.iqac!, { year: "2026" });
    expect(shut).toContain('data-testid="sim-nba-S"');
    expect(shut).not.toContain("nba-report-simulator");
    expect(shut).not.toContain("Tier II format");
    // A former scenario on the sample's page: its own figures by its own rules, to read only.
    const old = (await saveScenario(c.people.iqac!, { kind: "NBA", year: YEAR, departmentId: c.mech, name: "ZZ old one", inputs: former })).items[0]!;
    const loaded = await draw(c.people.iqac!, { year: "2026", load: old.id });
    expect(loaded).toContain("This scenario was saved on the former format");
    expect(loaded).toContain(`data-testid="sim-total">${nbaTotals(former).total.toFixed(2)}`);
    expect(loaded).not.toContain('name="inputs"');
    expect(loaded).toContain("Former format");
  });
});

describe("a department with no such course", () => {
  it("keeps its own page beside the courses': its scenarios are listed, and no other department's course is shown for it", async () => {
    const { NbaSimulatorPage } = await import("@/components/iqac/nba-simulator-page");
    const dept = (await db.department.create({ data: { schoolId: c.school, code: "PGO", name: "ZZ PGO" }, select: { id: true } })).id;
    await db.programme.create({ data: { schoolId: c.school, departmentId: dept, code: "MTPGO", name: "ZZ MTPGO", level: "PG", durationYears: 2, intake: 18, regulator: "AICTE", stream: "ENGINEERING" } });
    await saveScenario(c.people.iqac!, { kind: "NBA", year: YEAR, departmentId: dept, name: "ZZ of the PG department", inputs: former });
    const page = renderToStaticMarkup(React.createElement(ToastProvider, null, await NbaSimulatorPage({ ctx: c.people.iqac!, t: translator("en"), locale: "en", query: { year: "2026", departmentId: dept }, here: "/iqac/simulator", header: null, canSave: true })));
    expect(page).toContain("ZZ of the PG department");
    expect(page).not.toContain("nba-report-simulator");
  });
});

describe("the placement sheet for the Board", () => {
  it("says which way of counting it uses, under its rows", async () => {
    const lines = (await placementExport(c.people.tpo!, "NBA", 2026)).csv.trim().split("\n");
    const notes = lines.filter((l) => l.startsWith("NOTE,"));
    expect(notes.join("\n")).toContain("A graduate who went on to another course of this college is in both batches");
    expect(notes.join("\n")).toContain("NAAC's manual for affiliated colleges counts over the students who passed, its manual for autonomous ones over every student of the final year. The ranking takes each level and length of course by itself.");
    expect(lines.indexOf(notes[0]!)).toBeGreaterThan(lines.findIndex((l) => l.startsWith("2026,")));
  });
});

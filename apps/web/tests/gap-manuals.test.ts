/**
 * Which list a college's NAAC estimate and self-study are read by:
 *
 *   NAAC-10  The council's own lists of 2023 (56 metrics for an affiliated college, 85 for an autonomous one), each number
 *            and weight as its manual prints it. An open cycle keeps its older list until the coordinator moves it; the
 *            yearly report keeps the older one always.
 *   NAAC-11  The five bands of the council's own benchmark sheets, and no score where the sheet leaves a gap.
 *   NAAC-18  A college of law, teacher education or health sciences alone gets its records and a sentence, no score.
 *
 * Scratch ZZ colleges of this suite's own, removed after by the ids collected here.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { iqacCycleSchema, naacFormulaIdSchema, naacFrameworkSchema, NAAC_FRAMEWORKS, NAAC_SCALES, type IqacPredictor, type NaacFramework, type StreamCode } from "@edulink/contracts";
import { PredictorCycleCard } from "@/components/iqac/predictor-cycle";
import { ENDPOINTS } from "@/lib/api-catalog";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import { prerenderToNodeStream } from "react-dom/static";
import { cgpaFromRows, iqacOverview, listCycles, openCycle, predictorFor, recomputeCycle, scoreQualitative } from "@/lib/iqac";
import { benchmarksView, benchmarkStatus, signBenchmarks } from "@/lib/iqac-benchmarks";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import { compareScenarios, listScenarios, naacInsights, simulateNaacDoor, saveScenario } from "@/lib/iqac-insights";
import { simulateNaac } from "@/lib/accreditation-insights";
import { cgpaOf, evaluate, FORMULAS, scaleOf, type Facts } from "@/lib/iqac-rules";
import { actionKey } from "@/lib/safety-labels";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

/** Who the pages read as signed in. */
const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx }));
(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const t = translator("en");
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgma${randomUUID().replaceAll("-", "")}`;
type College = { id: string; iqac: { user: string; membership: string } };
const c = {} as Record<"arts" | "autonomous" | "law" | "mixed" | "hospital", College>;

/** The academic year of today, for windows whose last years have not begun. */
const now = new Date();
const YEAR = now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
const WINDOW = { windowFrom: `${YEAR - 2}-06-01`, windowTo: `${YEAR + 3}-05-31` };

const ctx = (at: College, role = "IQAC"): ActiveContext =>
  ({ sessionId: "zz", membershipId: at.iqac.membership, schoolId: at.id, role, user: { id: at.iqac.user, name: "ZZ Gap manuals", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } }) as ActiveContext;

async function people(schoolId: string, role: string, count: number) {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ ${role} ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role, status: "ACTIVE", joinedAt: new Date("2015-07-01T06:00:00Z") })) });
  return rows;
}
async function college(name: string, streams: StreamCode[], programmes: (StreamCode | null)[], kind = "COLLEGE"): Promise<College> {
  const n = schools.length + 1;
  const s = await db.school.create({ data: { name: `ZZ Gap manuals ${name} ${STAMP}`, slug: `zz-gap-manuals-${n}-${STAMP}`, code: `ZGMA${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-manuals-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, streamsJson: JSON.stringify(streams) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: s.id, module })) });
  const dept = (await db.department.create({ data: { schoolId: s.id, code: "ZZM", name: "ZZ Manuals" }, select: { id: true } })).id;
  await db.programme.createMany({ data: programmes.map((stream, i) => ({ schoolId: s.id, departmentId: dept, code: `ZZM${i}`, name: `ZZ Programme ${i}`, level: "UG", durationYears: 3, intake: 60, regulator: "UGC", stream })) });
  return { id: s.id, iqac: (await people(s.id, "IQAC", 1))[0]! };
}
const closeAll = (at: College) => db.accreditationCycle.updateMany({ where: { schoolId: at.id }, data: { status: "CLOSED" } });
/** The college's one open cycle, as the desk opens it today. */
const newCycle = async (at: College) => {
  await closeAll(at);
  return (await openCycle(ctx(at), WINDOW)).items.find((x) => x.status === "OPEN")!;
};
/** A cycle as one opened before the list of 2023 stood. */
const olderCycle = async (at: College, framework = "AFFILIATED_UG") => {
  await closeAll(at);
  return (await db.accreditationCycle.create({ data: { schoolId: at.id, framework, institutionType: "COLLEGE", ...WINDOW, createdByUserId: at.iqac.user }, select: { id: true } })).id;
};
const metric = (p: IqacPredictor, code: string) => p.criteria.flatMap((x) => x.kis.flatMap((k) => k.metrics)).find((m) => m.code === code)!;
const rowsOf = (body: string) => (JSON.parse(body) as FilingDocument).sections.flatMap((s) => s.table?.rows ?? []);
const move = async (at: College, cycleId: string) => {
  const { POST } = await import("@/app/api/v1/iqac/cycles/[cycleId]/move/route");
  __resetCookies();
  __setHeaders({});
  await createSession(at.iqac.user, { schoolId: at.id, role: "IQAC" as never });
  return POST(new Request("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ cycleId }) });
};
/** A page's async parts awaited, for React to draw the rest. */
async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
async function html(node: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", asset: dictionaryAsset("en") } as never, React.createElement(ToastProvider, null, await settled(node))));
  const chunks: Buffer[] = [];
  for await (const x of prelude) chunks.push(Buffer.from(x as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
}

beforeAll(async () => {
  c.arts = await college("Arts", ["ARTS"], ["ARTS"]);
  c.autonomous = await college("Autonomous", ["ARTS"], ["ARTS"], "AUTONOMOUS_COLLEGE");
  c.law = await college("Law", ["LAW"], ["LAW", null]);
  c.mixed = await college("Law and arts", ["LAW", "ARTS"], ["LAW", "ARTS"]);
  c.hospital = await college("Nursing", ["HEALTH_SCIENCES"], []);
  // Thirty students to one teacher, the edge the affiliated sheet leaves out.
  await people(c.arts.id, "FACULTY", 1);
  await people(c.arts.id, "STUDENT", 30);
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) await db.session.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

type Page = "home" | "predictor" | "simulator" | "accreditation" | "college";
const PAGES: [Page, string][] = [["home", "IQAC"], ["predictor", "IQAC"], ["simulator", "IQAC"], ["accreditation", "PRINCIPAL"], ["college", "PRINCIPAL"]];
const PAGE = {
  home: () => import("@/app/(app)/iqac/page"),
  predictor: () => import("@/app/(app)/iqac/predictor/page"),
  simulator: () => import("@/app/(app)/iqac/simulator/page"),
  accreditation: () => import("@/app/(app)/principal/accreditation/page"),
  college: () => import("@/app/(app)/principal/college/page"),
};
/** A page as this reader of the college is given it. */
async function pageAt(at: College, role: string, page: Page): Promise<string> {
  who.ctx = ctx(at, role);
  const { default: Component } = await PAGE[page]();
  return html(await (Component as (p: unknown) => Promise<React.ReactElement>)({ searchParams: Promise.resolve({}) }));
}

/** Table 2 of each manual: the marks of every key indicator, and its count of metrics. */
const PRINTED = {
  AFFILIATED_2023: {
    ql: 22, qn: 34, criteria: [100, 350, 110, 100, 140, 100, 100],
    kis: { "1.1": 20, "1.2": 30, "1.3": 30, "1.4": 20, "2.1": 40, "2.2": 40, "2.3": 40, "2.4": 40, "2.5": 40, "2.6": 90, "2.7": 60, "3.1": 10, "3.2": 15, "3.3": 25, "3.4": 40, "3.5": 20, "4.1": 30, "4.2": 20, "4.3": 30, "4.4": 20, "5.1": 50, "5.2": 35, "5.3": 45, "5.4": 10, "6.1": 15, "6.2": 12, "6.3": 33, "6.4": 10, "6.5": 30, "7.1": 50, "7.2": 30, "7.3": 20 },
  },
  AUTONOMOUS_2023: {
    ql: 35, qn: 50, criteria: [150, 300, 150, 100, 100, 100, 100],
    kis: { "1.1": 50, "1.2": 30, "1.3": 50, "1.4": 20, "2.1": 20, "2.2": 30, "2.3": 50, "2.4": 50, "2.5": 50, "2.6": 50, "2.7": 50, "3.1": 20, "3.2": 10, "3.3": 10, "3.4": 30, "3.5": 10, "3.6": 50, "3.7": 20, "4.1": 30, "4.2": 20, "4.3": 30, "4.4": 20, "5.1": 30, "5.2": 30, "5.3": 30, "5.4": 10, "6.1": 15, "6.2": 10, "6.3": 30, "6.4": 15, "6.5": 30, "7.1": 50, "7.2": 30, "7.3": 20 },
  },
} as const;
const LISTS = ["AFFILIATED_2023", "AUTONOMOUS_2023"] as const;
const listOf = (code: string) => (NAAC_FRAMEWORKS as Record<string, NaacFramework>)[code];

describe("NAAC-10: the council's own lists of 2023", () => {
  it.each(LISTS)("%s adds up to the marks and the count of metrics its manual prints", (code) => {
    const fw = listOf(code);
    expect(fw?.metrics.length).toBe(PRINTED[code].ql + PRINTED[code].qn);
    const of = (test: (m: NaacFramework["metrics"][number]) => boolean) => fw!.metrics.filter(test).reduce((a, m) => a + m.weight, 0);
    expect(fw!.metrics.filter((m) => m.kind === "QL")).toHaveLength(PRINTED[code].ql);
    expect(Object.fromEntries(Object.keys(PRINTED[code].kis).map((ki) => [ki, of((m) => m.ki === ki)]))).toEqual(PRINTED[code].kis);
    expect(PRINTED[code].criteria.map((_, i) => of((m) => m.code.startsWith(`${i + 1}.`)))).toEqual(PRINTED[code].criteria);
    expect(new Set(fw!.metrics.map((m) => m.code)).size).toBe(fw!.metrics.length);
  });

  it.each(LISTS)("%s: every measured metric is read by the council's sheet, by options, by the survey's mean, or says why it has no score", (code) => {
    for (const m of listOf(code)!.metrics) {
      if (m.kind === "QL") expect(m.formula, m.code).toBeNull();
      else if (!m.formula) expect(m.without, m.code).toBeTruthy();
      else if (!NAAC_SCALES[code]?.[m.formula]) expect(["options", "direct"], m.code).toContain(FORMULAS[m.formula].scale.type);
    }
  });

  it("a new cycle is on the list of 2023: the ratio is 2.2.1 with 40 marks, the pass percentage 45, and the self-study prints them", async () => {
    const cycle = await newCycle(c.arts);
    const p = await predictorFor(ctx(c.arts), cycle.id);
    expect(metric(p, "2.2.1")).toMatchObject({ weight: 40, kind: "QN", value: 30 });
    expect(metric(p, "2.6.3")).toMatchObject({ weight: 45, value: null, score: null });
    expect(p.cycle).toMatchObject({ edition: "2023", list: "AFFILIATED_2023", metricCount: 56 });
    const paper = await buildFiling(c.arts.id, "SSR", YEAR, cycle.id);
    expect(rowsOf(paper.body).find((r) => r[0] === "2.2.1")).toMatchObject({ 2: "QnM", 3: 40, 4: 30 });
    expect(paper.body).toContain("NAAC manual for affiliated and constituent colleges, July 2023");
    // An installed phone reads the cycle and its formulas by the codes it was built with.
    expect(naacFrameworkSchema.safeParse(p.cycle.framework).success).toBe(true);
    for (const m of p.criteria.flatMap((x) => x.kis.flatMap((k) => k.metrics))) expect(m.formula === null || naacFormulaIdSchema.safeParse(m.formula).success, m.code).toBe(true);
    expect(iqacCycleSchema.parse(p.cycle)).toEqual(p.cycle);
  }, 60_000);

  it("a college that has opened no cycle yet is given the self-study on the list of 2023, and the yearly report on the older one", async () => {
    const ratio = async (kind: "SSR" | "AQAR") => rowsOf((await buildFiling(c.mixed.id, kind, YEAR, null)).body).find((r) => /teacher ratio/i.test(String(r[1])))!;
    expect(await ratio("SSR")).toMatchObject({ 0: "2.2.1", 3: 40 });
    // The yearly form asks for the numbers and has no weights.
    expect(await ratio("AQAR")).toMatchObject({ 0: "2.2.2", 2: "QnM" });
  }, 60_000);

  it("a metric without a score names the figure that is not on record, not one that is counted and is 0", async () => {
    const p = await predictorFor(ctx(c.autonomous), (await newCycle(c.autonomous)).id);
    expect(metric(p, "3.4.3")).toMatchObject({ value: null, score: null });
    expect(metric(p, "3.4.3").why).toBe("No score: Full-time teachers of the period, each counted once — no faculty records in the window yet.");
  }, 60_000);

  it("the grade says how many of the window's years it counts, beside it", async () => {
    const cycle = await olderCycle(c.arts);
    const p = await recomputeCycle(ctx(c.arts), cycle);
    expect(p.cycle.years).toEqual({ counted: 3, of: 5 });
    expect(await html(React.createElement(PredictorCycleCard, { t, locale: "en", predictor: p, back: "/x" }))).toContain("3 of 5 years counted");
  }, 60_000);

  it("an open cycle keeps the older list until the coordinator moves it, once; the yearly report is the same document before and after", async () => {
    const at = c.autonomous;
    const cycle = await olderCycle(at, "AUTONOMOUS");
    const activity = (await db.activity.create({ data: { schoolId: at.id, kind: "NSS", title: "ZZ camp", at: `${YEAR}-08-01`, participants: 5 }, select: { id: true } })).id;
    const write = (code: string, score: number, note: string) => scoreQualitative(ctx(at), cycle, code, { score, note, fileIds: [], evidence: [{ type: "Activity", id: activity }] });
    await write("7.2.1", 3, "ZZ two practices");
    await write("2.3.1", 2, "ZZ student centred");
    await write("2.3.2", 2, "ZZ tools");
    const before = await recomputeCycle(ctx(at), cycle);
    expect(before.cycle).toMatchObject({ framework: "AUTONOMOUS", metricCount: 76 });
    expect(before.cycle.edition).toBeUndefined();
    await signBenchmarks(ctx(at), { version: (await benchmarksView(ctx(at))).version });
    expect((await benchmarkStatus(at.id))!.provisional).toBe(false);
    const saved = await saveScenario(ctx(at), { kind: "NAAC", cycleId: cycle, name: "ZZ before the move", inputs: { facts: (await simulateNaacDoor(ctx(at), { cycleId: cycle })).inputs.facts, ql: { "7.2.1": 4 }, nirf: null } });
    const scenario = saved.items[0]!;
    const yearly = await buildFiling(at.id, "AQAR", YEAR - 1, cycle);

    const res = await move(at, cycle);
    expect(res.status).toBe(200);
    const after = await predictorFor(ctx(at), cycle);
    expect(after.cycle).toMatchObject({ framework: "AUTONOMOUS", list: "AUTONOMOUS_2023", metricCount: 85 });
    // Asked in the same words, so carried with its score; joined with another question, so waiting.
    expect(metric(after, "7.2.1")).toMatchObject({ score: 3, note: "ZZ two practices" });
    expect(metric(after, "2.3.1").score).toBeNull();
    expect(await db.auditLog.count({ where: { schoolId: at.id, action: "iqac.cycle.move" } })).toBe(1);
    expect(actionKey("iqac.cycle.move")).toBe("audit.iqacCycleMove");
    expect((await buildFiling(at.id, "AQAR", YEAR - 1, cycle)).body).toBe(yearly.body);
    // The signature was on other numbers.
    expect((await benchmarkStatus(at.id))!.provisional).toBe(true);
    // A scenario stays on the list it was made on, and is not compared with today's list.
    expect((await listScenarios(ctx(at), { kind: "NAAC", cycleId: cycle })).items[0]).toMatchObject({ id: scenario.id, result: scenario.result });
    expect((await simulateNaacDoor(ctx(at), { scenarioId: scenario.id })).list).toBeUndefined();
    const second = await saveScenario(ctx(at), { kind: "NAAC", cycleId: cycle, name: "ZZ after the move", inputs: (await simulateNaacDoor(ctx(at), { cycleId: cycle })).inputs });
    await expect(compareScenarios(ctx(at), scenario.id, second.items.find((x) => x.name === "ZZ after the move")!.id)).rejects.toMatchObject({ key: "insights.refuseCompareLists" });

    expect((await move(at, cycle)).status).toBe(409);
    // Written once on the new list, it answers both of the older questions the manual joined.
    await write("2.3.1", 3, "ZZ both in one");
    const again = rowsOf((await buildFiling(at.id, "AQAR", YEAR - 1, cycle)).body);
    expect(again.filter((r) => String(r[4]).startsWith("ZZ both in one")).map((r) => r[0])).toEqual(["2.3.1", "2.3.2"]);
    await closeAll(at);
    expect((await move(at, cycle)).status).toBe(409);
  }, 120_000);

  it("only the coordinator moves a cycle, and the door is in the catalogue", async () => {
    expect(ENDPOINTS.find((e) => e.path === "/api/v1/iqac/cycles/{cycleId}/move")).toMatchObject({ method: "POST", access: ["IQAC"] });
    const cycle = await olderCycle(c.arts);
    await expect((await import("@/lib/iqac")).moveCycle(ctx(c.arts, "PRINCIPAL"), cycle)).rejects.toMatchObject({ key: "access.wrongRoleForThisAction" });
  }, 60_000);
});

describe("NAAC-11: the bands of the council's own sheets", () => {
  const cases: [string, Parameters<typeof evaluate>[0], Facts, (typeof LISTS)[number], number | null][] = [
    ["one paper a teacher, affiliated", "PAPERS_PER_TEACHER_ONCE", { papers: 10, teachersOnce: 10 }, "AFFILIATED_2023", 1],
    ["ten papers a teacher, affiliated", "PAPERS_PER_TEACHER_ONCE", { papers: 100, teachersOnce: 10 }, "AFFILIATED_2023", 4],
    ["five papers a teacher, autonomous", "PAPERS_PER_TEACHER_ONCE", { papers: 50, teachersOnce: 10 }, "AUTONOMOUS_2023", 4],
    ["40 per cent of the students in projects", "PROJECT_WORK_PCT", { projectStudents: 40, studentsLatest: 100 }, "AFFILIATED_2023", 4],
    ["five students a computer", "STUDENT_COMPUTER_RATIO", { studentsLatest: 100, computers: 20 }, "AFFILIATED_2023", 4],
    ["twenty students a computer", "STUDENT_COMPUTER_RATIO", { studentsLatest: 100, computers: 5 }, "AFFILIATED_2023", 2],
    ["consultancy of 32 lakh, which the sheet leaves out", "CONSULTANCY_REVENUE", { consultancyLakhs: 32 }, "AUTONOMOUS_2023", null],
    ["consultancy of 30 lakh, the last figure of the sheet's band 25-30", "CONSULTANCY_REVENUE", { consultancyLakhs: 30 }, "AUTONOMOUS_2023", 3],
    ["consultancy of 10 lakh", "CONSULTANCY_REVENUE", { consultancyLakhs: 10 }, "AUTONOMOUS_2023", 1],
    ["consultancy of 35 lakh", "CONSULTANCY_REVENUE", { consultancyLakhs: 35 }, "AUTONOMOUS_2023", 4],
    ["thirty students a teacher, which the affiliated sheet leaves out", "STUDENT_TEACHER_RATIO", { studentsLatest: 30, teachersLatest: 1 }, "AFFILIATED_2023", null],
    ["thirty students a teacher, autonomous", "STUDENT_TEACHER_RATIO", { studentsLatest: 30, teachersLatest: 1 }, "AUTONOMOUS_2023", 2],
    ["competitive examinations, of those neither placed nor studying further", "EXAMS_OF_THE_REST_PCT", { competitiveQualified: 5, outgoingPassed: 100, placed: 30, higherStudies: 20 }, "AFFILIATED_2023", 4],
    ["competitive examinations, 1 per cent of all outgoing", "COMPETITIVE_EXAMS_PCT", { competitiveQualified: 1, outgoing: 100, outgoingPassed: 100 }, "AUTONOMOUS_2023", 4],
  ];
  it.each(cases)("%s", (_, formula, facts, list, score) => {
    expect(evaluate(formula, facts, list).value).not.toBeNull();
    expect(evaluate(formula, facts, list).score).toBe(score);
  });

  it("one paper a teacher is 1 of 4 on the predictor of an affiliated college, not the full 4", async () => {
    await db.researchItem.create({ data: { schoolId: c.arts.id, kind: "PUBLICATION", title: "ZZ paper", year: YEAR, indexing: "UGC_CARE" } });
    const cycle = await newCycle(c.arts);
    const p = await predictorFor(ctx(c.arts), cycle.id);
    const papers = p.criteria.flatMap((x) => x.kis.flatMap((k) => k.metrics)).find((m) => /research papers/i.test(m.text) && m.kind === "QN")!;
    expect(papers).toMatchObject({ value: 1, score: 1 });
    expect(papers.why).toBe("The figure is 1. On NAAC's benchmark sheet 4 needs ≥ 10: 1 of 4.");
  }, 60_000);

  it("a figure the sheet leaves out has no score, the page says so, and it stands in neither sum of the grade", async () => {
    const cycle = await newCycle(c.arts);
    const p = await predictorFor(ctx(c.arts), cycle.id);
    expect(metric(p, "2.2.1")).toMatchObject({ value: 30, score: null, gainPerUnit: 0 });
    expect(metric(p, "2.2.1").why).toBe("The figure is 30. NAAC's benchmark sheet does not say which score it earns, so none is given and the metric takes no part in the estimate.");
    expect(p.criteria[1]!.kis.find((k) => k.code === "2.2")!.noScore).toBe(true);
    const fw = listOf("AFFILIATED_2023")!;
    const scores = new Map(p.criteria.flatMap((x) => x.kis.flatMap((k) => k.metrics.map((m) => [m.code, m.score] as [string, number | null]))));
    const without = { ...fw, metrics: fw.metrics.filter((m) => m.code !== "2.2.1") };
    expect(p.cycle.cgpa).toBe(cgpaOf(without, scores));
    expect(await cgpaFromRows(cycle.id, "AFFILIATED_2023")).toBe(p.cycle.cgpa);
    // The simulator reads the same list by the same bands, and the insights leave the metric alone.
    const sim = await simulateNaacDoor(ctx(c.arts), { cycleId: cycle.id });
    expect(sim).toMatchObject({ framework: "AFFILIATED_UG", list: "AFFILIATED_2023", cgpa: p.cycle.cgpa });
    expect(sim.metrics.find((m) => m.code === "2.2.1")).toMatchObject({ value: 30, noScore: true });
    expect((await naacInsights(ctx(c.arts), { cycleId: cycle.id })).ranked.map((r) => r.code)).not.toContain("2.2.1");
    expect(simulateNaac(fw, { facts: { ...sim.inputs.facts, studentsLatest: 19 }, ql: {} }).scores.get("2.2.1")).toBe(4);
  }, 60_000);

  it("the coordinator signs the council's bands for the college's own list, as the sheet prints them", async () => {
    await olderCycle(c.arts);
    expect((await benchmarksView(ctx(c.arts))).bands).toBeUndefined();
    await newCycle(c.arts);
    const view = await benchmarksView(ctx(c.arts));
    expect(view.bands!.find((b) => b.code === "1.3.2")!.bands).toEqual(["≥ 35", "≥ 20, < 35", "≥ 10, < 20", "≥ 5, < 10", "< 5"]);
    expect(scaleOf("PROJECT_WORK_PCT", "AFFILIATED_UG")).toEqual(FORMULAS.PROJECT_WORK_PCT.scale);
  }, 60_000);
});

describe("NAAC-18: a college NAAC grades by a manual of its own", () => {
  const SENTENCE = "NAAC grades a college that teaches law alone by its own manual for law colleges, which is not in the platform. The college's records are shown, with no score and no grade.";

  it("a law college sees its records and the sentence, and no score or grade on any door, also where one was stored before", async () => {
    const cycle = await newCycle(c.law);
    await db.accreditationCycle.update({ where: { id: cycle.id }, data: { cgpa: 2.4 } });
    const [p, overview, cycles] = [await predictorFor(ctx(c.law), cycle.id), await iqacOverview(ctx(c.law)), await listCycles(ctx(c.law))];
    for (const x of [p.cycle, overview.cycle!, cycles.items[0]!]) expect(x).toMatchObject({ cgpa: null, grade: null, ownManual: SENTENCE });
    expect(p).toMatchObject({ criteria: [], cheapest: [], trend: [], nextBand: null });
    expect(overview).toMatchObject({ cheapest: [], nextBand: null });
    expect(p.records!.length).toBeGreaterThan(20);
    const shown = await html(React.createElement(PredictorCycleCard, { t, locale: "en", predictor: p, back: "/x" }));
    expect(shown).toContain("which is not in the platform");
    expect(shown).not.toContain(t("iqac.cgpaLabel"));
    expect(shown).not.toContain(t("iqac.topBand"));
    await recomputeCycle(ctx(c.law), cycle.id);
    expect(await db.metricScore.count({ where: { cycleId: cycle.id, score: { not: null } } })).toBe(0);
    expect((await db.accreditationCycle.findUniqueOrThrow({ where: { id: cycle.id }, select: { cgpa: true } })).cgpa).toBeNull();
    for (const act of [() => naacInsights(ctx(c.law), { cycleId: cycle.id }), () => simulateNaacDoor(ctx(c.law), { cycleId: cycle.id }), () => scoreQualitative(ctx(c.law), cycle.id, "7.2.1", { score: 3, note: "", fileIds: [], evidence: [] })])
      await expect(act()).rejects.toMatchObject({ key: "iqac.refuseOwnManual", status: 409 });
    expect((await buildFiling(c.law.id, "SSR", YEAR, cycle.id)).body).toContain("NAAC grades a college that teaches law alone by its manual for law colleges");
  }, 60_000);

  it("none of the pages that print the estimate shows a score or a grade there, and each says why", async () => {
    await closeAll(c.law);
    await db.accreditationCycle.create({ data: { schoolId: c.law.id, framework: "AFFILIATED_2023", institutionType: "COLLEGE", ...WINDOW, cgpa: 3.62, cgpaComputedAt: new Date(), createdByUserId: c.law.iqac.user } });
    for (const [page, role] of PAGES) {
      const shown = (await pageAt(c.law, role, page)).replace(/<[^>]+>/g, " ");
      expect(shown, page).toContain("which is not in the platform");
      expect(shown, page).not.toContain("3.62");
      expect(shown, page).not.toContain("A++");
      expect(shown, page).not.toContain(t("iqac.topBand"));
    }
  }, 90_000);

  it("the same pages at a college on the general list name its list and count its years, and a moved cycle's simulator opens", async () => {
    await newCycle(c.arts);
    for (const [page, role] of PAGES) {
      const shown = await pageAt(c.arts, role, page);
      expect(shown, page).not.toContain("which is not in the platform");
      if (page !== "simulator") expect(shown, page).toContain("3 of 5 years counted");
      if (page === "home" || page === "predictor") expect(shown, page).toContain("Affiliated college, NAAC manual of July 2023");
    }
    expect(await pageAt(c.arts, "IQAC", "predictor")).toContain("The five bands of NAAC's own benchmark sheet");
    await olderCycle(c.arts);
    const older = await pageAt(c.arts, "IQAC", "predictor");
    expect(older).toContain("Move to NAAC's list of 2023");
    expect(await pageAt(c.arts, "PRINCIPAL", "predictor")).not.toContain('data-testid="cycle-move"');
  }, 90_000);

  it("a college that teaches anything beside law keeps the general list, and so does the law college on the day it adds an arts programme", async () => {
    const mixed = await newCycle(c.mixed);
    expect(mixed.ownManual).toBeUndefined();
    expect(mixed.cgpa).not.toBeNull();
    expect((await listCycles(ctx(c.hospital))).items).toEqual([]);
    expect((await newCycle(c.hospital)).ownManual).toContain("health sciences");
    const dept = (await db.department.findFirstOrThrow({ where: { schoolId: c.law.id }, select: { id: true } })).id;
    await db.programme.create({ data: { schoolId: c.law.id, departmentId: dept, code: "ZZMBA", name: "ZZ BA", level: "UG", durationYears: 3, intake: 60, regulator: "UGC", stream: "ARTS" } });
    const after = await recomputeCycle(ctx(c.law), (await listCycles(ctx(c.law))).items[0]!.id);
    expect(after.cycle.ownManual).toBeUndefined();
    expect(after.cycle.cgpa).not.toBeNull();
  }, 60_000);
});

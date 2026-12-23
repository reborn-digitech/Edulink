/**
 * THE NAAC PREDICTOR AND THE FIGURES A COORDINATOR TYPES, as its reader sees them (24 December 2026): a figure is never
 * larger than what it is a part of (QUA-4), the documents given stand with the metrics that read them (QUA-5), a teacher
 * is named once (QUA-6), an older scenario takes today's ranking figures where it holds none (QUA-8), each cycle asks
 * only for the ticks its list counts (QUA-12), and the sentences say what is so.
 *
 * Scratch ZZ colleges of this suite's own, removed after by the ids collected here.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { IQAC_OPTION_LISTS, type IqacPredictor } from "@edulink/contracts";
import { saveInputsAction, saveTickAction } from "@/app/(app)/iqac/actions";
import { EnteredFigures } from "@/components/iqac/entered-figures";
import { EnteredOptions } from "@/components/iqac/entered-options";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { predictorFor, recomputeCycle, saveEnteredInputs, scoreQualitative } from "@/lib/iqac";
import { readEntered } from "@/lib/iqac-facts";
import { discard } from "@/lib/uploads";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx }));
(globalThis as { React?: typeof React }).React = React;
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const db = new PrismaClient();
const STAMP = Date.now();
const t = translator("en");
const schools: string[] = [];
const users: string[] = [];
const stored: string[] = [];
const id = () => `zzgvf${randomUUID().replaceAll("-", "")}`;
type College = { id: string; user: string; membership: string; cycle: string; file: string };
const c = {} as Record<"arts" | "own" | "law", College>;
const WINDOW = { windowFrom: "2021-06-01", windowTo: "2026-05-31" };

const ctx = (at: College, role = "IQAC"): ActiveContext =>
  ({ sessionId: "zz", membershipId: at.membership, schoolId: at.id, role, user: { id: at.user, name: "ZZ Gap vfigures", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } }) as ActiveContext;

async function people(schoolId: string, role: string, count: number) {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ vfigures ${role} ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role, status: "ACTIVE", joinedAt: new Date("2015-07-01T06:00:00Z") })) });
  return rows;
}
async function college(name: string, kind: string, stream: string, framework: string): Promise<College> {
  const n = schools.length + 1;
  const s = await db.school.create({ data: { name: `ZZ Gap vfigures ${name} ${STAMP}`, slug: `zz-gap-vfigures-${n}-${STAMP}`, code: `ZGVF${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-vfigures-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, nirfCategory: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify([stream]) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "SCHOLARSHIPS"].map((module) => ({ schoolId: s.id, module })) });
  const departmentId = (await db.department.create({ data: { schoolId: s.id, code: "ZZV", name: "ZZ Figures" }, select: { id: true } })).id;
  const programmeId = (await db.programme.create({ data: { schoolId: s.id, departmentId, code: "ZZV1", name: "ZZ Programme", level: "UG", durationYears: 3, intake: 60, regulator: "UGC", stream }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId: s.id, programmeId, name: "ZZ scheme", effectiveYear: 2020 }, select: { id: true } })).id;
  await db.course.createMany({ data: [1, 2, 3].map((i) => ({ schoolId: s.id, schemeId, code: `ZZC${i}`, name: `ZZ Course ${i}`, semester: 1 })) });
  const [desk] = await people(s.id, "IQAC", 1);
  for (const f of (await people(s.id, "FACULTY", 3)).slice(0, 2)) await db.facultyRecord.create({ data: { schoolId: s.id, membershipId: f.membership, designation: "ASSISTANT_PROFESSOR", appointment: "PERMANENT", highestQualification: "PHD", joinedOn: "2015-07-01" } });
  const file = `zz-gap-vfigures-${n}-${STAMP}`;
  await db.iqacFile.create({ data: { schoolId: s.id, fileId: file, title: "ZZ audited accounts", purpose: "EVIDENCE", uploadedByUserId: desk!.user, uploadedByMembershipId: desk!.membership } });
  const cycle = (await db.accreditationCycle.create({ data: { schoolId: s.id, framework, institutionType: kind, ...WINDOW, createdByUserId: desk!.user }, select: { id: true } })).id;
  const made = { id: s.id, user: desk!.user, membership: desk!.membership, cycle, file };
  await recomputeCycle(ctx(made), cycle);
  return made;
}
/** The cycle as it was typed before the rules, and nothing else on it. */
const typed = async (at: College, entered: object) => {
  await db.accreditationCycle.update({ where: { id: at.cycle }, data: { enteredJson: JSON.stringify(entered) } });
  await recomputeCycle(ctx(at), at.cycle);
};
const entered = async (at: College) => readEntered((await db.accreditationCycle.findUniqueOrThrow({ where: { id: at.cycle }, select: { enteredJson: true } })).enteredJson);
const metrics = (p: IqacPredictor) => p.criteria.flatMap((x) => x.kis.flatMap((k) => k.metrics));
const metric = async (at: College, code: string) => metrics(await predictorFor(ctx(at), at.cycle)).find((m) => m.code === code)!;
/** A metric as a computation left it, for what the page makes of it. */
const row = (at: College, metricCode: string, evidence: object, value: number | null = null) =>
  db.metricScore.create({ data: { schoolId: at.id, cycleId: at.cycle, metricCode, kind: "QN", runId: `2023:zz-${id()}`, value, score: value === null ? null : 4, evidenceJson: JSON.stringify({ rows: [], files: [], inputs: [], ...evidence }) } });
const input = (key: string, value: number | null, reason: string | null = null) => ({ key, value, source: value === null ? "MISSING" : "ROWS", reason });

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
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
}
const PAGE = {
  home: () => import("@/app/(app)/iqac/page"),
  predictor: () => import("@/app/(app)/iqac/predictor/page"),
  simulator: () => import("@/app/(app)/iqac/simulator/page"),
};
async function pageAt(at: College, page: keyof typeof PAGE, query: object = {}): Promise<string> {
  who.ctx = ctx(at);
  const { default: Component } = await PAGE[page]();
  return html(await (Component as (p: unknown) => Promise<React.ReactElement>)({ searchParams: Promise.resolve(query) }));
}
/** The figures form as the browser posts it. */
async function post(at: College, fields: Record<string, string>, withFile = true) {
  __resetCookies();
  __setHeaders({});
  await createSession(at.user, { schoolId: at.id, role: "IQAC" });
  const form = new FormData();
  for (const [k, v] of Object.entries({ back: "/iqac/predictor", cycleId: at.cycle, ...fields })) form.set(k, v);
  if (withFile) form.set("file", new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "zz-accounts-2025.pdf", { type: "application/pdf" }));
  const answer = await saveInputsAction(FORM_IDLE, form);
  if (answer.ok) stored.push(...Object.values((await entered(at)).byYear ?? {}).flatMap((years) => Object.values(years).flatMap((f) => f.fileIds ?? [])).filter((f) => f !== at.file));
  return answer;
}
const year = (key: string, value: string, y = 2025) => ({ [`was_yr_${key}_${y}`]: "", [`yr_${key}_${y}`]: value });
const [TOTAL, INFRA, MAINTENANCE] = ["NON_SALARY_EXPENDITURE_LAKHS", "INFRA_EXPENDITURE_LAKHS", "MAINTENANCE_EXPENDITURE_LAKHS"] as const;

beforeAll(async () => {
  c.arts = await college("Arts", "COLLEGE", "ARTS", "AFFILIATED_2023");
  c.own = await college("Own", "AUTONOMOUS_COLLEGE", "ARTS", "AUTONOMOUS_2023");
  c.law = await college("Law", "COLLEGE", "LAW", "AFFILIATED_2023");
});
afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (stored.length) await discard([...new Set(stored)]);
  if (users.length) await db.session.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("QUA-4: a figure is never larger than what it is a part of", () => {
  it("infrastructure of 50 lakh out of a total of 10 is refused at that year's box, and nothing is kept", async () => {
    await typed(c.arts, {});
    expect(await post(c.arts, { ...year(TOTAL, "10"), ...year(INFRA, "50") })).toMatchObject({ ok: false, field: `yr_${INFRA}_2025`, message: "Infrastructure cannot be more than the total without salaries, ₹10 lakh.", values: { [`yr_${INFRA}_2025`]: "50" } });
    expect(await post(c.arts, { ...year(TOTAL, "10"), ...year(MAINTENANCE, "11") })).toMatchObject({ ok: false, field: `yr_${MAINTENANCE}_2025` });
    expect(await post(c.arts, { ...year(TOTAL, "10"), ...year(INFRA, "6"), ...year(MAINTENANCE, "5") })).toMatchObject({ ok: false, field: `yr_${MAINTENANCE}_2025`, message: "Infrastructure and maintenance together cannot be more than the total without salaries, ₹10 lakh." });
    expect((await entered(c.arts)).byYear).toBeUndefined();
    // Together they may be the whole of it, to the last paisa.
    expect(await post(c.arts, { ...year(TOTAL, "0.3"), ...year(INFRA, "0.1"), ...year(MAINTENANCE, "0.2") })).toMatchObject({ ok: true });
  });

  it("a year typed before the rule stays while another is saved, is marked on the page, and is refused once it is saved again", async () => {
    await typed(c.arts, { byYear: { [TOTAL]: { 2024: { value: 10 } }, [INFRA]: { 2024: { value: 50 } } } });
    const draw = async () => html(EnteredFigures({ t, predictor: await predictorFor(ctx(c.arts), c.arts.cycle), back: "/iqac/predictor" }));
    expect(await draw()).toContain("This figure cannot be right. Infrastructure cannot be more than the total without salaries, ₹10 lakh.");
    expect(await post(c.arts, { ...year(TOTAL, "40"), ...year(INFRA, "4") })).toMatchObject({ ok: true });
    expect((await entered(c.arts)).byYear![INFRA]![2024]!.value).toBe(50);
    expect(await post(c.arts, { ...year(TOTAL, "20", 2024), [`was_yr_${INFRA}_2024`]: "50", [`yr_${INFRA}_2024`]: "50" })).toMatchObject({ ok: false, field: `yr_${INFRA}_2024` });
    expect(await post(c.arts, year(INFRA, "5", 2024))).toMatchObject({ ok: true });
    expect(await draw()).not.toContain("cannot be right");
    // An amount typed for the whole cycle, before there were years, has no box of its own and is marked where it is named.
    const [ten, fifty] = [{ value: 10 }, { value: 50 }];
    await typed(c.arts, { [TOTAL]: ten, [INFRA]: fifty });
    expect(await draw()).toMatch(/until the first year is typed here\. <span class="text-danger">This figure cannot be right\. Infrastructure cannot be more/);
    await typed(c.arts, { [TOTAL]: fifty, [INFRA]: ten });
    expect(await draw()).not.toContain("cannot be right");
  });

  it("nor may the courses on employability, the new ones or the seats set aside pass the courses and the seats on record", async () => {
    await typed(c.arts, {});
    const save = (key: "EMPLOYABILITY_COURSES" | "NEW_COURSES" | "RESERVED_SEATS_EARMARKED" | "BANDWIDTH_MBPS", value: number) => saveEnteredInputs(ctx(c.arts), c.arts.cycle, { values: [{ key, value }], fileIds: [c.arts.file] });
    await expect(save("EMPLOYABILITY_COURSES", 4)).rejects.toMatchObject({ key: "iqac.refuseCoursesOver", field: "EMPLOYABILITY_COURSES", vars: { total: 3 } });
    await expect(save("NEW_COURSES", 4)).rejects.toMatchObject({ key: "iqac.refuseCoursesOver" });
    // Sixty seats in each of the five years.
    await expect(save("RESERVED_SEATS_EARMARKED", 301)).rejects.toMatchObject({ key: "iqac.refuseReservedOver", vars: { total: 300 } });
    expect(await post(c.arts, { in_EMPLOYABILITY_COURSES: "4", in_BANDWIDTH_MBPS: "10" })).toMatchObject({ ok: false, field: "in_EMPLOYABILITY_COURSES" });
    await save("EMPLOYABILITY_COURSES", 3);
    // One typed before the rule holds up no other figure, and the form marks it.
    await typed(c.arts, { RESERVED_SEATS_EARMARKED: { value: 400 } });
    await save("BANDWIDTH_MBPS", 10);
    expect(await html(EnteredFigures({ t, predictor: await predictorFor(ctx(c.arts), c.arts.cycle), back: "/x" }))).toContain("This figure cannot be right. This cannot be more than the seats sanctioned in the period, 300.");
  });
});

describe("QUA-5: the documents given stand with the metrics that read them", () => {
  it("a year's accounts, a figure's paper and a tick's proof are linked under their metric, and under no other", async () => {
    await typed(c.arts, {});
    expect(await post(c.arts, { ...year(TOTAL, "40"), ...year(INFRA, "4") })).toMatchObject({ ok: true });
    expect((await metric(c.arts, "4.1.2")).files.map((f) => f.title)).toEqual(["zz-accounts-2025.pdf"]);
    expect((await metric(c.arts, "4.3.2")).files).toEqual([]);
    await saveEnteredInputs(ctx(c.arts), c.arts.cycle, { values: [{ key: "COMPUTERS", value: 20 }], fileIds: [c.arts.file], options: [{ list: "GREEN_ENERGY", code: "SOLAR", on: true, fileId: c.arts.file, link: null }] });
    for (const code of ["4.3.2", "7.1.2"]) expect((await metric(c.arts, code)).files, code).toEqual([{ fileId: c.arts.file, title: "ZZ audited accounts" }]);
    // Counted from the records alone.
    for (const code of ["2.4.2", "1.3.2", "5.1.4"]) expect((await metric(c.arts, code)).files, code).toEqual([]);
    await saveEnteredInputs(ctx(c.arts), c.arts.cycle, { values: [], fileIds: [], options: [{ list: "GREEN_ENERGY", code: "SOLAR", on: false, fileId: null, link: null }] });
    expect((await metric(c.arts, "7.1.2")).files).toEqual([]);
  });
});

describe("QUA-4 and QUA-5: the form of the cycle's figures saves what was changed", () => {
  it("another figure keeps its own document, and one that cannot be right does not hold up the save", async () => {
    await typed(c.arts, { COMPUTERS: { value: 20, fileIds: [c.arts.file] }, RESERVED_SEATS_EARMARKED: { value: 400, fileIds: [c.arts.file] } });
    const form = await html(EnteredFigures({ t, predictor: await predictorFor(ctx(c.arts), c.arts.cycle), back: "/x" }));
    const boxes = Object.fromEntries([...form.matchAll(/<input[^>]*name="((?:was_)?in_[A-Z_]+)"[^>]*>/g)].map((m) => [m[1]!, / value="([^"]*)"/.exec(m[0])?.[1] ?? ""]));
    expect(boxes).toMatchObject({ was_in_COMPUTERS: "20", in_COMPUTERS: "20", was_in_BANDWIDTH_MBPS: "", in_BANDWIDTH_MBPS: "" });
    expect(await post(c.arts, { ...boxes, in_BANDWIDTH_MBPS: "10" })).toMatchObject({ ok: true });
    const now = await entered(c.arts);
    stored.push(...now.BANDWIDTH_MBPS!.fileIds!);
    expect(now.BANDWIDTH_MBPS!.value).toBe(10);
    expect(now.BANDWIDTH_MBPS!.fileIds).not.toEqual([c.arts.file]);
    expect(now.COMPUTERS).toEqual({ value: 20, fileIds: [c.arts.file] });
    // Emptied is changed too, and needs no document.
    expect(await post(c.arts, { ...boxes, in_COMPUTERS: "" }, false)).toMatchObject({ ok: true });
    expect((await entered(c.arts)).COMPUTERS!.value).toBeNull();
    // Changed itself, it is held to the rule.
    expect(await post(c.arts, { ...boxes, in_RESERVED_SEATS_EARMARKED: "399" })).toMatchObject({ ok: false, field: "in_RESERVED_SEATS_EARMARKED" });
  });
});

describe("QUA-6: one line a teacher", () => {
  it("a teacher with a doctorate is named once under the share of doctorates", async () => {
    const names = (await metric(c.arts, "2.4.2")).evidence.map((e) => e.label).sort();
    expect(names).toEqual(["ZZ vfigures FACULTY 1", "ZZ vfigures FACULTY 2", "ZZ vfigures FACULTY 3"]);
  });
});

describe("QUA-8: a scenario that holds no ranking figures", () => {
  it.each([["the same list", "AFFILIATED_2023"], ["the older list", undefined]])("of %s opens with today's", async (_, list) => {
    const s = await db.iqacScenario.create({ data: { schoolId: c.arts.id, kind: "NAAC", cycleId: c.arts.cycle, name: `ZZ ${list}`, inputsJson: JSON.stringify({ facts: { studentsLatest: 90 }, ql: {}, nirf: null, ...(list ? { list } : {}) }), createdByUserId: c.arts.user }, select: { id: true } });
    const shown = await pageAt(c.arts, "simulator", { load: s.id });
    expect(shown).toContain(`ZZ ${list}`);
    expect(shown).toContain('"nirf":{"faculty":2,');
  });
});

describe("QUA-10: why a metric has no score", () => {
  const rest = (passed: number, placed: number, qualified: number) => ({ inputs: [input("competitiveQualified", qualified, qualified ? null : "zero"), input("outgoingPassed", passed), input("placed", placed), input("higherStudies", 0, "zero")] });
  it("one passed and is placed: nobody is left to count, which is not that the records count none", async () => {
    await row(c.arts, "5.2.2", rest(1, 1, 0));
    expect((await metric(c.arts, "5.2.2")).why).toBe("No score: no outgoing student is left who is neither placed nor in higher studies.");
    await row(c.arts, "5.2.2", rest(0, 0, 0));
    expect((await metric(c.arts, "5.2.2")).why).toBe("No score: Final-year students who passed — this is 0, so there is nothing to set the count against.");
  });
  it("a figure typed as 0 that another is divided by is the one named", async () => {
    await typed(c.arts, { SANCTIONED_POSTS: { value: 0 } });
    expect((await metric(c.arts, "2.4.1")).why).toContain(`${t("iqac.fact.sanctionedPosts")} — this is 0,`);
  });
});

describe("QUA-12: each cycle asks for the ticks its own list counts", () => {
  const ALL = Object.keys(IQAC_OPTION_LISTS);
  it.each([
    ["AFFILIATED_UG", ALL],
    ["AUTONOMOUS", ALL],
    ["AFFILIATED_2023", ALL],
    ["AUTONOMOUS_2023", ["FEEDBACK", "RULES", "QUALITY", "EGOVERNANCE", "GREEN_ENERGY", "GREEN_WATER"]],
  ])("%s", async (list, asked) => {
    const p = await predictorFor(ctx(c.own), c.own.cycle);
    const shown = await html(EnteredOptions({ t, locale: "en", predictor: { ...p, cycle: { ...p.cycle, list } } as IqacPredictor, back: "/x" }));
    expect([...shown.matchAll(/data-testid="ticks-(\w+)"/g)].map((m) => m[1])).toEqual(asked);
    // The cell's own meetings are no initiative on the autonomous list of 2023.
    expect(shown.includes("The records show the IQAC's meetings")).toBe(list !== "AUTONOMOUS_2023");
    expect(shown).not.toContain("iqac.tick");
  });
  it("a tick given before under a list no longer shown is kept by a save of another", async () => {
    await typed(c.own, { options: { GREEN: { WASTE: { on: true, fileId: c.own.file, link: null } } } });
    __resetCookies();
    await createSession(c.own.user, { schoolId: c.own.id, role: "IQAC" });
    const form = new FormData();
    for (const [k, v] of Object.entries({ back: "/iqac/predictor", cycleId: c.own.cycle, list: "GREEN_WATER", code: "RAIN_WATER", on: "1", link: "https://zz.example.invalid/tank" })) form.set(k, v);
    expect(await saveTickAction(FORM_IDLE, form)).toMatchObject({ ok: true });
    expect((await entered(c.own)).options).toMatchObject({ GREEN: { WASTE: { on: true, fileId: c.own.file } }, GREEN_WATER: { RAIN_WATER: { on: true } } });
  });
});

describe("the words on the predictor", () => {
  it("QUA-1: a step of the cheapest metrics names its unit in words", async () => {
    const shown = await pageAt(c.arts, "home");
    expect(shown).toMatch(/\+0\.\d{4} CGPA per [a-zA-Z]/);
    expect(shown).not.toContain("iqac.unit");
  });
  it("QUA-11: a green figure points to the ticks and not to a box that is not there", async () => {
    await typed(c.own, {});
    await typed(c.arts, {});
    for (const [at, code] of [[c.arts, "7.1.2"], [c.own, "7.1.2"], [c.own, "7.1.4"]] as const) {
      expect((await metric(at, code)).why, code).toContain("tick what the campus has");
      expect((await metric(at, code)).why, code).not.toContain("the IQAC enters it");
    }
    expect((await metric(c.arts, "4.3.2")).inputs.find((i) => i.key === "computers")!.reason).toBe("the platform does not hold this figure; the IQAC enters it with evidence.");
  });
  it("QUA-13: the steps, some with a comma of their own, stand apart by a semicolon", async () => {
    expect((await metric(c.arts, "5.1.4")).inputs[0]!.reason).toBe("not shown yet: the grievance, anti-ragging and internal committees have all met; awareness of the rules, with undertakings; a way to hand in a grievance; nine in ten settled in time.");
  });
  it("QUA-14 and QUA-15: one student and one piece of evidence are said as well as many", async () => {
    await row(c.arts, "5.2.1", { inputs: [input("placed", 1), input("higherStudies", 0), input("outgoing", 2), input("outgoingPassed", 2, "results:1")] }, 50);
    expect((await metric(c.arts, "5.2.1")).inputs.at(-1)!.reason).toBe("no final result on the platform yet, counted as passed until it is published: 1.");
    await scoreQualitative(ctx(c.arts), c.arts.cycle, "7.2.1", { score: 3, note: "ZZ", fileIds: [c.arts.file], evidence: [] });
    expect((await metric(c.arts, "7.2.1")).why).toBe("Scored 3 of 4 by the IQAC. Pieces of evidence: 1.");
  });
  it("QUA-16: a figure without its document is refused at the file, in words of its own", async () => {
    for (const fields of [{ in_BANDWIDTH_MBPS: "20" }, year(TOTAL, "40")]) expect(await post(c.arts, fields as Record<string, string>, false)).toMatchObject({ ok: false, field: "file", message: "Attach the document these figures come from." });
  });
  it("QUA-22: a scholarship and a placement table are named in words, in the reader's language", async () => {
    const [student] = await people(c.arts.id, "STUDENT", 1);
    await db.scholarshipClaim.create({ data: { schoolId: c.arts.id, studentMembershipId: student!.membership, scheme: "OBC_POST_MATRIC", academicYear: "2025-26", status: "SANCTIONED" } });
    await recomputeCycle(ctx(c.arts), c.arts.cycle);
    expect((await metric(c.arts, "5.1.1")).evidence.map((e) => e.label)).toEqual(["Post-matric scholarship (OBC), 2025-26"]);
    await row(c.arts, "5.2.1", { rows: [{ type: "PlacementTable", id: "2025", label: "2025" }, { type: "FeeConcession", id: "zz", label: "FEE_CONCESSION 2025-26" }, { type: "Activity", id: "zz", label: "OTHER 2025" }] }, 50);
    expect((await metric(c.arts, "5.2.1")).evidence.map((e) => e.label)).toEqual(["Placement table, batch of 2025", "The college's fee concession, 2025-26", "OTHER 2025"]);
  });
  it("QUA-24: at a law college a record that is missing says why after one dash and no other", async () => {
    const shown = await pageAt(c.law, "predictor");
    expect(shown).toContain("Students on the roll (latest year): no student records in the window yet.");
    expect(shown).not.toMatch(/: — —/);
  });
  it.each(["en", "hi", "mr"] as const)("QUA-25: no figure is named by the one above it (%s)", (locale) => {
    for (const fact of ["doctoratesOnce", "teachersStayed"] as const) expect(translator(locale)(`iqac.fact.${fact}`)).not.toMatch(/^(Of them|उनमें|त्यांपैकी)/);
  });
});

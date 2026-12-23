/**
 * What a reader of the quality desk's papers and the operator's list of colleges saw wrong on the pages (December 2026):
 * stored codes and date codes in print, "provisional" over a page with no figure to be provisional about, a refused year
 * put back as another one, and sentences that said something untrue or in the platform's own words.
 *
 * Three scratch ZZ colleges of this suite's own, removed after by the ids collected here.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import type { CouncilOverview, IqacCycle, NirfInsights, StreamCode } from "@edulink/contracts";
import { scoreMetricAction } from "@/app/(app)/iqac/actions";
import { SupportPanel } from "@/app/root/[schoolId]/support-panel";
import { BenchmarkListCard } from "@/components/iqac/benchmark-status";
import { GenerateFilingCard } from "@/components/iqac/generate-filing";
import { NirfInsightsSection } from "@/components/iqac/insights-nirf";
import { TeachersCounted } from "@/components/iqac/teachers-counted";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { createSurvey } from "@/lib/iqac";
import { benchmarksView, signBenchmarks } from "@/lib/iqac-benchmarks";
import { buildFiling, disclosureDocument } from "@/lib/iqac-filings";
import { nirfInsights } from "@/lib/iqac-insights";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

/** Who the pages read as signed in, and the colleges the operator's list is narrowed to. */
const who = vi.hoisted(() => ({ ctx: null as unknown, schoolIds: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireSuperuser: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/operator-college", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/operator-college")>();
  return { ...real, listColleges: (session: ActiveContext) => real.listColleges(session, { schoolIds: who.schoolIds }) };
});
// The file itself is not stored: only what the college's list of documents calls it is read here.
vi.mock("@/lib/uploads", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/uploads")>()), storeAttachments: async () => [{ fileId: `zzgvp${Math.random().toString(36).slice(2)}` }], discard: async () => undefined }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const t = translator("en");
const schools: string[] = [];
const users: string[] = [];
type College = { id: string; user: string; membership: string };
const c = {} as Record<"arts" | "tech" | "law", College>;
let operator = "";

const context = (user: string, membership: string | null, schoolId: string | null, role: string | null, isSuperuser = false): ActiveContext =>
  ({ sessionId: "zz", membershipId: membership, schoolId, role, user: { id: user, name: "ZZ Gap vpapers", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } }) as ActiveContext;
const ctx = (at: College, role = "IQAC") => context(at.user, at.membership, at.id, role);

async function college(name: string, kind: string, stream: StreamCode, nirfCategory: string, framework: string): Promise<College> {
  const n = schools.length + 1;
  const s = (await db.school.create({ data: { name: `ZZ Gap vpapers ${name} ${STAMP}`, slug: `zz-gap-vpapers-${n}-${STAMP}`, code: `ZGVP${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-vpapers-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, streamsJson: JSON.stringify([stream]), nirfCategory, naacGrade: "A", naacValidUntil: new Date("2029-03-31T00:00:00Z") }, select: { id: true } })).id;
  schools.push(s);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: s, module })) });
  const dept = (await db.department.create({ data: { schoolId: s, code: "ZZV", name: "ZZ Papers" }, select: { id: true } })).id;
  await db.programme.create({ data: { schoolId: s, departmentId: dept, code: "ZZV1", name: "ZZ Programme", level: "UG", durationYears: 3, intake: 60, regulator: stream === "ENGINEERING" ? "AICTE" : "UGC", stream } });
  const user = (await db.user.create({ data: { name: `ZZ Coordinator ${name}`, email: `zz-gap-vpapers-u${n}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
  users.push(user);
  const membership = (await db.membership.create({ data: { userId: user, schoolId: s, role: "IQAC", status: "ACTIVE" }, select: { id: true } })).id;
  await db.accreditationCycle.create({ data: { schoolId: s, framework, institutionType: "COLLEGE", windowFrom: "2023-06-01", windowTo: "2028-05-31", createdByUserId: user } });
  return { id: s, user, membership };
}

/** A page's async parts awaited, for React to draw the rest. */
async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
const wrap = (node: React.ReactNode) => React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node));
async function html(node: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(wrap(await settled(node)));
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out.replaceAll("<!-- -->", "").replaceAll("&#x27;", "'");
}
const drawn = (node: React.ReactNode) => renderToStaticMarkup(wrap(node)).replaceAll("&#x27;", "'");
type Loaded = Promise<{ default: unknown }>;
async function pageAt(who_: ActiveContext, load: Loaded, params: Record<string, string> = {}): Promise<string> {
  who.ctx = who_;
  return html(await ((await load).default as (p: unknown) => Promise<React.ReactElement>)({ params: Promise.resolve(params), searchParams: Promise.resolve({}) }));
}

beforeAll(async () => {
  c.arts = await college("Arts", "COLLEGE", "ARTS", "COLLEGE", "AFFILIATED_UG");
  c.tech = await college("Tech", "AUTONOMOUS_COLLEGE", "ENGINEERING", "ENGINEERING", "AUTONOMOUS_2023");
  c.law = await college("Law", "COLLEGE", "LAW", "LAW", "AFFILIATED_2023");
  who.schoolIds = schools;
  operator = (await db.user.create({ data: { name: "ZZ Gap vpapers operator", email: `zz-gap-vpapers-op-${STAMP}@test.invalid`, isSuperuser: true, prefs: "{}" }, select: { id: true } })).id;
  users.push(operator);
  const dept = (await db.department.findFirstOrThrow({ where: { schoolId: c.tech.id }, select: { id: true } })).id;
  for (const [name, record] of [["ZZ Asha", { designation: "ASSOCIATE_PROFESSOR", highestQualification: "PHD", appointment: "CONTRACT" }], ["ZZ Bala", null], ["ZZ Chitra", { designation: "ASSISTANT_PROFESSOR", highestQualification: "PG", appointment: "REGULAR" }]] as const) {
    const user = (await db.user.create({ data: { name, email: `${randomUUID()}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
    users.push(user);
    const membership = (await db.membership.create({ data: { userId: user, schoolId: c.tech.id, role: "FACULTY", status: "ACTIVE" }, select: { id: true } })).id;
    await db.departmentFaculty.create({ data: { schoolId: c.tech.id, departmentId: dept, membershipId: membership } });
    if (record) await db.facultyRecord.create({ data: { schoolId: c.tech.id, membershipId: membership, departmentId: dept, joinedOn: "2015-07-01", ...record } });
  }
}, 120_000);

afterEach(() => vi.useRealTimers());

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) await db.session.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) await db.iqacFile.deleteMany({ where: { schoolId: { in: schools } } });
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("the benchmark list", () => {
  it("QUA-0: once signed, the line says the college's own day, in English and in Hindi", async () => {
    // Half past midnight of the 23rd at the college, still the 22nd by the server's clock.
    await signBenchmarks(ctx(c.arts), { version: (await benchmarksView(ctx(c.arts))).version }, new Date("2026-12-22T19:00:00Z"));
    expect((await benchmarksView(ctx(c.arts))).sentence).toBe("Benchmark list signed by ZZ Coordinator Arts on 23/12/2026.");
    await db.user.update({ where: { id: c.arts.user }, data: { prefs: JSON.stringify({ locale: "hi" }) } });
    try {
      __resetCookies();
      __setHeaders({});
      await createSession(c.arts.user, { schoolId: c.arts.id, role: "IQAC" as never });
      expect((await benchmarksView(ctx(c.arts))).sentence).toBe(translator("hi")("riskDecisions.benchmarksSigned", { name: "ZZ Coordinator Arts", date: "23/12/2026" }));
    } finally {
      __resetCookies();
      await db.user.update({ where: { id: c.arts.user }, data: { prefs: "{}" } });
    }
  });

  it("QUA-23: an older list is read by each metric's number and words, and how it is scored is said in words", async () => {
    const card = drawn(React.createElement(BenchmarkListCard, { t, view: await benchmarksView(ctx(c.arts)), back: "/iqac/predictor" }));
    for (const code of ["BANDWIDTH", "CBCS_PCT", "QA_INITIATIVES", ">SSS<"]) expect(card, code).not.toContain(code);
    const row = (code: string) => new RegExp(`>${code.replaceAll(".", "\\.")}</span> ([^<]+)</td><td[^>]*>([^<]*)<`).exec(card)?.slice(1);
    expect(row("2.7.1")).toEqual([expect.stringMatching(/satisfaction/i), "The mean of the students' answers, 0 to 4"]);
    expect(row("4.3.3")).toEqual([expect.stringMatching(/bandwidth/i), "4: ≥ 50 · 3: ≥ 35, &lt; 50 · 2: ≥ 20, &lt; 35 · 1: ≥ 5, &lt; 20 · 0: &lt; 5"]);
    expect(row("6.5.2")?.[1]).toBe("One mark for each option the college meets, up to 4");
    expect(row("2.1.1")?.[1]).toBe("4 from 100% up, in proportion below it");
  });

  it("QUA-17: a college with neither a NAAC score nor a NIRF estimate reads no 'provisional' and is asked to sign nothing", async () => {
    const provisional = t("riskDecisions.benchmarksProvisional");
    const home = await pageAt(ctx(c.law), import("@/app/(app)/iqac/page"));
    expect(home).toContain("which is not in the platform");
    expect(home).not.toContain(provisional);
    expect(await pageAt(ctx(c.law), import("@/app/(app)/iqac/predictor/page"))).not.toContain('id="benchmarks"');
    expect((await benchmarksView(ctx(c.law))).canSign).toBe(false);
    // A college with a score still reads it, and signs its list.
    expect(await pageAt(ctx(c.tech), import("@/app/(app)/iqac/page"))).toContain(provisional);
    expect(await pageAt(ctx(c.tech), import("@/app/(app)/iqac/predictor/page"))).toContain('data-testid="benchmarks-sign"');
  });
});

describe("NIRF's own page", () => {
  const page = (at: College) => pageAt(ctx(at), import("@/app/(app)/iqac/documents/[kind]/page"), { kind: "nirf" });

  it("QUA-18: where no estimate is made the page promises no steps and calls nothing provisional", async () => {
    for (const at of [c.tech, c.law]) {
      const shown = await page(at);
      expect(shown).toContain("No estimate is made");
      expect(shown).not.toContain("How to move to the next band");
      expect(shown).toContain("The figures NIRF asks for, from your records.");
      expect(shown).not.toContain(t("riskDecisions.benchmarksProvisional"));
    }
    expect(await page(c.arts)).toContain("How to move to the next band");
  });

  it("QUA-19: the band is called the platform's own reading, and not a rank, on the desk's home and beside the band alike", async () => {
    const words = "the platform's own reading of the last published bands, and not a rank";
    const home = await pageAt(ctx(c.arts), import("@/app/(app)/iqac/page"));
    expect(home).toContain(words);
    expect(home).not.toContain("no rank can be read from it");
    const insights: NirfInsights = { ...(await nirfInsights(ctx(c.arts))), projected: 50, band: { code: "TOP_100", label: "the top 100", min: 47 }, nextBand: null };
    const section = drawn(React.createElement(NirfInsightsSection, { t, insights, role: "IQAC" }));
    expect(section).toMatch(new RegExp(`That reads as the top 100\\.</p><p[^>]*>The band is ${words}\\.`));
  });
});

describe("the filings", () => {
  it("QUA-2: the disclosure prints words for its codes and days, on the public page as in the filing", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T06:00:00Z") });
    const { document } = await disclosureDocument(c.tech.id, 2026);
    const section = (heading: string) => document.sections.find((s) => s.heading === heading)!;
    const rows = Object.fromEntries(section("Institution").rows!);
    expect(rows).toMatchObject({ "Type of institution": "Autonomous college", "NAAC accreditation valid until": "31 March 2029", "NIRF category": "Engineering" });
    expect(section("Faculty").table!.rows.map((r) => [r[0], r[1], r[2], r[4]])).toEqual([
      ["ZZ Asha", "Associate professor", "Ph.D.", "Contract"],
      ["ZZ Bala", "Faculty", "Not recorded in the platform", "Not recorded in the platform"],
      ["ZZ Chitra", "Assistant professor", "Postgraduate", "Regular"],
    ]);
    expect(section("Who is counted").rows).toEqual(expect.arrayContaining([["Students: on the rolls on", "23 December 2026"], ["Teachers and staff: in service on", "23 December 2026"]]));
    const survey = (await buildFiling(c.tech.id, "AISHE", 2025, null)).body;
    expect(survey).toContain("Associate professor (Contract)");
    // A regular teacher stands under the designation alone.
    expect(survey).toContain("Assistant professor,");
    expect(survey).not.toContain("(Regular)");
    expect(survey).not.toMatch(/ASSOCIATE_PROFESSOR|AUTONOMOUS_COLLEGE|2029-03-31/);
  });

  it("QUA-7: a year refused stays in the field, and the reader is told which years may be typed", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T06:00:00Z") });
    const card = async (asked: string) => html(await TeachersCounted({ ctx: ctx(c.tech), t, locale: "en", back: "/iqac/documents", asked }));
    for (const [year, words] of [["2030", "That academic year has not begun yet."], ["2500", "That academic year has not begun yet."], ["1500", "Type a year from 2000 to 2026."]] as const) {
      const shown = await card(year);
      expect(shown, year).toMatch(new RegExp(`<input[^>]*name="year"[^>]*value="${year}"|<input[^>]*value="${year}"[^>]*name="year"`));
      expect(shown, year).toContain(words);
    }
    expect(await card("2024")).not.toContain('role="alert"');
  });

  it("QUA-30: the cycle in the list of the form that makes a filing is given in words", () => {
    const council = { items: [{ kind: "AQAR", applies: true }], nbaDepartments: [] } as unknown as CouncilOverview;
    const card = drawn(React.createElement(GenerateFilingCard, { t, locale: "en", council, cycles: [{ id: "zz", windowFrom: "2023-06-01", windowTo: "2028-05-31" } as IqacCycle], year: 2026, back: "/iqac/documents" }));
    expect(card).toContain("1 Jun 2023 – 31 May 2028");
  });

  it("QUA-21: a document attached to a score or to the figures is listed by its own name", async () => {
    who.ctx = ctx(c.arts);
    const cycleId = (await db.accreditationCycle.findFirstOrThrow({ where: { schoolId: c.arts.id }, select: { id: true } })).id;
    const { saveInputsAction } = await import("@/app/(app)/iqac/actions");
    const form = (name: string, fields: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ back: "/iqac/predictor", cycleId, ...fields })) f.set(k, v);
      f.set("file", new File(["zz"], name, { type: "application/pdf" }));
      return f;
    };
    expect(await scoreMetricAction(FORM_IDLE, form("ZZ curriculum plan.pdf", { metricCode: "1.1.1", score: "3", note: "ZZ" }))).toMatchObject({ ok: true });
    expect(await saveInputsAction(FORM_IDLE, form("ZZ audited accounts.pdf", { in_BANDWIDTH_MBPS: "50" }))).toMatchObject({ ok: true });
    expect((await db.iqacFile.findMany({ where: { schoolId: c.arts.id }, select: { title: true } })).map((f) => f.title).sort()).toEqual(["1.1.1: ZZ curriculum plan.pdf", "ZZ audited accounts.pdf"]);
  });
});

describe("words", () => {
  it("QUA-20: a survey that closes before it opens is refused in a survey's words", async () => {
    const refused = await createSurvey(ctx(c.arts), { kind: "COURSE_FEEDBACK", title: "ZZ survey", opensOn: "2026-12-20", closesOn: "2026-12-10", offeringId: null, termId: null } as never).catch((e: { key: string; field?: string }) => e);
    expect(t((refused as { key: never }).key)).toBe("The last day is before the first.");
  });

  it("QUA-26: a figure that is missing is missing from the records, not from rows", () => {
    expect(t("insights.nbaNoFigure", { code: "4.2.1", lever: "Success index" })).toBe("4.2.1: the records give no figure for “Success index” yet, so the item reads 0.");
    expect(t("insights.nirfNoData")).not.toMatch(/\brows\b/);
    for (const key of ["insights.nbaNoFigure", "insights.nirfNoData"] as const) expect(translator("hi")(key), key).not.toContain("पंक्ति");
  });

  it("QUA-27: the line of publications per teacher reads rightly at one teacher", () => {
    expect(t("iqac.perTeacherLine", { teachers: 1, publications: 1, books: 0.33 })).toBe("Teachers: 1 · Publications per teacher: 1 · Books per teacher: 0.33");
  });
});

describe("the operator's pages", () => {
  const list = () => pageAt(context(operator, null, null, null, true), import("@/app/root/colleges/page"));

  it("QUA-28: the list of colleges writes its days in words, and its drives read rightly at one", async () => {
    await db.school.update({ where: { id: c.law.id }, data: { subscriptionDueAt: new Date("2027-04-01T00:00:00Z") } });
    const shown = await list();
    expect(shown).toContain("valid until 31 Mar 2029");
    expect(shown).toContain("1 Apr 2027");
    expect(shown).not.toMatch(/2029-03-31|2027-04-01/);
    expect(t("operatorCollege.placementLine", { placed: 1, finalYear: 1, open: 1 })).toBe("1 of 1 placed · drives open: 1");
  });

  it("QUA-29: a college NAAC grades by another manual is not shown as one whose score is still to come", async () => {
    // A score stored before the college was read by its own manual changes nothing.
    await db.accreditationCycle.updateMany({ where: { schoolId: c.law.id }, data: { cgpa: 2.4 } });
    const shown = await list();
    expect(shown.match(/Graded by another manual/g)).toHaveLength(1);
    expect(shown).toContain("Not computed yet");
  });

  it("QUA-9: the last sign-in is said in the server's words, the same however much later the browser draws them", () => {
    const admins = [{ userId: "zz", name: "ZZ Office", email: null, role: "ADMIN", liveSessions: 1, lastSeen: "2 seconds ago", lastSeenAt: "2026-12-23T06:00:00.000Z" }];
    vi.useFakeTimers({ toFake: ["Date"] });
    const at = (iso: string) => {
      vi.setSystemTime(new Date(iso));
      return drawn(React.createElement(SupportPanel, { schoolId: "zz", admins, pending: [] }));
    };
    const server = at("2026-12-23T06:00:02Z");
    expect(server).toContain("Last seen");
    expect(at("2026-12-23T06:00:04Z")).toBe(server);
  });
});

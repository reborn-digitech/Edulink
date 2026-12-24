/**
 * The engineering accreditation report rehearsed (the piece "rehearse", 23 December 2026): the sample college whose page
 * reads the figures worked by hand in the design, the report's whole life from set-up to signature with a former paper
 * beside it (the paper's case 21), the audit's checks on faults planted here, and the sheets a person compares our tables
 * with the Board's files by.
 *
 * The college is a copy of the fixture's (scripts/zz-nba-report.ts) under this run's own ids and addresses, and is removed
 * after by the ids collected here.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { FILING_TITLE, NBA_COMPARISONS, NBA_FILES, NBA_FORMATS, NBA_FORMAT_FILES, NBA_OPEN_POINTS, NBA_SAR_ITEMS, nbaReportOpen, type CouncilView, type NbaFileKey, type NbaFormat } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { councilOverview, saveWorksheet } from "@/lib/council-filings";
import { iqacHash } from "@/lib/iqac";
import { filingFile, generateFiling, listFilings, markFiled, signOffFiling, submitFiling } from "@/lib/iqac-filings";
import { nbaReportView, saveNbaSetUp } from "@/lib/nba-report";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import { FilingList } from "@/components/iqac/filing-list";
import { comparisonSheet, sheetName, tablesNow, type NbaTables } from "../scripts/nba-sheet";
import { NBA_COLLEGE, buildReportCollege, nbaCollege, walkNbaReport, writeNbaReport, type SampleReport } from "../scripts/zz-nba-report";
import { auditNbaReports, nbaPaperFindings } from "./data-audit-nba";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/iqac/documents", useSearchParams: () => new URLSearchParams() }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const RUN = Date.now().toString(36);
const AT = { slug: `zz-gap-rehearse-${RUN}`, name: `ZZ Gap rehearse ${RUN}`, ids: `c${RUN.slice(-4)}`, tag: `.gr${RUN}` };
const N = nbaCollege(AT);
const YEAR = N.year;
let made: SampleReport;
const users: string[] = [];
const schools: string[] = [];
const companies: string[] = [];

async function as(email: string, role: "IQAC" | "HOD" | "PRINCIPAL"): Promise<ActiveContext> {
  const { id } = await db.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  __resetCookies();
  __setHeaders({ "user-agent": "vitest" });
  await createSession(id, { schoolId: N.school, role });
  const ctx = await getSession();
  if (!ctx) throw new Error(`no session for ${role}`);
  return ctx;
}
const view = async (programmeId: string = N.be, year = YEAR): Promise<CouncilView> => nbaReportView(await as(N.iqac, "IQAC"), { programmeId, year });
const item = (v: CouncilView, code: string) => v.report!.items.find((i) => i.code === code)!;
const paperOf = (id: string) => db.collegeFiling.findUniqueOrThrow({ where: { id }, select: { year: true, status: true, body: true, hash: true, figuresJson: true, snapshotJson: true, nbaReportId: true, generatedAt: true, nbaReport: { select: { year: true, scopeKey: true, format: true } } } });

/** Every row of the college as text, by table: what a second run must leave as it was. */
async function rows(): Promise<Record<string, string>> {
  const tables = await db.$queryRaw<{ t: string }[]>`SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'schoolId' ORDER BY 1`;
  const out: Record<string, string> = {};
  for (const { t } of tables) {
    const [r] = await db.$queryRawUnsafe<{ n: bigint; h: string | null }[]>(`SELECT count(*) AS n, md5(string_agg(to_jsonb(x)::text, '|' ORDER BY to_jsonb(x)::text)) AS h FROM "${t}" x WHERE x."schoolId" = $1`, N.school);
    if (Number(r!.n)) out[t] = `${r!.n} ${r!.h}`;
  }
  return out;
}

beforeAll(async () => {
  schools.push(N.school);
  companies.push(N.company);
  made = await buildReportCollege(db, AT);
  users.push(...(await db.membership.findMany({ where: { schoolId: N.school }, select: { userId: true } })).map((m) => m.userId));
}, 120_000);

afterAll(async () => {
  try {
    const members = users.length ? users : (await db.membership.findMany({ where: { schoolId: { in: schools } }, select: { userId: true } })).map((m) => m.userId);
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.session.deleteMany({ where: { userId: { in: members } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
    await db.company.deleteMany({ where: { id: { in: companies } } });
    await db.user.deleteMany({ where: { id: { in: members } } });
  } finally {
    __resetCookies();
    await db.$disconnect();
  }
}, 120_000);

describe("the sample department", () => {
  it("reads the figures the design worked by hand: 17, 12.14, 15.74, and 14 for students per teacher", async () => {
    const v = await view();
    expect(v.report!.items.filter((i) => ["4.1", "4.2", "4.6", "5.1"].includes(i.code)).map((i) => [i.code, i.score, i.label])).toEqual([["4.1", 17, "WORKED"], ["4.2", 12.14, "WORKED"], ["4.6", 15.74, "WORKED"], ["5.1", 14, "WORKED"]]);
    expect(item(v, "5.1").working.map((w) => [w.year, w.parts.STUDENTS_COUNTED, w.parts.TEACHERS, w.result])).toEqual([[2026, 360, 16, 22.5], [2025, 360, 16, 22.5], [2024, 360, 16, 22.5]]);
    expect(item(v, "4.1").figure).toBeCloseTo((106 / 120 + 90 / 120 + 125 / 120) / 3 * 100, 6);
    // The whole of what can be worked out is, and two judged items are left open, not counted as nought.
    expect(v.report!.items.filter((i) => i.score === null).map((i) => i.code)).toEqual(["4.7.4", "6.2.2"]);
    expect(v.report!.totals).toMatchObject({ worked: 122.04, typed: 11, openItems: 2, max: 1000 });
    expect(v.report!.seats.every((s) => s.known)).toBe(true);
  });

  it("has everybody's way of entry on record but one's, and says so on the page", async () => {
    const seats = await db.studentProgramme.findMany({ where: { schoolId: N.school, entryKind: null }, select: { studentMembershipId: true } });
    expect(seats).toEqual([{ studentMembershipId: N.notSaid }]);
    const { missing } = await view();
    expect(missing!.filter((m) => /way of entry/i.test(m.text)).map((m) => m.text)).toEqual([expect.stringMatching(/^For 1 student the way of entry is not on record\./)]);
  });

  it("does not count as placed the one student who holds an internship alone", async () => {
    const offers = await db.offer.groupBy({ by: ["kind"], where: { schoolId: N.school }, _count: true, orderBy: { kind: "asc" } });
    expect(offers.map((o) => [o.kind, o._count])).toEqual([["INTERNSHIP", 1], ["JOB", 160]]);
    expect(item(await view(), "4.6").working[0]!.parts).toMatchObject({ FINAL_YEAR_STUDENTS: 106, PLACED: 50, HIGHER_STUDY: 14, OWN_BUSINESS: 4, DIVIDED_BY: 132 });
  });

  it("is left alone by a second run, down to the hour its paper was made", async () => {
    const before = await rows();
    expect(Object.keys(before)).toEqual(expect.arrayContaining(["Membership", "StudentProgramme", "CourseResult", "NbaReport", "CollegeFiling", "CollegeApprovalSeat", "Offer"]));
    expect(await buildReportCollege(db, AT)).toEqual(made);
    expect(await rows()).toEqual(before);
  }, 60_000);

  it("the audit finds nothing at odds: the paper made again is the one on file, and the what-if reads the page's marks", async () => {
    expect(await auditNbaReports(db, N.school)).toEqual({ papers: 1, former: 0, compared: 1, found: [] });
  });

  it("gives nothing for students per teacher once the M.Tech is counted in: 22.5 becomes 30", async () => {
    const iqac = await as(N.iqac, "IQAC");
    const v = await saveNbaSetUp(iqac, { programmeId: N.be, year: YEAR, format: "TIER2_2025", engineeringProgrammeIds: [N.be, N.mtech] });
    expect(item(v, "5.1").working.map((w) => [w.parts.STUDENTS_COUNTED, w.parts.TEACHERS, w.result])).toEqual([[480, 16, 30], [480, 16, 30], [480, 16, 30]]);
    expect(item(v, "5.1").score).toBe(0);
    // The students' own items do not move with it.
    expect(["4.1", "4.2", "4.6"].map((c) => item(v, c).score)).toEqual([17, 12.14, 15.74]);
    expect((await auditNbaReports(db, N.school)).found).toEqual([]);
    await saveNbaSetUp(iqac, { programmeId: N.be, year: YEAR, format: "TIER2_2025", engineeringProgrammeIds: [N.be] });
    expect(item(await view(), "5.1").score).toBe(14);
  });
});

describe("from set-up to signature, beside a paper in the former format (case 21)", () => {
  it("a report walks to filed by the desks' own doors, and the department's former paper of the same year stands as it was signed", async () => {
    const by = { iqac: await as(N.iqac, "IQAC"), hod: await as(N.hod, "HOD"), principal: await as(N.principal, "PRINCIPAL") };
    const year = YEAR - 1;
    // The former report of 2025-26: ten criteria, by department.
    const judged = NBA_SAR_ITEMS.find((i) => !i.computed)!;
    await saveWorksheet(by.hod, "NBA_SAR", { year, departmentId: N.department, items: [{ code: judged.code, answer: null, score: 5, note: "ZZ written in the former format." }] });
    await generateFiling(by.iqac, { kind: "NBA_SAR", year, cycleId: null, departmentId: N.department });
    const former = await db.collegeFiling.findFirstOrThrow({ where: { schoolId: N.school, kind: "NBA_SAR", year, nbaReportId: null }, select: { id: true } });
    await submitFiling(by.iqac, former.id);
    await signOffFiling(by.principal, former.id, { decision: "SIGN", note: "" });
    const signed = await paperOf(former.id);

    const steps: string[] = [];
    const walked = await walkNbaReport(async (role, op, fn) => { const out = await fn(); steps.push(`${role} ${op}`); return out; }, by, { programmeId: N.be, year, mark: "ZZ " });
    expect(steps).toHaveLength(12);
    expect(walked!.view).toMatchObject({ signedOff: true, canEdit: false, programmeId: N.be, format: "TIER2_2025" });
    expect((await paperOf(walked!.filingId)).status).toBe("FILED");
    // The college kept records of 2022-23 and no result of it is on file here, so these three stay open and are not typed over.
    expect(walked!.view.report!.items.filter((i) => i.score === null).map((i) => [i.code, i.open.every((o) => o.includes("2022-23: not on record"))])).toEqual([["4.3", true], ["4.4", true], ["4.5", true]]);

    expect(await paperOf(former.id)).toEqual(signed);
    const [old, now] = [JSON.parse(signed.body) as { title: string }, JSON.parse((await paperOf(walked!.filingId)).body) as { title: string }];
    expect(old.title).not.toBe(now.title);
    expect(old.title).toBe(FILING_TITLE.NBA_SAR);
    // The desk's list tells the two of one year apart by name.
    const t = translator("en");
    const drawn = FilingList({ t, locale: "en", zone: "Asia/Kolkata", filings: await listFilings(by.iqac), council: await councilOverview(by.iqac), points: new Map(), today: `${YEAR}-12-23`, back: "/iqac/documents" });
    const list = renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, drawn)));
    const card = (id: string) => list.split('data-testid="filing-').find((x) => x.startsWith(id));
    expect(card(former.id)).toContain(t("nbaReport.former"));
    expect(card(walked!.filingId)).toContain("BECIVIL");
    expect(card(walked!.filingId)).not.toContain(t("nbaReport.former"));
    expect(await filingFile(by.iqac, former.id)).toBeTruthy();
    expect(await auditNbaReports(db, N.school)).toEqual({ papers: 2, former: 1, compared: 2, found: [] });
  }, 60_000);

  it("a sent report is closed, and the builder of the samples leaves it as it stands", async () => {
    const [iqac, principal] = [await as(N.iqac, "IQAC"), await as(N.principal, "PRINCIPAL")];
    await generateFiling(iqac, { kind: "NBA_SAR", year: YEAR, cycleId: null, programmeId: N.be });
    await submitFiling(iqac, made.filingId);
    await signOffFiling(principal, made.filingId, { decision: "SIGN", note: "" });
    const before = await rows();
    await expect(saveNbaSetUp(iqac, { programmeId: N.be, year: YEAR, format: "TIER2_2025", engineeringProgrammeIds: [N.be, N.mtech] })).rejects.toMatchObject({ key: "councilFilings.refuseSignedOff" });
    const again = await writeNbaReport(db, { schoolId: N.school, programmeId: N.be, departmentId: N.department, year: YEAR, format: "TIER2_2025", setUp: { engineeringProgrammeIds: [N.be, N.mtech] }, degrees: [N.be], byUserId: null, mark: "other " });
    expect(again).toEqual(made);
    expect(await rows()).toEqual(before);
    await markFiled(iqac, made.filingId, {});
    expect(item(await view(), "4.2").score).toBe(12.14);
  });
});

describe("the audit's checks, on faults planted here", () => {
  type Body = { sections: { heading: string; rows?: [string, string][] }[] };

  it("finds a paper whose body, facts or figures were changed, and one that names another programme's facts", async () => {
    const f = await paperOf(made.filingId);
    expect(await nbaPaperFindings(N.school, f)).toEqual([]);
    const levels = async (x: Partial<typeof f>) => (await nbaPaperFindings(N.school, { ...f, ...x })).map((y) => `${y.level} ${y.detail.split(": ").slice(1).join(": ")}`);
    expect(await levels({ body: `${f.body} ` })).toEqual(["FAIL its body is not the one its fingerprint was taken of"]);
    expect(await levels({ snapshotJson: "{}" })).toEqual(["FAIL it keeps no facts it could be made from again"]);
    expect(await levels({ figuresJson: f.figuresJson.replace("12", "13") })).toEqual([expect.stringMatching(/^FAIL its marks on file are not those it prints/)]);
    expect(await levels({ nbaReport: { ...f.nbaReport!, scopeKey: N.mtech } })).toEqual([`FAIL it keeps the facts of ${N.be} in ${YEAR}`]);
    // A body made by other rules: a person reads which part, and whether the rule was corrected on purpose.
    const body = JSON.parse(f.body) as Body;
    body.sections[1]!.rows![0]![1] = "999";
    const other = JSON.stringify(body);
    expect(await levels({ body: other, hash: iqacHash(other) })).toEqual([`WARN made again from its own facts it differs in "${body.sections[1]!.heading}"`]);
  });

  it("finds a report written again after it was signed, and reads a former paper by its fingerprint alone", async () => {
    const row = await db.nbaReport.findUniqueOrThrow({ where: { id: made.reportId }, select: { answersJson: true, updatedAt: true } });
    const answers = JSON.parse(row.answersJson) as Record<string, { marks: number }>;
    answers["1.1.1"]!.marks -= 1;
    await db.nbaReport.update({ where: { id: made.reportId }, data: { answersJson: JSON.stringify(answers) } });
    try {
      expect((await auditNbaReports(db, N.school)).found).toEqual([{ level: "FAIL", detail: expect.stringMatching(/it is FILED, and its programme's part was written again since \(answers\)/) }]);
      // One the principal returned is open again: its answers move until it is made and sent once more.
      expect(await nbaPaperFindings(N.school, { ...(await paperOf(made.filingId)), status: "RETURNED" })).toEqual([]);
      expect(await nbaPaperFindings(N.school, { ...(await paperOf(made.filingId)), status: "AWAITING_SIGNOFF" })).toHaveLength(1);
    } finally {
      await db.nbaReport.update({ where: { id: made.reportId }, data: { answersJson: row.answersJson } });
    }
    expect((await auditNbaReports(db, N.school)).found).toEqual([]);
    const former = { ...(await paperOf(made.filingId)), nbaReportId: null, nbaReport: null, figuresJson: "{}", snapshotJson: "{}" };
    expect(await nbaPaperFindings(N.school, former)).toEqual([]);
    expect(await nbaPaperFindings(N.school, { ...former, hash: "0" })).toHaveLength(1);
  });

  it("is run by the data audit at the sample college", () => {
    const audit = readFileSync(join(__dirname, "data-audit.test.ts"), "utf8");
    expect(audit).toContain("auditNbaReports(db, s.id)");
    expect(audit).toContain(`"${NBA_COLLEGE.slug}"`);
  });
});

describe("the sheets for the person who compares", () => {
  const KEYS = Object.keys(NBA_FILES) as NbaFileKey[];
  const text = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");
  /** Every value of a table by its path, but for the notes about our reading, each of which has its own case. */
  function leaves(value: unknown, path: (string | number)[] = []): (string | number)[][] {
    if (value === null || typeof value !== "object") return [path];
    return Object.entries(value).filter(([k]) => !["page", "seen", "otherCopyMarks"].includes(k)).flatMap(([k, v]) => leaves(v, [...path, Array.isArray(value) ? Number(k) : k]));
  }
  const changed = (v: unknown) => (typeof v === "number" ? v + 1 : typeof v === "boolean" ? !v : v === "AT_LEAST" ? "AT_MOST" : v === "AT_MOST" ? "AT_LEAST" : `${String(v)}x`);

  it("prints one sheet for each of the Board's files, under the file's own name", () => {
    expect(new Set(KEYS.map(sheetName)).size).toBe(6);
    for (const key of KEYS) expect(text(comparisonSheet(key, tablesNow()))).toContain(NBA_FILES[key].fileName);
  });

  it.each(NBA_FORMATS)("%s: a change of any one value of the table shows on a sheet of a file it is compared with", (format: NbaFormat) => {
    const sheets = (tables: NbaTables) => NBA_FORMAT_FILES[format].map((k) => comparisonSheet(k, tables).replace(/<code>[0-9a-f]+<\/code>/g, "")).join("\n");
    const before = sheets(tablesNow());
    const paths = leaves(tablesNow()[format]);
    expect(paths.length).toBeGreaterThan(400);
    const unseen = paths.filter((path) => {
      const tables = structuredClone(tablesNow()) as unknown as Record<string, unknown>;
      let at = tables[format] as Record<string | number, unknown>;
      for (const k of path.slice(0, -1)) at = at[k] as Record<string | number, unknown>;
      at[path.at(-1)!] = changed(at[path.at(-1)!]);
      return sheets(tables as unknown as NbaTables) === before;
    });
    expect(unseen.map((p) => p.join("."))).toEqual([]);
  }, 60_000);

  it("marks the lines that rest on one college's filled copy, with the other copy's marks, and prints what the copies leave open", () => {
    const tables = tablesNow();
    const two = comparisonSheet("FORMAT_TIER2", tables);
    const marked = two.split("\n").filter((l) => l.startsWith('<tr class="one">')).map(text);
    for (const i of tables.TIER2_2025.items.filter((x) => x.seen === "ONE_FILLED_COPY")) {
      const line = marked.find((l) => l.trim().startsWith(`${i.code} ${i.text}`));
      expect(line, i.code).toContain(`ONE COLLEGE'S FILLED COPY ALONE, copy A page ${i.page}. Copy B prints ${i.otherCopyMarks} marks.`);
    }
    // The second copy prints no rules, so each sum of Tier II is marked, and none of Tier I, whose format was read blank.
    expect(marked.filter((l) => l.includes("Copy B gives marks and no rules."))).toHaveLength(13);
    expect(comparisonSheet("FORMAT_TIER1", tables)).not.toContain('class="one"');
    for (const p of NBA_OPEN_POINTS) expect(text(comparisonSheet(p.format === "TIER1_2024" ? "FORMAT_TIER1" : "FORMAT_TIER2", tables))).toContain(p.look);
  });

  it("leaves both of the person's columns and every box of the record empty, once for each format the file serves", () => {
    for (const key of KEYS) {
      const html = comparisonSheet(key, tablesNow());
      const lines = html.split("\n").filter((l) => /^<tr( class="one")?><th scope="row">/.test(l));
      expect(lines.length).toBeGreaterThan(2);
      expect(lines.filter((l) => !l.endsWith("<td></td><td></td></tr>"))).toEqual([]);
      const formats = NBA_FORMATS.filter((f) => NBA_FORMAT_FILES[f].includes(key));
      const records = html.match(/<table class="record">.*?<\/table>/g)!;
      expect(records).toHaveLength(formats.length);
      for (const r of records) expect(r.match(/<\/th><td><\/td>/g)).toHaveLength(5);
    }
  });

  it("nobody has compared anything yet: every record is empty and both formats are shut to colleges", () => {
    for (const f of NBA_FORMATS) {
      expect(Object.values(NBA_COMPARISONS[f])).toEqual([null, null, null, null]);
      expect(nbaReportOpen(f)).toBe(false);
    }
  });
});

it("the scripts that look for a department's former report leave out the papers of a programme", () => {
  for (const file of ["zz-lifecycle.ts", "demo-college-engineering.ts"]) {
    const finds = readFileSync(join(__dirname, "../scripts", file), "utf8").split("\n").filter((l) => l.includes("collegeFiling.findFirst") && l.includes('"NBA_SAR"'));
    expect(finds).toHaveLength(1);
    expect(finds[0]).toContain("nbaReportId: null");
  }
});

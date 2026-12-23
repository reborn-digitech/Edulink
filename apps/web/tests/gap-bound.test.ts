/**
 * The printed engineering report in the Board's present formats (the piece "bound", 24 December 2026; the design's cases
 * 1, 15 and 21): made from the report's answers and the records, kept whole, sent to the principal, signed or returned,
 * one paper a programme and year, beside the papers of the former format, which open as they were.
 *
 * Two scratch ZZ colleges of this suite's own, removed after by the ids collected here. The report's year is 2024-25. The
 * seats' answers are stood in for: a letter's number where `letters` names the course and the year, else the one typed.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { NBA_COLLEGE_SCOPE, NBA_COMPARISONS, NBA_FORMATS, NBA_FORMAT_FILES, NBA_ITEMS, NBA_PAPER_TITLE, collegeFilingsSchema, councilViewSchema, nbaFiguresSaveSchema, nbaSetUpSaveSchema, nbaTableHash, type CouncilView, type NbaFormat } from "@edulink/contracts";
import { pointParents } from "@/lib/approval-points";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { councilOverview, councilView, lockReturn, readSnapshot, saveWorksheet } from "@/lib/council-filings";
import { buildFiling, filingFile, generateFiling, listFilings, signOffFiling, subjectsOfFilings, submitFiling, type FilingDocument } from "@/lib/iqac-filings";
import { iqacHash } from "@/lib/iqac";
import { nbaInsights, nbaWhatIfPage } from "@/lib/iqac-insights";
import { nbaPaperOf } from "@/lib/nba-paper";
import { nbaReportView, saveNbaFigures, saveNbaSetUp } from "@/lib/nba-report";
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { translator } from "@/lib/i18n/dictionary";
import HodNbaPage from "@/app/(app)/hod/nba/page";
import DocumentPage from "@/app/(app)/iqac/documents/[kind]/page";
import AccreditationPage from "@/app/(app)/principal/accreditation/page";
import { POST } from "@/app/api/v1/iqac/council/nba/route";
import { GET as FILE } from "@/app/api/v1/iqac/filings/[filingId]/file/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const { letters, printed, spent } = vi.hoisted(() => ({ letters: new Map<string, number>(), printed: [] as unknown[], spent: { on: false } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/approval-seats", async (original) => ({
  ...(await original<typeof import("@/lib/approval-seats")>()),
  approvedSeats: async () => (p: { id: string; intake: number }, year: number) => {
    const seats = letters.get(`${p.id}|${year}`);
    return { seats: seats ?? p.intake, letter: null, letterOn: null, typed: false, from: seats === undefined ? "typed" : "letter", approvalId: null, body: null, missing: seats === undefined ? ["AICTE"] : [] };
  },
}));
// What the PDF is drawn from, as it is handed over.
vi.mock("@/lib/iqac-pdf", async (original) => {
  const real = await original<typeof import("@/lib/iqac-pdf")>();
  return { ...real, renderFilingPdf: async (doc: FilingDocument) => (printed.push(doc), real.renderFilingPdf(doc)) };
});
vi.mock("@/lib/api-v1", async (original) => {
  const real = await original<typeof import("@/lib/api-v1")>();
  return { ...real, budget: async (key: string, limit: number, windowMs: number) => (spent.on && key.startsWith("heavy:") ? new Response(null, { status: 429 }) : real.budget(key, limit, windowMs)) };
});

// Vitest compiles the app's .tsx with the classic JSX runtime (React.createElement), which Next does not.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const YEAR = 2024;
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgbd${randomUUID().replaceAll("-", "").slice(0, 20)}`;

type Person = { user: string; membership: string; school: string; role: string };
type Course = { id: string; scheme: string };
const c = { school: "", other: "", mech: "", civil: "", be: {} as Course, auto: {} as Course, mtech: {} as Course, civ: {} as Course };
const P: Record<string, Person> = {};
const T: Record<string, string> = {};

async function college(name: string): Promise<string> {
  const slug = `zz-gap-bound-${name.toLowerCase()}-${STAMP}`;
  const s = await db.school.create({ data: { name: `ZZ Gap bound ${name} ${STAMP}`, slug, code: `ZBD${name.slice(0, 1)}${String(STAMP).slice(-6)}`, contactEmail: `${slug}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
async function person(school: string, role: string, name: string): Promise<Person> {
  const p = { user: id(), membership: id(), school, role };
  users.push(p.user);
  await db.user.create({ data: { id: p.user, name: `ZZ ${name}`, email: `${p.user}@test.invalid`, prefs: "{}" } });
  await db.membership.create({ data: { id: p.membership, userId: p.user, schoolId: school, role: role as never, status: "ACTIVE" } });
  return p;
}
async function programme(departmentId: string, code: string, level: string, durationYears: number, intake: number): Promise<Course> {
  const p = await db.programme.create({ data: { schoolId: c.school, departmentId, code, name: `ZZ ${code}`, level, durationYears, intake, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } });
  const s = await db.scheme.create({ data: { schoolId: c.school, programmeId: p.id, name: `ZZ scheme ${code}`, effectiveYear: 2018 }, select: { id: true } });
  return { id: p.id, scheme: s.id };
}
async function students(p: Course, entryYear: number, n: number): Promise<void> {
  const people = Array.from({ length: n }, () => ({ user: id(), membership: id() }));
  users.push(...people.map((x) => x.user));
  await db.user.createMany({ data: people.map((x, i) => ({ id: x.user, name: `ZZ Student ${entryYear} ${i}`, email: `${x.user}@test.invalid`, prefs: "{}" })) });
  await db.membership.createMany({ data: people.map((x) => ({ id: x.membership, userId: x.user, schoolId: c.school, role: "STUDENT" as const, status: "ACTIVE" as const })) });
  await db.studentProgramme.createMany({ data: people.map((x) => ({ schoolId: c.school, studentMembershipId: x.membership, programmeId: p.id, schemeId: p.scheme, entryYear, entryKind: "FIRST_YEAR" })) });
  await db.programmeEnrolment.createMany({ data: people.map((x) => ({ schoolId: c.school, studentMembershipId: x.membership, programmeId: p.id, yearOfEntry: entryYear, category: "OPEN", quota: "CAP", seatKind: "OPEN", status: "ACTIVE" })) });
}
async function teacher(name: string): Promise<string> {
  const { membership } = await person(c.school, "FACULTY", name);
  await db.facultyRecord.create({ data: { schoolId: c.school, membershipId: membership, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PG", masterInEngineering: true, joinedOn: "2015-07-01", departmentId: c.mech } });
  return membership;
}

async function as(who: string): Promise<ActiveContext> {
  const p = P[who]!;
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  return (await getSession())!;
}
const refusal = async (run: Promise<unknown>): Promise<string> => run.then(() => "done", (e: { key?: string; message: string }) => e.key ?? e.message);
const view = async (who: string, programmeId = c.be.id, year = YEAR) => councilViewSchema.parse(await nbaReportView(await as(who), { programmeId, year }));
const setUp = async (programmeId = c.be.id, o: Partial<Parameters<typeof saveNbaSetUp>[1]> = {}) => saveNbaSetUp(await as("iqac"), nbaSetUpSaveSchema.parse({ programmeId, year: YEAR, format: "TIER2_2025", ...o }));
const save = async (who: string, marks: Record<string, number | null>, programmeId = c.be.id) => saveWorksheet(await as(who), "NBA_SAR", { year: YEAR, departmentId: null, programmeId, items: Object.entries(marks).map(([code, score]) => ({ code, answer: null, score, note: `Account of ${code}` })) });
const make = async (programmeId = c.be.id, who = "iqac") => generateFiling(await as(who), { kind: "NBA_SAR", year: YEAR, cycleId: null, programmeId });
const former = async (year: number, departmentId = c.mech) => generateFiling(await as("iqac"), { kind: "NBA_SAR", year, cycleId: null, departmentId });
const send = async (filingId: string) => submitFiling(await as("iqac"), filingId);
const decide = async (filingId: string, decision: "SIGN" | "RETURN") => signOffFiling(await as("principal"), filingId, { decision, note: "ZZ note" });
const papers = (programmeId = c.be.id) => db.collegeFiling.findMany({ where: { schoolId: c.school, kind: "NBA_SAR", year: YEAR, nbaReport: { programmeId } } });
const paper = async (programmeId = c.be.id) => (await papers(programmeId))[0]!;
const documentOf = (f: { body: string }) => JSON.parse(f.body) as FilingDocument;
const textOf = (f: { body: string }) => documentOf(f).sections.flatMap((s) => [s.heading, ...(s.rows ?? []).map((r) => r.join(": ")), ...(s.table ? [s.table.head.join(" | "), ...s.table.rows.map((r) => r.join(" | "))] : []), ...(s.paragraphs ?? [])]).join("\n");
const itemOn = (f: { body: string }, code: string) => documentOf(f).sections.find((s) => s.heading === "Marks by item")!.table!.rows.find((r) => r[0] === code)!;
const figuresOn = (f: { figuresJson: string }) => JSON.parse(f.figuresJson) as Record<string, number>;
const open = (filingId: string) => FILE(new Request(`http://localhost/api/v1/iqac/filings/${filingId}/file`), { params: Promise.resolve({ filingId }) });

/** Runs something as if a person had compared every file of these formats, and puts the record back. */
async function compared<X>(formats: readonly NbaFormat[], run: () => Promise<X>): Promise<X> {
  for (const f of formats) for (const key of NBA_FORMAT_FILES[f]) NBA_COMPARISONS[f][key] = { file: "zz.pdf", sha256: "0".repeat(64), day: "2026-12-24", by: "ZZ", tableHash: nbaTableHash(f) };
  try {
    return await run();
  } finally {
    for (const f of formats) for (const key of NBA_FORMAT_FILES[f]) NBA_COMPARISONS[f][key] = null;
  }
}
/** Runs something with the college as a real one is: no sample. */
async function ordinary<X>(run: () => Promise<X>): Promise<X> {
  await db.school.update({ where: { id: c.school }, data: { isTestFixture: false } });
  try {
    return await run();
  } finally {
    await db.school.update({ where: { id: c.school }, data: { isTestFixture: true } });
  }
}

const JUDGED = NBA_ITEMS.TIER2_2025.filter((i) => i.markedBy === "JUDGED" && !i.code.startsWith("9."));
const RAISED = JUDGED.find((i) => i.marks >= 15)!;
/** Marks that add up to 300, with room for ten more on one item. */
const THREE_HUNDRED = (() => {
  const marks: Record<string, number> = { [RAISED.code]: RAISED.marks - 10 };
  let left = 300 - marks[RAISED.code]!;
  for (const i of JUDGED.filter((x) => x !== RAISED)) {
    if (!left) break;
    marks[i.code] = Math.min(i.marks, left);
    left -= marks[i.code]!;
  }
  return marks;
})();

beforeAll(async () => {
  c.school = await college("Main");
  c.other = await college("Other");
  for (const [who, role] of [["iqac", "IQAC"], ["admin", "ADMIN"], ["principal", "PRINCIPAL"], ["head", "HOD"], ["civilHead", "HOD"], ["faculty", "FACULTY"]] as const) P[who] = await person(c.school, role, who);
  for (const [who, role] of [["stranger", "IQAC"], ["strangeHead", "HOD"]] as const) P[who] = await person(c.other, role, who);
  c.mech = (await db.department.create({ data: { schoolId: c.school, code: "MECH", name: "ZZ Mechanical", hodMembershipId: P.head!.membership }, select: { id: true } })).id;
  c.civil = (await db.department.create({ data: { schoolId: c.school, code: "CIV", name: "ZZ Civil", hodMembershipId: P.civilHead!.membership }, select: { id: true } })).id;
  await db.department.create({ data: { schoolId: c.other, code: "MECH", name: "ZZ Mechanical of another", hodMembershipId: P.strangeHead!.membership } });
  c.be = await programme(c.mech, "BE", "UG", 4, 60);
  c.auto = await programme(c.mech, "BEAUTO", "UG", 4, 60);
  c.mtech = await programme(c.mech, "MTECH", "PG", 2, 30);
  c.civ = await programme(c.civil, "BECIV", "UG", 4, 60);
  // The college keeps its records here from 2022-23.
  for (const y of [2022, 2023, 2024, 2025]) await db.academicTerm.create({ data: { schoolId: c.school, name: `ZZ ${y}`, academicYear: `${y}–${String(y + 1).slice(2)}`, startsOn: `${y}-07-15`, endsOn: `${y + 1}-05-31`, registrationOpensOn: `${y}-07-15`, registrationClosesOn: `${y}-07-15` } });
  for (const y of [2020, 2021, 2022, 2023, 2024]) {
    letters.set(`${c.be.id}|${y}`, 60);
    letters.set(`${c.mtech.id}|${y}`, 30);
  }
  for (const y of [2022, 2023, 2024]) await students(c.be, y, 60);
  for (const y of [2023, 2024]) await students(c.mtech, y, 6);
  T.whole = await teacher("Whole");
  await teacher("Second");
}, 240_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    for (const s of schools) await db.school.delete({ where: { id: s } });
  }
  if (users.length) {
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  await db.$disconnect();
}, 120_000);

describe("the gate, one for the report, its paper and the what-if", () => {
  it("while it is shut the former paper is made as before, and a programme's is not found", async () => {
    await ordinary(async () => {
      expect(await refusal(make())).toBe("iqac.refuseNoItem");
      await former(2021);
      const f = await db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.school, year: 2021 } });
      expect(f).toMatchObject({ kind: "NBA_SAR", departmentId: c.mech, nbaReportId: null, status: "DRAFT" });
      expect(documentOf(f).title).toBe("Self Assessment Report (SAR) for NBA accreditation — UG Engineering, Tier-II");
      expect(figuresOn(f)).toHaveProperty("computedMarks");
      // Nothing says "former" of the only format the college knows.
      const listed = (await listFilings(await as("principal"))).items;
      expect(listed.find((x) => x.id === f.id)!.programmeId).toBeUndefined();
      expect([...(await subjectsOfFilings(c.school, listed, translator("en"))).values()]).toEqual(["ZZ Mechanical"]);
      expect(await nbaWhatIfPage(await as("iqac"))).toEqual([]);
      await db.collegeFiling.delete({ where: { id: f.id } });
    });
  });

  it("a demonstration college is let in by all three alike", async () => {
    await ordinary(async () => {
      const user = P.principal!.user;
      const before = await db.user.findUniqueOrThrow({ where: { id: user }, select: { email: true, emailVerifiedAt: true } });
      try {
        await db.user.update({ where: { id: user }, data: { email: `zz-gbd-${STAMP}@demo.relay.test`, emailVerifiedAt: new Date() } });
        expect((await view("iqac")).report).toBeDefined();
        expect((await nbaWhatIfPage(await as("iqac"))).map((p) => p.id)).toContain(c.be.id);
        expect((await nbaInsights(await as("iqac"), { year: YEAR, programmeId: c.be.id })).programmeId).toBe(c.be.id);
        expect(await refusal(make())).toBe("nbaReport.refuseNotSetUp");
      } finally {
        await db.user.update({ where: { id: user }, data: before });
      }
    });
  });

  it("with one format compared, a college whose letters point to the other is told which one waits", async () => {
    const letter = await db.collegeApproval.create({ data: { schoolId: c.school, body: "UGC", kind: "AUTONOMY", state: "GRANTED", fromSession: 2015, letterDate: "2015-06-01", createdByUserId: P.admin!.user }, select: { id: true } });
    try {
      await ordinary(() =>
        compared(["TIER2_2025"], async () => {
          for (const run of [() => view("head"), () => setUp(), () => make()]) await expect(run()).rejects.toMatchObject({ key: "nbaReport.refuseFormatWaits", status: 409, vars: { format: "Tier I, for a programme of an autonomous college (July 2024)" } });
          const line = (await councilOverview(await as("iqac"))).nbaProgrammes!.find((p) => p.id === c.be.id)!;
          expect(line.none).toContain("The report belongs in this format: Tier I, for a programme of an autonomous college (July 2024).");
          // Another college's programme is still not found, whatever waits.
          expect(await refusal(nbaReportView(await as("stranger"), { programmeId: c.be.id, year: YEAR }))).toBe("iqac.refuseNoItem");
        }),
      );
    } finally {
      await db.collegeApproval.delete({ where: { id: letter.id } });
    }
  });
});

describe("the paper", () => {
  it("is not made before the report is set up, nor for Criterion 9 alone, a master's or an unknown programme", async () => {
    expect(await refusal(make())).toBe("nbaReport.refuseNotSetUp");
    expect(await refusal(make(NBA_COLLEGE_SCOPE))).toBe("nbaReport.refuseCollegePart");
    expect(await refusal(make(c.mtech.id))).toBe("nbaReport.refuseNoFormat");
    expect(await refusal(make("zz-nothing"))).toBe("iqac.refuseNoItem");
    for (const who of ["head", "principal", "faculty"]) expect(await refusal(make(c.be.id, who)), who).toBe("access.wrongRoleForThisAction");
    expect(await refusal(make(c.be.id, "stranger"))).toBe("iqac.refuseNoItem");
    expect(await papers()).toEqual([]);
  });

  it("case 1: a B.E. with 60 of 60 has 100 % and 20 marks, whatever its department's M.Tech took in", async () => {
    await setUp();
    await setUp(NBA_COLLEGE_SCOPE, { engineeringProgrammeIds: [c.be.id, c.civ.id] });
    await make();
    const f = await paper();
    expect(itemOn(f, "4.1")).toEqual(["4.1", "Enrolment Ratio in the First Year", 20, 20, "Worked out"]);
    expect(textOf(f)).toMatch(/4\.1 Enrolment Ratio in the First Year: 20 \/ 20\n2024-25: Approved seats 60, .*Result: 100\.\n2023-24: .*Result: 100\.\n2022-23: .*Result: 100\./);
    // The M.Tech is counted by its seats among the department's students, and by nothing else.
    expect(textOf(f)).toContain("ZZ MTECH | 2024-25 | 30 | The approval letter");
    // The former paper took the two together: 180 of 270.
    await former(YEAR);
    const old = await db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.school, year: YEAR, nbaReportId: null } });
    expect(figuresOn(old).enrolmentRatio).toBeLessThan(80);
    await db.collegeFiling.delete({ where: { id: old.id } });
  });

  it("says what it is of, what is open and what the college typed, and leaves nothing unfilled", async () => {
    const typable = (await view("iqac")).report!.typable.find((x) => x.needsNoRecords && x.year === 2021 && x.figure === "APPEARED")!;
    await saveNbaFigures(await as("head"), nbaFiguresSaveSchema.parse({ programmeId: c.be.id, year: YEAR, figures: [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 61 }, { item: typable.item, figure: "APPEARED", year: 2021, value: 57 }] }));
    await db.researchItem.create({ data: { schoolId: c.school, kind: "PUBLICATION", title: "ZZ On gears", indexing: "SCOPUS", year: 2023, facultyMembershipId: T.whole } });
    await db.activity.create({ data: { schoolId: c.school, kind: "FDP", title: "ZZ Teaching with models", at: "2024-09-10", participants: 14, departmentId: c.mech } });
    await db.activity.create({ data: { schoolId: c.school, kind: "FDP", title: "ZZ Of Civil", at: "2024-09-10", participants: 14, departmentId: c.civil } });
    await make();
    const f = await paper();
    const doc = documentOf(f);
    expect(doc.title).toBe(NBA_PAPER_TITLE.TIER2_2025);
    expect(doc.subtitle).toContain("BE ZZ BE · 2024-25");
    const text = textOf(f);
    for (const line of ["Programme: BE ZZ BE", "Department: ZZ Mechanical", "A sample only: not to be handed in.", "ZZ On gears | Publication | Scopus | ZZ Whole", "ZZ Teaching with models | Faculty development programme | 14", "It is held by the office and is not printed here."]) expect(text).toContain(line);
    expect(text).not.toContain("ZZ Of Civil");
    expect(text).toMatch(/Hours taught by visiting teachers \| 2023-24 \| 61/);
    expect(text).toMatch(/Appeared \| 2021-22 \| 57/);
    expect(text).toContain("The records of the platform do not hold these.");
    // Open is a word, never a nought.
    const openItem = (await view("iqac")).report!.items.find((i) => i.markedBy === "WORKED" && i.score === null)!;
    expect(itemOn(f, openItem.code).slice(3)).toEqual(["Open", "Open"]);
    expect(`${doc.title}${doc.subtitle}${text}`).not.toMatch(/nbaReport\.|iqac\.|\{\w+\}|undefined|NaN|null/);
    expect((await open(f.id)).status).toBe(200);
  });

  it("is a programme's: two of one department have their own, made again in place, and neither replaces the other", async () => {
    await setUp(c.auto.id, { format: "TIER1_2024" });
    const be = await paper();
    await make(c.auto.id);
    const auto = await paper(c.auto.id);
    expect(auto.id).not.toBe(be.id);
    expect(auto.departmentId).toBe(be.departmentId);
    expect(documentOf(auto).title).toBe(NBA_PAPER_TITLE.TIER1_2024);
    await make();
    await make(c.auto.id);
    expect((await papers()).map((f) => f.id)).toEqual([be.id]);
    expect((await papers(c.auto.id)).map((f) => f.id)).toEqual([auto.id]);
    // Made twice at one moment it is one paper still.
    await setUp(c.civ.id);
    const desk = await as("iqac");
    await Promise.all([1, 2, 3].map(() => generateFiling(desk, { kind: "NBA_SAR", year: YEAR, cycleId: null, programmeId: c.civ.id })));
    expect(await papers(c.civ.id)).toHaveLength(1);
  });

  it("the list tells each paper's programme, format, labels and what it lacked, in the reader's language", async () => {
    const { items } = collegeFilingsSchema.parse(await listFilings(await as("principal")));
    const mine = items.find((f) => f.programmeId === c.be.id)!;
    expect(mine).toMatchObject({ reportFormat: "TIER2_2025", itemLabels: { "4.1": "WORKED", "5.4": "OPEN", [RAISED.code]: "OPEN" } });
    expect(mine.missing!.map((m) => m.text).join()).toContain("No letter of autonomy");
    expect(items.find((f) => f.programmeId === c.auto.id)).toMatchObject({ reportFormat: "TIER1_2024" });
  });
});

describe("case 15: sent, returned, raised, made again", () => {
  const selves = async () => [(await view("head")).total!.self, figuresOn(await paper()).judgedMarks];

  it("300 is sent; raising an item by ten is refused, and both stay 300", async () => {
    await save("head", THREE_HUNDRED);
    await make();
    const { id: sent } = await paper();
    await send(sent);
    expect((await paper()).status).toBe("AWAITING_SIGNOFF");
    expect(await refusal(save("head", { [RAISED.code]: RAISED.marks }))).toBe("councilFilings.refuseWithPrincipal");
    expect(await refusal(setUp())).toBe("councilFilings.refuseWithPrincipal");
    expect(await selves()).toEqual([300, 300]);
    // It is not made again under the principal's hand, and the other programme of the department is not held by it.
    expect(await refusal(make())).toBe("nbaReport.refuseTaken");
    expect(await refusal(save("head", { [NBA_ITEMS.TIER1_2024[0]!.code]: 1 }, c.auto.id))).toBe("done");
  });

  it("while it waits the page shows what was sent, though Criterion 9, a teacher and the students change", async () => {
    const sent = await paper();
    const before = await view("head");
    const nine = NBA_ITEMS.TIER2_2025.find((i) => i.code.startsWith("9.") && i.markedBy === "JUDGED")!;
    await save("iqac", { [nine.code]: 3 }, NBA_COLLEGE_SCOPE);
    await db.facultyRecord.update({ where: { membershipId: T.whole! }, data: { designation: "PROFESSOR" } });
    await db.user.update({ where: { id: P.head!.user }, data: { name: "ZZ Renamed" } });
    await students(c.be, 2024, 5);
    letters.set(`${c.be.id}|2024`, 90);
    try {
      const after = await view("head");
      expect(after.report!.items).toEqual(before.report!.items);
      expect(after.report!.teachers).toEqual(before.report!.teachers);
      expect(after.total).toEqual(before.total);
      expect(after.report!.items.find((i) => i.code === nine.code)!.score).toBeNull();
      expect(after.report!.paper).toMatchObject({ id: sent.id, status: "AWAITING_SIGNOFF" });
      // The report in work reads the records as they stand.
      expect((await view("iqac", NBA_COLLEGE_SCOPE)).report!.items.find((i) => i.code === nine.code)!.score).toBe(3);
      // The PDF is drawn from the stored paper, and the paper can be made again from what it keeps, to the letter.
      printed.length = 0;
      expect((await filingFile(await as("principal"), sent.id)).filename).toBe("nba_sar-be-2024-25.pdf");
      expect(printed).toEqual([documentOf(sent)]);
      const again = await buildFiling(c.school, "NBA_SAR", YEAR, null, null, { programmeId: c.be.id });
      expect(iqacHash(again.body)).toBe(sent.hash);
      const remade = nbaPaperOf(readSnapshot(sent.snapshotJson)!.nba!);
      expect([JSON.stringify(remade.document), JSON.stringify(remade.figures)]).toEqual([sent.body, sent.figuresJson]);
      expect(await paper()).toEqual(sent);
    } finally {
      letters.set(`${c.be.id}|2024`, 60);
      await save("iqac", { [nine.code]: null }, NBA_COLLEGE_SCOPE);
    }
  });

  it("returned, it opens; raised, it is not sent until it is made again; then both read 310", async () => {
    const { id: sent } = await paper();
    await decide(sent, "RETURN");
    const opened = await view("head");
    expect(opened).toMatchObject({ canEdit: true, withPrincipal: false });
    // The records speak again.
    expect(opened.report!.teachers[0]!.counted.find((p) => p.membershipId === T.whole)!.designation).toBe("PROFESSOR");
    await save("head", { [RAISED.code]: RAISED.marks });
    expect(await refusal(send(sent))).toBe("councilFilings.refuseOlderThanAnswers");
    expect((await paper()).status).toBe("RETURNED");
    await make();
    await send(sent);
    await decide(sent, "SIGN");
    expect((await paper())).toMatchObject({ id: sent, status: "SIGNED_OFF" });
    expect(await selves()).toEqual([310, 310]);
    expect(await refusal(save("head", { [RAISED.code]: 1 }))).toBe("councilFilings.refuseSignedOff");
  });

  it("a paper behind Criterion 9 or a typed figure is not sent; Criterion 9 written after the sending holds no signature back", async () => {
    const nine = NBA_ITEMS.TIER2_2025.find((i) => i.code.startsWith("9.") && i.markedBy === "JUDGED")!;
    await make(c.civ.id);
    const { id: sent } = await paper(c.civ.id);
    await save("iqac", { [nine.code]: 4 }, NBA_COLLEGE_SCOPE);
    expect(await refusal(send(sent))).toBe("councilFilings.refuseOlderThanAnswers");
    await make(c.civ.id);
    await saveNbaFigures(await as("iqac"), nbaFiguresSaveSchema.parse({ programmeId: c.civ.id, year: YEAR, figures: [{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 10 }] }));
    expect(await refusal(send(sent))).toBe("councilFilings.refuseOlderThanAnswers");
    await make(c.civ.id);
    await send(sent);
    await save("iqac", { [nine.code]: 5 }, NBA_COLLEGE_SCOPE);
    expect(await refusal(decide(sent, "SIGN"))).toBe("done");
    expect(itemOn(await paper(c.civ.id), nine.code)[3]).toBe(4);
  });

  it("saving and sending at one moment never leave a sent paper behind its answers", async () => {
    const [head, desk] = [await as("head"), await as("iqac")];
    const code = NBA_ITEMS.TIER1_2024[0]!.code;
    for (let i = 0; i < 4; i += 1) {
      const { id: draft } = await paper(c.auto.id);
      await db.collegeFiling.update({ where: { id: draft }, data: { status: "RETURNED" } });
      await generateFiling(desk, { kind: "NBA_SAR", year: YEAR, cycleId: null, programmeId: c.auto.id });
      const outcome = await Promise.all([refusal(saveWorksheet(head, "NBA_SAR", { year: YEAR, departmentId: null, programmeId: c.auto.id, items: [{ code, answer: null, score: i + 0.5, note: "" }] })), refusal(submitFiling(desk, draft))]);
      expect([["done", "councilFilings.refuseOlderThanAnswers"], ["councilFilings.refuseWithPrincipal", "done"]]).toContainEqual(outcome);
    }
  });

  it("a paper begun while an answer is being saved waits for it, and has it", async () => {
    const desk = await as("iqac");
    const code = NBA_ITEMS.TIER1_2024[0]!.code;
    await db.collegeFiling.update({ where: { id: (await paper(c.auto.id)).id }, data: { status: "RETURNED" } });
    let begun = () => {};
    const underWay = new Promise<void>((done) => (begun = done));
    // A save that has read its hour and is not over: the paper would carry a later hour, lack the answer and be sent.
    const saving = db.$transaction(
      async (tx) => {
        await lockReturn(tx as never, { schoolId: c.school, kind: "NBA_SAR", year: YEAR, departmentId: null, programmeId: c.auto.id });
        await tx.nbaReport.update({ where: { schoolId_year_scopeKey: { schoolId: c.school, year: YEAR, scopeKey: c.auto.id } }, data: { answersJson: JSON.stringify({ [code]: { marks: 4.25, words: "" } }), updatedAt: new Date() } });
        begun();
        await new Promise((done) => setTimeout(done, 2_000));
      },
      { timeout: 20_000 },
    );
    await underWay;
    await Promise.all([saving, generateFiling(desk, { kind: "NBA_SAR", year: YEAR, cycleId: null, programmeId: c.auto.id })]);
    expect(itemOn(await paper(c.auto.id), code)[3]).toBe(4.25);
  });
});

describe("case 21: a paper made earlier, in the former format", () => {
  it("opens with its own title and fingerprint, is named former, and can still be signed or returned", async () => {
    await ordinary(() => former(2020));
    await ordinary(() => former(2019));
    const [old, second] = await Promise.all([2020, 2019].map((year) => db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.school, year, nbaReportId: null } })));
    await send(old!.id);
    await send(second!.id);
    await ordinary(() =>
      compared(NBA_FORMATS, async () => {
        // The records move on; the paper does not.
        await db.user.update({ where: { id: P.head!.user }, data: { name: "ZZ Renamed again" } });
        printed.length = 0;
        expect((await filingFile(await as("principal"), old!.id)).filename).toBe("nba_sar-2020-21.pdf");
        expect(printed).toEqual([JSON.parse(old!.body)]);
        expect((printed[0] as FilingDocument).title).toBe("Self Assessment Report (SAR) for NBA accreditation — UG Engineering, Tier-II");
        const listed = (await listFilings(await as("principal"))).items;
        expect((await subjectsOfFilings(c.school, listed, translator("en"))).get(old!.id)).toBe("ZZ Mechanical · Former format, ten criteria");
        await decide(old!.id, "SIGN");
        await decide(second!.id, "RETURN");
        const [signed, returned] = await Promise.all([old!, second!].map((f) => db.collegeFiling.findUniqueOrThrow({ where: { id: f.id } })));
        expect(signed).toMatchObject({ status: "SIGNED_OFF", hash: old!.hash, body: old!.body, snapshotJson: old!.snapshotJson });
        expect(iqacHash(signed!.body)).toBe(old!.hash);
        expect(returned!.status).toBe("RETURNED");
        // A returned one is replaced by a new report: it is neither sent nor made again, and no other is made.
        expect(await refusal(send(second!.id))).toBe("councilFilings.refuseFormer");
        expect(await refusal(former(2019))).toBe("councilFilings.refuseFormer");
        expect(await refusal(setUp(c.be.id, { year: 2019 }))).toBe("done");
        expect(await refusal(generateFiling(await as("iqac"), { kind: "NBA_SAR", year: 2019, cycleId: null, programmeId: c.be.id }))).toBe("done");
        expect(await db.collegeFiling.count({ where: { schoolId: c.school, year: 2019 } })).toBe(2);
        expect((await db.collegeFiling.findUniqueOrThrow({ where: { id: second!.id } })).body).toBe(second!.body);
      }),
    );
  });

  it("neither format reads the other's paper", async () => {
    // The former worksheet of a year whose only paper is a programme's stays open and reads the records.
    const v: CouncilView = await councilView(await as("head"), "NBA_SAR", { year: YEAR, departmentId: c.mech });
    expect(v).toMatchObject({ canEdit: true, signedOff: false });
    expect(v.report).toBeUndefined();
  });
});

describe("who opens a paper", () => {
  it("the coordinator, the office, the principal and the programme's own head; nobody else", async () => {
    const { id: be } = await paper();
    const old = await db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.school, year: 2020 } });
    const naac = await db.collegeFiling.create({ data: { schoolId: c.school, kind: "AQAR", year: YEAR, format: "CSV", body: "a,b", hash: iqacHash("a,b") }, select: { id: true } });
    const may = async (who: string) => {
      await as(who);
      return Promise.all([be, old.id, naac.id].map(async (x) => (await open(x)).status));
    };
    for (const who of ["iqac", "admin", "principal"]) expect(await may(who), who).toEqual([200, 200, 200]);
    // A former paper is a department's and holds every programme's figures: it stays with the desk, as every other filing.
    expect(await may("head")).toEqual([200, 404, 404]);
    expect(await may("civilHead")).toEqual([404, 404, 404]);
    expect(await may("faculty")).toEqual([403, 403, 403]);
    for (const who of ["stranger", "strangeHead"]) expect(await may(who), who).toEqual([404, 404, 404]);
    expect(await db.auditLog.count({ where: { schoolId: c.school, action: "iqac.filing.download", actorUserId: P.head!.user } })).toBe(1);
  });

  it("the head finds their programme's paper on its report, and still does not send, sign or list papers", async () => {
    const { id: be } = await paper();
    expect((await view("head")).report!.paper!.id).toBe(be);
    expect(await refusal(view("civilHead"))).toBe("nbaReport.refuseNotYourProgramme");
    const head = await as("head");
    for (const run of [listFilings(head), submitFiling(head, be), signOffFiling(head, be, { decision: "SIGN", note: "" })]) expect(await refusal(run)).toBe("access.wrongRoleForThisAction");
  });

  it("a head who no longer heads the department loses its papers", async () => {
    const { id: be } = await paper();
    await db.department.update({ where: { id: c.mech }, data: { hodMembershipId: null } });
    try {
      await as("head");
      expect((await open(be)).status).toBe(404);
    } finally {
      await db.department.update({ where: { id: c.mech }, data: { hodMembershipId: P.head!.membership } });
    }
  });
});

describe("a long paper", () => {
  it("is drawn, however many pages it has, and every page says whose it is and its number", async () => {
    const { renderFilingPdf } = await import("@/lib/iqac-pdf");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = { title: "ZZ", subtitle: "ZZ", school: "ZZ", footer: "ZZ foot", sections: [{ heading: "ZZ", rows: Array.from({ length: 800 }, (_, i): [string, string] => [`Line ${i}`, "ZZ"]) }] };
    const pdf = await getDocument({ data: new Uint8Array(await renderFilingPdf(doc)) }).promise;
    expect(pdf.numPages).toBeGreaterThan(12);
    for (let n = 1; n <= pdf.numPages; n += 1) expect((await (await pdf.getPage(n)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join("")).toContain(`ZZ foot · ${n}/${pdf.numPages}`);
  });
});

describe("the pages", () => {
  const drawn = (page: React.ReactElement) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));

  it("the head's page and the coordinator's read the advice of the programme that is asked for", async () => {
    // The second of one department's two programmes: by department alone the first would answer.
    const searchParams = Promise.resolve({ year: String(YEAR), programmeId: c.auto.id });
    await as("head");
    expect(drawn(await HodNbaPage({ searchParams }))).toContain(`/hod/nba/simulator?year=${YEAR}&amp;programmeId=${c.auto.id}`);
    await as("iqac");
    expect(drawn(await DocumentPage({ params: Promise.resolve({ kind: "nba" }), searchParams }))).toContain(`&amp;programmeId=${c.auto.id}`);
    // A programme of another department is not told of to a head.
    await as("civilHead");
    expect(drawn(await HodNbaPage({ searchParams }))).not.toContain(c.auto.id);
  });

  it("the principal's card names the programme", async () => {
    await db.collegeFiling.update({ where: { id: (await paper()).id }, data: { status: "AWAITING_SIGNOFF" } });
    await as("principal");
    const html = drawn(await AccreditationPage({ searchParams: Promise.resolve({}) }));
    const cards = [...html.matchAll(/data-testid="signoff-[^"]+".*?<\/form>/gs)].map((m) => m[0]);
    expect(cards.some((x) => x.includes("BE ZZ BE · 2024-25"))).toBe(true);
  });

  it("the form of a point to answer tells two programmes' reports of one department and year apart", async () => {
    const labels = (await pointParents(await as("iqac"))).filings.map((f) => f.label);
    for (const name of ["BE ZZ BE", "BEAUTO ZZ BEAUTO"]) expect(labels.filter((l) => l.endsWith(` · 2024-25 · ${name}`))).toHaveLength(1);
    expect(labels.some((l) => l.endsWith(" · 2020-21 · ZZ Mechanical"))).toBe(true);
  });
});

describe("the door that saves answers", () => {
  it("works the whole report out, and is counted as the other heavy doors are", async () => {
    await as("head");
    const body = JSON.stringify({ year: YEAR, programmeId: c.auto.id, items: [{ code: NBA_ITEMS.TIER1_2024[0]!.code, answer: null, score: 1, note: "" }] });
    const post = () => POST(new Request("http://localhost/api/v1/iqac/council/nba", { method: "POST", headers: { "Content-Type": "application/json" }, body }));
    spent.on = true;
    try {
      expect((await post()).status).toBe(429);
    } finally {
      spent.on = false;
    }
    expect((await post()).status).not.toBe(429);
  });
});

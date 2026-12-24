/**
 * Two papers whose lines did not say what is not on record (24 December 2026): the ranking file's line of a batch whose
 * programme is not known, and a section of a paper that has no row for its table. A ZZ college of this suite's own,
 * removed by the ids collected here. The clock stands at 24 December 2026.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FILING_TEXT as L } from "@edulink/contracts";
import { buildFiling, disclosureDocument, saysWhenEmpty, type FilingDocument } from "@/lib/iqac-filings";

const db = new PrismaClient();
const STAMP = Date.now();
const schools: string[] = [];
const users: string[] = [];
let college = "";

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T06:00:00Z") });
  college = (await db.school.create({ data: { name: `ZZ Gap mendword2 ${STAMP}`, slug: `zz-gap-mendword2-${STAMP}`, code: `ZGMW${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-mendword2-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", nirfCategory: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(["MANAGEMENT"]) } as never, select: { id: true } })).id;
  schools.push(college);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"].map((module) => ({ schoolId: college, module })) });
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 60_000);

describe("a paper says what is not on record", () => {
  it("in place of a table with no row, on the disclosure's paper and on the page anyone can open", async () => {
    for (const of of ["YEAR", "TODAY"] as const) {
      const { sections } = (await disclosureDocument(college, 2025, new Date(), of)).document;
      const placement = sections.find((s) => s.heading === L.placement)!;
      expect(placement.table).toBeUndefined();
      expect(placement.paragraphs).toEqual([L.notRecorded]);
      // No other section of the paper is a head with nothing under it; the committees of the open page say so themselves.
      expect(sections.filter((s) => s.table && !s.table.rows.length && !s.committees).map((s) => s.heading)).toEqual([]);
    }
  });

  it("and in the councils' returns", async () => {
    for (const kind of ["PCI_INSPECTION", "BCI_RETURN", "NCTE_RETURN"] as const) {
      const { sections } = JSON.parse((await buildFiling(college, kind, 2025, null)).body) as FilingDocument;
      expect([kind, sections.filter((s) => s.table && !s.table.rows.length).map((s) => s.heading)]).toEqual([kind, []]);
      expect([kind, sections.some((s) => s.paragraphs?.[0] === L.notRecorded)]).toEqual([kind, true]);
    }
  });

  it("keeps a table that has a row, and the lines beside one that has none", () => {
    const table = { head: ["a"], rows: [["b"]] };
    expect(saysWhenEmpty({ heading: "ZZ", table })).toEqual({ heading: "ZZ", table });
    expect(saysWhenEmpty({ heading: "ZZ", rows: [["k", "v"]], table: { head: ["a"], rows: [] }, paragraphs: ["ZZ note"] })).toEqual({ heading: "ZZ", rows: [["k", "v"]], paragraphs: [L.notRecorded, "ZZ note"] });
  });

  it("names the students of a batch whose programme is not known in the ranking file, and no heading in its place", async () => {
    // Who went from student to alumnus in the year and never had a programme on record.
    const user = `zzmw${randomUUID().replaceAll("-", "")}`;
    users.push(user);
    await db.user.create({ data: { id: user, name: "ZZ Mendword leaver", email: `${user}@test.invalid`, prefs: "{}" } });
    await db.membership.create({ data: { userId: user, schoolId: college, role: "STUDENT", status: "ACTIVE", leftAt: new Date("2025-06-20T00:00:00Z") } });
    await db.membership.create({ data: { userId: user, schoolId: college, role: "ALUMNUS", status: "ACTIVE", joinedAt: new Date("2025-06-21T00:00:00Z") } });
    const { body } = await buildFiling(college, "NIRF", 2025, null);
    const line = body.split("\r\n").find((l) => l.includes("Graduating students"));
    expect(line).toMatch(/^GO,GPH,"?Batch 2025 \(not yet published by the placement cell\), students whose programme is not on record: Graduating students \/ Placed/);
    expect(body).not.toContain("Programmes and intake Not recorded");
  });

  it("draws a table by the widths it asks for", async () => {
    const doc: FilingDocument = { title: "ZZ", subtitle: "ZZ", school: "ZZ", footer: "ZZ", sections: [{ heading: "ZZ", table: { head: ["h1", "h2", "h3"], rows: [["r1", "r2", "r3"]], widths: [1, 5, 4] } }] };
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const sheet = await (await getDocument({ data: new Uint8Array(await (await import("@/lib/iqac-pdf")).renderFilingPdf(doc)) }).promise).getPage(1);
    const items = (await sheet.getTextContent()).items.flatMap((i) => ("str" in i ? [i] : []));
    for (const row of ["h", "r"]) {
      const [a, b, c] = [1, 2, 3].map((n) => items.find((i) => i.str === `${row}${n}`)!.transform[4] as number);
      expect((c! - b!) / (b! - a!)).toBeGreaterThan(4);
    }
  });
});

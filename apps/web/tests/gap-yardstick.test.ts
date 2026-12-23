import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as contracts from "@edulink/contracts";

/**
 * GAP PIECE "YARDSTICK" (23 December 2026). Before it no list in the code held the Board's present engineering format
 * (the working sheet is in the ten criteria withdrawn in 2025) or a council's norm for teachers, ranks, computers and
 * hours. The lists' own cases are in packages/contracts/src/nba-formats.test.ts and council-norms.test.ts; this file
 * holds what the web and the phone rely on: that both see them, that the report is shut, that today's paper keeps its
 * title, and that the lists stay plain. No database.
 */

const ROOT = resolve(__dirname, "../../..");
const V1 = join(ROOT, "packages/contracts/src/v1");
const FILES = ["nba-formats.ts", "council-norms.ts"];
const read = (file: string) => readFileSync(join(V1, file), "utf8");

describe("the Board's two present formats", () => {
  it("each adds up to 1,000 marks in nine criteria, of which 185 come from records", () => {
    for (const format of ["TIER1_2024", "TIER2_2025"] as const) {
      const items = contracts.NBA_ITEMS?.[format] ?? [];
      const sum = (xs: readonly { marks: number }[]) => xs.reduce((n, x) => n + x.marks, 0);
      expect({ format, marks: sum(items), fromRecords: sum(items.filter((i) => i.markedBy === "WORKED")) }).toEqual({ format, marks: 1000, fromRecords: 185 });
      expect(contracts.NBA_CRITERIA).toHaveLength(9);
    }
  });

  it("the new report is shut: nobody has compared the tables with the Board's own files", () => {
    expect([contracts.nbaReportOpen("TIER1_2024"), contracts.nbaReportOpen("TIER2_2025")]).toEqual([false, false]);
  });

  it("no setting opens it: the gate reads the record in the file and nothing else", () => {
    expect(contracts.nbaReportOpen).toHaveLength(1);
    for (const file of FILES) expect({ file, reads: /process\.env|globalThis|Date\.now|new Date\(/.test(read(file)) }).toEqual({ file, reads: false });
  });

  it("the paper made today keeps its title; the former format only gains a name", () => {
    expect(contracts.FILING_TITLE.NBA_SAR).toBe("Self Assessment Report (SAR) for NBA accreditation — UG Engineering, Tier-II");
    expect(contracts.NBA_FORMER_FORMAT).toEqual({ name: "Former format, ten criteria", title: `${contracts.FILING_TITLE.NBA_SAR} (former format, ten criteria)` });
  });
});

describe("the councils' norms", () => {
  it("360 engineering seats need 18 teachers (2, 4 and 12); 360 students need 36 computers; an assistant professor is asked 16 hours, 14 as head", () => {
    expect(contracts.aicteTeachersNeeded({ field: "ENGINEERING", level: "UG", seatsOfAllYears: 360, lastThreeYears: null })).toMatchObject({ teachers: 18, byRank: { professor: 2, associate: 4, assistant: 12 } });
    expect(contracts.aicteComputersNeeded([{ field: "ENGINEERING", level: "UG", students: 360 }]).computers).toBe(36);
    expect([false, true].map((head) => contracts.teachingHoursAsked("AICTE", "ASSISTANT_PROFESSOR", head))).toEqual([16, 14]);
  });
});

describe("the two files stay plain", () => {
  it("import nothing but zod and other contracts, so that the phone can read them", () => {
    for (const file of FILES) {
      expect(existsSync(join(V1, file))).toBe(true);
      const from = [...read(file).matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]!);
      expect({ file, others: from.filter((f) => f !== "zod" && !f.startsWith("./")) }).toEqual({ file, others: [] });
    }
  });

  it("no other contracts file imports them, or the phone's bundle would carry them for a screen that does not", () => {
    const importers = readdirSync(V1).filter((f) => f.endsWith(".ts") && !FILES.includes(f) && /from "\.\/(nba-formats|council-norms)"/.test(read(f)));
    expect(importers).toEqual([]);
  });
});

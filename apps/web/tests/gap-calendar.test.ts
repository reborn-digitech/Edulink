/**
 * The yearly filings' dates (faults COUNCIL-01, COUNCIL-02, ADMIT-05, EXTRA-Q07 and EXTRA-S02 of the college review of
 * December 2026), each with its entry's own days and figures, on five ZZ colleges of this suite's own: an arts college,
 * an engineering one, a commerce one with a BBA under AICTE, a pharmacy one, and a management one with an MBA and a BBA.
 */
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { presetUnion, type CollegeFilingKind, type StreamCode } from "@edulink/contracts";
import type { ActiveContext } from "@/lib/session";
import { iqacOverview } from "@/lib/iqac";
import { buildFiling } from "@/lib/iqac-filings";
import { homeFigures } from "@/lib/stream-home";
import { remindRegulatorDeadlines } from "@/lib/operator-college";
import { ProgrammeRegulatorFields } from "@/components/academics/programme-regulator-fields";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator, type TranslationKey } from "@/lib/i18n/dictionary";

// The component is compiled to React.createElement here, as in ta-decision-538-programme-regulator.test.ts.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);

type College = { id: string; userId: string; membershipId: string; streams: StreamCode[] };
const made: College[] = [];
let arts: College, engineering: College, commerce: College, pharmacy: College, management: College;

async function college(tag: string, streams: StreamCode[]): Promise<College> {
  const mail = `zz-gapcal-${tag}-${STAMP}@test.invalid`;
  const id = (await db.school.create({ data: { name: `ZZ Gap calendar ${tag} ${STAMP}`, slug: `zz-gapcal-${tag}-${STAMP}`, code: `ZC${tag[0]!.toUpperCase()}${TAIL}`, contactEmail: mail, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, naacGrade: "B++", streamsJson: JSON.stringify(streams) }, select: { id: true } })).id;
  const c: College = { id, userId: "", membershipId: "", streams };
  made.push(c);
  await db.schoolModule.createMany({ data: [{ schoolId: id, module: "ACADEMICS" }, { schoolId: id, module: "IQAC" }] });
  c.userId = (await db.user.create({ data: { name: `ZZ Gap ${tag}`, email: mail, prefs: "{}" }, select: { id: true } })).id;
  c.membershipId = (await db.membership.create({ data: { userId: c.userId, schoolId: id, role: "IQAC", status: "ACTIVE" }, select: { id: true } })).id;
  return c;
}

async function programme(c: College, code: string, name: string, intake: number, regulator: string, stream: StreamCode) {
  const dept = await db.department.upsert({ where: { schoolId_code: { schoolId: c.id, code: "ZZD" } }, update: {}, create: { schoolId: c.id, code: "ZZD", name: "ZZ Department" }, select: { id: true } });
  await db.programme.create({ data: { schoolId: c.id, departmentId: dept.id, code, name, level: "UG", durationYears: 3, intake, regulator, stream } });
}

const ctx = (c: College): ActiveContext => ({
  sessionId: "test",
  membershipId: c.membershipId,
  schoolId: c.id,
  role: "IQAC" as ActiveContext["role"],
  user: { id: c.userId, name: "Test", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
});

const on = (day: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${day}T06:00:00.000Z`));
};
const row = async (c: College, code: string) => (await iqacOverview(ctx(c))).calendar.find((r) => r.code === code);
const due = async (c: College) => (await homeFigures(c.id, { tiles: presetUnion(c.streams).homeTiles, modulesOn: ["IQAC"], streams: c.streams })).tiles.iqac?.values.count;
const filing = (c: College, kind: CollegeFilingKind, year: number, status: string) => db.collegeFiling.create({ data: { schoolId: c.id, kind, year, format: "CSV", body: "", hash: "zz", status }, select: { id: true } });
const remind = (day: string, c: College) => remindRegulatorDeadlines(new Date(`${day}T06:00:00.000Z`), { schoolIds: [c.id] });
/** What the coordinator has been told since `from`: code and body, in order. */
const told = async (c: College) => (await db.notification.findMany({ where: { userId: c.userId, titleKey: { startsWith: "operatorCollege.deadline." } }, orderBy: { createdAt: "asc" }, select: { titleKey: true, bodyKey: true } })).map((n) => `${n.titleKey!.split(".").pop()} ${n.bodyKey!.split(".").pop()}`);

beforeAll(async () => {
  arts = await college("arts", ["ARTS"]);
  engineering = await college("engineering", ["ENGINEERING"]);
  commerce = await college("commerce", ["COMMERCE"]);
  pharmacy = await college("pharmacy", ["PHARMACY"]);
  management = await college("management", ["MANAGEMENT"]);
  await programme(commerce, "ZZBBA", "ZZ BBA", 60, "AICTE", "COMMERCE");
  await programme(pharmacy, "ZZBPH", "ZZ B.Pharm", 60, "PCI", "PHARMACY");
  await programme(management, "ZZMBA", "ZZ MBA", 60, "AICTE", "MANAGEMENT");
  await programme(management, "ZZBBA", "ZZ BBA", 120, "AICTE", "MANAGEMENT");
}, 120_000);

afterEach(async () => {
  vi.useRealTimers();
  await db.collegeFiling.deleteMany({ where: { schoolId: { in: made.map((c) => c.id) } } });
});

afterAll(async () => {
  vi.useRealTimers();
  for (const c of made) {
    await db.auditLog.deleteMany({ where: { action: "superuser.regulator.remind", targetId: { startsWith: `${c.id}:` } } });
    await db.school.delete({ where: { id: c.id } });
    if (c.userId) await db.user.delete({ where: { id: c.userId } });
  }
  await db.$disconnect();
});

describe("COUNCIL-01: the yearly quality report falls due on 31 December", () => {
  it("shows the open window to 31 December 2026 on 22 December 2026, with no mark for a draft", async () => {
    on("2026-12-22");
    await filing(arts, "AQAR", 2025, "DRAFT");
    expect(await row(arts, "AQAR")).toMatchObject({ from: "2026-07-01", to: "2026-12-31", filedThisYear: false });
  });

  it("closes this winter's national survey on 10 January 2027, and next winter's on the usual last day", async () => {
    on("2026-12-22");
    expect(await row(arts, "AISHE")).toMatchObject({ from: "2026-11-01", to: "2027-01-10" });
    on("2027-01-11");
    expect(await row(arts, "AISHE")).toMatchObject({ from: "2027-11-01", to: "2028-01-31" });
  });

  it("reminds once when the window opens and once more in the last fortnight while the report is not filed", async () => {
    await remind("2026-06-20", arts);
    await remind("2026-06-21", arts);
    expect(await told(arts)).toEqual(["AQAR remindBodySoon"]);
    await remind("2026-12-16", arts);
    expect((await told(arts)).filter((x) => x.startsWith("AQAR"))).toHaveLength(1);
    await remind("2026-12-17", arts);
    await remind("2026-12-22", arts);
    expect((await told(arts)).filter((x) => x.startsWith("AQAR"))).toEqual(["AQAR remindBodySoon", "AQAR remindBodyLast"]);
  });

  it("does not tell a college without the quality cell, which cannot mark a return, that it is not marked", async () => {
    const c = await college("nocell", ["ARTS"]);
    await db.schoolModule.deleteMany({ where: { schoolId: c.id, module: "IQAC" } });
    await remind("2026-12-22", c);
    expect((await told(c)).filter((x) => x.startsWith("AQAR"))).toEqual(["AQAR remindBodyOpen"]);
  });

  it("reminds only a college whose NAAC grade is recorded, though it keeps the quality cell", async () => {
    const c = await college("ungraded", ["ARTS"]);
    await db.school.update({ where: { id: c.id }, data: { naacGrade: null } });
    await remind("2026-12-22", c);
    expect((await told(c)).filter((x) => x.startsWith("AQAR"))).toEqual([]);
    expect((await told(c)).some((x) => x.startsWith("NIRF"))).toBe(true);
    on("2026-12-22");
    expect(await due(c)).toBe(2); // the survey and the ranking
    await db.school.update({ where: { id: c.id }, data: { naacGrade: "B" } });
    expect(await due(c)).toBe(3);
    await remind("2026-12-22", c);
    expect((await told(c)).filter((x) => x.startsWith("AQAR"))).toEqual(["AQAR remindBodyLast"]);
  });

  it("does not remind of a report that is filed", async () => {
    await filing(engineering, "AQAR", 2025, "FILED");
    await remind("2026-12-22", engineering);
    expect((await told(engineering)).filter((x) => x.startsWith("AQAR"))).toEqual([]);
  });

  it("names 31 December and not September beside the report, in three languages", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      expect(translator(locale)("iqac.filingKind.AQAR")).toContain("31");
      expect(translator(locale)("iqac.filingKind.AQAR")).not.toMatch(/September|सितंबर|सप्टेंबर/);
    }
  });
});

describe("COUNCIL-02: the technical council's approval is applied for before the new year", () => {
  it("would have shown and reminded an engineering college of the dates of 2026-27 before they opened", async () => {
    const c = await college("tech", ["ENGINEERING"]);
    on("2025-11-20");
    expect(await row(c, "AICTE_EOA")).toMatchObject({ from: "2025-11-28", to: "2026-01-17" });
    vi.useRealTimers();
    await remind("2025-11-20", c);
    expect(await told(c)).toContain("AICTE_EOA remindBodySoon");
  });

  it("is not marked by the public disclosure, which is a different paper", async () => {
    on("2026-12-22");
    await filing(engineering, "AICTE_DISCLOSURE", 2025, "FILED");
    expect(await row(engineering, "AICTE_EOA")).toMatchObject({ filedThisYear: false });
  });

  it("reminds a commerce college with a programme under AICTE, and shows it the row", async () => {
    on("2026-12-22");
    expect(await row(commerce, "AICTE_EOA")).toBeDefined();
    expect(await row(arts, "AICTE_EOA")).toBeUndefined();
    vi.useRealTimers();
    await remind("2026-12-22", commerce);
    expect(await told(commerce)).toContain("AICTE_EOA remindBodyOpen");
  });

  it("does not remind a pharmacy college, whose council alone decides on pharmacy", async () => {
    on("2026-12-22");
    expect(await row(pharmacy, "AICTE_EOA")).toBeUndefined();
    vi.useRealTimers();
    await remind("2026-02-10", pharmacy);
    await remind("2026-12-22", pharmacy);
    const heard = await told(pharmacy);
    expect(heard.length).toBeGreaterThan(0);
    expect(heard.filter((x) => x.startsWith("AICTE_EOA"))).toEqual([]);
  });
});

describe("ADMIT-05: BBA, BCA and BMS are the technical council's where it approves them", () => {
  it("does not tell a management college that they are under the UGC", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const what = translator(locale)("streams.MANAGEMENT.what");
      expect(what).not.toMatch(/UGC|यूजीसी/);
    }
    expect(translator("en")("streams.MANAGEMENT.what")).toContain("BBA, BCA and BMS");
  });

  it("warns, where a management programme is put under the UGC, that its seats leave the disclosure", () => {
    const draw = (regulator: "UGC" | "AICTE") => renderToStaticMarkup(createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], createElement(ProgrammeRegulatorFields, { stream: "MANAGEMENT", initialRegulator: regulator, initialThreshold: 75 })));
    const warning = translator("en")("streams.managementUgcWarning" as TranslationKey).replace(/'/g, "&#x27;");
    expect(warning).toContain("disclosure");
    expect(draw("UGC")).toContain(warning);
    expect(draw("AICTE")).not.toContain(warning);
  });

  it("discloses an MBA of 60 and a BBA of 120, both under AICTE, as two programmes and 180 seats", async () => {
    const built = await buildFiling(management.id, "AICTE_DISCLOSURE", 2025, null);
    expect(built.figures).toMatchObject({ programmes: 2, intake: 180 });
  });
});

describe("EXTRA-Q07: the mark belongs to the window it stands beside", () => {
  it("does not mark the next year's window with the report of 2025-26", async () => {
    await filing(arts, "AQAR", 2025, "FILED");
    on("2026-12-22");
    expect(await row(arts, "AQAR")).toMatchObject({ to: "2026-12-31", filedThisYear: true });
    on("2027-01-05");
    expect(await row(arts, "AQAR")).toMatchObject({ from: "2027-07-01", filedThisYear: false });
  });

  it("keeps the mark of a ranking sheet filed in November until its window closes on 31 January", async () => {
    await filing(arts, "NIRF", 2025, "FILED");
    for (const day of ["2026-11-20", "2026-12-31", "2027-01-01", "2027-01-31"]) {
      on(day);
      expect(await row(arts, "NIRF"), day).toMatchObject({ from: "2026-11-01", to: "2027-01-31", filedThisYear: true });
    }
    on("2027-02-01");
    expect(await row(arts, "NIRF")).toMatchObject({ from: "2027-11-01", filedThisYear: false });
  });
});

describe("EXTRA-S02: the home's count falls as returns are filed", () => {
  it("counts the quality report, the survey and the ranking on 22 December 2026, and nothing once all are filed", async () => {
    on("2026-12-22");
    // The winter examinations are open too, and are no return.
    expect(await due(arts)).toBe(3);
    await filing(arts, "AISHE", 2025, "FILED");
    await filing(arts, "NIRF", 2025, "SIGNED_OFF");
    expect(await due(arts)).toBe(2);
    await filing(arts, "NIRF", 2025, "FILED");
    await filing(arts, "AQAR", 2025, "FILED");
    expect(await due(arts)).toBe(0);
  });

  it("leaves out a window that has not opened yet", async () => {
    on("2026-10-05");
    expect(await due(arts)).toBe(1);
  });
});

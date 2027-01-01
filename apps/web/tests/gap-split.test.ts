/**
 * THE FACTS OF A COLLEGE, ONE FILE FOR EACH GROUP (23 December 2026): what the parts of lib/iqac-facts/, lib/iqac-rules.ts
 * and the typed figures of a cycle promise each other. No figure changed with the cut; that was compared outside, by the
 * whole of what every college's papers and pages say before and after it.
 *
 *   - a group gives back only the names it lists, and no name stands in two groups;
 *   - every figure a formula reads has a group, or is one the coordinator types;
 *   - one gathering asks the database no more often than before the cut;
 *   - a cycle's typed figures saved before this day read as they did, and what is typed by the year or ticked is kept
 *     beside them, with its document, whatever is saved after it;
 *   - the predictor's trend reads one run of each term, not every run of the cycle.
 *
 * One scratch ZZ college of this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { NAAC_FRAMEWORKS, type NaacFormulaId } from "@edulink/contracts";
import type { ActiveContext } from "@/lib/session";

const asked: string[] = [];
vi.mock("@/lib/db", async (orig) => {
  const m = await orig<typeof import("@/lib/db")>();
  const counting = (model: string, of: object) =>
    new Proxy(of, {
      get: (target, op) => {
        const f = Reflect.get(target, op) as unknown;
        if (typeof f !== "function") return f;
        return (...args: unknown[]) => {
          asked.push(`${model}.${String(op)}`);
          return (f as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  const db = new Proxy(m.db, {
    get: (target, model) => {
      const v = Reflect.get(target, model) as unknown;
      return typeof model === "string" && !model.startsWith("$") && typeof v === "object" && v !== null ? counting(model, v) : v;
    },
  });
  return { ...m, db };
});

import { ENTERED_FACT, gatherFacts, readEntered } from "@/lib/iqac-facts";
import { predictorFor, saveEnteredInputs } from "@/lib/iqac";
import { evaluate, FORMULAS, scoreOf } from "@/lib/iqac-rules";

/** What one gathering over two years asked of the database before the cut, at the college below (measured on the old code). */
const ASKED_BEFORE = 36;

const db = new PrismaClient();
const STAMP = Date.now();
const mail = (who: string) => `zz-gap-split-${who}-${STAMP}@test.invalid`;
const made = { school: "", cycle: "", users: [] as string[], coordinator: { user: "", membership: "" }, file: "" };
const YEARS = ["2025-06-01", "2027-05-31"] as const;
const TYPED = { SANCTIONED_POSTS: { value: 12, byUserId: "zz-somebody", at: "2026-10-04T06:00:00.000Z", fileIds: ["zz-old-file"] }, GREEN_OPTIONS: { value: 9 } };

const person = async (who: string, role: string) => {
  const user = (await db.user.create({ data: { name: `ZZ Gap split ${who}`, email: mail(who), prefs: "{}" }, select: { id: true } })).id;
  made.users.push(user);
  const membership = (await db.membership.create({ data: { userId: user, schoolId: made.school, role, status: "ACTIVE" }, select: { id: true } })).id;
  return { user, membership };
};
const ctx = (): ActiveContext => ({ sessionId: "zz", membershipId: made.coordinator.membership, schoolId: made.school, role: "IQAC", user: { id: made.coordinator.user, name: "ZZ Gap split", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } } });
const stored = async () => JSON.parse((await db.accreditationCycle.findUniqueOrThrow({ where: { id: made.cycle }, select: { enteredJson: true } })).enteredJson) as Record<string, unknown>;

beforeAll(async () => {
  made.school = (await db.school.create({ data: { name: `ZZ Gap split ${STAMP}`, slug: `zz-gap-split-${STAMP}`, code: `ZGSP${String(STAMP).slice(-6)}`, contactEmail: mail("office"), timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"].map((module) => ({ schoolId: made.school, module })) });
  made.coordinator = await person("coordinator", "IQAC");
  await person("teacher", "FACULTY");
  await person("student", "STUDENT");
  const dept = (await db.department.create({ data: { schoolId: made.school, code: "ZZS", name: "ZZ Split" }, select: { id: true } })).id;
  await db.programme.create({ data: { schoolId: made.school, departmentId: dept, code: "ZZSBA", name: "ZZ BA", level: "UG", durationYears: 3, intake: 60, regulator: "UGC", stream: "ARTS" } });
  await db.researchItem.create({ data: { schoolId: made.school, kind: "PUBLICATION", title: "ZZ paper", year: 2026, indexing: "UGC_CARE" } });
  await db.activity.create({ data: { schoolId: made.school, kind: "NSS", title: "ZZ camp", at: "2026-08-01", participants: 5 } });
  made.file = `zz-gap-split-${STAMP}`;
  await db.iqacFile.create({ data: { schoolId: made.school, fileId: made.file, title: "ZZ register", purpose: "EVIDENCE", uploadedByUserId: made.coordinator.user, uploadedByMembershipId: made.coordinator.membership } });
  made.cycle = (await db.accreditationCycle.create({ data: { schoolId: made.school, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: YEARS[0], windowTo: YEARS[1], enteredJson: JSON.stringify(TYPED), createdByUserId: made.coordinator.user }, select: { id: true } })).id;
}, 60_000);

afterAll(async () => {
  if (made.school) await db.school.delete({ where: { id: made.school } });
  if (made.users.length) await db.user.deleteMany({ where: { id: { in: made.users } } });
  await db.$disconnect();
}, 60_000);

describe("the groups of facts", () => {
  it("no figure stands in two groups, and none of a group's is one only the coordinator can type", async () => {
    const { FACT_GROUPS } = await import("@/lib/iqac-facts");
    const { ENTERED_ONLY } = await import("@/lib/iqac-facts/entered");
    const owned = FACT_GROUPS.flatMap((g) => g.keys.map((k) => `${k} (${g.name})`));
    const names = [...FACT_GROUPS.flatMap((g) => g.keys), ...ENTERED_ONLY];
    expect(owned.filter((_, i) => names.indexOf(names[i]!) !== names.lastIndexOf(names[i]!))).toEqual([]);
    expect(new Set(FACT_GROUPS.map((g) => g.name)).size).toBe(FACT_GROUPS.length);
  });

  it("every group gives back its own figures and no other's, with where each came from", async () => {
    const { FACT_GROUPS } = await import("@/lib/iqac-facts");
    const { factsContext } = await import("@/lib/iqac-facts/context");
    const c = await factsContext(made.school, YEARS[0], YEARS[1], {}, new Date(), {});
    for (const g of FACT_GROUPS) {
      const out = await g.gather(c);
      const strange = [out.facts, out.source, out.reasons, out.evidence].flatMap((r) => Object.keys(r)).filter((k) => !g.keys.includes(k));
      expect({ group: g.name, strange }).toEqual({ group: g.name, strange: [] });
      expect({ group: g.name, named: Object.keys(out.source).sort() }).toEqual({ group: g.name, named: Object.keys(out.facts).sort() });
    }
  }, 60_000);

  it("every figure a formula reads or moves has a group, or is one the coordinator types", async () => {
    const { FACT_GROUPS } = await import("@/lib/iqac-facts");
    const { ENTERED_ONLY } = await import("@/lib/iqac-facts/entered");
    const known = new Set<string>([...FACT_GROUPS.flatMap((g) => g.keys), ...ENTERED_ONLY]);
    const read = Object.values(FORMULAS).flatMap((f) => [...f.inputs, ...(f.extra ?? []), f.lever.fact]);
    expect(read.filter((k) => !known.has(k))).toEqual([]);
    expect(Object.values(ENTERED_FACT).filter((e) => !known.has(e.fact))).toEqual([]);
  });

  it("one gathering asks the database no more often than before the cut", async () => {
    asked.length = 0;
    const g = await gatherFacts(made.school, YEARS[0], YEARS[1], {});
    expect(g.facts).toMatchObject({ papers: 1, extensionParticipants: 5, programmes: 1, sanctionedSeats: 120, windowYears: 2 });
    expect(asked.length).toBeGreaterThan(0);
    // Once more since the seats read the approval letters on file (lib/approval-seats.ts); once a year since the batch's
    // figures read its enrolments (lib/placement-record.ts); and twice, however many complaints there are, since a
    // complaint's time is read off its case: the cases, and their steps (lib/cases/totals.ts).
    // And once since the sanctioned posts are counted from their register (lib/staff-posts.ts).
    expect(asked.length, asked.join("\n")).toBeLessThanOrEqual(ASKED_BEFORE + 1 + 2 + 2 + 1);
  }, 60_000);
});

describe("the scale a formula is read on", () => {
  it("is the platform's own for every metric of both lists, until a manual's own is written down for it", async () => {
    const { scaleOf } = await import("@/lib/iqac-rules");
    const { NAAC_SCALES } = await import("@edulink/contracts");
    for (const fw of Object.values(NAAC_FRAMEWORKS)) {
      for (const formula of new Set(fw.metrics.flatMap((m) => (m.formula ? [m.formula as NaacFormulaId] : [])))) {
        expect(scaleOf(formula, fw.code)).toEqual(NAAC_SCALES[fw.code]?.[formula] ?? FORMULAS[formula].scale);
        const facts = Object.fromEntries([...FORMULAS[formula].inputs].map((k, i) => [k, i + 2]));
        const read = evaluate(formula, facts, fw.code);
        if (read.value !== null) expect(read.score).toBeCloseTo(scoreOf(scaleOf(formula, fw.code), read.value)!, 1);
      }
    }
  });
});

describe("the typed figures of a cycle", () => {
  it("a row saved before this day reads as it did", () => {
    expect(readEntered(JSON.stringify(TYPED))).toEqual(TYPED);
    expect(readEntered("{}")).toEqual({});
    expect(readEntered("not json")).toEqual({});
    expect(readEntered(JSON.stringify({ SANCTIONED_POSTS: { value: null }, NOT_ONE: { value: 1 }, COMPUTERS: 4 }))).toEqual({ SANCTIONED_POSTS: { value: null } });
  });

  it("the years and the ticks of a row are read, and what is neither is left out", () => {
    const row = { byYear: { COMPUTERS: { 2025: { value: 40 }, next: { value: 1 }, 2026: "x" }, NOT_ONE: { 2025: { value: 1 } } }, options: { FEEDBACK: { ANALYSED: { on: true, fileId: "f", link: null }, WAVED: { on: true } }, OTHER: { X: { on: true } } } };
    expect(readEntered(JSON.stringify(row))).toEqual({ byYear: { COMPUTERS: { 2025: { value: 40 } } }, options: { FEEDBACK: { ANALYSED: { on: true, fileId: "f", link: null } } } });
  });

  it("a year's figure and a tick are kept beside what was typed before, and stay when the old form is saved after them", async () => {
    const saved = await saveEnteredInputs(ctx(), made.cycle, { values: [], fileIds: [made.file], byYear: [{ key: "COMPUTERS", year: 2025, value: 40 }, { key: "COMPUTERS", year: 2026, value: 55 }], options: [{ list: "GREEN", code: "WATER", on: true, fileId: null, link: "https://zz.example.invalid/water" }] });
    expect(saved.enteredByYear).toEqual([{ key: "COMPUTERS", year: 2025, value: 40 }, { key: "COMPUTERS", year: 2026, value: 55 }]);
    expect(saved.options).toEqual([{ list: "GREEN", code: "WATER", on: true, fileId: null, link: "https://zz.example.invalid/water" }]);
    expect(await stored()).toMatchObject({ ...TYPED, byYear: { COMPUTERS: { 2025: { value: 40, byUserId: made.coordinator.user, fileIds: [made.file] } } }, options: { GREEN: { WATER: { on: true, byUserId: made.coordinator.user } } } });

    // The form of the window's figures sends only its own; one year typed again leaves the other as it stood.
    await saveEnteredInputs(ctx(), made.cycle, { values: [{ key: "BANDWIDTH_MBPS", value: 100 }], fileIds: [made.file] });
    await saveEnteredInputs(ctx(), made.cycle, { values: [], fileIds: [made.file], byYear: [{ key: "COMPUTERS", year: 2026, value: 60 }], options: [{ list: "GREEN", code: "WATER", on: false, fileId: null, link: null }] });
    const after = await predictorFor(ctx(), made.cycle);
    expect(after.enteredByYear).toEqual([{ key: "COMPUTERS", year: 2025, value: 40 }, { key: "COMPUTERS", year: 2026, value: 60 }]);
    expect(after.options).toEqual([{ list: "GREEN", code: "WATER", on: false, fileId: null, link: null }]);
    expect(after.entered.find((e) => e.key === "BANDWIDTH_MBPS")?.value).toBe(100);
    expect(after.entered.find((e) => e.key === "SANCTIONED_POSTS")?.value).toBe(12);
  }, 120_000);

  it("two forms saved at the same moment both stand", async () => {
    await Promise.all([
      saveEnteredInputs(ctx(), made.cycle, { values: [{ key: "EMPLOYABILITY_COURSES", value: 3 }], fileIds: [made.file] }),
      saveEnteredInputs(ctx(), made.cycle, { values: [], fileIds: [], options: [{ list: "RULES", code: "AWARENESS", on: true, fileId: made.file, link: null }] }),
    ]);
    expect(await stored()).toMatchObject({ EMPLOYABILITY_COURSES: { value: 3 }, options: { RULES: { AWARENESS: { on: true, fileId: made.file } } } });
  }, 120_000);

  it("a year's figure without a document, and a tick shown by a file the college does not hold, are refused and nothing is written", async () => {
    const before = await stored();
    const refused = (work: Promise<unknown>) => work.then(() => "saved", (e: { key?: string }) => e.key);
    expect(await refused(saveEnteredInputs(ctx(), made.cycle, { values: [], fileIds: [], byYear: [{ key: "COMPUTERS", year: 2025, value: 41 }] }))).toBe("iqac.refuseNoDocument");
    expect(await refused(saveEnteredInputs(ctx(), made.cycle, { values: [], fileIds: [], options: [{ list: "GREEN", code: "WASTE", on: true, fileId: "zz-no-such-file", link: null }] }))).toBe("iqac.refuseFile");
    expect(await stored()).toEqual(before);
  }, 60_000);
});

describe("the predictor's trend", () => {
  it("shows the last run of each term, and reads no other run however often the cycle was computed", async () => {
    // Two runs in the odd term of 2025-26 and one in its even term.
    const runs = [["2025-07-10", 1], ["2025-10-10", 4], ["2026-01-10", 2]] as const;
    const metricCode = NAAC_FRAMEWORKS.AFFILIATED_UG.metrics.find((m) => m.kind === "QN")!.code;
    await db.metricScore.createMany({ data: runs.map(([day, score]) => ({ schoolId: made.school, cycleId: made.cycle, metricCode, kind: "QN", runId: `zz-${day}-${STAMP}`, value: 1, score, computedAt: new Date(`${day}T06:00:00.000Z`) })) });
    asked.length = 0;
    const { trend } = await predictorFor(ctx(), made.cycle);
    expect(trend.slice(0, 2).map((x) => [x.term, x.computedAt])).toEqual([["2025-26 I", "2025-10-10T06:00:00.000Z"], ["2025-26 II", "2026-01-10T06:00:00.000Z"]]);
    expect(trend[0]!.cgpa).toBeGreaterThan(trend[1]!.cgpa);
    // The scores as they stand now, and as each term's last run left them.
    expect(asked.filter((q) => q === "metricScore.findMany")).toHaveLength(1 + trend.length);
  }, 60_000);
});

import "server-only";
import { NAAC_FRAMEWORKS, NEWER_LIST, NIRF_ESTIMATED_CATEGORIES, frameworkForKind, type Benchmarks, type BenchmarkStatus, type NaacListCode } from "@edulink/contracts";
import { db } from "./db";
import { audit } from "./audit";
import { RuleRefusal } from "./rule-refusal";
import { getLocale, getT } from "./i18n/server";
import { formatInZone } from "./dates";
import { ownManualOf } from "./naac-own-manual";
import { frameworkOf, iqacActor } from "./iqac";
import { bandText, benchmarkList, benchmarkListVersion, scaleOf } from "./iqac-rules";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";

/**
 * THE BENCHMARK LIST'S SIGNATURE (G4-15, risks batch 5 Oct 2026; 08's recommended option, "show 'provisional' on
 * every figure until a coordinator signs the list"). A cycle on a list of 2023 is scored on the bands of NAAC's own
 * benchmark sheet (contracts NAAC_SCALES), one on an older list against the platform's own reading (iqac-rules.ts
 * FORMULAS); the NIRF band minimums are the platform's too (contracts NIRF_BANDS, whose top-hundred line alone is
 * NIRF's published figure). Every NAAC and NIRF figure the IQAC pages, the insights and the simulator
 * print carries "provisional" until the college's IQAC coordinator — the IQAC role, not the office or the head —
 * reads the list and signs it. The signature is the list's version (iqac-rules.ts `benchmarkListVersion`), kept on
 * the School row with who and when: when the platform changes a number, the version moves and the figures read
 * provisional again until the list is signed anew. So do they when the cycle moves to another metric list, whose bands
 * nobody here has read yet. One writer (`signBenchmarks`), one audit row
 * (iqac.benchmarks.sign) per signature.
 */

const READERS: readonly Role[] = ["IQAC", "ADMIN", "PRINCIPAL", "HOD"];

/** The metric list the college is read by: that of the cycle in use ("OPEN" sorts after "CLOSED"), else its latest one's, or the one its next cycle will open on. */
async function listOf(schoolId: string): Promise<NaacListCode> {
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { kind: true, accreditationCycles: { orderBy: [{ status: "desc" }, { createdAt: "desc" }], take: 1, select: { framework: true } } } });
  const older = frameworkForKind(school.kind);
  return school.accreditationCycles[0] ? frameworkOf(school.accreditationCycles[0].framework).code : (NEWER_LIST[older] ?? older);
}

/** Whether any figure of the college is measured against the list: no NAAC score is given where NAAC grades it by a manual of its own, and no NIRF estimate outside the categories whose marks the platform holds. */
async function anyMeasured(schoolId: string): Promise<boolean> {
  if ((await ownManualOf(schoolId)) === null) return true;
  const { nirfCategory } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { nirfCategory: true } });
  return (NIRF_ESTIMATED_CATEGORIES as readonly (string | null)[]).includes(nirfCategory);
}

/** What every page says beside its figures: provisional or signed, and nothing where the college has no figure the list measures. */
export async function benchmarkStatus(schoolId: string): Promise<BenchmarkStatus | undefined> {
  return (await anyMeasured(schoolId)) ? statusOf(schoolId) : undefined;
}

/** Where the college stands against today's list: provisional unless the signed version is the current one. */
async function statusOf(schoolId: string): Promise<BenchmarkStatus> {
  const version = benchmarkListVersion(await listOf(schoolId));
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { benchmarksSignedVersion: true, benchmarksSignedAt: true, benchmarksSignedByUserId: true, timezone: true } });
  const signed = school?.benchmarksSignedVersion === version && school.benchmarksSignedAt !== null;
  const t = await getT();
  if (!signed) return { provisional: true, version, signedAt: null, signedByName: null, sentence: t("riskDecisions.benchmarksProvisional") };
  const by = school.benchmarksSignedByUserId ? await db.user.findUnique({ where: { id: school.benchmarksSignedByUserId }, select: { name: true } }) : null;
  const signedAt = school.benchmarksSignedAt!;
  return { provisional: false, version, signedAt: signedAt.toISOString(), signedByName: by?.name ?? null, sentence: t("riskDecisions.benchmarksSigned", { name: by?.name ?? "—", date: formatInZone(signedAt, school.timezone, { dateStyle: "medium" }, await getLocale()) }) };
}

/** An older list's measured metrics, each with the scale the platform reads it by. Beside the list and not in it: the signature is on `benchmarkList`, and a word added there would end every signature. */
function olderMetrics(code: NaacListCode): Pick<Benchmarks, "metrics"> {
  const list = NAAC_FRAMEWORKS[code];
  if (list.edition) return {};
  return {
    metrics: list.metrics.flatMap((m) => {
      if (!m.formula) return [];
      const scale = scaleOf(m.formula, code);
      return [{ code: m.code, text: m.text, type: scale.type, benchmark: "benchmark" in scale ? scale.benchmark : "zeroAt" in scale ? scale.zeroAt : 0, ...(scale.type === "bands" ? { bands: [4, 3, 2, 1, 0].map((s) => bandText(scale, s)) } : {}) }];
    }),
  };
}

/** GET /api/v1/iqac/benchmarks — the list and where the college stands on it; the IQAC alone may sign. Where no figure of the college is measured against it there is nothing to read or sign. */
export async function benchmarksView(ctx: ActiveContext): Promise<Benchmarks> {
  const desk = await iqacActor(ctx, READERS);
  const status = await statusOf(desk.schoolId);
  if (!(await anyMeasured(desk.schoolId))) return { ...status, canSign: false, naac: [], nirfBands: [] };
  const code = await listOf(desk.schoolId);
  return { ...status, canSign: desk.role === "IQAC", ...benchmarkList(code), ...olderMetrics(code) };
}

/**
 * POST /api/v1/iqac/benchmarks/sign — the coordinator signs the list they read. The version they send must be the
 * list's current one, so a list that changed between their reading and their signing is not signed unread (409).
 * Signing the same version again changes nothing and writes no second row.
 */
export async function signBenchmarks(ctx: ActiveContext, input: { version: string }, now: Date = new Date()): Promise<Benchmarks> {
  const desk = await iqacActor(ctx, ["IQAC"]);
  const version = benchmarkListVersion(await listOf(desk.schoolId));
  if (input.version !== version) throw new RuleRefusal("riskDecisions.refuseBenchmarksChanged", 409, undefined, "version");
  const school = await db.school.findUniqueOrThrow({ where: { id: desk.schoolId }, select: { benchmarksSignedVersion: true } });
  if (school.benchmarksSignedVersion !== version) {
    await db.school.update({ where: { id: desk.schoolId }, data: { benchmarksSignedVersion: version, benchmarksSignedAt: now, benchmarksSignedByUserId: desk.userId } });
    await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.benchmarks.sign", targetType: "School", targetId: desk.schoolId, meta: { version } });
  }
  return benchmarksView(ctx);
}

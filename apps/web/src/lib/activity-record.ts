import "server-only";
import { createHash } from "node:crypto";
import { academicYearOf, type ACTIVITY_PARTS, type ActivityDetailSave, type ActivityDetailView, type AuditDetail } from "@edulink/contracts";
import { db } from "./db";
import { holdersOf, lockYears, type Holder, type Standing } from "./closed-records";
import { readJson, readJsonArray } from "./json";
import { RuleRefusal } from "./rule-refusal";

/**
 * WHAT AN ACTIVITY SAYS BESIDES ITS KIND, TITLE AND FIRST DAY, and when it may still be corrected (24 December 2026).
 * The quality desk's register (iqac.ts) and the NSS and NCC units (corps.ts) write the same row, so both keep these.
 */

type Tx = typeof db;
type Part = (typeof ACTIVITY_PARTS)[number];
/** `audit` is the page of the plan's own (quality-plan.ts): the register's forms neither show nor send it. */
type Stored = ActivityDetailView & { parts?: Record<string, Part>; audit?: AuditDetail };

/** What is written: nothing empty, and nobody's part who is not among those who took part. Null where nothing is said. */
export function detailToStore(detail: ActivityDetailSave, people: readonly string[]): string | null {
  const parts = Object.fromEntries(Object.entries(detail.parts ?? {}).filter(([id]) => people.includes(id)));
  const said = Object.entries({ ...detail, parts }).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(typeof v === "object" && Object.keys(v).length === 0));
  return said.length ? JSON.stringify(Object.fromEntries(said)) : null;
}

/** As it goes out, the parts apart: they are said beside each person. An audit's own words stand on the page of the plan. */
export function readDetail(raw: string | null): { detail: ActivityDetailView; parts: Record<string, Part>; audit: AuditDetail } {
  const { parts = {}, audit = {}, ...detail } = readJson<Stored>(raw, {});
  return { detail, parts, audit };
}

/** The detail of a corrected activity: what is sent, or what stood where nothing is, less whoever is no longer named. An audit's period, auditors and grade stay: no form of the register sends them. */
export function detailAfter(sent: ActivityDetailSave | undefined, before: string | null, people: readonly string[]): string | null {
  const was = readJson<Stored>(before, {});
  return detailToStore({ ...(sent ?? (was as ActivityDetailSave)), ...(was.audit ? { audit: was.audit } : {}) }, people);
}

export const menAndWomen = (d: Pick<ActivityDetailSave, "men" | "women"> | undefined): number => (d?.men ?? 0) + (d?.women ?? 0);

/**
 * The students and staff of an activity, by the number said, the people named and the men and women: a number left at 0
 * is the men and the women together, and otherwise they are no more than it. `refusal` is the unit's page's own, where nobody types a number.
 */
export function headCount(said: number, named: number, detail: Pick<ActivityDetailSave, "men" | "women"> | undefined, refusal: "iqac.activityDetail.refuseHeads" | "iqac.activityDetail.refuseHeadsUnit" = "iqac.activityDetail.refuseHeads"): number {
  const apart = menAndWomen(detail);
  const all = Math.max(said, named);
  if (all === 0) return apart;
  if (apart > all) throw new RuleRefusal(refusal, 422, undefined, "men");
  return all;
}

export function assertLastDay(at: string, endsOn: string | null | undefined): void {
  if (endsOn && endsOn < at) throw new RuleRefusal("iqac.activityDetail.refuseEnds", 422, undefined, "endsOn");
}

/** How many days it ran, the first and the last among them; null where no last day is said. */
export const daysOf = (a: { at: string; endsOn: string | null }): number | null => (a.endsOn === null ? null : Math.round((Date.parse(a.endsOn) - Date.parse(a.at)) / 86_400_000) + 1);

/* What a correction reads and writes ------------------------------------------ */

export const RECORD = { id: true, kind: true, title: true, at: true, endsOn: true, participants: true, participantIdsJson: true, theme: true, departmentId: true, fileId: true, hours: true, camp: true, agreementId: true, detailJson: true } as const;
/** As a correction and a removal read it: `createdAt` tells whether a report was made before the activity was written down. It is no part of the version. */
export const RECORD_AND_HOUR = { ...RECORD, createdAt: true } as const;
export type Recorded = { id: string; kind: string; title: string; at: string; endsOn: string | null; participants: number; participantIdsJson: string; theme: string | null; departmentId: string | null; fileId: string | null; hours: number | null; camp: boolean; agreementId: string | null; detailJson: string | null };
type Changed = Partial<Omit<Recorded, "id">>;

const FIELDS = Object.keys(RECORD).filter((k) => k !== "id") as (keyof Omit<Recorded, "id">)[];
export const versionOf = (a: Recorded): string => createHash("sha256").update(JSON.stringify(FIELDS.map((k) => a[k]))).digest("hex").slice(0, 24);

/**
 * Write a correction to the row the person had before them, in the transaction that found its years open. Whoever comes
 * second, to a row that is gone or has changed since they read it, is told so and writes nothing; one whose correction
 * already stands, as after a second press, has nothing left to write. Returns what changed, by the columns' names, for
 * the log.
 */
export async function correct(tx: Tx, schoolId: string, read: Recorded, version: string, to: Changed): Promise<string[]> {
  await tx.$queryRaw`SELECT id FROM "Activity" WHERE id = ${read.id} AND "schoolId" = ${schoolId} FOR UPDATE`;
  const now = await tx.activity.findFirst({ where: { id: read.id, schoolId }, select: RECORD });
  const fields = now ? FIELDS.filter((k) => to[k] !== undefined && to[k] !== now[k]) : [];
  if (now && fields.length === 0) return [];
  if (!now || versionOf(now) !== version || versionOf(now) !== versionOf(read)) throw new RuleRefusal("iqac.activityDetail.refuseChanged", 409);
  await tx.activity.update({ where: { id: now.id }, data: Object.fromEntries(fields.map((k) => [k, to[k]])) });
  return fields.map((k) => k.replace(/Json$/, ""));
}

/* Until when ------------------------------------------------------------------ */

export type ClosedBy = "YEARLY_REPORT" | "SELF_STUDY";
const closedBy = (h: Holder): ClosedBy => (h.kind === "AQAR" ? "YEARLY_REPORT" : "SELF_STUDY");

/** Which report closes an activity by its first day (closed-records.ts), and how that report stands; both null where none does. */
export async function closingOf(schoolId: string): Promise<(a: { at: string; createdAt: Date }) => { closedBy: ClosedBy | null; closedAs: Standing | null }> {
  const holders = await holdersOf(schoolId);
  return (a) => {
    const [h] = holders(a.at, a.createdAt);
    return { closedBy: h ? closedBy(h) : null, closedAs: h?.standing ?? null };
  };
}

const REFUSED = {
  AQAR: { PRINCIPAL: "iqac.activityDetail.refuseSent", SIGNED: "iqac.activityDetail.refuseSigned", FILED: "iqac.activityDetail.refuseFiled" },
  SSR: { PRINCIPAL: "iqac.activityDetail.refuseSelfStudySent", SIGNED: "iqac.activityDetail.refuseSelfStudySigned", FILED: "iqac.activityDetail.refuseSelfStudy" },
} as const;

/**
 * Correct or remove in years that are open: under the lock that sending the yearly report takes too, so that neither passes
 * the other. `days`: the first day as it was, and as it will be; `writtenAt`: when the activity was written down; `first`:
 * a lock that is taken before the years' own, as the research register's writers take it.
 */
export async function whileOpen<T>(schoolId: string, writtenAt: Date, days: readonly string[], work: (tx: Tx) => Promise<T>, first?: (tx: Tx) => Promise<void>): Promise<T> {
  return db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await first?.(tx);
    await lockYears(tx, schoolId, days.map(academicYearOf));
    const holders = await holdersOf(schoolId, tx);
    for (const day of days) {
      const [h] = holders(day, writtenAt);
      if (h) throw new RuleRefusal(REFUSED[h.kind][h.standing], 409, h.kind === "AQAR" ? { year: h.year } : undefined);
    }
    return work(tx);
  });
}

/** The membership ids named on a row. */
export const namedOn = (a: { participantIdsJson: string }) => readJsonArray<string>(a.participantIdsJson);

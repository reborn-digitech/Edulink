import "server-only";
import type { StreamCode } from "@edulink/contracts";
import { db } from "./db";
import { getT } from "./i18n/server";
import { streamsOf } from "./streams";

/**
 * A COLLEGE NAAC GRADES BY A MANUAL OF ITS OWN. The council's manuals for law colleges (80 metrics), for teacher
 * education (127, criterion 2 alone 360 marks) and for health sciences (100 marks for the discipline) are not on the
 * platform, and the general list's score would say nothing about such a college. Its pages show the records and a
 * sentence, and no score or grade. Only a college whose every programme is of that one kind: with any other programme
 * beside it NAAC reads the college by the general manual. Pharmacy is not among the health manual's disciplines.
 */
const OWN = ["LAW", "EDUCATION", "HEALTH_SCIENCES"] as const satisfies readonly StreamCode[];
export type OwnManual = (typeof OWN)[number];

/** The kind of college whose manual this is, by its programmes; by its streams while it has none on record. Asked at every read, so a programme added tomorrow brings the general list back. */
export async function ownManualOf(schoolId: string): Promise<OwnManual | null> {
  const [programmes, streams] = await Promise.all([db.programme.findMany({ where: { schoolId, archivedAt: null }, select: { stream: true } }), streamsOf(schoolId)]);
  // A programme with no stream recorded is read as the college's only one.
  const only = streams.length === 1 ? streams[0]! : null;
  const taught = new Set<string | null>(programmes.length ? programmes.map((p) => p.stream ?? only) : streams);
  return taught.size === 1 ? (OWN.find((k) => taught.has(k)) ?? null) : null;
}

/** The sentence that stands in place of a score, in the reader's language; null at every other college. */
export async function ownManualSentence(schoolId: string): Promise<string | null> {
  const kind = await ownManualOf(schoolId);
  return kind && (await getT())(`iqac.ownManual.${kind}`);
}

import { cache } from "react";
import { db } from "./db";
import { forOwnSchools } from "./tenant-context";
import { formatInZone, safeTimeZone } from "./dates";

/** The school's time zone, read once per request; a missing or bad stored zone reads as Asia/Kolkata (safeTimeZone). */
export const schoolZone = cache(async (schoolId: string | null | undefined): Promise<string> => {
  if (!schoolId) return safeTimeZone(null);
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } });
  return safeTimeZone(school?.timezone);
});

/** The zone of the institution a place is at: a guardian's child may study at another than the one the guardian is signed in to. */
export const placeZone = cache(async (membershipId: string): Promise<string> => {
  const place = await db.membership.findUnique({ where: { id: membershipId }, select: { schoolId: true } });
  return schoolZone(place?.schoolId);
});

/** The zones of the reader's own schools, those they have left among them, for a page whose rows come from more than one. */
export async function zonesOf(userId: string, schoolIds: string[]): Promise<Map<string, string>> {
  if (schoolIds.length === 0) return new Map();
  const schools = await forOwnSchools(userId, schoolIds, () => db.school.findMany({ where: { id: { in: schoolIds } }, select: { id: true, timezone: true } }));
  return new Map(schools.map((s) => [s.id, safeTimeZone(s.timezone)]));
}

/**
 * An instant as the app prints one, "05/10/2026, 3:07 PM" in the school's zone. Pages had `toLocaleString()`, which
 * prints in the server's locale and zone (US style on the dev box, A3-journeys-31) and differs from the browser's.
 */
export async function momentFormatter(schoolId: string | null | undefined): Promise<(d: Date | string) => string> {
  const zone = await schoolZone(schoolId);
  return (d) => formatInZone(typeof d === "string" ? new Date(d) : d, zone);
}

import "server-only";
import type { RegulatorNoticeDates } from "@edulink/contracts";
import { db } from "./db";

/**
 * THE ONE READER OF THE COUNCILS' NOTICES (COUNCIL-02, 23 December 2026). The operator enters a council's moved dates
 * once (operator-college.ts, saveRegulatorNotice); the operator's calendar, each college's calendar, the home tile and
 * the reminders all take them from here, through `withNotices` of the contracts, so that no two of them can disagree.
 * The table belongs to no school: a council's dates are the same for every college.
 */
export async function enteredNotices(): Promise<RegulatorNoticeDates[]> {
  return db.regulatorNotice.findMany({ select: { code: true, year: true, opensOn: true, closesOn: true, note: true } });
}

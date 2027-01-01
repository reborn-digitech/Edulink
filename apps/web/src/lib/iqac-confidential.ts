import "server-only";
import { db } from "./db";
import { complaintsAbout } from "./grievance-bench";
import { readJson } from "./json";

/**
 * THE TWO CONFIDENTIAL COMMITTEES (G4-16; the owner's decision on TA-304 of 14 November 2026). Ragging and
 * harassment are kept from the IQAC: a complaint's words (iqac.ts `grievanceDesk`, which shows them to nobody
 * now: the case's own page does, by lib/cases/access.ts) and, since TA-304, the
 * action-taken text and the minutes file of an ICC or anti-ragging committee's meeting, which since 24 December
 * 2026 are its sitting members' (who reads them beside: committee-members.ts `minutesOf`). The
 * IQAC sees that such a meeting was held and its date, never more: `listCommittees` leaves the text and the
 * file out for it, the file rule (files.ts) refuses it the minutes, and the minutes are never listed or
 * attached as evidence (the evidence list, a qualitative score, the entered figures, a peer visit's lines).
 */
export const CONFIDENTIAL_COMMITTEES: ReadonlySet<string> = new Set(["ANTI_RAGGING", "ICC"]);

/**
 * The purposes of a stored file (IqacFile.purpose) that is never evidence: a grievance's attachment (campaign S-9,
 * TA-305), and a paper of the approvals register (24 Dec 2026) — a council's letter, a reply to its points, a visit's
 * report; and a room's photograph (29 Dec 2026), which goes when the room is photographed again. None is listed, offered, cited or named as evidence for a score, a return or a visit.
 */
export const NOT_EVIDENCE: string[] = ["GRIEVANCE", "APPROVAL", "ROOM"];

/** Of `fileIds` (every file when left out), those that are the minutes of a confidential committee's meeting at this college. */
export async function confidentialMinutes(schoolId: string, fileIds?: string[]): Promise<Set<string>> {
  if (fileIds && fileIds.length === 0) return new Set();
  const rows = await db.committeeMeeting.findMany({
    where: { schoolId, minutesFileId: fileIds ? { in: fileIds } : { not: null }, committee: { kind: { in: [...CONFIDENTIAL_COMMITTEES] } } },
    select: { minutesFileId: true },
  });
  return new Set(rows.map((r) => r.minutesFileId).filter((x): x is string => !!x));
}

/** The kinds of student complaint whose people the law keeps confidential, wherever the complaint leaves a trace. */
export const CONFIDENTIAL_COMPLAINTS: ReadonlySet<string> = new Set(["HARASSMENT", "RAGGING"]);

/**
 * Of these rows of the school's log, the ids of those the log's page may not show: a row about a harassment or a
 * ragging complaint names who complained, or who dealt with it at which minute. A row about a complaint that is no
 * longer stored is shown only where the row of its filing says that it was of another kind. The one line of a case
 * (newCase in lib/cases/state.ts) is never shown: its minute beside the case's own would say what the reference does not.
 * The rows of a case of unfair means say who reported it, each step and who asked for it to be kept: the principal, who
 * reads the case, reads them, and the office, which reads only that there is one (decision 0002, row 43), does not.
 * An ordinary complaint about the reader is left out of their page of the log too: its rows say who complained.
 */
export async function confidentialComplaintRows(schoolId: string, rows: { id: string; targetType: string | null; targetId: string | null }[], role: string | null, reader?: { userId: string }): Promise<Set<string>> {
  const ofCases = rows.filter((r) => r.targetType === "CaseFile" || (r.targetType === "Malpractice" && role !== "PRINCIPAL")).map((r) => r.id);
  const about = rows.filter((r) => r.targetType === "Grievance");
  if (about.length === 0) return new Set(ofCases);
  const targets = [...new Set(about.map((r) => r.targetId).filter((x): x is string => !!x))];
  const stored = await db.grievance.findMany({ where: { schoolId, id: { in: targets } }, select: { id: true, kind: true } });
  const kindOf = new Map(stored.map((g) => [g.id, g.kind]));
  const ofReader = reader ? await complaintsAbout({ schoolId, userId: reader.userId }, targets) : new Set<string>();
  const gone = targets.filter((id) => !kindOf.has(id));
  if (gone.length > 0) {
    const filed = await db.auditLog.findMany({ where: { schoolId, action: "iqac.grievance.file", targetType: "Grievance", targetId: { in: gone } }, select: { targetId: true, meta: true } });
    for (const f of filed) {
      const kind = readJson<{ kind?: unknown }>(f.meta, {}).kind;
      if (f.targetId && typeof kind === "string") kindOf.set(f.targetId, kind);
    }
  }
  const mayShow = (r: { targetId: string | null }) => {
    const kind = kindOf.get(r.targetId ?? "");
    return kind !== undefined && !CONFIDENTIAL_COMPLAINTS.has(kind) && !ofReader.has(r.targetId ?? "");
  };
  return new Set([...ofCases, ...about.filter((r) => !mayShow(r)).map((r) => r.id)]);
}

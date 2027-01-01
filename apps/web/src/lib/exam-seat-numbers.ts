import "server-only";
import type { ExamSeatNumbersResult } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { parseCsvRecords } from "./csv";
import { getT } from "./i18n/server";
import type { Translate } from "./i18n/dictionary";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import type { Defer } from "./after-response";
import type { ActiveContext } from "./session";
import { cellOf, sessionOf } from "./exam-cell";
import { studentIdsOf } from "./exam-cell-academics";

/**
 * THE SEAT NUMBERS THE UNIVERSITY GIVES for a session, pasted by PRN. Each stands on its student's hall ticket beside the
 * college's own number, goes out in the university's files, and names the student in the result file that comes back.
 * Where none was pasted the college's own number does all three, as before.
 */

type Tx = typeof db;
type Line = { line: number; prn: string; seat: string };
/** Letters and figures, with a dash or a stroke inside. A long number that a spreadsheet turned into 1.2E+10 is not one. */
const SEAT = /^[A-Z0-9](?:[A-Z0-9/-]{0,28}[A-Z0-9])?$/;

/** Columns copied out of a spreadsheet come with tabs, and a comma inside one of them ("Rao, Asha") is no column's end. */
const ofTabs = (textIn: string) => (textIn.includes("\t") ? textIn.split("\n").map((l) => (l.includes("\t") ? l.split("\t").map((c) => (c.includes(",") && !c.startsWith('"') ? `"${c.replace(/"/g, '""')}"` : c)).join(",") : l)).join("\n") : textIn);

/** PRN and seat number, in the only two columns or in those that a header names. */
export function parseSeatNumbers(textIn: string): Line[] {
  const { records, lineNumbers } = parseCsvRecords(ofTabs(textIn.trim()));
  const named = (records[0] ?? []).map((c) => c.trim().toUpperCase().replace(/[\s_-]+/g, "_"));
  const headed = named.findIndex((c) => ["PRN", "PRN_NO", "PRN_NO.", "PRN_NUMBER"].includes(c));
  const header = headed >= 0;
  const prnAt = header ? headed : 0;
  const seatAt = header ? named.findIndex((c) => ["SEAT_NO", "SEAT_NO.", "SEAT_NUMBER", "SEAT"].includes(c)) : 1;
  return records.flatMap((cells, i) => {
    if ((header && i === 0) || cells.every((c) => c.trim() === "")) return [];
    // A header without a seat column would otherwise read as "take every number off". A line with a column too many has a
    // name or a comma where the number is looked for, and the name would be stored as the number.
    const astray = cells.slice(header ? named.length : 2).some((c) => c.trim() !== "");
    return [{ line: lineNumbers[i] ?? i + 1, prn: (cells[prnAt] ?? "").trim(), seat: astray || seatAt < 0 || seatAt >= cells.length ? "?" : cells[seatAt]!.trim().toUpperCase() }];
  });
}

const WRITE_TX_MS = 60_000;
/** The notices go out this many at a time: a whole college's list is some two thousand of them. */
export const SEAT_NOTICE_BATCH = 10;

/** `defer`: where the students' notices run, the door's and the action's `afterResponse`, as for a set of report cards (report-cards.ts); without one, inline. */
export async function saveSeatNumbers(ctx: ActiveContext, sessionId: string, textIn: string, opts: { defer?: Defer } = {}): Promise<ExamSeatNumbersResult> {
  const cell = await cellOf(ctx);
  if (cell.autonomous) throw new AccessError("examCell.refuseSeatNosAutonomous");
  const s = await sessionOf(cell, sessionId);
  const t = await getT();
  const lines = parseSeatNumbers(textIn);
  const forms = await db.examForm.findMany({ where: { sessionId: s.id, status: "APPROVED" }, select: { studentMembershipId: true } });
  const ids = await studentIdsOf(cell.schoolId, forms.map((f) => f.studentMembershipId));
  // A PRN that two students share names neither, as in the result file (importMarks).
  const byPrn = new Map<string, string | null>();
  for (const [student, { prn }] of ids) if (prn) byPrn.set(prn.toUpperCase(), byPrn.has(prn.toUpperCase()) ? null : student);

  const { changed, cleared, unchanged, refused } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "ExamSession" WHERE "id" = ${s.id} FOR UPDATE`;
    const { status } = await tx.examSession.findUniqueOrThrow({ where: { id: s.id }, select: { status: true } });
    if (status === "CLOSED") throw new RuleRefusal("examCell.refuseSessionLocked", 409);
    const tickets = await tx.hallTicket.findMany({ where: { sessionId: s.id }, select: { id: true, studentMembershipId: true, number: true, universitySeatNo: true } });
    const ticketOf = new Map(tickets.map((k) => [k.studentMembershipId, k]));
    const no: ExamSeatNumbersResult["refused"] = [];
    const refuse = (l: Line, reason: string) => no.push({ line: l.line, key: [l.prn, l.seat].filter(Boolean).join("/"), reason });
    const asked = lines.flatMap((l) => {
      const student = byPrn.get(l.prn.toUpperCase());
      const ticket = student ? ticketOf.get(student) : undefined;
      if (!l.prn) refuse(l, t("examCell.seatNoLine"));
      else if (l.seat && !SEAT.test(l.seat)) refuse(l, t("examCell.seatNoShape"));
      else if (!student) refuse(l, t("examCell.seatNoStudent"));
      else if (!ticket) refuse(l, t("examCell.seatNoTicket"));
      else return [{ l, ticket, seat: l.seat || null }];
      return [];
    });
    // One student with two numbers, or one number for two students: which line is right is not guessed.
    const [ofTicket, ofSeat] = [new Map<string, Set<string | null>>(), new Map<string, Set<string>>()];
    for (const a of asked) {
      ofTicket.set(a.ticket.id, (ofTicket.get(a.ticket.id) ?? new Set()).add(a.seat));
      if (a.seat) ofSeat.set(a.seat, (ofSeat.get(a.seat) ?? new Set()).add(a.ticket.id));
    }
    const want = new Map<string, (typeof asked)[number]>();
    for (const a of asked) {
      if (ofTicket.get(a.ticket.id)!.size > 1) refuse(a.l, t("examCell.seatNoTwice"));
      else if (a.seat && ofSeat.get(a.seat)!.size > 1) refuse(a.l, t("examCell.seatNoShared"));
      else want.set(a.ticket.id, a);
    }
    // A number another ticket keeps, its own or the college's. Refusing one line leaves that student's old number standing, and
    // whoever wanted that one is refused in turn: each line is judged once and once more at most for the number it gives up,
    // so that a list pasted one line off costs a moment and not the minute the save has.
    const own = new Map<string, Set<string>>();
    for (const k of tickets) own.set(k.number.toUpperCase(), (own.get(k.number.toUpperCase()) ?? new Set()).add(k.id));
    const kept = new Set(tickets.flatMap((k) => (k.universitySeatNo && !want.has(k.id) ? [k.universitySeatNo] : [])));
    const wantedBy = new Map([...want.values()].flatMap((a) => (a.seat ? [[a.seat, a] as const] : [])));
    const queue = [...want.values()];
    for (let a = queue.pop(); a; a = queue.pop()) {
      if (a.seat === null || !want.has(a.ticket.id)) continue;
      if (!kept.has(a.seat) && ![...(own.get(a.seat) ?? [])].some((id) => id !== a!.ticket.id)) continue;
      refuse(a.l, t("examCell.seatNoTaken"));
      want.delete(a.ticket.id);
      const old = a.ticket.universitySeatNo;
      if (!old) continue;
      kept.add(old);
      const next = wantedBy.get(old);
      if (next && next !== a) queue.push(next);
    }
    const now = [...want.values()].filter((a) => a.ticket.universitySeatNo !== a.seat);
    // Two students may be swapping theirs: all are emptied before any is written.
    await tx.hallTicket.updateMany({ where: { id: { in: now.map((a) => a.ticket.id) }, universitySeatNo: { not: null } }, data: { universitySeatNo: null } });
    for (const a of now) if (a.seat) await tx.hallTicket.update({ where: { id: a.ticket.id }, data: { universitySeatNo: a.seat } });
    return { changed: now.map((a) => a.ticket.studentMembershipId), cleared: now.filter((a) => a.seat === null).length, unchanged: want.size - now.length, refused: no.sort((a, b) => a.line - b.line) };
  }, { timeout: WRITE_TX_MS });

  if (changed.length > 0) {
    await audit({ schoolId: cell.schoolId, actorUserId: cell.userId, action: "exam.seatNumbers.save", targetType: "ExamSession", targetId: s.id, meta: { saved: changed.length - cleared, cleared, refused: refused.length } });
    // A ticket already printed no longer says what the hall's list says.
    const people = await db.membership.findMany({ where: { id: { in: changed }, status: "ACTIVE", leftAt: null }, select: { userId: true } });
    const tell = async () => {
      for (let i = 0; i < people.length; i += SEAT_NOTICE_BATCH)
        // One notice that fails keeps nobody else's back.
        await Promise.all(people.slice(i, i + SEAT_NOTICE_BATCH).map((p) => notify({ userId: p.userId, schoolId: cell.schoolId, kind: "SYSTEM", titleKey: "examCell.notifySeatNo", titleVars: { session: s.name }, bodyKey: "examCell.notifySeatNoBody", url: "/student/exams" }).catch((error) => console.error("[seat-numbers] notice failed", error instanceof Error ? error.name : "unknown"))));
    };
    if (opts.defer) opts.defer(tell);
    else await tell();
  }
  return { saved: changed.length - cleared, cleared, unchanged, refused };
}

/** The sentence the page shows after a paste: the counts, then each line not used with its reason, the first twenty, and how many more. */
export function seatNumbersReport(t: Translate, r: ExamSeatNumbersResult): string {
  const lines = r.refused.slice(0, 20).map((u) => t("examCell.importUnmatchedLine", { line: u.line, key: u.key, reason: u.reason }));
  if (r.refused.length > 20) lines.push(t("examCell.importUnmatchedMore", { count: r.refused.length - 20 }));
  return [t("examCell.seatNosDone", { saved: r.saved, cleared: r.cleared, unchanged: r.unchanged, refused: r.refused.length }), ...lines].join("\n");
}

import "server-only";
import type { z } from "zod";
import { COMMITTEE_STAFF_ROLES, GRIEVANCE_APPEAL_DAYS } from "@edulink/contracts";
import type { GrievanceBench, grievanceBenchActionSchema, GrievanceStepCode } from "@edulink/contracts";
import { complaintTimes } from "./grievance-limits";
import { ABOUT, benchesOf, enough, membersToSit, NEEDED, satNames } from "./grievance-bench";
import { accountsOf, closedWhy, commentsOf, HEAD, no, put, set, standing, statusSent, STEPS_READ, stepsOf, strike, twice, waiting, write, type Actor, type Done } from "./grievance-steps";
import { sitsOnGrievances } from "./committee-members";
import { addDaysToKey, dateKeyInZone, isoToDisplayDate, todayKey, zonedStartOfDay } from "./dates";
import { db } from "./db";
import { getT } from "./i18n/server";
import { iqacActor } from "./iqac";
import { CONFIDENTIAL_COMPLAINTS } from "./iqac-confidential";
import { noticeDate } from "./notice-dates";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";
import { AccessError } from "./tenancy";
import { sentKind } from "./grievance-kinds";

/**
 * THE GRIEVANCE COMMITTEE WORKS A COMPLAINT ITSELF (UGC 2023, regulation 8; 24 December 2026): it asks, fixes a hearing,
 * enters who heard it, and its report decides the complaint. A member of any staff role does it on a confirmed seat; which
 * complaints are open to them is grievance-bench.ts's to say. Every write goes through `write` of grievance-steps.ts.
 */
type Row = Awaited<ReturnType<typeof readRows>>[number];
const ORDINARY = { committeeKind: "GRIEVANCE", kind: { notIn: [...CONFIDENTIAL_COMPLAINTS] } };
/** How many decided complaints the page lists beside every one that waits or is on appeal. */
const DECIDED_LISTED = 200;

async function benchActor(ctx: ActiveContext): Promise<Actor> {
  const actor = await iqacActor(ctx, COMMITTEE_STAFF_ROLES);
  if (!(await sitsOnGrievances(actor))) throw new AccessError("access.entryNotFound", "NOT_FOUND");
  return actor;
}

const readRows = (schoolId: string, ids: readonly string[]) =>
  db.grievance.findMany({ where: { schoolId, id: { in: [...ids] } }, orderBy: [{ filedAt: "desc" }, { id: "desc" }], select: { ...HEAD, text: true, anonymousToStaff: true, fileId: true, by: { select: { userId: true, status: true, leftAt: true, user: { select: { name: true } } } }, steps: STEPS_READ } });
/** Whether the student reads the report on their own page. */
const reads = (by: { status: string; leftAt: Date | null } | null) => by !== null && by.status === "ACTIVE" && by.leftAt === null;

/** The complaints that this member reads and works, those that wait first in the page's own order. */
export async function grievanceBench(ctx: ActiveContext): Promise<GrievanceBench> {
  const actor = await benchActor(ctx);
  const { schoolId } = actor;
  const now = new Date();
  const [t, school] = [await getT(), await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } })];
  const zone = school.timezone;
  const all = await db.grievance.findMany({ where: { schoolId, ...ORDINARY, againstIdsJson: { not: null } }, orderBy: [{ filedAt: "desc" }, { id: "desc" }], select: { ...ABOUT, status: true } });
  const benches = await benchesOf(schoolId, all, now);
  const mine = all.filter((g) => benches.get(g.id)!.free.some((m) => m.membershipId === actor.membershipId));
  const live = mine.filter((g) => waiting(g) || g.status === "ESCALATED");
  const decided = mine.filter((g) => !live.includes(g));
  const rows = await readRows(schoolId, [...live, ...decided.slice(0, DECIDED_LISTED)].map((g) => g.id));
  const [accounts, sat, sitters] = [await accountsOf(rows.map((g) => g.by?.userId)), await satNames(schoolId, rows.flatMap((g) => g.steps)), await membersToSit(schoolId, zone)];
  const today = todayKey(zone, now);
  const item = (g: Row): GrievanceBench["items"][number] => {
    const bench = benches.get(g.id)!;
    const filedOn = dateKeyInZone(g.filedAt, zone);
    const withdrawn = standing(g.steps).filter((s) => s.code === "WITHDRAWN").at(-1);
    return {
      id: g.id,
      ...sentKind(g.kind),
      text: g.text,
      // A name withheld on request is the office's and the head's to know, and not the committee's.
      by: g.anonymousToStaff ? t("iqac.grievanceNameWithheld") : (g.by?.user.name ?? t("iqac.grievanceOnPaper")),
      status: statusSent(g.status) as never,
      filedAt: g.filedAt.toISOString(),
      filedOn,
      dueOn: g.dueOn,
      overdue: complaintTimes({ ...g, withdrawnAt: withdrawn?.at }, null, now, zone).late,
      response: g.response,
      ombudspersonNote: g.ombudspersonNote,
      committee: "GRIEVANCE",
      fileId: g.fileId,
      hasAccount: g.by !== null,
      ...stepsOf(g, g.steps, accounts, { zone, now, for: "COMMITTEE", bench, sat }),
      aboutAsked: true,
      ...(bench.names.length ? { closedTo: bench.names } : {}),
      ...commentsOf(g, g.steps, bench, zone, now),
      maySit: waiting(g) ? sitters(g, bench, filedOn, today).map(({ id, name, seat }) => ({ memberId: id, name, seat })) : [],
      copyOwed: g.status === "RESOLVED" && standing(g.steps).some((s) => s.code === "REPORT") && !standing(g.steps).some((s) => s.code === "COPY_SENT"),
    };
  };
  return { items: rows.map(item), needed: NEEDED, older: Math.max(0, decided.length - DECIDED_LISTED) };
}

const LOGGED = { ASK: "ask", HEARING_NOTICE: "hearingNotice", HEARING: "heard", REPORT: "report", COPY_SENT: "copy" } as const;
/** What a member writes for the committee. */
export async function workAsCommittee(ctx: ActiveContext, id: string, input: z.infer<typeof grievanceBenchActionSchema>): Promise<GrievanceBench> {
  const actor = await benchActor(ctx);
  const { action, note, on } = input;
  await write(
    actor,
    id,
    "COMMITTEE",
    async (w) => {
      const { tx, g, steps, today, zone, now, bench } = w;
      if (action === "TAKE_BACK") return strike(w, actor, "COMMITTEE", input.stepId ?? "", note);
      const code: GrievanceStepCode = action === "ASK" ? "ASKED" : action;
      const [hour = 0, minute = 0] = (input.time ?? "").split(":").map(Number);
      const forAt = !on || (action !== "ASK" && action !== "HEARING_NOTICE") ? null : new Date(zonedStartOfDay(on, zone).getTime() + (action === "ASK" ? 0 : (hour * 60 + minute) * 60_000));
      const dated = action === "HEARING" || action === "COPY_SENT";
      if (twice(w, actor, code, note, (s) => (s.fileId !== null || !input.fileId) && s.forAt?.getTime() === forAt?.getTime() && (!dated || dateKeyInZone(s.at, zone) === on))) return null;
      if (action === "COPY_SENT") {
        const report = standing(steps).filter((s) => s.code === "REPORT").at(-1);
        if (!report || g.status !== "RESOLVED") throw no("iqac.refuseNoReport");
        if (standing(steps).some((s) => s.code === "COPY_SENT")) throw no("iqac.refuseCopySent");
        if (!on) throw new RuleRefusal("refusal.required", 422, undefined, "on");
        if (on > today) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "on");
        const from = dateKeyInZone(report.at, zone);
        if (on < from) throw new RuleRefusal("iqac.refuseBeforeReport", 422, { date: isoToDisplayDate(from) }, "on");
        await put(w, actor, { code, note, at: on < today ? zonedStartOfDay(on, zone) : now, fileId: input.fileId });
        return { action: `iqac.grievance.${LOGGED[action]}`, code };
      }
      if (!waiting(g)) throw no(closedWhy(g));
      // The student, the office or another member may have written since the page was drawn.
      if (input.version && input.version !== stepsOf(g, steps, new Map(), { zone, now, for: "COMMITTEE" }).version) throw no("iqac.refuseGrievanceChanged");
      const done = (told: NonNullable<Done>["told"]): Done => ({ action: `iqac.grievance.${LOGGED[action]}`, code, told });

      if (action === "ASK") {
        if (!g.by) throw no("iqac.refuseNobodyToAsk");
        if (on && on < today) throw new RuleRefusal("iqac.refuseAnswerPast", 422, undefined, "on");
        const me = bench.free.find((m) => m.membershipId === actor.membershipId)!;
        await put(w, actor, { code, note, forAt, members: [me.memberId] });
        return done({ to: "STUDENT", titleKey: "iqac.notifyCommitteeAsked", ...(on ? { bodyKey: "iqac.notifyAnswerBy", bodyVars: { date: noticeDate(on, "plain") } } : {}) });
      }
      if (action === "HEARING_NOTICE") {
        for (const field of ["on", "time"] as const) if (!input[field]) throw new RuleRefusal("refusal.required", 422, undefined, field);
        if (forAt! <= now) throw new RuleRefusal("iqac.refuseHearingPast", 422, undefined, on! < today ? "on" : "time");
        await put(w, actor, { code, note, forAt, fileId: input.fileId });
        // The rules ask that the hearing's day reaches the college as well as the student.
        const body = { bodyKey: "iqac.notifyHearingBody", bodyVars: { date: noticeDate(on!, "plain") } } as const;
        return done([{ to: "STUDENT", titleKey: "iqac.notifyHearingYours", ...body }, { to: ["OFFICE", "COMMITTEE"], titleKey: "iqac.notifyHearingSet", ...body }]);
      }

      // A hearing on its day, or the report today, with the members who sat.
      const filedOn = dateKeyInZone(g.filedAt, zone);
      const day = action === "HEARING" ? on : today;
      if (!day) throw new RuleRefusal("refusal.required", 422, undefined, "on");
      if (day > today) throw new RuleRefusal("approvals.refuseAhead", 422, undefined, "on");
      if (day < filedOn) throw new RuleRefusal("iqac.refuseBeforeComplaint", 422, { date: isoToDisplayDate(filedOn) }, "on");
      const ids = [...new Set(input.memberIds ?? [])];
      if (ids.length === 0) throw new RuleRefusal("iqac.refuseNobodySat", 422, undefined, "memberIds");
      const free = (await membersToSit(actor.schoolId, zone, tx))(g, bench, day, day);
      const sat = ids.map((x) => free.find((m) => m.id === x));
      if (!sat.every((m) => m !== undefined)) throw new RuleRefusal("iqac.refuseMayNotSit", 422, undefined, "memberIds");
      if (action === "HEARING") {
        await put(w, actor, { code, note, at: day < today ? zonedStartOfDay(day, zone) : now, fileId: input.fileId, members: ids });
        return done(undefined);
      }
      if (!enough(sat)) throw new RuleRefusal("iqac.refuseTooFewSat", 422, { n: String(NEEDED) }, "memberIds");
      // A reply from before the steps were kept stands in the column alone, and the report takes its place there.
      if (g.response && !steps.some((s) => s.code === "REPLY" || s.code === "REPORT")) await put({ ...w, now: g.acknowledgedAt ?? g.filedAt }, { ...actor, userId: g.decidedByUserId ?? actor.userId }, { code: "REPLY", note: g.response });
      await put(w, actor, { code, note, fileId: input.fileId, members: ids });
      await set(w, { response: note, decidedByUserId: actor.userId, status: "RESOLVED", resolvedAt: now });
      const student = await tx.grievance.findUniqueOrThrow({ where: { id: g.id }, select: { by: { select: { status: true, leftAt: true } } } });
      // The student's copy is the report on their own page, from this minute.
      if (reads(student.by)) await put({ ...w, now: new Date(now.getTime() + 1) }, actor, { code: "COPY_SENT", note: "", at: now });
      return done([{ to: "STUDENT", titleKey: "iqac.notifyReportYours", bodyKey: "iqac.notifyReportBody", bodyVars: { date: noticeDate(addDaysToKey(today, GRIEVANCE_APPEAL_DAYS), "plain") } }, { to: ["OFFICE", "COMMITTEE"], titleKey: "iqac.notifyReportSet" }]);
    },
    action === "TAKE_BACK",
  );
  return grievanceBench(ctx);
}

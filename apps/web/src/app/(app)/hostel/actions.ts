"use server";

import {
  familyHostelLeaveCreateSchema,
  hostelAllotSchema,
  hostelIncidentCreateSchema,
  hostelRollCallCorrectSchema,
  hostelRollCallTakeSchema,
  hostelRoomSaveSchema,
  hostelSaveSchema,
  hostelVisitorCreateSchema,
  MESS_MEALS,
  roomChangeBodySchema,
} from "@edulink/contracts";
import { parseRupees } from "@edulink/i18n";
import { requireApiUser } from "@/lib/tenancy";
import { billMess } from "@/lib/college-fees";
import { changeRoom } from "@/lib/college-campus";
import { answerForm } from "@/lib/form-action";
import type { FieldMap, FormState } from "@/lib/form-state";
import { db } from "@/lib/db";
import { zonedStartOfDay } from "@/lib/dates";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import {
  allotBed,
  cancelLeave,
  consentLeave,
  decideLeave,
  endAllotment,
  gateIn,
  gateOut,
  recordHostelIncident,
  requestLeave,
  saveHostel,
  saveMessAttendance,
  saveMessMenu,
  saveRoom,
  signVisitorIn,
  signVisitorOut,
  takeRollCall,
  correctRollCall,
} from "@/lib/hostel";

/**
 * The hostel's forms (module HOSTEL, 3 Oct 2026). Each posts with `back`, the
 * page it came from, and returns there with ?ok= or ?error= in the reader's
 * language. The rules — who may allot, approve, consent, take the roll call —
 * are src/lib/hostel.ts's, the same the /api/v1 doors and the phone meet.
 */

const BACK = /^\/(hostel|admin\/hostel|parent\/hostel|student\/hostel)(\/[\w-]*)*$/;

function backOf(formData: FormData): string {
  const raw = String(formData.get("back") ?? "");
  const [path, query = ""] = raw.split("?");
  if (!path || !BACK.test(path)) return "/hostel";
  const keep = new URLSearchParams(query);
  keep.delete("ok");
  keep.delete("error");
  const q = keep.toString();
  return q ? `${path}?${q}` : path;
}

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();

/** A form the action could not read: the box it is about when known, the schema's error as the cause when it came from one (lib/form-state.ts reads both). */
class FormError extends Error {
  override name = "FormError";
  constructor(
    readonly formField?: string,
    cause?: unknown,
  ) {
    super("form", cause === undefined ? undefined : { cause });
  }
}
function parsed<T>(result: { success: true; data: T } | { success: false; error?: unknown }): T {
  if (!result.success) throw new FormError(undefined, result.error);
  return result.data;
}

type Done = TranslationKey | { key: TranslationKey; vars: Record<string, string | number> } | null;

/**
 * Every form answers in place (A3-journeys-27, risks batch): through
 * <ActionForm>, a refusal keeps what was typed and sits under the box it is
 * about (lib/form-state.ts), a done is a toast and the page it came from is
 * refreshed. Nothing redirects with ?error= any more.
 */
async function run(previous: FormState, formData: FormData, work: (ctx: ActiveContext) => Promise<Done>, fields?: FieldMap): Promise<FormState> {
  return answerForm(previous, formData, async () => work(await requireApiUser()), { revalidate: [backOf(formData)], fields });
}

/** "2026-10-04T18:30" typed in the school's own time, as an instant. */
function instantIn(local: string, timeZone: string, name?: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) throw new FormError(name);
  return new Date(zonedStartOfDay(m[1]!, timeZone).getTime() + (Number(m[2]) * 60 + Number(m[3])) * 60_000).toISOString();
}

export async function saveHostelAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const input = parsed(
      hostelSaveSchema.safeParse({
        id: str(formData, "id") || undefined,
        name: str(formData, "name"),
        kind: str(formData, "kind"),
        capacity: Number(str(formData, "capacity") || "0"),
        wardenMembershipId: str(formData, "wardenMembershipId") || null,
        messAttendance: formData.get("messAttendance") === "on",
        // owner-batch-item5: the mess's monthly charge in rupees as typed (kept as it is when the form has no box for it).
        messMonthlyPaise: formData.has("mess") ? (parseRupees(str(formData, "mess")) ?? -1) : undefined,
      }),
    );
    await saveHostel(ctx, input);
    return "hostel.saved";
  }, { messMonthlyPaise: "mess" });
}

/**
 * owner-batch-item5 (27 Oct 2026): the month's mess bill from the hostel's home — the office's, the same library call
 * as POST /api/v1/admin/hostel/mess-bill: each boarder with a bed in the month billed once at their house's charge.
 */
export async function messBillAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const r = await billMess(ctx, { month: str(formData, "month") });
    return r.skipped > 0 ? { key: "schoolCampus.messBilledSkipped", vars: { billed: r.billed, already: r.already, skipped: r.skipped } } : { key: "collegeOffice.messBilled", vars: { billed: r.billed, already: r.already } };
  }, { "collegeOffice.refuseDates": "month" });
}

export async function saveRoomAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const input = parsed(hostelRoomSaveSchema.safeParse({ id: str(formData, "id") || undefined, hostelId: str(formData, "hostelId"), number: str(formData, "number"), floor: str(formData, "floor"), beds: Number(str(formData, "beds")), kind: str(formData, "kind") || "SHARED" }));
    await saveRoom(ctx, input);
    return "hostel.saved";
  });
}

/** A yes counts for the student and the bed it was asked about, and no other (components/hostel/bed-confirm.tsx). */
const confirmedFor = (formData: FormData, ...about: string[]) => str(formData, "confirmed") !== "" && str(formData, "confirmed") === about.map((name) => str(formData, name)).join("|");

export async function allotAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const [roomId, bed] = str(formData, "bed").split(":");
    const input = parsed(hostelAllotSchema.safeParse({ membershipId: str(formData, "membershipId"), roomId, bed: Number(bed), fromDate: str(formData, "fromDate"), feeDemandId: str(formData, "feeDemandId") || null, confirmed: confirmedFor(formData, "membershipId", "bed") }));
    const b = await allotBed(ctx, input);
    return { key: "hostel.allotted", vars: { name: b.name, room: b.roomNumber, bed: b.bed } };
  });
}

export async function endAllotmentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const toDate = str(formData, "toDate");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(toDate)) throw new FormError();
    const b = await endAllotment(ctx, str(formData, "allotmentId"), toDate);
    return { key: "hostel.ended", vars: { name: b.name } };
  });
}

export async function rollCallAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const entries = formData
      .getAll("allotmentId")
      .map(String)
      .map((allotmentId) => ({ allotmentId, status: str(formData, `status-${allotmentId}`) }));
    const input = parsed(hostelRollCallTakeSchema.safeParse({ hostelId: str(formData, "hostelId"), dateKey: str(formData, "dateKey"), slot: str(formData, "slot"), clientId: str(formData, "clientId"), entries }));
    const r = await takeRollCall(ctx, input);
    return { key: "hostel.rollTaken", vars: { present: r.present, onLeave: r.onLeave, absent: r.absent } };
  });
}

/**
 * The office corrects a taken roll call (R-11, risks batch): the same library call as
 * POST /api/v1/hostel/rollcall/{rollCallId}/correct — ADMIN only, a reason, one audit row with every mark before and
 * after; the warden's lock stays. Each boarder's status is "fix-<allotmentId>".
 */
export async function correctRollCallAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx): Promise<Done> => {
      const entries = formData
        .getAll("allotmentId")
        .map(String)
        .map((allotmentId) => ({ allotmentId, status: str(formData, `fix-${allotmentId}`) }));
      const r = await correctRollCall(ctx, str(formData, "rollCallId"), parsed(hostelRollCallCorrectSchema.safeParse({ entries, reason: str(formData, "reason") })));
      return r.changed === 0 ? "risksWeb.rollCallUnchanged" : { key: "risksWeb.rollCallCorrected", vars: { changed: r.changed, present: r.present, onLeave: r.onLeave, absent: r.absent } };
    },
    { entries: "" },
  );
}

export async function decideLeaveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const approve = str(formData, "decision") === "APPROVE";
    await decideLeave(ctx, str(formData, "leaveId"), approve, str(formData, "note").slice(0, 300));
    return approve ? "hostel.leaveApproved" : "hostel.leaveDeclined";
  });
}

export async function gateOutAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const l = await gateOut(ctx, str(formData, "leaveId"));
    return { key: "hostel.wentOut", vars: { name: l.name } };
  });
}

export async function gateInAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const l = await gateIn(ctx, str(formData, "leaveId"));
    return { key: l.late ? "hostel.cameBackLate" : "hostel.cameBack", vars: { name: l.name } };
  });
}

export async function visitorInAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const input = parsed(hostelVisitorCreateSchema.safeParse({ allotmentId: str(formData, "allotmentId"), name: str(formData, "name"), relation: str(formData, "relation"), note: str(formData, "note") }));
    await signVisitorIn(ctx, input);
    return { key: "hostel.visitorIn", vars: { name: input.name } };
  });
}

export async function visitorOutAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await signVisitorOut(ctx, str(formData, "visitorId"));
    return "hostel.visitorOut";
  });
}

export async function saveMenuAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const entries = [1, 2, 3, 4, 5, 6, 7].flatMap((weekday) => MESS_MEALS.map((meal) => ({ weekday, meal, items: str(formData, `m-${weekday}-${meal}`).slice(0, 300) })));
    await saveMessMenu(ctx, { hostelId: str(formData, "hostelId"), entries });
    return "hostel.saved";
  });
}

export async function hostelIncidentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const input = parsed(hostelIncidentCreateSchema.safeParse({ allotmentId: str(formData, "allotmentId"), kind: str(formData, "kind"), severity: str(formData, "severity") || "MINOR", title: str(formData, "title"), body: str(formData, "body"), actionTaken: str(formData, "actionTaken"), notifyGuardians: formData.get("notifyGuardians") === "on" }));
    await recordHostelIncident(ctx, input);
    return "hostel.incidentRecorded";
  });
}

/**
 * Leave answers in place (A3-journeys-27): back-before-out keeps every box as
 * typed and is said under "back", not as "Some of this needs another look."
 * at the page's top.
 */
export async function requestLeaveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(
    previous,
    formData,
    async () => {
      const ctx = await requireApiUser();
      const childId = str(formData, "childId") || undefined;
      const membershipId = childId ?? ctx.membershipId ?? "";
      const school = await db.membership.findUnique({ where: { id: membershipId }, select: { school: { select: { timezone: true } } } });
      const tz = school?.school.timezone ?? "Asia/Kolkata";
      const input = parsed(familyHostelLeaveCreateSchema.safeParse({ childId, kind: str(formData, "kind"), fromAt: instantIn(str(formData, "fromAt"), tz, "fromAt"), toAt: instantIn(str(formData, "toAt"), tz, "toAt"), destination: str(formData, "destination"), reason: str(formData, "reason") }));
      const l = await requestLeave(ctx, input);
      return l.status === "AWAITING_CONSENT" ? "hostel.askedNeedsConsent" : "hostel.askedToWarden";
    },
    { revalidate: [backOf(formData)], fields: { "hostel.refuseLeaveDates": "fromAt", "collegeOffice.refuseNightOut": "kind" } },
  );
}

export async function consentAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const approve = str(formData, "decision") === "APPROVE";
    await consentLeave(ctx, str(formData, "leaveId"), approve);
    return approve ? "hostel.consented" : "hostel.consentRefused";
  });
}

export async function cancelLeaveAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    await cancelLeave(ctx, str(formData, "leaveId"));
    return "hostel.leaveCancelled";
  });
}

export async function messAttendanceAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(previous, formData, async (ctx): Promise<Done> => {
    const meal = str(formData, "meal");
    if (!(MESS_MEALS as readonly string[]).includes(meal)) throw new FormError();
    const present = new Set(formData.getAll("present").map(String));
    const entries = formData.getAll("allotmentId").map(String).map((allotmentId) => ({ allotmentId, present: present.has(allotmentId) }));
    if (entries.length === 0) throw new FormError();
    const r = await saveMessAttendance(ctx, { hostelId: str(formData, "hostelId"), dateKey: str(formData, "dateKey"), meal: meal as (typeof MESS_MEALS)[number], entries });
    return { key: "hostel.messSaved", vars: { count: r.saved } };
  });
}

/* ---- owner-batch-item9 (27 Oct 2026): a boarder moved to another bed at a school's hostel ---- */

/**
 * Move a boarder to another bed: the old place ends today and the new one starts today, in one transaction
 * (college-campus.ts `changeRoom`, through campusDesk: the warden and the office, HOSTEL on). The bed is chosen as
 * "room:bed" from the free beds the page lists; a bed that went to someone else meanwhile is refused beside the box.
 */
export async function moveBoarderAction(previous: FormState, formData: FormData): Promise<FormState> {
  return run(
    previous,
    formData,
    async (ctx): Promise<Done> => {
      const [roomId = "", bed = ""] = str(formData, "bed").split(":");
      const input = parsed(roomChangeBodySchema.safeParse({ allotmentId: str(formData, "allotmentId"), roomId, bed: Number(bed), confirmed: confirmedFor(formData, "allotmentId", "bed") }));
      await changeRoom(ctx, input);
      return "collegeOffice.roomChanged";
    },
    { roomId: "bed", "hostel.refuseNoRoom": "bed", "hostel.refuseNoSuchBed": "bed", "hostel.refuseBedTaken": "bed" },
  );
}

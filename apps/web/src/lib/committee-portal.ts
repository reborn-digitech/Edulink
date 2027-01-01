import "server-only";
import { createHash } from "node:crypto";
import type { z } from "zod";
import { COMMITTEE_STAFF_ROLES, type PortalEntry, type portalEntrySaveSchema } from "@edulink/contracts";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { committeeSeatsOf } from "./committee-members";
import { addDaysToKey, dateKeyInZone, todayKey } from "./dates";
import { db } from "./db";
import { readJson } from "./json";
import { assertCollege } from "./modules";
import { notify } from "./notify";
import { RuleRefusal } from "./rule-refusal";
import { schoolZone } from "./school-zone";
import type { ActiveContext } from "./session";

/**
 * THE INTERNAL COMMITTEE ON THE GOVERNMENT'S PORTAL (29 December 2026): each workplace enters its committee on SHe-Box, and
 * a complaint made there goes to the people entered, so an old entry sends it to the wrong ones. Here stand the day the
 * committee was entered, who looks after the entry, and the day it was last brought up to date; the page says when a member
 * has come or gone since. Nothing is sent to the portal, and nothing of a complaint stands here: one that came through it
 * is entered at the case desk, received "through the Government's portal".
 */
type Tx = typeof db;
type Kept = { registeredOn: string | null; officerName: string; officerMembershipId: string | null; updatedOn: string | null };
const EMPTY: Kept = { registeredOn: null, officerName: "", officerMembershipId: null, updatedOn: null };
const read = (raw: string | null): Kept => ({ ...EMPTY, ...readJson<Partial<Kept>>(raw ?? "{}", {}) });
const versionOf = (k: Kept): string => createHash("sha256").update(JSON.stringify([k.registeredOn, k.officerName, k.officerMembershipId, k.updatedOn])).digest("hex").slice(0, 24);

/** Whoever may write the entry: the office, the principal, or somebody who sits on the internal committee now. */
export async function keepsPortal(of: { schoolId: string; membershipId: string; role: string }): Promise<boolean> {
  return of.role === "ADMIN" || of.role === "PRINCIPAL" || (await committeeSeatsOf(of)).includes("ICC");
}

/** The entry of a college's internal committee as its keepers read it. Ask `keepsPortal` first. */
export async function portalEntry(schoolId: string, committeeId: string, now: Date = new Date()): Promise<PortalEntry | null> {
  const c = await db.committee.findFirst({ where: { id: committeeId, schoolId, kind: "ICC" }, select: { portalJson: true, members: { select: { membershipId: true, joinedOn: true, termEndsOn: true, leftAt: true, confirmedAt: true, createdAt: true } } } });
  if (!c) return null;
  const zone = await schoolZone(schoolId);
  const today = todayKey(zone, now);
  const kept = read(c.portalJson);
  const officer = kept.officerMembershipId ? await db.membership.findFirst({ where: { id: kept.officerMembershipId, schoolId }, select: { status: true, leftAt: true } }) : null;
  const on = (at: Date) => dateKeyInZone(at, zone);
  const since = kept.updatedOn ?? kept.registeredOn;
  // A colleague sits from the principal's confirmation, or from a first day after it; somebody typed by name from the first day.
  const moves = c.members.flatMap((m) => {
    const sat = m.membershipId ? (m.confirmedAt ? on(m.confirmedAt) : null) : on(m.createdAt);
    const came = sat && m.joinedOn && m.joinedOn > sat ? m.joinedOn : sat;
    const went = [m.leftAt ? on(m.leftAt) : null, m.termEndsOn ? addDaysToKey(m.termEndsOn, 1) : null].filter((d): d is string => d !== null).sort()[0] ?? null;
    return [came, came && went ? went : null].filter((d): d is string => d !== null && d <= today);
  });
  const changed = since ? moves.filter((d) => d > since).sort().at(-1) : undefined;
  return { ...kept, officerLeft: kept.officerMembershipId !== null && (!officer || officer.status !== "ACTIVE" || officer.leftAt !== null), membersChangedOn: changed ?? null, version: versionOf(kept) };
}

export async function savePortalEntry(ctx: ActiveContext, committeeId: string, input: z.infer<typeof portalEntrySaveSchema>, now: Date = new Date()): Promise<PortalEntry> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role) throw new AccessError("access.noActiveSchoolSelected");
  const [schoolId, userId] = [ctx.schoolId, ctx.user.id];
  await assertCollege(schoolId);
  if (!(await keepsPortal({ schoolId, membershipId: ctx.membershipId, role: ctx.role }))) throw new AccessError("access.wrongRoleForThisAction");
  const today = todayKey(await schoolZone(schoolId), now);
  if (input.registeredOn && input.registeredOn > today) throw new RuleRefusal("committeePortal.refuseAhead", 422, undefined, "registeredOn");
  if (input.updatedOn && (input.updatedOn > today || !input.registeredOn || input.updatedOn < input.registeredOn)) throw new RuleRefusal("committeePortal.refuseUpdated", 422, undefined, "updatedOn");
  const tell = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT id FROM "Committee" WHERE id = ${committeeId} AND "schoolId" = ${schoolId} FOR UPDATE`;
    const c = await tx.committee.findFirst({ where: { id: committeeId, schoolId, kind: "ICC" }, select: { portalJson: true } });
    if (!c) throw new AccessError("iqac.refuseNoItem", "NOT_FOUND");
    const was = read(c.portalJson);
    const kept = input.officerMembershipId !== null && input.officerMembershipId === was.officerMembershipId;
    const officer = input.officerMembershipId && !kept ? await tx.membership.findFirst({ where: { id: input.officerMembershipId, schoolId, status: "ACTIVE", leftAt: null, role: { in: [...COMMITTEE_STAFF_ROLES] } }, select: { userId: true, user: { select: { name: true } } } }) : null;
    if (input.officerMembershipId && !kept && !officer) throw new RuleRefusal("iqac.refuseNotStaff", 422, undefined, "officerMembershipId");
    const to: Kept = { registeredOn: input.registeredOn, officerMembershipId: input.officerMembershipId, officerName: officer?.user.name ?? (kept ? was.officerName : input.officerName), updatedOn: input.updatedOn };
    if (versionOf(to) === versionOf(was)) return null;
    if (versionOf(was) !== input.seen) throw new RuleRefusal("committeePortal.refuseChanged", 409);
    await tx.committee.update({ where: { id: committeeId }, data: { portalJson: to.registeredOn || to.officerName || to.updatedOn ? JSON.stringify(to) : null } });
    await audit({ schoolId, actorUserId: userId, action: "committee.portal", targetType: "Committee", targetId: committeeId, meta: { fields: (Object.keys(to) as (keyof Kept)[]).filter((k) => to[k] !== was[k] && k !== "officerMembershipId") } }, tx);
    return officer && officer.userId !== userId ? officer.userId : null;
  });
  if (tell) await notify({ userId: tell, schoolId, kind: "SYSTEM", titleKey: "committeePortal.notifyOfficer", bodyKey: "committeePortal.notifyOfficerBody", url: "/notifications" }).catch(() => undefined);
  return (await portalEntry(schoolId, committeeId, now))!;
}

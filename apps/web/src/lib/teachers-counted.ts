import "server-only";
import type { z } from "zod";
import { TEACHERS_COUNTED_KIND, type teachersCountedSaveSchema, type TeachersCountedView } from "@edulink/contracts";
import { audit } from "./audit";
import { todayKey } from "./dates";
import { db } from "./db";
import { iqacActor, recomputeAsSystem } from "./iqac";
import { TEACHER_ROLES } from "./iqac-facts/context";
import { collegeZone, leftOutOf, leftOutReason, readLeftOut, serviceIn, sessionsOf, staffOf, teachersOfYear, yearSpan } from "./on-the-rolls";
import { RuleRefusal } from "./rule-refusal";
import type { ActiveContext } from "./session";

/**
 * THE TEACHERS COUNTED IN A YEAR (the owner, 22 December 2026): whoever was on the staff at any time in it counts, and
 * the college takes off those it does not count, with a reason from a list. Kept in FilingWorksheet, a row a year, as
 * { [membershipId]: reason }; read by every accreditation figure through on-the-rolls.ts. A filing already made keeps
 * its text, and the councils' returns go on naming the teachers of their year.
 */
async function yearOf(schoolId: string, asked?: number) {
  const zone = await collegeZone(schoolId);
  const today = todayKey(zone);
  const now = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 6 ? 1 : 0);
  // No year asked: the last one that is over, which the yearly report is for.
  const year = asked ?? now - 1;
  if (year > now) throw new RuleRefusal("iqac.countedRefuseYear", 422, undefined, "year");
  return { year, teachers: teachersOfYear(await staffOf(schoolId, TEACHER_ROLES, zone), year) };
}

export async function teachersCounted(ctx: ActiveContext, asked?: number): Promise<TeachersCountedView> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN", "PRINCIPAL"]);
  const { year, teachers } = await yearOf(desk.schoolId, asked);
  const [off, sessions] = await Promise.all([leftOutOf(desk.schoolId, [year]), sessionsOf(desk.schoolId, [year])]);
  const items = teachers.map((p) => {
    const { joined, left, part } = serviceIn(p, year, sessions.get(year)!.session);
    return { membershipId: p.id, name: p.name, designation: p.designation as never, partOfYear: part, joinedOn: joined, leftOn: left, reason: leftOutReason(p, off.get(year)) };
  });
  return { year, canEdit: desk.role !== "PRINCIPAL", counted: items.filter((i) => i.reason === null).length, items: [...items.filter((i) => i.partOfYear), ...items.filter((i) => !i.partOfYear)] };
}

export async function saveTeachersCounted(ctx: ActiveContext, input: z.infer<typeof teachersCountedSaveSchema>): Promise<TeachersCountedView> {
  const desk = await iqacActor(ctx, ["IQAC", "ADMIN"]);
  const { year, teachers } = await yearOf(desk.schoolId, input.year);
  const changes = input.items.map((i) => {
    const person = teachers.find((p) => p.ids.includes(i.membershipId));
    if (!person) throw new RuleRefusal("iqac.countedRefuseTeacher", 422, undefined, "items");
    return { person, reason: i.reason };
  });
  const key = { schoolId: desk.schoolId, kind: TEACHERS_COUNTED_KIND, year, departmentId: "" };
  // Read and written under a lock: two saves at once would otherwise leave only the later one's.
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM PG_ADVISORY_XACT_LOCK(HASHTEXT(${`iqac-teachers-counted:${desk.schoolId}:${year}`}))`;
    const row = await tx.filingWorksheet.findUnique({ where: { schoolId_kind_year_departmentId: key }, select: { itemsJson: true } });
    const off = readLeftOut(row?.itemsJson ?? "{}");
    for (const { person, reason } of changes) {
      for (const id of person.ids) off.delete(id);
      if (reason) off.set(person.id, reason);
    }
    const itemsJson = JSON.stringify(Object.fromEntries(off));
    await tx.filingWorksheet.upsert({ where: { schoolId_kind_year_departmentId: key }, create: { ...key, itemsJson, updatedByUserId: desk.userId }, update: { itemsJson, updatedByUserId: desk.userId } });
  });
  await audit({ schoolId: desk.schoolId, actorUserId: desk.userId, action: "iqac.teachersCounted.save", targetType: "FilingWorksheet", targetId: `${TEACHERS_COUNTED_KIND}:${year}`, meta: { year, changed: changes.map((c) => `${c.person.id} ${c.reason ?? "COUNTED"}`) } });
  // The open cycle's estimate is a stored one: it is worked out again, as after the typed figures.
  const { from, to } = yearSpan(year);
  const cycle = await db.accreditationCycle.findFirst({ where: { schoolId: desk.schoolId, status: "OPEN", windowFrom: { lte: to }, windowTo: { gte: from } }, select: { id: true } });
  if (cycle) await recomputeAsSystem(desk.schoolId, cycle.id, desk.userId);
  return teachersCounted(ctx, year);
}

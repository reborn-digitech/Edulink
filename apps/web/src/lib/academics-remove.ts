import "server-only";
import { Prisma } from "@prisma/client";
import type { z } from "zod";
import { COLLEGE_APPLICATION_STATUSES, type AcademicEntryKind, type academicEntryRemoveSchema } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { academicsCaller, dropRoomPhoto, headsDepartment, SEATED_NOW, tellNoLongerTeaching } from "./academics";
import { storesUseRoom } from "./inventory";
import { deleteStoredFile } from "./storage";
import type { ActiveContext } from "./session";

type Tx = typeof db;
type Target = { model: string; column: string };

/**
 * AN ENTRY MADE BY MISTAKE, TAKEN OFF (ACAD-04). Most of what names a programme, a course or a term would go with it, by
 * the database's own cascade, and some of it names it in a plain column nothing holds. So every table with a column for it
 * is counted first, read off the schema: a table added later is counted without a line here.
 */
const TARGETS: Record<AcademicEntryKind | "COMPONENT", Target> = {
  PROGRAMME: { model: "Programme", column: "programmeId" },
  SCHEME: { model: "Scheme", column: "schemeId" },
  COURSE: { model: "Course", column: "courseId" },
  TERM: { model: "AcademicTerm", column: "termId" },
  ROOM: { model: "Room", column: "roomId" },
  DIVISION: { model: "Division", column: "divisionId" },
  OFFERING: { model: "CourseOffering", column: "offeringId" },
  COMPONENT: { model: "InternalComponent", column: "componentId" },
};
/** What is part of the entry itself, typed with it: it goes with it. */
const PART_OF_IT = ["ProgrammeOutcome.programmeId", "CourseOutcomeMap.courseId"];
/** Text that holds ids: a notice to a programme's students, a drive open to some programmes, an exam form's papers, a course open to other programmes, a proposal to the fee authority. */
const NAMED_IN: Partial<Record<AcademicEntryKind | "COMPONENT", [string, string][]>> = {
  PROGRAMME: [["Post", "audienceTarget"], ["Drive", "eligibilityRule"], ["CourseOffering", "openToJson"], ["InductionPlan", "programmesJson"], ["FeeProposal", "coursesJson"], ["FeeProposal", "studentsJson"]],
  DIVISION: [["Post", "audienceTarget"]],
  COURSE: [["ExamForm", "coursesJson"]],
};

const quoted = (name: string) => Prisma.raw(`"${name.replace(/\W/g, "")}"`);
/** The columns, `Model.column`, that hold an id of this kind: named for it, or tied to it under another name. */
export function columnsNaming({ model, column }: Target): string[] {
  const ending = column[0]!.toUpperCase() + column.slice(1);
  return Prisma.dmmf.datamodel.models.flatMap((m) => {
    const tied = m.fields.filter((f) => f.type === model).flatMap((f) => f.relationFromFields ?? []);
    const named = m.fields.filter((f) => f.kind === "scalar" && f.type === "String" && !f.isList && (f.name === column || f.name.endsWith(ending))).map((f) => f.name);
    return [...new Set([...tied, ...named])].map((f) => `${m.dbName ?? m.name}.${f}`);
  });
}

/** Whether anything in the college names this entry. Asked with the entry's row held, so that nothing is tied to it meanwhile. */
export async function inUse(tx: Tx, kind: AcademicEntryKind | "COMPONENT", id: string): Promise<boolean> {
  const exact = columnsNaming(TARGETS[kind]).filter((x) => !PART_OF_IT.includes(x)).map((x) => {
    const [table, column] = x.split(".") as [string, string];
    return Prisma.sql`EXISTS (SELECT 1 FROM ${quoted(table)} WHERE ${quoted(column)} = ${id})`;
  });
  const inText = (NAMED_IN[kind] ?? []).map(([table, column]) => Prisma.sql`EXISTS (SELECT 1 FROM ${quoted(table)} WHERE strpos(${quoted(column)}, ${id}) > 0)`);
  const [row] = await tx.$queryRaw<{ used: boolean }[]>(Prisma.sql`SELECT (${Prisma.join([...exact, ...inText], " OR ")}) AS "used"`);
  return row?.used ?? true;
}

const hold = (tx: Tx, model: string, id: string) => tx.$queryRaw(Prisma.sql`SELECT "id" FROM ${quoted(model)} WHERE "id" = ${id} FOR UPDATE`);

/** One entry taken off the college's structure while nothing uses it; pressed again, nothing changes. An offering is an HOD's to take off too, in the departments they head. */
export async function removeUnused(ctx: ActiveContext, input: z.infer<typeof academicEntryRemoveSchema>): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, input.kind === "OFFERING" ? ["ADMIN", "HOD"] : ["ADMIN"]);
  const { kind, id } = input;
  if (c.role === "HOD") {
    const own = await db.courseOffering.findFirst({ where: { id, schoolId: c.schoolId }, select: { course: { select: { scheme: { select: { programme: { select: { departmentId: true } } } } } } } });
    if (own && !(await headsDepartment(c, own.course.scheme.programme.departmentId))) throw new AccessError("academics.refuseOtherDepartment");
  }
  const gone = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    const where = { id, schoolId: c.schoolId };
    const refuse = (name: string) => {
      throw new RuleRefusal(`academics.refuseUsed${kind}`, 409, { name });
    };
    // The row first: of two presses at one moment the second waits here, and then finds it gone.
    await hold(tx, TARGETS[kind].model, id);
    if (kind === "DIVISION") {
      const d = await tx.division.findFirst({ where, select: { classId: true, class: { select: { name: true } } } });
      if (!d) return null;
      // The class is the division's other half: everything of a class is of the division.
      await hold(tx, "Class", d.classId);
      if (await inUse(tx, kind, id) || (await classInUse(tx, d.classId))) refuse(d.class.name);
      await tx.class.delete({ where: { id: d.classId } });
      return { name: d.class.name };
    }
    if (kind === "OFFERING") {
      const o = await tx.courseOffering.findFirst({ where, select: { courseId: true, divisionId: true, facultyMembershipId: true, course: { select: { code: true } } } });
      if (!o) return null;
      if (await inUse(tx, kind, id)) refuse(o.course.code);
      await tx.courseOffering.delete({ where: { id } });
      return { name: o.course.code, teacher: o.facultyMembershipId, courseId: o.courseId, divisionId: o.divisionId };
    }
    const find = { select: { name: true } } as const;
    const row =
      kind === "PROGRAMME" ? await tx.programme.findFirst({ where, ...find })
      : kind === "SCHEME" ? await tx.scheme.findFirst({ where, ...find })
      : kind === "COURSE" ? await tx.course.findFirst({ where, ...find })
      : kind === "TERM" ? await tx.academicTerm.findFirst({ where, ...find })
      : await tx.room.findFirst({ where, ...find });
    if (!row) return null;
    if ((await inUse(tx, kind, id)) || (kind === "ROOM" && (await storesUseRoom(tx, c.schoolId, row)))) refuse(row.name);
    if (kind === "PROGRAMME") await tx.programme.delete({ where: { id } });
    else if (kind === "SCHEME") await tx.scheme.delete({ where: { id } });
    else if (kind === "COURSE") await tx.course.delete({ where: { id } });
    else if (kind === "TERM") await tx.academicTerm.delete({ where: { id } });
    else {
      const { photoFileId } = await tx.room.delete({ where: { id }, select: { photoFileId: true } });
      return { name: row.name, photo: await dropRoomPhoto(tx, c.schoolId, photoFileId) };
    }
    return { name: row.name };
  });
  if (!gone) return { changed: false };
  if (gone.photo) await deleteStoredFile(gone.photo).catch(() => {});
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: "academics.entry.remove", targetType: TARGETS[kind].model, targetId: id, meta: { kind, name: gone.name } });
  if (gone.teacher && gone.courseId) await tellNoLongerTeaching(c.schoolId, gone.teacher, { courseId: gone.courseId, divisionId: gone.divisionId }, "REMOVED");
  return { changed: true };
}

async function classInUse(tx: Tx, classId: string): Promise<boolean> {
  const all = columnsNaming({ model: "Class", column: "classId" }).filter((x) => x !== "Division.classId").map((x) => {
    const [table, column] = x.split(".") as [string, string];
    return Prisma.sql`EXISTS (SELECT 1 FROM ${quoted(table)} WHERE ${quoted(column)} = ${classId})`;
  });
  const [row] = await tx.$queryRaw<{ used: boolean }[]>(Prisma.sql`SELECT (${Prisma.join(all, " OR ")}) AS "used"`);
  return row?.used ?? true;
}

/** An application that still waits for something may end in a seat. */
const DECIDED = ["ADMITTED", "CANCELLED", "REFUNDED"] as const satisfies readonly (typeof COLLEGE_APPLICATION_STATUSES)[number][];

/**
 * A programme the college runs no longer, or runs again: `archivedAt`, which the returns and the lists have always read.
 * It is closed when nobody studies in it and its admissions are over. What it was, its results and its past years stay.
 */
export async function closeProgramme(ctx: ActiveContext, programmeId: string, closed: boolean): Promise<{ changed: boolean }> {
  const c = await academicsCaller(ctx, ["ADMIN"]);
  const code = await db.$tenantTransaction(async (raw) => {
    const tx = raw as Tx;
    await tx.$queryRaw`SELECT "id" FROM "Programme" WHERE "id" = ${programmeId} AND "schoolId" = ${c.schoolId} FOR UPDATE`;
    const p = await tx.programme.findFirst({ where: { id: programmeId, schoolId: c.schoolId }, select: { code: true, archivedAt: true } });
    if (!p) throw new AccessError("access.entryNotFound", "NOT_FOUND");
    if ((p.archivedAt !== null) === closed) return null;
    if (closed) {
      const [seated, unseated, applications] = await Promise.all([
        tx.studentProgramme.count({ where: { schoolId: c.schoolId, programmeId, ...SEATED_NOW } }),
        // Admitted before the programme had a scheme, so with no seat yet. An enrolment left open by somebody who sits in another programme now is not of this one.
        tx.programmeEnrolment.count({ where: { schoolId: c.schoolId, programmeId, status: "ACTIVE", student: { status: "ACTIVE", leftAt: null, academicSeat: null } } }),
        tx.collegeApplication.count({ where: { schoolId: c.schoolId, programmeId, status: { notIn: [...DECIDED] } } }),
      ]);
      if (seated + unseated) throw new RuleRefusal("academics.refuseCloseStudents", 409, { code: p.code, count: seated + unseated });
      if (applications) throw new RuleRefusal("academics.refuseCloseApplications", 409, { code: p.code, count: applications });
    }
    await tx.programme.update({ where: { id: programmeId }, data: { archivedAt: closed ? new Date() : null } });
    return p.code;
  });
  if (code === null) return { changed: false };
  await audit({ schoolId: c.schoolId, actorUserId: c.userId, action: closed ? "academics.programme.close" : "academics.programme.reopen", targetType: "Programme", targetId: programmeId, meta: { code } });
  return { changed: true };
}

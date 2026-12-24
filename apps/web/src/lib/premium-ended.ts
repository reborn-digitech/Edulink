/**
 * THE PREMIUM ADD-ON HAS ENDED: TOLD ONCE (decision 0012, point 24). The office and head of each school whose premium
 * is on that day (`premiumStudents` or `premiumTeachers`), not removed, ENDED ones included, are told in the app, once,
 * that the premium add-on has ended, that it is no longer on their bill, and that nothing changes yet for their
 * students and teachers. Its scope is required: a non-empty list of schools, with whether they must be test schools, or
 * the all-schools marker that only the command passes after its own checks (scripts/premium-ended-notice.ts); an empty
 * or missing scope throws: Prisma reads ids not given (`in: undefined`) as no filter, and an empty list is what a
 * set-up that failed leaves. A run of all schools leaves test fixtures out; a named one reads each school named, test
 * fixtures too, and test fixtures alone where the database answers as local (fixturesOnly). Each school is told and
 * marked in one tenant transaction, so that it is both or neither: its lock waits at most ten seconds, the transaction
 * lasts at most thirty, and a connection gone quiet inside it is let go after thirty; the school's row is locked
 * FOR NO KEY UPDATE, which holds a second run back without holding back the server's writes that check the school; the
 * operator's row of the telling is read under the lock, from the first day this code could write one; each of its
 * office and head whose account is open is given the in-app row alone (writeNotificationRow, with no push, text or
 * realtime publish from the checkout that runs it); and the row of the telling is written last, naming how many were
 * told. That lock and the read under it are a stated departure from the compare-and-set of a write that follows a read,
 * as an insert has nothing to compare and no column was approved. A school whose telling fails is undone whole and
 * answered so, and a later run tells it; one with nobody to tell is answered so, and not marked. This file prints
 * nothing: its answers are its caller's to print. It is the one reader of the premium switches' columns, which nothing
 * else reads or writes since the second release of decision 0012 (decision 1).
 */
import "server-only";
import type { Prisma } from "@prisma/client";
import { adminDutiesHeld } from "@edulink/contracts";
import { audit, type AuditTx } from "./audit";
import { todayKey } from "./dates";
import { db } from "./db";
import { writeNotificationRow } from "./notify";
import { forTenant } from "./tenant-context";

/** The operator's row of the telling, one for each school told: in the operator's log (schoolId null), its target the school. */
export const PREMIUM_ENDED_TOLD = "superuser.school.premiumEndedTold";
/** The first day this code could write a row of the telling: the read under the lock starts there, a short range of the log. */
export const PREMIUM_ENDED_FLOOR = new Date("2026-12-23T00:00:00.000Z");

/** Every school: the scope that only the command passes, after its own checks (scripts/premium-ended-notice.ts). */
export const EVERY_SCHOOL = Symbol("every school");
/** Named schools, with whether only test schools among them may be told (true where the database answers as local). */
export type PremiumEndedScope = { schoolIds: string[]; fixturesOnly: boolean } | typeof EVERY_SCHOOL;

/** The switches' two columns: premium on, for students or for teachers. */
const PREMIUM_ON: Prisma.SchoolWhereInput = { OR: [{ premiumStudents: true }, { premiumTeachers: true }] };

/** The named schools of a scope, checked: a non-empty list of non-empty ids, and a fixturesOnly that says yes or no. Throws before anything is read. */
function namedOf(scope: PremiumEndedScope): { ids: string[]; fixturesOnly: boolean } {
  const named = scope as { schoolIds?: unknown; fixturesOnly?: unknown } | undefined;
  const ids: unknown = named?.schoolIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string" || id.length === 0) || typeof named?.fixturesOnly !== "boolean") {
    throw new Error("tellPremiumEnded needs a scope: a non-empty list of school ids with fixturesOnly, or the all-schools marker the command passes. Nothing was told.");
  }
  return { ids: ids as string[], fixturesOnly: named.fixturesOnly };
}

/**
 * The schools a run reads: premium on for students or for teachers, not removed, whatever their status; of a named list,
 * each school named, only test schools where `fixturesOnly`; of every school, all but the test fixtures. A scope that is
 * not one of these throws before anything is read. Exported for its suites.
 */
export function premiumEndedWhere(scope: PremiumEndedScope): Prisma.SchoolWhereInput {
  if (scope === EVERY_SCHOOL) return { removedAt: null, isTestFixture: false, ...PREMIUM_ON };
  const { ids, fixturesOnly } = namedOf(scope);
  return { removedAt: null, id: { in: ids }, ...(fixturesOnly ? { isTestFixture: true } : {}), ...PREMIUM_ON };
}

/** The tenant each school's reads and writes are bound to: that school, as the operator's work (tellOffices binds the same). */
const forSchoolAsOperator = <T>(schoolId: string, work: () => Promise<T>) => forTenant({ schoolIds: [schoolId], userId: null, joinCode: null, isSuperuser: true }, work);

/** The operator's row of a school's telling, if there is one, from the first day one could be written. */
function toldRow(client: typeof db, schoolId: string) {
  return client.auditLog.findFirst({ where: { action: PREMIUM_ENDED_TOLD, schoolId: null, targetType: "School", targetId: schoolId, createdAt: { gte: PREMIUM_ENDED_FLOOR } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
}

/**
 * The school's office and head whose accounts are open, each once, with where the notice opens: the school's subscription
 * card, in the safety centre for the head, who cannot open settings, and in settings for the office (as tellOffices).
 */
async function officeOf(client: typeof db, schoolId: string): Promise<{ userId: string; url: string }[]> {
  const office = await client.membership.findMany({
    where: { schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null, user: { disabledAt: null } },
    select: { userId: true, role: true, dutiesJson: true },
    orderBy: { userId: "asc" },
  });
  const head = office.some((m) => m.role === "PRINCIPAL");
  const reads = new Set(office.filter((m) => m.role === "PRINCIPAL" || adminDutiesHeld(m.dutiesJson, head).includes("HEAD_PAGES")).map((m) => m.userId));
  return [...new Set(office.map((m) => m.userId))].map((userId) => ({ userId, url: reads.has(userId) ? "/admin/safety#subscription" : "/admin/settings#subscription" }));
}

/** The named schools whose premium is off, not removed (and test schools where fixturesOnly): each answered on its own line. */
async function namedOff(scope: PremiumEndedScope): Promise<{ id: string; name: string }[]> {
  if (scope === EVERY_SCHOOL) return [];
  const { ids, fixturesOnly } = namedOf(scope);
  return db.school.findMany({ where: { removedAt: null, id: { in: ids }, ...(fixturesOnly ? { isTestFixture: true } : {}), premiumStudents: false, premiumTeachers: false }, select: { id: true, name: true }, orderBy: { name: "asc" } });
}

export type PremiumEndedPreview = { schoolId: string; name: string } & ({ kind: "would"; people: number } | { kind: "before"; toldAt: Date } | { kind: "nobody" } | { kind: "off" });

/** What a run would do, writing nothing (the command's --dry): each school in scope, answered as a run would answer it. */
export async function previewPremiumEnded(scope: PremiumEndedScope): Promise<PremiumEndedPreview[]> {
  const where = premiumEndedWhere(scope);
  const schools = await db.school.findMany({ where, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const preview: PremiumEndedPreview[] = [];
  for (const school of schools) {
    preview.push(
      await forSchoolAsOperator(school.id, async (): Promise<PremiumEndedPreview> => {
        const [office, told] = await Promise.all([officeOf(db, school.id), toldRow(db, school.id)]);
        if (told) return { schoolId: school.id, name: school.name, kind: "before", toldAt: told.createdAt };
        return office.length === 0 ? { schoolId: school.id, name: school.name, kind: "nobody" } : { schoolId: school.id, name: school.name, kind: "would", people: office.length };
      }),
    );
  }
  for (const school of await namedOff(scope)) preview.push({ schoolId: school.id, name: school.name, kind: "off" });
  return preview;
}

export type PremiumEndedSchool = { schoolId: string; name: string } & (
  | { kind: "told"; people: number }
  | { kind: "before"; toldAt: Date }
  | { kind: "nobody" }
  | { kind: "failed"; reason: string }
  | { kind: "off" }
);

/**
 * Tells each school in scope once (the header above), and answers each school as it went: told, with the people told;
 * told before, with when; nobody to tell; its telling failed and undone, with why; or, of a named scope, its premium off.
 * `onSchool` hears each school as it is done, so that a run stopped early has said what it did. `now` is the day the
 * told row names, India's.
 */
export async function tellPremiumEnded(now: Date, scope: PremiumEndedScope, onSchool?: (school: PremiumEndedSchool) => void): Promise<PremiumEndedSchool[]> {
  const where = premiumEndedWhere(scope);
  const schools = await db.school.findMany({ where, select: { id: true, name: true, premiumStudents: true, premiumTeachers: true }, orderBy: { name: "asc" } });
  const done: PremiumEndedSchool[] = [];
  const answer = (outcome: PremiumEndedSchool) => {
    done.push(outcome);
    onSchool?.(outcome);
  };
  for (const school of schools) {
    let outcome: PremiumEndedSchool;
    try {
      outcome = await forSchoolAsOperator(school.id, () =>
        db.$tenantTransaction(
          async (tx: unknown): Promise<PremiumEndedSchool> => {
            const t = tx as typeof db;
            // A lock not had in ten seconds, or a checkout gone quiet for thirty, gives the row back.
            await t.$executeRaw`SELECT set_config('lock_timeout', '10s', true)`;
            await t.$executeRaw`SELECT set_config('idle_in_transaction_session_timeout', '30s', true)`;
            await t.$queryRaw`SELECT "id" FROM "School" WHERE "id" = ${school.id} FOR NO KEY UPDATE`;
            const told = await toldRow(t, school.id);
            if (told) return { schoolId: school.id, name: school.name, kind: "before", toldAt: told.createdAt };
            let people = 0;
            for (const person of await officeOf(t, school.id)) {
              const written = await writeNotificationRow(t, {
                userId: person.userId,
                schoolId: school.id,
                kind: "SYSTEM",
                titleKey: "notifTitle.premiumAddOnEnded",
                titleVars: { school: school.name },
                bodyKey: "notifBody.premiumAddOnEnded",
                bodyVars: { school: school.name },
                url: person.url,
                meta: { event: "school.premiumEnded" },
              });
              if (written) people += 1;
            }
            if (people === 0) return { schoolId: school.id, name: school.name, kind: "nobody" };
            await audit(
              {
                schoolId: null,
                actorUserId: null,
                action: PREMIUM_ENDED_TOLD,
                targetType: "School",
                targetId: school.id,
                meta: { schoolId: school.id, name: school.name, premiumStudents: school.premiumStudents, premiumTeachers: school.premiumTeachers, people, day: todayKey("Asia/Kolkata", now) },
              },
              tx as AuditTx,
            );
            return { schoolId: school.id, name: school.name, kind: "told", people };
          },
          { timeout: 30_000 },
        ),
      );
    } catch (error) {
      outcome = { schoolId: school.id, name: school.name, kind: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
    answer(outcome);
  }
  for (const school of await namedOff(scope)) answer({ schoolId: school.id, name: school.name, kind: "off" });
  return done;
}

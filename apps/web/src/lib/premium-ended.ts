/**
 * THE PREMIUM ADD-ON HAS ENDED: TOLD ONCE (decision 0012, point 24). The office and head of each school whose premium is
 * on that day (`premiumStudents` or `premiumTeachers`), not removed, ENDED ones included, are told in the app, once, that
 * the premium add-on has ended, that it is no longer on their bill, and that nothing changes yet for their students and
 * teachers. Its scope is required: a non-empty list of schools, or the all-schools marker that only the command passes
 * after its own checks (scripts/premium-ended-notice.ts); an empty or missing scope throws, since a filter of no ids
 * reads as no filter. A run of all schools leaves test fixtures out; a named one tells them. For each school, in one
 * tenant transaction, the school's row is locked, the operator's row of the telling is read again under the lock, and
 * that row is written: a stated departure from the compare-and-set of a write that follows a read, as an insert has
 * nothing to compare and no column was approved. The notices are written after the commit, in the app alone (no push,
 * no realtime), each caught on its own: one that fails is counted, printed and not sent again. This file is the one
 * reader of the premium switches' columns, which nothing else reads or writes since this release (decision 0012,
 * decision 1).
 */
import "server-only";
import type { Prisma } from "@prisma/client";
import { adminDutiesHeld } from "@edulink/contracts";
import { audit, type AuditTx } from "./audit";
import { todayKey } from "./dates";
import { db } from "./db";
import { notify } from "./notify";
import { forTenant } from "./tenant-context";

/** The operator's row of the telling, one for each school told: in the operator's log (schoolId null), its target the school. */
export const PREMIUM_ENDED_TOLD = "superuser.school.premiumEndedTold";

/** Every school: the scope that only the command passes, after its own checks (scripts/premium-ended-notice.ts). */
export const EVERY_SCHOOL = Symbol("every school");
export type PremiumEndedScope = { schoolIds: string[] } | typeof EVERY_SCHOOL;

/**
 * The schools a run reads: premium on for students or for teachers, not removed, whatever their status; of a named list,
 * each named school, a test fixture too; of every school, all but the test fixtures. A missing scope, a list with no id,
 * or an id that is no string throws before anything is read. Exported for its suite.
 */
export function premiumEndedWhere(scope: PremiumEndedScope): Prisma.SchoolWhereInput {
  if (scope === EVERY_SCHOOL) return { removedAt: null, isTestFixture: false, OR: [{ premiumStudents: true }, { premiumTeachers: true }] };
  const ids: unknown = (scope as { schoolIds?: unknown } | undefined)?.schoolIds;
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string" || id.length === 0)) {
    throw new Error("tellPremiumEnded needs a scope: a non-empty list of school ids, or the all-schools marker the command passes. Nothing was told.");
  }
  return { removedAt: null, id: { in: ids as string[] }, OR: [{ premiumStudents: true }, { premiumTeachers: true }] };
}

/** The tenant each school's reads and writes are bound to: that school, as the operator's work (tellOffices binds the same). */
const forSchoolAsOperator = <T>(schoolId: string, work: () => Promise<T>) => forTenant({ schoolIds: [schoolId], userId: null, joinCode: null, isSuperuser: true }, work);

/** The operator's row of a school's telling, if there is one. */
function toldRow(client: typeof db, schoolId: string) {
  return client.auditLog.findFirst({ where: { action: PREMIUM_ENDED_TOLD, schoolId: null, targetType: "School", targetId: schoolId }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
}

/**
 * The school's office and head, each once, with where the notice opens: the school's subscription card, in the safety
 * centre for the head, who cannot open settings, and in settings for the office (as tellOffices in school-terms.ts).
 */
async function officeOf(client: typeof db, schoolId: string): Promise<{ userId: string; url: string }[]> {
  const office = await client.membership.findMany({
    where: { schoolId, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null },
    select: { userId: true, role: true, dutiesJson: true },
    orderBy: { userId: "asc" },
  });
  const head = office.some((m) => m.role === "PRINCIPAL");
  const reads = new Set(office.filter((m) => m.role === "PRINCIPAL" || adminDutiesHeld(m.dutiesJson, head).includes("HEAD_PAGES")).map((m) => m.userId));
  return [...new Set(office.map((m) => m.userId))].map((userId) => ({ userId, url: reads.has(userId) ? "/admin/safety#subscription" : "/admin/settings#subscription" }));
}

export type PremiumEndedPreview = { schoolId: string; name: string; people: number; toldAt: Date | null };

/** What a run would do, writing nothing (the command's --dry): each school in scope, its office and head counted, and when it was told, if it was. */
export async function previewPremiumEnded(scope: PremiumEndedScope): Promise<PremiumEndedPreview[]> {
  const schools = await db.school.findMany({ where: premiumEndedWhere(scope), select: { id: true, name: true }, orderBy: { name: "asc" } });
  const preview: PremiumEndedPreview[] = [];
  for (const school of schools) {
    preview.push(
      await forSchoolAsOperator(school.id, async () => {
        const [office, told] = await Promise.all([officeOf(db, school.id), toldRow(db, school.id)]);
        return { schoolId: school.id, name: school.name, people: office.length, toldAt: told?.createdAt ?? null };
      }),
    );
  }
  return preview;
}

export type PremiumEndedSchool = { schoolId: string; name: string } & ({ told: true; people: number; failed: number } | { told: false; toldAt: Date });

/**
 * Tells each school in scope once (the header above), and answers each school as it went: told, with its people told and
 * its notices failed, or told before, with when. `onSchool` hears each school as it is done, so that a run stopped early
 * has said what it did. `now` is the day the told row names, India's.
 */
export async function tellPremiumEnded(now: Date, scope: PremiumEndedScope, onSchool?: (school: PremiumEndedSchool) => void): Promise<PremiumEndedSchool[]> {
  const schools = await db.school.findMany({ where: premiumEndedWhere(scope), select: { id: true, name: true, premiumStudents: true, premiumTeachers: true }, orderBy: { name: "asc" } });
  const done: PremiumEndedSchool[] = [];
  for (const school of schools) {
    const decided = await forSchoolAsOperator(school.id, () =>
      db.$tenantTransaction(async (tx: unknown) => {
        const t = tx as typeof db;
        // Locked first: a second run at the same time waits here, then reads the row this one writes.
        await t.$queryRaw`SELECT "id" FROM "School" WHERE "id" = ${school.id} FOR UPDATE`;
        const told = await toldRow(t, school.id);
        if (told) return { before: true as const, toldAt: told.createdAt };
        const office = await officeOf(t, school.id);
        await audit(
          {
            schoolId: null,
            actorUserId: null,
            action: PREMIUM_ENDED_TOLD,
            targetType: "School",
            targetId: school.id,
            meta: { schoolId: school.id, name: school.name, premiumStudents: school.premiumStudents, premiumTeachers: school.premiumTeachers, people: office.length, day: todayKey("Asia/Kolkata", now) },
          },
          tx as AuditTx,
        );
        return { before: false as const, office };
      }),
    );
    let outcome: PremiumEndedSchool;
    if (decided.before) outcome = { schoolId: school.id, name: school.name, told: false, toldAt: decided.toldAt };
    else {
      let people = 0;
      let failed = 0;
      for (const person of decided.office) {
        try {
          await forSchoolAsOperator(school.id, () =>
            notify({
              userId: person.userId,
              schoolId: school.id,
              kind: "SYSTEM",
              titleKey: "notifTitle.premiumAddOnEnded",
              titleVars: { school: school.name },
              bodyKey: "notifBody.premiumAddOnEnded",
              bodyVars: { school: school.name },
              url: person.url,
              meta: { event: "school.premiumEnded" },
              inAppOnly: true,
            }),
          );
          people += 1;
        } catch (error) {
          failed += 1;
          console.error(`[premium-ended] ${school.name}: a notice failed, and is not sent again: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      outcome = { schoolId: school.id, name: school.name, told: true, people, failed };
    }
    done.push(outcome);
    onSchool?.(outcome);
  }
  return done;
}

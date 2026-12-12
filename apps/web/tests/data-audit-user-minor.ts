/**
 * The `user-minor` check's part for accounts with no date of birth on record (decision 0012's amendment to point 32,
 * clauses (a), (g), (h) and (k); decision 0013, rule 1). The mark stored on an account (`User.isMinor`) is a copy of the
 * rule's answer for who counts as under eighteen: with no date of birth, a staff post that counts makes an adult, a
 * student's place or a former pupil's open row makes under eighteen, and anyone else is read by the mark itself. Every
 * event that changes what decides it writes it again, and the daily check does so too (src/lib/under-eighteen.ts,
 * src/lib/birthdate.ts refreshMinority).
 *
 * An account is out of step where its mark is not what the rule answers for it today. The rule is asked of the
 * product's own function and loader, so this check says when a writer of the mark was not called, or did not write; it
 * does not judge the rule itself, which the rule's own cases hold. The accounts read are those with no date of birth
 * and a place, of any role and any status, at one of the schools given.
 *
 * Read by `npm run data:audit` (tests/data-audit.test.ts) and by tests/under-eighteen-stored-mark.test.ts, which marks
 * an account wrongly on purpose. Not a test file itself.
 */
import type { PrismaClient } from "@prisma/client";
import { BIRTHDAY_ZONE } from "@/lib/adulthood";
import { countsUnderEighteenMany } from "@/lib/under-eighteen";

export async function undatedOutOfStep(db: PrismaClient, schoolIds: string[], now: Date = new Date()): Promise<{ checked: number; wrong: string[] }> {
  if (schoolIds.length === 0) return { checked: 0, wrong: [] };
  const people = await db.user.findMany({
    where: { birthdate: null, memberships: { some: { schoolId: { in: schoolIds } } } },
    select: { id: true, birthdate: true, isMinor: true },
    orderBy: { id: "asc" },
  });
  const answers = await countsUnderEighteenMany(people.map((person) => ({ ...person, timeZone: BIRTHDAY_ZONE })), now);
  return { checked: people.length, wrong: people.filter((person, i) => answers[i] !== person.isMinor).map((person) => person.id) };
}

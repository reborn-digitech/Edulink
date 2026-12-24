/**
 * npm run premium:ended-notice (decision 0012, point 24; docs/runbooks/deploy.md, "Release", step 6): tells the office and
 * head of each school whose premium add-on is on that the add-on has ended, once, in the app alone, with no push and no
 * text from a checkout (src/lib/premium-ended.ts). Run once, at the release that first carries it, --dry first, as the
 * database's owner. Each school is told and marked in one step, so a second run tells only the schools not yet marked.
 *
 *   --school <id>             a school, again for each more; where the database answers as local, test schools alone
 *   --all --database <name>   every school but the test fixtures: <name> must be the database this connection reads, and
 *                             not one that answers as local (scripts/local-db-guard.mjs, by the server's address or by
 *                             the database's name); it is printed before any school is read
 *   --dry                     what would be told, and nothing written
 *
 * Exit codes: 0, every school in scope told, or told before; 2, refused, and nothing was told; 3, the run stopped early,
 * the schools done so far printed; 4, a school was not told, as its telling failed or nobody holds its office or head: run
 * it again then, or once someone does. 1 is never this command's own (with-admin-db, a signal or a crash on load give
 * it): read the lines printed.
 */
import { PrismaClient } from "@prisma/client";
import { todayKey } from "../src/lib/dates";
import { db } from "../src/lib/db";
import { EVERY_SCHOOL, previewPremiumEnded, tellPremiumEnded, type PremiumEndedScope, type PremiumEndedSchool } from "../src/lib/premium-ended";
import { parseRoleFlags, ROLE_FLAGS_SQL } from "./db-role-check.mjs";
import { databaseServerIdentity } from "./local-db-guard.mjs";
import { NOTICE_LINES, namedSchoolsVerdict, noticeDatabaseLocal, noticeVerdict, parseNoticeArgs } from "./premium-ended-verdict";

const day = (at: Date) => todayKey("Asia/Kolkata", at);
/** What the run has done so far, read again if it stops early. */
const counts = { told: 0, people: 0, already: 0, notTold: 0 };

function lineOf(school: PremiumEndedSchool): string {
  switch (school.kind) {
    case "told":
      return NOTICE_LINES.told(school.name, school.people);
    case "before":
      return NOTICE_LINES.toldBefore(school.name, day(school.toldAt));
    case "nobody":
      return NOTICE_LINES.nobody(school.name);
    case "failed":
      return NOTICE_LINES.failed(school.name, school.reason);
    case "off":
      return NOTICE_LINES.off(school.name);
  }
}

async function main(): Promise<number> {
  const args = parseNoticeArgs(process.argv.slice(2));
  const client = new PrismaClient();
  try {
    const { addr, name } = await databaseServerIdentity(client);
    console.log(NOTICE_LINES.first(name));
    const rows = await client.$queryRawUnsafe<Record<string, unknown>[]>(ROLE_FLAGS_SQL);
    const role = parseRoleFlags(String(Object.values(rows[0] ?? {})[0] ?? ""));
    const local = noticeDatabaseLocal(addr, name, process.env.GITHUB_ACTIONS === "true");
    const verdict = noticeVerdict(args, { name, local, role });
    if (!verdict.ok) {
      console.log(verdict.line);
      return 2;
    }
    let scope: PremiumEndedScope;
    if (verdict.scope === "named") {
      const ids = [...new Set(args.schools)];
      const found = await client.school.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, removedAt: true, isTestFixture: true } });
      const refused = namedSchoolsVerdict(ids, found, { name, local });
      if (refused) {
        console.log(refused);
        return 2;
      }
      scope = { schoolIds: ids, fixturesOnly: local };
    } else scope = EVERY_SCHOOL;
    if (args.dry) {
      for (const school of await previewPremiumEnded(scope)) {
        if (school.kind === "would") console.log(NOTICE_LINES.dryWould(school.name, school.people));
        else if (school.kind === "before") console.log(NOTICE_LINES.toldBefore(school.name, day(school.toldAt)));
        else if (school.kind === "nobody") console.log(NOTICE_LINES.nobody(school.name));
        else console.log(NOTICE_LINES.off(school.name));
      }
      console.log(NOTICE_LINES.dryNothing());
      return 0;
    }
    await tellPremiumEnded(new Date(), scope, (school) => {
      if (school.kind === "told") {
        counts.told += 1;
        counts.people += school.people;
      } else if (school.kind === "before") counts.already += 1;
      else if (school.kind === "nobody" || school.kind === "failed") counts.notTold += 1;
      console.log(lineOf(school));
    });
    console.log(NOTICE_LINES.end(counts.told, counts.people, counts.already, counts.notTold));
    if (counts.notTold > 0) {
      console.log(NOTICE_LINES.someNotTold());
      return 4;
    }
    return 0;
  } finally {
    await client.$disconnect();
    await db.$disconnect();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.log(NOTICE_LINES.stoppedEarly(error instanceof Error ? error.message : String(error)));
    console.log(NOTICE_LINES.end(counts.told, counts.people, counts.already, counts.notTold));
    if (counts.notTold > 0) console.log(NOTICE_LINES.someNotTold());
    process.exitCode = 3;
  },
);

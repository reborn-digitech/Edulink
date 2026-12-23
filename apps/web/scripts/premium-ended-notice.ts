/**
 * npm run premium:ended-notice (decision 0012, point 24; docs/runbooks/deploy.md, "Release", step 6): tells the office and
 * head of each school whose premium add-on is on that the add-on has ended, once, in the app alone, with no push and no
 * text from a checkout (src/lib/premium-ended.ts). Run once, at the release that first carries it, --dry first.
 *
 *   --school <id>             a school, again for each more; where the database answers as local, test schools alone
 *   --all --database <name>   every school but the test fixtures: <name> must be the database this connection reads, and
 *                             not one that answers as local (scripts/local-db-guard.mjs); it is printed before any school
 *                             is read
 *   --dry                     what would be told, and nothing written
 *
 * Exit codes: 0, every notice went; 1, a notice failed (the school is marked told and is not told again: its office and
 * head are told by hand); 2, refused, and nothing was told; 3, the run stopped early, the schools done so far printed.
 */
import { PrismaClient } from "@prisma/client";
import { todayKey } from "../src/lib/dates";
import { db } from "../src/lib/db";
import { EVERY_SCHOOL, previewPremiumEnded, tellPremiumEnded, type PremiumEndedScope } from "../src/lib/premium-ended";
import { databaseServerIdentity, localDatabaseVerdict } from "./local-db-guard.mjs";
import { NOTICE_LINES, noticeVerdict, parseNoticeArgs } from "./premium-ended-verdict";

const day = (at: Date) => todayKey("Asia/Kolkata", at);
/** What the run has done so far, read again if it stops early. */
const counts = { schools: 0, people: 0, failed: 0, already: 0 };

async function main(): Promise<number> {
  const args = parseNoticeArgs(process.argv.slice(2));
  const client = new PrismaClient();
  try {
    const { addr, name } = await databaseServerIdentity(client);
    console.log(NOTICE_LINES.first(name));
    const local = localDatabaseVerdict(addr, { ci: process.env.GITHUB_ACTIONS === "true", database: name }).local;
    const verdict = noticeVerdict(args, { name, local });
    if (!verdict.ok) {
      console.log(verdict.line);
      return 2;
    }
    let scope: PremiumEndedScope = EVERY_SCHOOL;
    if (verdict.scope === "named") {
      const found = await client.school.findMany({ where: { id: { in: args.schools } }, select: { id: true, name: true, removedAt: true, isTestFixture: true } });
      for (const id of args.schools) {
        const school = found.find((s) => s.id === id);
        if (!school || school.removedAt) {
          console.log(NOTICE_LINES.noSuchSchool(id));
          return 2;
        }
        if (local && !school.isTestFixture) {
          console.log(NOTICE_LINES.notATestSchool(school.name, name));
          return 2;
        }
      }
      scope = { schoolIds: [...new Set(args.schools)] };
    }
    if (args.dry) {
      for (const school of await previewPremiumEnded(scope)) console.log(school.toldAt ? NOTICE_LINES.toldBefore(school.name, day(school.toldAt)) : NOTICE_LINES.dryWould(school.name, school.people));
      console.log(NOTICE_LINES.dryNothing());
      return 0;
    }
    await tellPremiumEnded(new Date(), scope, (school) => {
      if (school.told) {
        counts.schools += 1;
        counts.people += school.people;
        counts.failed += school.failed;
        console.log(NOTICE_LINES.told(school.name, school.people, school.failed));
      } else {
        counts.already += 1;
        console.log(NOTICE_LINES.toldBefore(school.name, day(school.toldAt)));
      }
    });
    console.log(NOTICE_LINES.end(counts.schools, counts.people, counts.failed, counts.already));
    if (counts.failed > 0) {
      console.log(NOTICE_LINES.someFailed());
      return 1;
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
    console.error(`premium:ended-notice stopped early: ${error instanceof Error ? error.message : String(error)}`);
    console.log(NOTICE_LINES.end(counts.schools, counts.people, counts.failed, counts.already));
    if (counts.failed > 0) console.log(NOTICE_LINES.someFailed());
    process.exitCode = 3;
  },
);

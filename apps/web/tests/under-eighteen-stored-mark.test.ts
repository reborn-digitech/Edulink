/**
 * THE MARK STORED ON AN ACCOUNT (User.isMinor): the daily check, the data audit's check, and the guards of the source
 * (decision 0012's amendment to point 32, clauses (a), (g), (h), (j) and (k); decision 0013, rule 1).
 *
 * The daily check (refreshMinority) also checks an account with no date of birth: a student or a former
 * pupil whose mark says adult is marked under eighteen, unless a staff post that counts makes them an adult; a person
 * whom such a post makes an adult and whose mark says under eighteen is marked adult. It writes no date of birth and
 * changes nobody else, and a second run changes nothing. Here it runs only with this suite's own accounts as its scope.
 *
 * The data audit's `user-minor` check holds the same rule for an account with no date of birth
 * (tests/data-audit-user-minor.ts). And two walks of the source hold the next reader to the rule: no file under
 * apps/web/src reads the stored mark, or works out an age from a date of birth, outside a list that gives each file's
 * reason; and a create of an account states its mark through the rule's function, with the place the create gives.
 *
 * As the owner, the connection the jobs run on. ZZ schools marked as test fixtures and ZZ-named accounts of this
 * suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { refreshMinority } from "@/lib/birthdate";
import * as rule from "@/lib/under-eighteen";

/** The rule's functions for a statement, taken from the file's namespace, so that a tree without them fails at a case's expectation. */
type Statements = {
  markOfNewAccount?: (birthdate: Date | null, holds: "STUDENT" | "STAFF" | "NONE", now?: Date) => boolean;
  markOfDate?: (birthdate: Date, now?: Date) => boolean;
};
const statements = rule as unknown as Statements;
/** The audit's helper, taken by its path, so that a tree without it fails at a case's expectation. */
type Helper = { undatedOutOfStep: (db: PrismaClient, schoolIds: string[], now?: Date) => Promise<{ checked: number; wrong: string[] }> };
const HELPER = resolve(__dirname, "data-audit-user-minor.ts");
const helper = async (): Promise<Helper | null> => (existsSync(HELPER) ? ((await import(/* @vite-ignore */ HELPER)) as Helper) : null);

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Stored Mark Check ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-stored-mark-check-${who}-${STAMP}@test.invalid`;
const TWENTY = "2006-06-01";
const SEVENTEEN = "2009-08-01";

const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
let seq = 0;

const born = (key: string) => new Date(`${key}T00:00:00.000Z`);
async function school(tag: string): Promise<string> {
  const id = (
    await db.school.create({
      data: { isTestFixture: true, name: `${PREFIX} School ${tag}`, slug: `zz-stored-mark-check-${tag.toLowerCase()}-${STAMP}`, code: `ZSK${tag}${TAIL}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata", verifiedAt: new Date() },
      select: { id: true },
    })
  ).id;
  schools.push(id);
  ids[tag] = id;
  return id;
}
/** An account of this suite: no date of birth unless one is given, and the mark as said. */
async function person(tag: string, isMinor: boolean, birthdate: Date | null = null): Promise<string> {
  seq += 1;
  const id = (await db.user.create({ data: { name: `${PREFIX} ${tag}${seq}`, email: MAIL(`${tag.toLowerCase()}${seq}`), prefs: "{}", isTestFixture: true, birthdate, isMinor }, select: { id: true } })).id;
  people.push(id);
  return id;
}
async function seat(account: string, at: string, role: string): Promise<string> {
  seq += 1;
  return (
    await db.membership.create({ data: { userId: account, schoolId: ids[at]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `STU-ZSK${TAIL.slice(-5)}-${seq}` } : {}) }, select: { id: true } })
  ).id;
}
const marks = async (accounts: string[]) => {
  const rows = await db.user.findMany({ where: { id: { in: accounts } }, select: { id: true, isMinor: true, birthdate: true } });
  return accounts.map((id) => rows.find((row) => row.id === id)?.isMinor);
};

beforeAll(async () => {
  await school("A");
  await school("B");
});

afterAll(async () => {
  if (schools.length > 0 || people.length > 0) {
    await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
    await db.user.deleteMany({ where: { id: { in: people } } });
  }
  await db.$disconnect();
});

describe("the mark stored on an account: the daily check, the data audit's check and the guards of the source", () => {
  it("a create of an account states the rule's answer for a person who holds nothing but what the create gives: a date of birth decides; with none a student is under eighteen, and a member of staff or anyone else is not", () => {
    const of = statements.markOfNewAccount;
    const now = new Date("2026-12-12T06:00:00.000Z");
    expect(of ? [of(null, "STUDENT", now), of(null, "STAFF", now), of(null, "NONE", now)] : "no such function", "with no date of birth").toEqual([true, false, false]);
    expect(of ? [of(born(TWENTY), "STUDENT", now), of(born(SEVENTEEN), "STAFF", now), of(born(SEVENTEEN), "NONE", now)] : "no such function", "with a date of birth").toEqual([false, true, true]);
  });

  it("a statement that writes a date of birth states the mark by that date on India's day: an eighteenth birthday counts from midnight in India", () => {
    const of = statements.markOfDate;
    const birthday = born("2008-12-13");
    // 12 December 2026, 23:30 in India, and half an hour after midnight there, which is still the 12th by UTC.
    expect(of ? [of(birthday, new Date("2026-12-12T18:00:00.000Z")), of(birthday, new Date("2026-12-12T19:00:00.000Z"))] : "no such function").toEqual([true, false]);
  });

  it("the daily check, with this suite's accounts as its scope: a student and a former pupil with no date of birth marked adult are marked under eighteen; a teacher with none marked under eighteen is marked adult; a teacher with none who is also a student is adult after it, however marked; a parent's mark is as it was; a dated account is touched by the birthday rule alone; a second run changes nothing, and no date of birth is written", async () => {
    const student = await person("Student", false);
    await seat(student, "A", "STUDENT");
    const former = await person("FormerPupil", false);
    await seat(former, "A", "ALUMNUS");
    const teacher = await person("Teacher", true);
    await seat(teacher, "B", "TEACHER");
    const both = await person("TeacherAndStudent", true);
    await seat(both, "A", "STUDENT");
    await seat(both, "B", "TEACHER");
    const bothAdult = await person("TeacherAndStudentAdult", false);
    await seat(bothAdult, "A", "STUDENT");
    await seat(bothAdult, "B", "TEACHER");
    const child = await person("Child", true, born(SEVENTEEN));
    const place = await seat(child, "A", "STUDENT");
    const parentMarked = await person("ParentMarked", true);
    const parent = await person("Parent", false);
    for (const guardian of [parentMarked, parent]) await db.guardianship.create({ data: { parentUserId: guardian, studentMembershipId: place, studentSchoolId: ids.A!, relation: "PARENT", status: "ACTIVE" } });
    const grown = await person("TurnedEighteen", true, born(TWENTY));
    const young = await person("DatedSeventeen", false, born(SEVENTEEN));
    // An account outside the scope, which the check must leave as it is.
    const bystander = await person("Bystander", false);
    await seat(bystander, "A", "STUDENT");
    const scope = { userIds: [student, former, teacher, both, bothAdult, child, parentMarked, parent, grown, young] };

    expect(await refreshMinority(new Date(), scope), "the first run's answer").toEqual({ adults: 3, minors: 3 });
    expect(await marks([student, former, teacher, both, bothAdult]), "the accounts with no date of birth that hold a place").toEqual([true, true, false, false, false]);
    expect(await marks([parentMarked, parent]), "the parents, as they were").toEqual([true, false]);
    expect(await marks([child, grown, young]), "the dated accounts, by their dates").toEqual([true, false, true]);
    expect(await marks([bystander]), "an account outside the scope").toEqual([false]);
    expect(await refreshMinority(new Date(), scope), "a second run's answer").toEqual({ adults: 0, minors: 0 });
    expect(await db.user.count({ where: { id: { in: [student, former, teacher, both, bothAdult, parentMarked, parent, bystander] }, birthdate: { not: null } } }), "dates of birth written").toBe(0);
  });

  it("the data audit's check fails on a student with no date of birth whose mark says adult, at this suite's own school, and passes once the daily check has run for that account", async () => {
    await school("Y");
    const student = await person("Audited", false);
    await seat(student, "Y", "STUDENT");
    const teacher = await person("AuditedTeacher", false);
    await seat(teacher, "Y", "TEACHER");
    const audit = await helper();
    expect(audit ? await audit.undatedOutOfStep(db, [ids.Y!]) : "no such helper", "before the daily check").toEqual({ checked: 2, wrong: [student] });
    await refreshMinority(new Date(), { userIds: [student] });
    expect(audit ? await audit.undatedOutOfStep(db, [ids.Y!]) : "no such helper", "after it").toEqual({ checked: 2, wrong: [] });
  });

  /**
   * THE GUARD FOR THE NEXT READER. Every file under apps/web/src, test files aside, that names the stored mark
   * (`isMinor`) or works out an age from a date (`isMinorOn(`, `adultCutoff(`, `ageInYears(`) stands in this list with
   * the number of its lines that do, and its reason. A file that is not listed, or a number that differs, fails: a
   * place added later asks the rule (countsUnderEighteen and its forms, src/lib/under-eighteen.ts) or gives its reason
   * here. The walk reads names, so it does not see an age worked out by other means.
   */
  const LISTED: Record<string, [number, string]> = {
    "lib/under-eighteen.ts": [14, "the rule's own file: its function and loader, the one writer of the stored mark, and the marks a statement states"],
    "lib/adulthood.ts": [3, "the day a birthday turns on, and the test by a date alone, which the rule's first line asks"],
    "lib/dates.ts": [1, "the age in whole years is defined here"],
    "lib/birthdate.ts": [9, "the writers of a date of birth state the mark through the rule's functions; the daily check's statements for dated accounts, one account each"],
    "app/invite/[token]/actions.ts": [6, "an invitation's acceptance states the mark with a typed date or a pupil's place, through the rule's functions"],
    "app/join/actions.ts": [3, "the joining form states a new account's mark through the rule's function, and reads the consent age, which is not eighteen"],
    "lib/intake.ts": [3, "a new pupil's account states its mark through the rule's function; the consent age, which is not eighteen"],
    "lib/admissions.ts": [2, "a new pupil's account states its mark through the rule's function; the consent age, which is not eighteen"],
    "lib/college-admissions.ts": [1, "a new student's account states its mark through the rule's function"],
    "lib/join-requests.ts": [2, "the approval of a request states the mark with the place, for the writer to follow; an age shown on the list of requests"],
    "lib/account-merge.ts": [1, "a joining states the kept account's mark with the move of a student's place, for the writer to follow"],
    "lib/school-record.ts": [2, "the undo of a leaving states the mark with the place, for the writer to follow; the session of the job that runs due departures carries a mark and decides nothing by it"],
    "lib/superuser.ts": [1, "the restoring of a school states its pupils' marks with their places, for the writer to follow"],
    "lib/student-consent.ts": [2, "selects the mark to hand it to the rule, and decides nothing by it"],
    "lib/tenancy.ts": [1, "selects the mark to hand it to the rule, and decides nothing by it"],
    "lib/family-child.ts": [1, "selects the mark to hand it to the rule, and decides nothing by it"],
    "lib/pass-orders.ts": [5, "selects the mark to hand it to the rule, and decides nothing by it"],
    "lib/permission-slips.ts": [2, "selects the mark to hand it to the rule, and decides nothing by it"],
    "lib/placement.ts": [1, "selects the mark to hand it to the rule, and decides nothing by it"],
    "lib/privacy-notice.ts": [1, "selects the mark to hand it to the rule, and decides nothing by it"],
    "lib/notify.ts": [2, "what a phone notification carries rests on the stored mark, which its writer keeps as the rule has it"],
    "lib/conversations.ts": [2, "what a message's notice carries rests on the stored mark, which its writer keeps as the rule has it"],
    "lib/alumni.ts": [4, "the directory's list filters on the stored mark, which its writer keeps as the rule has it; a former pupil's session and the office's list carry it"],
    "app/(app)/admin/alumni/page.tsx": [2, "the office's list of former pupils shows the stored mark; the act it offers asks the rule"],
    "app/(app)/admin/alumni/controls.tsx": [2, "the office's list of former pupils shows the stored mark; the act it offers asks the rule"],
    "lib/session.ts": [2, "the session carries the stored mark and decides nothing by it"],
    "lib/api-v1.ts": [1, "the session's answer carries the stored mark and decides nothing by it"],
    "lib/college-office.ts": [1, "a list of students carries the stored mark and decides nothing by it"],
    "lib/hostel.ts": [3, "a pupil's row and a leave row carry the stored mark; the ask for leave asks the rule"],
    "lib/bulletin.ts": [12, "how a child's name is shown on another school's screen, and a reply across schools, rest on the stored mark"],
    "lib/global-feed.ts": [3, "how a child's name is shown on another school's screen rests on the stored mark"],
    "lib/assistant/references.ts": [3, "asks for a recorded date of birth beside the mark, and answers no for an account with none"],
    "lib/self-read.ts": [3, "a recorded date of birth alone, and the school's own age for a pupil's reading of their record, which is not eighteen"],
    "lib/birthdate-rules.ts": [2, "a grade's band of ages and a college's lowest age, which are not eighteen"],
    "lib/certificates.ts": [1, "an age printed on a paper"],
    "lib/own-fees.ts": [3, "the age from which a pupil sees their own fees, which the school sets; a college student pays their own from eighteen by a date of birth on record alone, so an account with none waits"],
    "lib/filings.ts": [1, "a filing's bands of ages"],
    "lib/cases/access.ts": [1, "selects the mark to hand it to the rule, and decides nothing by it"],
    "lib/cases/work.ts": [1, "selects the mark to hand it to the rule, and decides nothing by it"],
  };
  const SOURCE = resolve(__dirname, "../src");
  const sourceFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sourceFiles(path);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });

  it("no file under apps/web/src names the stored mark, or works out an age from a date of birth, outside the list that gives each file's reason", () => {
    const names = /isMinor|isMinorOn\(|adultCutoff\(|ageInYears\(/;
    const found: Record<string, number> = {};
    for (const file of sourceFiles(SOURCE)) {
      const lines = readFileSync(file, "utf8").split("\n").filter((line) => names.test(line)).length;
      if (lines > 0) found[relative(SOURCE, file)] = lines;
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(LISTED).map(([file, [lines]]) => [file, lines])));
    expect(Object.values(LISTED).filter(([, reason]) => reason.trim().length < 12), "every listed file gives its reason").toEqual([]);
  });

  it("every create of an account that states a mark states it through the rule's function, with the place that create gives: a student's in the joining form, the intake, an admission and a college's admission, and the invited role's in an invitation's acceptance", () => {
    const creates: Record<string, string> = {
      "app/join/actions.ts": 'const isMinor = markOfNewAccount(birthDate, "STUDENT");',
      "app/invite/[token]/actions.ts": 'isMinor: markOfNewAccount(birthDate, invite.role === "STUDENT" ? "STUDENT" : "STAFF"),',
      "lib/intake.ts": 'const isMinor = markOfNewAccount(birthdate, "STUDENT");',
      "lib/admissions.ts": 'isMinor: markOfNewAccount(birthdate, "STUDENT"),',
      "lib/college-admissions.ts": 'isMinor: markOfNewAccount(birthdate, "STUDENT"),',
    };
    const missing = Object.entries(creates).filter(([file, text]) => readFileSync(join(SOURCE, file), "utf8").split(text).length !== 2).map(([file]) => file);
    expect(missing, "the files whose create does not state the mark so").toEqual([]);
    // The arguments of every create of an account: one that names the mark is in the list above.
    const argumentsOf = (text: string): string[] => {
      const out: string[] = [];
      const call = /\buser\.create\(/g;
      for (let m = call.exec(text); m; m = call.exec(text)) {
        let depth = 1;
        let i = call.lastIndex;
        while (i < text.length && depth > 0) {
          if (text[i] === "(") depth += 1;
          else if (text[i] === ")") depth -= 1;
          i += 1;
        }
        out.push(text.slice(call.lastIndex, i - 1));
      }
      return out;
    };
    const stating = sourceFiles(SOURCE).filter((file) => argumentsOf(readFileSync(file, "utf8")).some((args) => args.includes("isMinor"))).map((file) => relative(SOURCE, file));
    expect(stating.sort()).toEqual(Object.keys(creates).sort());
  });
});

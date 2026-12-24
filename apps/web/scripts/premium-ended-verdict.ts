/**
 * The flags, the verdicts and every line of `npm run premium:ended-notice` (scripts/premium-ended-notice.ts; decision 0012,
 * point 24), apart from its run, so that its suite reads them with no database (tests/premium-ended-notice.test.ts).
 * English alone, as the other one-off commands print theirs.
 */
import { isLocalDatabaseName, localDatabaseVerdict } from "./local-db-guard.mjs";

export type NoticeArgs = { schools: string[]; all: boolean; database: string | null; dry: boolean; unknown: string[] };

/** The command's flags: --school <id> (again for more), --all, --database <name>, --dry. Anything else is kept, by its name, as unknown. */
export function parseNoticeArgs(argv: string[]): NoticeArgs {
  const args: NoticeArgs = { schools: [], all: false, database: null, dry: false, unknown: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]!;
    const value = argv[i + 1];
    const hasValue = value !== undefined && !value.startsWith("--");
    if (flag === "--school" && hasValue) args.schools.push(argv[(i += 1)]!);
    // An empty name is no name: --database "" is as --database not given.
    else if (flag === "--database" && hasValue) args.database = argv[(i += 1)]! || null;
    else if (flag === "--all") args.all = true;
    else if (flag === "--dry") args.dry = true;
    else args.unknown.push(flag);
  }
  return args;
}

/** What the command prints, each line in its own words: every line the operator sees is here. */
export const NOTICE_LINES = {
  first: (database: string) => `premium:ended-notice — database ${database}`,
  noName: () => "This connection's database has no name the command can read. Nothing was told.",
  unknownFlags: (flags: string[]) => `Not a flag of this command, or a flag with no value after it: ${flags.join(", ")}. Nothing was told.`,
  roleRefused: (role: string) => `The role ${role} is neither a superuser nor BYPASSRLS, so row-level security would hide schools from the run: connect as the database's owner. Nothing was told.`,
  nameThem: () => "Name the schools with --school <id> (one or more), or every school with --all --database <name>. Nothing was told.",
  allNeedsDatabase: () => "--all needs --database <name>, the database you mean to tell. Nothing was told.",
  otherDatabase: (given: string, current: string) => `--database names ${given}, but this connection reads ${current}. Nothing was told.`,
  allHereLocal: (database: string) => `${database} answers as a local database: --all is refused here; name its test schools with --school. Nothing was told.`,
  notATestSchool: (school: string, database: string) => `${school} is not a test school, and ${database} answers as a local database. Nothing was told.`,
  noSuchSchool: (id: string) => `${id}: no such school, or one removed. Nothing was told.`,
  dryWould: (school: string, people: number) => `--dry: ${school} would be told (${people} ${people === 1 ? "person" : "people"}).`,
  dryNothing: () => "--dry: nothing was written.",
  told: (school: string, people: number) => `${school}: told ${people} ${people === 1 ? "person" : "people"}, and marked told.`,
  toldBefore: (school: string, day: string) => `${school}: told before, on ${day}; nobody told.`,
  nobody: (school: string) => `${school}: nobody holds its office or head, so nobody was told, and it is not marked told.`,
  failed: (school: string, reason: string) => `${school}: its telling failed and was undone, so nobody was told, and it is not marked told: ${reason}`,
  off: (school: string) => `${school}: its premium is off; nobody told.`,
  end: (told: number, people: number, already: number, notTold: number) => `${told} ${told === 1 ? "school" : "schools"} told, ${people} ${people === 1 ? "person" : "people"}; ${already} told before; ${notTold} not told.`,
  someNotTold: () => "Not every school was told. Run this again to tell those whose telling failed, and again once someone holds the office or head of those with nobody to tell: each school told is marked, and is not told again.",
  stoppedEarly: (message: string) => `premium:ended-notice stopped early, and the schools after the last one named above were not read: ${message}`,
};

/**
 * Whether the database answers as local: by the address the server answered on (local-db-guard.mjs's verdict, which asks
 * the name only after a loopback or socket answer), or by its own name, one this machine or CI holds, however it is
 * reached, as through a container's own address.
 */
export function noticeDatabaseLocal(addr: string | null, name: string, ci: boolean): boolean {
  return localDatabaseVerdict(addr, { ci, database: name }).local || isLocalDatabaseName(name);
}

/** The role this connection runs as, as scripts/db-role-check.mjs reads it, or null where it could not be read. */
export type NoticeRole = { role: string; superuser: boolean; bypassRls: boolean } | null;
export type NoticeVerdict = { ok: true; scope: "all" | "named" } | { ok: false; line: string };

/**
 * What the command may do here, before it reads a school, given the flags, the database this connection reads
 * (current_database()), whether that database answers as local (by the server's address or by its name, local-db-guard.mjs),
 * and the connection's role. The database must have a name; every flag must be the command's; the role must pass
 * row-level security, so that no school is hidden from the run; every school needs --all with --database naming this
 * connection's database, and never one that answers as local; named schools need no --database, but one given must be
 * this connection's.
 */
export function noticeVerdict(args: NoticeArgs, database: { name: string; local: boolean; role: NoticeRole }): NoticeVerdict {
  if (!database.name) return { ok: false, line: NOTICE_LINES.noName() };
  if (args.unknown.length > 0) return { ok: false, line: NOTICE_LINES.unknownFlags(args.unknown) };
  if (!database.role || !(database.role.superuser || database.role.bypassRls)) return { ok: false, line: NOTICE_LINES.roleRefused(database.role?.role ?? "(unreadable)") };
  // One of the two ways, and only one: named schools, or every school.
  const named = args.schools.length > 0;
  if ((args.all && named) || (!args.all && !named)) return { ok: false, line: NOTICE_LINES.nameThem() };
  if (args.all && args.database === null) return { ok: false, line: NOTICE_LINES.allNeedsDatabase() };
  if (args.database !== null && args.database !== database.name) return { ok: false, line: NOTICE_LINES.otherDatabase(args.database, database.name) };
  if (args.all && database.local) return { ok: false, line: NOTICE_LINES.allHereLocal(database.name) };
  return { ok: true, scope: args.all ? "all" : "named" };
}

/**
 * The named schools, as read: each must be there and not removed, and where the database answers as local each must be a
 * test school. Answers the refusal's line, or null when every one may be named.
 */
export function namedSchoolsVerdict(ids: string[], found: { id: string; name: string; removedAt: Date | null; isTestFixture: boolean }[], database: { name: string; local: boolean }): string | null {
  for (const id of ids) {
    const school = found.find((s) => s.id === id);
    if (!school || school.removedAt) return NOTICE_LINES.noSuchSchool(id);
    if (database.local && !school.isTestFixture) return NOTICE_LINES.notATestSchool(school.name, database.name);
  }
  return null;
}

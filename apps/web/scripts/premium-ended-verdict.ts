/**
 * The flags, the verdict and the lines of `npm run premium:ended-notice` (scripts/premium-ended-notice.ts; decision 0012,
 * point 24), apart from its run, so that its suite reads them with no database (tests/premium-ended-notice.test.ts).
 * English alone, as the other one-off commands print theirs.
 */

export type NoticeArgs = { schools: string[]; all: boolean; database: string | null; dry: boolean; unknown: string[] };

/** The command's flags: --school <id> (again for more), --all, --database <name>, --dry. Anything else is kept as unknown. */
export function parseNoticeArgs(argv: string[]): NoticeArgs {
  const args: NoticeArgs = { schools: [], all: false, database: null, dry: false, unknown: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]!;
    const value = argv[i + 1];
    const hasValue = value !== undefined && !value.startsWith("--");
    if (flag === "--school" && hasValue) args.schools.push(argv[(i += 1)]!);
    else if (flag === "--database" && hasValue) args.database = argv[(i += 1)]!;
    else if (flag === "--all") args.all = true;
    else if (flag === "--dry") args.dry = true;
    else args.unknown.push(flag);
  }
  return args;
}

/** What the command prints, each line in its own words. */
export const NOTICE_LINES = {
  first: (database: string) => `premium:ended-notice — database ${database}`,
  nameThem: () => "Name the schools with --school <id> (one or more), or every school with --all --database <name>. Nothing was told.",
  allNeedsDatabase: () => "--all needs --database <name>, the database you mean to tell. Nothing was told.",
  otherDatabase: (given: string, current: string) => `--database names ${given}, but this connection reads ${current}. Nothing was told.`,
  allHereLocal: (database: string) => `${database} answers as a local database: --all is refused here; name its test schools with --school. Nothing was told.`,
  notATestSchool: (school: string, database: string) => `${school} is not a test school, and ${database} answers as a local database. Nothing was told.`,
  noSuchSchool: (id: string) => `${id}: no such school, or one removed. Nothing was told.`,
  dryWould: (school: string, people: number) => `--dry: ${school} would be told (${people} people).`,
  dryNothing: () => "--dry: nothing was written.",
  told: (school: string, people: number, failed: number) => `${school}: told ${people} people; ${failed} notices failed.`,
  toldBefore: (school: string, day: string) => `${school}: told before, on ${day}; nobody told.`,
  end: (schools: number, people: number, failed: number, already: number) => `${schools} schools told, ${people} people, ${failed} notices failed; ${already} told before.`,
  someFailed: () => "Some notices failed. Each school named above with failed notices is marked told and is not told again: tell its office and head by hand.",
};

export type NoticeVerdict = { ok: true; scope: "all" | "named" } | { ok: false; line: string };

/**
 * What the command may do here, before it reads a school: given the flags, the database this connection reads
 * (current_database()) and whether that database answers as local (local-db-guard.mjs's localDatabaseVerdict). Every school
 * needs --all with --database naming this connection's database, and never one that answers as local; named schools need
 * no --database, but one given must be this connection's.
 */
export function noticeVerdict(args: NoticeArgs, database: { name: string; local: boolean }): NoticeVerdict {
  // One of the two ways, and only one: named schools, or every school.
  const named = args.schools.length > 0;
  if (args.unknown.length > 0 || (args.all && named) || (!args.all && !named)) return { ok: false, line: NOTICE_LINES.nameThem() };
  if (args.all && args.database === null) return { ok: false, line: NOTICE_LINES.allNeedsDatabase() };
  if (args.database !== null && args.database !== database.name) return { ok: false, line: NOTICE_LINES.otherDatabase(args.database, database.name) };
  if (args.all && database.local) return { ok: false, line: NOTICE_LINES.allHereLocal(database.name) };
  return { ok: true, scope: args.all ? "all" : "named" };
}

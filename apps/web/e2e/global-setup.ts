import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { config } from "dotenv";
import { dutiesForRole, PLATFORM_FEATURES } from "@edulink/contracts";
import { missingActor } from "./expected-actor";
import { HARNESS_EXAM_NAME } from "./harness-exam";
import { refuseUnlessLocalDatabaseAt } from "./local-database";

/**
 * Sessions for one actor per role on ZZ Northgate, written to e2e/.sessions.json.
 * Minted, not signed in: the login form is exercised by its own suite, and
 * no password is typed here. Every session carries userAgent "e2e" and a
 * six-hour expiry; global-teardown.ts removes them after the run.
 */
export type Actor = {
  role: string;
  cookie: string;
  email?: string;
  classId?: string;
  slotId?: string;
  pupilId?: string;
  askedAboutPupilId?: string;
  /** The modules the actor's school has on (SchoolModule rows), so the axe walk opens only the entries the menu shows. Absent for an actor with no school. */
  modules?: string[];
  /** A FACULTY's or HOD's duties (5 Oct 2026), so the axe walk opens only the duty entries the menu shows. */
  duties?: string[];
  /** The college's streams (5 Oct 2026): an entry for other streams (the practical record at a law college) is hidden. */
  streams?: string[];
  /**
   * The institution kinds the actor's menu reads (signed-in-shell.tsx; 15 Nov 2026): a guardian's children's schools',
   * anyone else's own school's. An entry for other kinds (the school's exams at a college) is hidden, and its page
   * answers not-found there, so the axe walk leaves it out as the menu does.
   */
  kinds?: string[];
};
export type Sessions = Record<string, Actor>;

config({ path: ".env" });
const databaseUrl = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
const db = new PrismaClient({ datasourceUrl: databaseUrl });

async function mint(userId: string, role: string | null, schoolId: string | null): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.session.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      activeSchoolId: schoolId,
      activeRole: role,
      userAgent: "e2e",
      // Six hours, not one: the axe walk alone is past 90 minutes on the runner (run 41376053419, 2 November
      // 2026, where every page after the hour was sent to /login); the teardown removes them whatever the clock.
      expiresAt: new Date(Date.now() + 6 * 3_600_000),
    },
  });
  return `edulink_session=${token}`;
}

export default async function globalSetup() {
  // A database on this machine only (TA-263): the run deletes sessions and switches every platform feature on,
  // and a fly proxy or an exported production URL is "localhost" too. CI's service container passes on the runner.
  // Asked through the guard's command with the URL `db` writes to (e2e/local-database.ts): Playwright cannot import the .mjs.
  refuseUnlessLocalDatabaseAt(databaseUrl, "the Playwright suites' set-up");
  // Only the stale ones (TA-465): a run beside this one keeps its live sessions; global-teardown.ts removes this run's.
  await db.session.deleteMany({ where: { userAgent: "e2e", expiresAt: { lt: new Date() } } });
  const school = await db.school.findUnique({ where: { slug: "zz-northgate-school" } });
  if (!school) throw new Error("ZZ Northgate missing — run npm run zz:fixtures");

  const byEmail = async (email: string) => (await db.user.findUniqueOrThrow({ where: { email }, select: { id: true } })).id;
  const sessions: Sessions = {};

  sessions.ADMIN = { role: "ADMIN", email: "zz.admin@zz.test", cookie: await mint(await byEmail("zz.admin@zz.test"), "ADMIN", school.id) };
  sessions.PRINCIPAL = { role: "PRINCIPAL", cookie: await mint(await byEmail("zz.principal@zz.test"), "PRINCIPAL", school.id) };

  // A lead teacher of a class with pupils, and an exam slot for that grade —
  // made here if the fixture has none (a fresh CI database has none), ZZ-named
  // and find-or-create so a second run reuses it. One actor who can open both
  // the register and the marks sheet. global-teardown.ts removes it after the
  // run (QA-73), so the fixture teacher's home does not carry it afterwards.
  const lead = await db.classTeacher.findFirstOrThrow({
    where: { schoolId: school.id, role: "LEAD", class: { archivedAt: null, gradeLevel: { not: null }, enrollments: { some: { status: "ACTIVE" } } } },
    include: { teacher: { select: { userId: true, user: { select: { email: true } } } }, class: { select: { id: true, gradeLevel: true } } },
    orderBy: { class: { name: "asc" } },
  });
  const gradeLevel = lead.class.gradeLevel!;
  const series =
    (await db.examSeries.findFirst({ where: { schoolId: school.id, name: HARNESS_EXAM_NAME, gradeLevel }, select: { id: true } })) ??
    (await db.examSeries.create({ data: { schoolId: school.id, name: HARNESS_EXAM_NAME, gradeLevel }, select: { id: true } }));
  const slot =
    (await db.examSlot.findFirst({ where: { seriesId: series.id }, select: { id: true } })) ??
    (await db.examSlot.create({ data: { schoolId: school.id, seriesId: series.id, subject: "Mathematics", dateKey: "2026-09-01", pointsMilli: 50_000 }, select: { id: true } }));
  // The series' term, as exams.ts derives it (syncSeriesTerm): the term its earliest paper falls in. Written straight to
  // the database, the series had none, and data:audit's exam-sitting check failed after every Playwright run (W-15).
  const earliest = await db.examSlot.findFirst({ where: { seriesId: series.id }, orderBy: [{ dateKey: "asc" }, { position: "asc" }], select: { dateKey: true } });
  const at = earliest ? new Date(`${earliest.dateKey}T00:00:00.000Z`) : null;
  const term = at ? await db.term.findFirst({ where: { schoolId: school.id, startDate: { lte: at }, endDate: { gte: at } }, select: { id: true } }) : null;
  await db.examSeries.update({ where: { id: series.id }, data: { termId: term?.id ?? null } });
  sessions.TEACHER = { role: "TEACHER", email: lead.teacher.user.email ?? undefined, cookie: await mint(lead.teacher.userId, "TEACHER", school.id), classId: lead.class.id, slotId: slot.id };

  // A NAMED pupil and that pupil's own parent, as the API sweep signs in (bc8e649). "The first active pupil" and
  // "the first guardianship" had no order, so each run could be a different child and a screenshot of their
  // page a different page. The lowest id where a database has no such pupil.
  const pupil =
    (await db.membership.findFirst({ where: { schoolId: school.id, role: "STUDENT", status: "ACTIVE", leftAt: null, user: { email: "zz.pupil01@zz.test" } }, select: { id: true, userId: true, user: { select: { email: true } } } })) ??
    (await db.membership.findFirstOrThrow({ where: { schoolId: school.id, role: "STUDENT", status: "ACTIVE", leftAt: null }, orderBy: { id: "asc" }, select: { id: true, userId: true, user: { select: { email: true } } } }));
  sessions.STUDENT = { role: "STUDENT", email: pupil.user.email ?? undefined, cookie: await mint(pupil.userId, "STUDENT", school.id), pupilId: pupil.id };

  const guardian =
    (await db.guardianship.findFirst({ where: { studentMembershipId: pupil.id, status: "ACTIVE", relation: { not: "SCHOOL" } }, orderBy: { id: "asc" }, select: { parentUserId: true, parent: { select: { email: true } } } })) ??
    (await db.guardianship.findFirstOrThrow({ where: { studentSchoolId: school.id, status: "ACTIVE" }, orderBy: { id: "asc" }, select: { parentUserId: true, parent: { select: { email: true } } } }));
  sessions.PARENT = { role: "PARENT", email: guardian.parent.email ?? undefined, cookie: await mint(guardian.parentUserId, "PARENT", null), pupilId: pupil.id };

  // The pupil a family's ask to change the record waits on (zz-fixtures.ts `buildRecordChanges`): the page where the office decides.
  const waiting = await db.recordChangeRequest.findFirst({ where: { schoolId: school.id, id: "zz-fixture-record-change-waiting", status: "PENDING" }, select: { studentMembershipId: true } });
  sessions.ADMIN.pupilId = pupil.id;
  sessions.ADMIN.askedAboutPupilId = waiting?.studentMembershipId;
  sessions.PRINCIPAL.askedAboutPupilId = waiting?.studentMembershipId;

  // The first ZZ expert by address, zz.expert1, as zz:token signs in: published and checked. With no order the pick was the database's own, and one
  // that gave zz.expert4, still under review, left gig-sessions.spec.ts no form to fill on /expert/sessions.
  const expert = await db.expertProfile.findFirst({ where: { user: { email: { endsWith: "@zz.test" } } }, orderBy: { user: { email: "asc" } }, select: { userId: true } });
  if (expert) sessions.EXPERT = { role: "EXPERT", cookie: await mint(expert.userId, "EXPERT", null) };

  // The module roles (3 Oct 2026), each a Northgate membership (zz-fixtures.ts buildModuleRoles), so the axe walk opens their homes.
  for (const [role, email] of [["DRIVER", "zz.driver01@zz.test"], ["LIBRARIAN", "zz.librarian@zz.test"], ["WARDEN", "zz.warden@zz.test"], ["ALUMNUS", "zz.alumni01@zz.test"]] as const) {
    const member = await db.membership.findFirst({ where: { schoolId: school.id, role, status: "ACTIVE", leftAt: null, user: { email } }, select: { userId: true } });
    // TA-460: a role the fixture should hold and does not stops the set-up under CI, rather than leaving the walk.
    if (member) sessions[role] = { role, email, cookie: await mint(member.userId, role, school.id) };
    else missingActor(role);
  }

  // The college's six staff roles (4 Oct 2026) at ZZ Vidya College, and the recruiter with no school (zz-college.ts), so the axe walk opens their homes.
  const vidya = await db.school.findUnique({ where: { slug: "zz-vidya-college" }, select: { id: true } });
  if (vidya) {
    for (const [role, email] of [["FACULTY", "zz.faculty01@zz.test"], ["HOD", "zz.hod01@zz.test"], ["EXAM_CONTROLLER", "zz.examctrl@zz.test"], ["IQAC", "zz.iqac@zz.test"], ["TPO", "zz.tpo@zz.test"], ["ACCOUNTS", "zz.accounts@zz.test"]] as const) {
      const member = await db.membership.findFirst({ where: { schoolId: vidya.id, role, status: "ACTIVE", leftAt: null, user: { email } }, select: { userId: true } });
      if (member) sessions[role] = { role, email, cookie: await mint(member.userId, role, vidya.id) };
      else missingActor(role);
    }
  } else missingActor("ZZ Vidya College (FACULTY, HOD, EXAM_CONTROLLER, IQAC, TPO, ACCOUNTS, COLLEGE_ADMIN, COLLEGE_PRINCIPAL, COLLEGE_STUDENT)");
  // The college's office, head and a student at ZZ Vidya (B-21): the walk of 4 October found the college pages' sideways
  // scroll, unfocusable tables and squeezed inputs because no gate opened them as these three. Keyed apart from the school's
  // ADMIN, PRINCIPAL and STUDENT; `role` is the real role, whose NAV they walk.
  if (vidya) {
    for (const [key, role, email] of [["COLLEGE_ADMIN", "ADMIN", "zz.cadmin@zz.test"], ["COLLEGE_PRINCIPAL", "PRINCIPAL", "zz.cprincipal@zz.test"], ["COLLEGE_STUDENT", "STUDENT", "zz.cstudent02@zz.test"]] as const) {
      const member = await db.membership.findFirst({ where: { schoolId: vidya.id, role, status: "ACTIVE", leftAt: null, user: { email } }, select: { userId: true } });
      if (member) sessions[key] = { role, email, cookie: await mint(member.userId, role, vidya.id) };
      else missingActor(key);
    }
  }
  const recruiter = await db.recruiterProfile.findFirst({ where: { user: { email: "zz.recruiter01@zz.test" }, disabledAt: null }, select: { userId: true } });
  if (recruiter) sessions.RECRUITER = { role: "RECRUITER", email: "zz.recruiter01@zz.test", cookie: await mint(recruiter.userId, "RECRUITER", null) };

  // The content team and the operator: the fixture's flagged accounts, with no school and no role, as they really sign in.
  const platform = async (key: string, email: string) => {
    const user = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (user) sessions[key] = { role: key, email, cookie: await mint(user.id, null, null) };
  };
  await platform("APPADMIN", "zz.appadmin@zz.test");
  await platform("OPERATOR", "zz.operator@zz.test");

  // Each school actor's modules, read once: Northgate's for the school's, Vidya's for the college's.
  const modulesOf = new Map<string, string[]>();
  // A guardian's kinds are the children's schools', as institutionKindsForFamily reads them (src/lib/family-child.ts,
  // which this file cannot import: it is server-only).
  const familyKinds = async (parentUserId: string) => {
    const links = await db.guardianship.findMany({ where: { parentUserId, status: "ACTIVE" }, select: { studentSchoolId: true } });
    const schools = await db.school.findMany({ where: { id: { in: [...new Set(links.map((l) => l.studentSchoolId))] } }, select: { kind: true } });
    return [...new Set(schools.map((s) => s.kind))];
  };
  for (const actor of Object.values(sessions)) {
    const session = await db.session.findFirst({ where: { tokenHash: createHash("sha256").update(actor.cookie.split("=")[1]!).digest("hex") }, select: { activeSchoolId: true, activeRole: true, userId: true } });
    if (session?.activeRole === "PARENT") actor.kinds = await familyKinds(session.userId);
    const schoolId = session?.activeSchoolId;
    if (!schoolId) continue;
    if (!modulesOf.has(schoolId)) modulesOf.set(schoolId, (await db.schoolModule.findMany({ where: { schoolId }, select: { module: true } })).map((m) => m.module));
    actor.modules = modulesOf.get(schoolId);
    // The streams and the duties (5 Oct 2026): the shell hides another stream's entries and a duty the person does not hold.
    const school = await db.school.findUnique({ where: { id: schoolId }, select: { streamsJson: true, kind: true } });
    actor.streams = JSON.parse(school?.streamsJson ?? "[]") as string[];
    if (session.activeRole !== "PARENT") actor.kinds = school?.kind ? [school.kind] : [];
    if (session.activeRole) {
      const membership = await db.membership.findFirst({ where: { userId: session.userId, schoolId, role: session.activeRole, status: "ACTIVE", leftAt: null }, select: { dutiesJson: true } });
      // As the session reads them (owner-batch-item9): a college teacher's duties, an admin's office duties (the head's
      // pages, or every admin's while the school has no head).
      const head = (await db.membership.count({ where: { schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null } })) > 0;
      actor.duties = dutiesForRole(session.activeRole, membership?.dutiesJson, head);
    }
  }

  writeFileSync(join(__dirname, ".sessions.json"), JSON.stringify(sessions, null, 2));

  // THE PLATFORM'S FEATURE SWITCHES (2 November 2026). Since 15 October every platform feature is off until the
  // operator turns it on (lib/platform-features.ts), and the expert, mentoring, vacancy and session pages answer
  // 404 FEATURE_OFF while it is; CI's first run after that month found the axe walk and gig-sessions.spec.ts
  // refusing on exactly those pages. The sweeps take `--features=on`; this run does the same unless E2E_FEATURES=off:
  // every feature that is off is switched on here, and global-teardown.ts switches exactly those back off from the
  // list in e2e/.features.json, so a run against the dev database leaves the switches as it found them. The plans
  // are left alone: a plan that is not on sale locks nothing (person-plans.ts planLockFor), and none is on sale here.
  const switched: string[] = [];
  if (process.env.E2E_FEATURES !== "off") {
    const rows = await db.platformFeature.findMany({ select: { code: true, enabled: true } });
    for (const code of PLATFORM_FEATURES) {
      if (rows.find((r) => r.code === code)?.enabled) continue;
      await db.platformFeature.upsert({ where: { code }, create: { code, enabled: true }, update: { enabled: true } });
      switched.push(code);
    }
    if (switched.length) console.log(`e2e: switched on for this run: ${switched.join(", ")}`);
  }
  writeFileSync(join(__dirname, ".features.json"), JSON.stringify(switched));
  await db.$disconnect();
}

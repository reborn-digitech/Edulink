/**
 * Route sweep. Mints a real session row per role, then requests every route the
 * navigation offers AS a signed-in user of the role that owns it.
 *
 * Asserts 200 specifically. "200 or a redirect" is what previously let a 404 and
 * a five-commit-old 500 through — a redirect to /login is a route that never
 * rendered, not a route that works.
 *
 * Run: tsx --tsconfig scripts/tsconfig.json scripts/sweep.ts
 *   npm run sweep -- --features=on   with every platform feature switched on for the run, as the ZZ operator, and
 *                                    back off at its end (audited both ways); add --plans=on to make the three plans
 *                                    active the same way, so a locked page's plan card is swept
 *
 * FEATURES AND PLANS (16 Oct 2026, scripts/sweep-features.ts): the run reads the platform's feature switches, the
 * active plans and the live entitlements first. A page under a feature's layout carries the app's not-found boundary
 * for a signed-in person while the feature is off — whatever the page itself would have said — and the plan card
 * (`data-testid="plan-card"`) in place of the page while it is on and locked behind a plan the person lacks. A menu
 * entry the shell hides for an off feature is not "shown"; typed in, it is the app's 404. `check` applies this to every
 * line, so the expectations below are written for the features ON.
 */
import { streamedStatus } from "./streamed-status";
import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { config } from "dotenv";
import { isLimitedRole, ROLE_HOME, type Role } from "@/lib/constants";
import { dutiesForRole, MODULE_OF_ROLE } from "@edulink/contracts";
import { todayKey } from "@/lib/dates";
import { warmPlan, warmUp } from "./sweep-warm";
import { accessFor, describeGateState, featurePageOf, gateFlags, pageGate, readGateState, runSwitches, type GateState } from "./sweep-features";
import { navWalkPlan } from "./sweep-nav";
import { request as httpRequest } from "node:http";

config();

const BASE = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_ADMIN_URL });

/** `role` and `userId` (16 Oct 2026) are what the feature gate and the plans judge a page by (sweep-features.ts). */
type Actor = { label: string; cookie: string; sessionId: string; role: string | null; userId: string | null; schoolId: string | null };

async function mint(email: string, role: string | null, schoolId: string | null, label: string): Promise<Actor> {
  const user = await db.user.findUnique({ where: { email } });
  if (!user) throw new Error(`no such user: ${email}`);
  touched.add(user.id);
  const token = randomBytes(32).toString("base64url");
  const session = await db.session.create({
    data: {
      userId: user.id,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      activeSchoolId: schoolId,
      activeRole: role,
      userAgent: "sweep",
      // 24h, not 1h: a cold dev server compiling every route on first hit has
      // pushed a full run past the hour, at which point every remaining check
      // "failed" as 307 → /login — the harness outliving its own sessions.
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  minted.push(session.id);
  return { label, cookie: `edulink_session=${token}; __Host-edulink_session=${token}`, sessionId: session.id, role, userId: user.id, schoolId };
}

/**
 * RETRIES TRANSPORT FAILURES, NEVER STATUSES. `next dev` recycles keep-alive
 * sockets while it compiles on demand, so a long sequential sweep sees
 * "other side closed" mid-run — a fact about the socket, not the route. A GET
 * is safe to reissue; a 500 is a result and is still reported first time.
 */
async function hit(actor: Actor | null, path: string): Promise<{ status: number; body: string; loc: string | null }> {
  for (let attempt = 1; ; attempt++) {
    try {
      const started = performance.now();
      const res = await fetch(BASE + path, {
        headers: actor ? { cookie: actor.cookie } : {},
        redirect: "manual",
      });
      const body = res.status === 200 ? await res.text() : "";
      // A refusal thrown under a loading boundary streams as a 200 shell with
      // the redirect or not-found digest in the payload; judge what the
      // browser gets (scripts/streamed-status.ts, R-64).
      const seen = streamedStatus(res.status, body, res.headers.get("location"));
      timings.push({ who: actor?.label ?? "anonymous", path, status: seen.status, ms: Math.round(performance.now() - started) });
      return { status: seen.status, body: seen.streamed ? "" : body, loc: seen.loc };
    } catch (error) {
      if (attempt >= 3) {
        // Three refusals of one page: the server, or the page? The health
        // probe says which; a server that has gone ends the run with the
        // page it stopped at (the desktop app stops the dev server on its
        // own now and then), rather than one thrown error per page after.
        await serverStillThere(path);
        throw error;
      }
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

/** Thrown when the health probe fails after a page refused three times: the server is gone, not the page. */
class ServerGone extends Error {
  constructor(public readonly at: string) {
    super(`the server at ${BASE} stopped answering at ${at}`);
  }
}

async function serverStillThere(at: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(BASE + "/api/health", { signal: controller.signal });
    if (res.status === 200) return;
  } catch {
    /* no answer */
  } finally {
    clearTimeout(timer);
  }
  throw new ServerGone(at);
}

/**
 * ⚠ WHAT A BODY CHECK IS ALLOWED TO LOOK FOR: MARKUP, NEVER PROSE.
 *
 * Status alone proves the route rendered, not that the thing worth rendering is
 * on it, so about a dozen checks in this file read the body. They used to read
 * it for an English sentence — and the day the app was translated, every one of
 * them quietly stopped being a fact about the ROUTE and became a fact about the
 * ACTOR'S LANGUAGE.
 *
 * That is not theoretical. `/admin/calendar` looked for "Birthdays" and went red
 * for an admin whose `prefs.locale` was Marathi, with nothing whatsoever wrong
 * with the page. A net that cries about its reader is worse than no net: it
 * teaches you to disbelieve it.
 *
 * SO THE HOOK IS STRUCTURE — an `id` an `aria-labelledby` points at, a `data-`
 * attribute, an `href`, a `type="password"`. All identical in every language,
 * and all load-bearing, so deleting the feature deletes the hook and the check
 * goes red for the right reason.
 *
 * ⚠ WHAT THIS DELIBERATELY GIVES UP, because it should be said rather than
 * discovered: rewording is no longer caught. A page that renders the right
 * regions with the wrong sentences in them passes. That is the correct trade —
 * "the birthdays section is on the staff calendar" is a claim about the route
 * and holds in every language; "the page says Birthdays" never was one.
 *
 * NOT DONE, and rejected on purpose: setting each actor's `prefs.locale` to
 * English before the check. That writes to rows the sweep did not create, which
 * this project treats as destructive whether the write adds, edits, or removes.
 *
 * Fixture names the sweep itself made ("ZZ Sweep Term"), school names, and the
 * Devanagari check that proves the language switcher renders `मराठी` are all
 * fine and stay: none of them is prose the app translates.
 */
const results: { role: string; path: string; status: number; expected: number; ok: boolean; note: string }[] = [];
/** Every page fetch's time, for the slowest twenty at the end (SWEEPS-3). */
const timings: { who: string; path: string; status: number; ms: number }[] = [];

/**
 * Checks this run did NOT make, and why.
 *
 * A check that quietly does nothing is indistinguishable from one that passed,
 * and "217/217" over a role nothing was minted for is a lie the report tells
 * with a straight face. Every `if (!fixture) return` in this file used to end
 * the story there. Now it says so, and the count says how many.
 */
const skipped: string[] = [];
/** When the run began, and whose notices it will have caused: a suspension restored a hundred times had told the teacher a hundred times. */
const startedAt = new Date();
const touched = new Set<string>();
/** The sessions this run minted, deleted by id at the end (TA-465): another sweep's, on the same database, are its own. */
const minted: string[] = [];
function skip(what: string, why: string) {
  skipped.push(`${what} — ${why}`);
}

/** Made for the length of a run and removed in a `finally`. */
const SWEEP_EXPERT_EMAIL = "zz.sweep.expert@edulink.test";

/** The switches, the active plans and the live entitlements, read once at the start of main (sweep-features.ts). */
let gate: GateState = { on: new Set(), activePlans: new Set(), entitled: new Map() };
/** How many lines the feature gate and the plans decided, for the summary. */
const gatedLines = { off: 0, plan: 0 };

async function check(actor: Actor | null, path: string, expected = 200, note = "") {
  // A page under a feature's layout (16 Oct 2026): the app's 404 while the feature is off, whatever the page would
  // have said — the layout answers before the page's own refusal does — and, while it is on and locked behind a plan
  // the person lacks, a 200 that is the plan card and not the page. Signed out is the sign-in's answer as before.
  // A page whose own answer is a redirect may still send the person on before its layout's not-found is drawn (the old
  // /expert/bookings/<id> spelling redirects before reading anything): with the feature off that redirect, which
  // lands on another page of the same feature, is let stand — the person meets the not-found there.
  const g = actor ? pageGate(path, { role: actor.role, userId: actor.userId, schoolId: actor.schoolId }, gate) : null;
  const alsoOk: number[] = [];
  // Hidden from this person at their school (decision 0012, decision 3) is answered as off: the app's not-found.
  if (g?.state === "off" || g?.state === "hidden") {
    if (expected === 307) alsoOk.push(307);
    expected = 404;
    note = `${note} [feature ${g.feature} ${g.state === "off" ? "off" : "hidden here"}: the app's not-found${alsoOk.length ? ", or the page's own redirect" : ""}]`.trim();
  }
  // A pupil's Practice hidden at their school draws the sets a teacher assigned alone where any is assigned (decision 0012,
  // decision 8): a 200 that is no plan card. The sweep does not read who has sets, so it takes that answer as well.
  const setsAlone = g?.state === "hidden" && featurePageOf(path)?.prefix === "/student/practice";
  if (setsAlone) alsoOk.push(200);
  // A pupil from whom signing up with an expert is hidden at their school reads Mentoring where they have a mentorship
  // or an ask of their own, and meets the app's not-found where they have none (decision 0012, decision 3). The sweep
  // does not read who has one, so it takes the not-found as well.
  if (actor !== null && path.split("?")[0] === "/mentoring" && accessFor(["EXPERT_SESSIONS"], { role: actor.role, userId: actor.userId, schoolId: actor.schoolId }, gate).state === "hidden") alsoOk.push(404);
  const { status, loc, body } = await hit(actor, path);
  // A locked page is the layout's plan card in place of its children: a plain 200 that carries the card. The pages under
  // a plan return nothing while the person lacks it (website-two, 16 Oct 2026), so no not-found marker rides along.
  const planCard = g?.state === "plan" && expected === 200;
  const ok = (status === expected || alsoOk.includes(status)) && (!planCard || (status === 200 && body.includes('data-testid="plan-card"'))) && !(setsAlone && status === 200 && body.includes('data-testid="plan-card"'));
  if (ok && (g?.state === "off" || g?.state === "hidden")) gatedLines.off++;
  if (ok && planCard) gatedLines.plan++;
  if (planCard) note = `${note} [${g.feature} locked: the ${g.plan} plan card]`.trim();
  results.push({
    role: actor?.label ?? "anonymous",
    path,
    status,
    expected,
    ok,
    note: ok ? note : `${note}${loc ? ` → ${loc}` : ""}`.trim(),
  });
}

/**
 * A request with another Host (16 Oct 2026): a school's website is served on its own domain through the middleware's
 * host rewrite (/sites/by-host/<host>), and in development on <slug>.localhost. Node's fetch will not send a Host of
 * its own, so this goes through node:http to the same server.
 */
function hitHost(host: string, path: string, method = "GET"): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  const url = new URL(BASE);
  return new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: url.hostname, port: url.port || 80, path, method, headers: { host } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function checkHost(host: string, path: string, expected: number, note: string, body?: (text: string, headers: Record<string, string | string[] | undefined>) => boolean, method = "GET") {
  const res = await hitHost(host, path, method);
  const ok = res.status === expected && (!body || body(res.body, res.headers));
  results.push({ role: `host ${host}`, path: method === "GET" ? path : `${method} ${path}`, status: res.status, expected, ok, note });
}

/**
 * One person, two schools — built for the length of this check and taken away
 * again, because the seed has nobody in this position and adding one would move
 * every count the other suites assert.
 *
 * It is here rather than in `npm test` because it is invisible from there: the
 * suite connects as the database owner, where the policies do not apply and the
 * bug this catches cannot happen. What it catches is a joined read across
 * schools — the switcher asking for a school row the tenant is not scoped to,
 * which Prisma turns into a 500 rather than a null. The nav shell calls it on
 * every page, so it was a 500 on all of them, not just `/switch`.
 *
 * And the half that matters more: that the widening the switcher needs stays
 * inside the switcher.
 */
/**
 * A paused membership, end to end and through the DATABASE.
 *
 * The unit tests run as the database owner, so they can only show that the app
 * layer refuses. This shows the thing that actually does the revoking: once the
 * status is SUSPENDED, `ownMembershipIn` no longer resolves a tenant, so
 * Postgres itself stops handing that school's rows over. Every page the person
 * could open a moment ago now redirects.
 *
 * Restored at the end, and restored even if a check fails, so a red sweep does
 * not leave a seeded teacher locked out of the demo database.
 */
async function suspension(schoolId: string) {
  // Somebody whose ONLY membership is this one. The seed's first teacher is
  // also an admin of the same school, and pausing one of two memberships proves
  // something much weaker — they simply carry on in the other role, which is
  // correct but is not what this scenario is about.
  const candidates = await db.membership.findMany({
    where: { schoolId, role: "TEACHER", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { id: true, email: true } } },
  });
  let victim: (typeof candidates)[number] | null = null;
  for (const candidate of candidates) {
    const total = await db.membership.count({
      where: { userId: candidate.user.id, status: "ACTIVE", leftAt: null },
    });
    if (total === 1) {
      victim = candidate;
      break;
    }
  }
  if (!victim?.user.email) return;

  const actor = await mint(victim.user.email, "TEACHER", schoolId, "suspended-teacher");

  // Before: an ordinary working day.
  await check(actor, "/teacher", 200, "before pausing, their own school opens");

  try {
    await db.membership.update({
      where: { id: victim.id },
      data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "sweep" },
    });

    // After: the session cookie is still valid and still names the school. What
    // changed is that the school no longer claims them, and that is enough.
    await check(actor, "/teacher", 307, "⚠ a paused teacher is turned away from their own school");
    await check(actor, "/teacher/attendance", 307, "⚠ …including the register");
    await check(actor, "/admin/people", 307, "⚠ …and anything else scoped to it");
    await check(actor, "/suspended", 200, "…and is told why, rather than sent to a join code");

    /**
     * ⚠ AND CAN STILL REACH THEIR OWN ACCOUNT, which is the fix this asserts.
     *
     * This check read 307 for months, with a comment calling it a known
     * limitation: `/account` lived inside the role-gated shell, so a paused
     * member could not reach their own language, password or notification
     * settings. It has moved out. The pages under it never needed a role — they
     * have always been `requireUser` — so this is the layout no longer refusing
     * on behalf of a page that was happy to render.
     */
    await check(actor, "/account", 200, "⚠ …but can still reach their OWN settings");
    await check(actor, "/account/merge", 200, "⚠ …including joining two accounts");
  } finally {
    await db.membership.update({
      where: { id: victim.id },
      data: { status: "ACTIVE", suspendedAt: null, suspendedReason: null },
    });
  }

  await check(actor, "/teacher", 200, "restored, and back in");
}

/**
 * Class staffing, and the register duty that comes out of it.
 *
 * The interesting check is the LAST one: a teacher who is on a class but whose
 * register duty has been withdrawn must be refused by the API, not merely left
 * out of a list. The list is a convenience; the endpoint is the boundary.
 */
/**
 * ⚠ A PUPIL TRANSFERRING FROM ONE SCHOOL TO ANOTHER, END TO END.
 *
 * The claim this feature lives or dies on is a pair that pulls in opposite
 * directions, and neither half can be shown by `npm test` — that suite runs as
 * the database owner with no policies in force, so every read comes back the
 * same whether the policy is right or deleted.
 *
 *   - The child's access to the school they LEFT ends. Not hidden: refused, by
 *     the same tenant set that makes suspension work.
 *   - The school they joined can read what the first school certified, and
 *     nothing else of that school's.
 *
 * `rls:verify` proves both against raw SQL. This proves them through a real
 * signed-in session and a rendered page, which is the other execution context —
 * and this codebase has been caught more than once by a thing that held in one
 * and not the other.
 */
async function transfer(fromSchoolId: string, toSchoolId: string) {
  const pupil = await db.membership.findFirst({
    where: {
      schoolId: fromSchoolId,
      role: "STUDENT",
      status: "ACTIVE",
      leftAt: null,
      user: { email: { not: null } },
    },
    include: { user: { select: { id: true, email: true } } },
  });
  if (!pupil?.user.email) {
    skip("the transfer walk-through", `no pupil with an email at ${fromSchoolId}`);
    return;
  }

  const atOldSchool = await mint(pupil.user.email, "STUDENT", fromSchoolId, "transfer-pupil");
  await check(atOldSchool, "/student", 200, "before leaving, their school opens");

  // The receiving school's admin, who must NOT see the certificate until the
  // child is actually one of theirs.
  const receivingAdmin = await db.membership.findFirst({
    where: { schoolId: toSchoolId, role: "ADMIN", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { email: true } } },
  });

  const record = await db.schoolRecord.create({
    data: {
      schoolId: fromSchoolId,
      studentUserId: pupil.user.id,
      studentMembershipId: pupil.id,
      schoolName: "ZZ Sweep Old School",
      joinedAt: new Date("2024-04-01T00:00:00Z"),
      leftAt: new Date(),
      reason: "TRANSFERRED",
      attendanceMarked: 10,
      attendancePresent: 9,
      reportCardCount: 2,
    },
    select: { id: true },
  });
  await db.membership.update({ where: { id: pupil.id }, data: { leftAt: new Date() } });

  let newMembershipId: string | null = null;
  try {
    // ---- the school they left is closed to them now ----------------------
    //
    // The cookie is unchanged and still names that school. What changed is that
    // the school no longer claims them — the revocation is the database's.
    await check(atOldSchool, "/student", 307, "⚠ after leaving, their old school is closed to them");
    await check(atOldSchool, "/student/assignments", 307, "⚠ …including their marks there");

    // ---- and their new school can read what the old one certified --------
    const joined = await db.membership.create({
      data: { userId: pupil.user.id, schoolId: toSchoolId, role: "STUDENT", status: "ACTIVE" },
    });
    newMembershipId = joined.id;

    const atNewSchool = await mint(pupil.user.email!, "STUDENT", toSchoolId, "transfer-pupil-new");
    const own = await hit(atNewSchool, "/student/profile");
    results.push({
      role: "transfer-pupil-new",
      path: "/student/profile",
      status: own.status,
      expected: 200,
      ok: own.status === 200 && own.body.includes("ZZ Sweep Old School"),
      note: "⚠ the child carries their old school's record to the new one",
    });

    if (receivingAdmin?.user.email) {
      const head = await mint(receivingAdmin.user.email, "ADMIN", toSchoolId, "transfer-new-admin");
      const seen = await hit(head, `/reports/${joined.id}`);
      results.push({
        role: "transfer-new-admin",
        path: "/reports/[new-membership]",
        status: seen.status,
        expected: 200,
        ok: seen.status === 200 && seen.body.includes("ZZ Sweep Old School"),
        note: "⚠ the receiving school reads the certificate the other school wrote",
      });

      // …and nothing else of the old school's. A guessed membership id from
      // the school they left is still a 404, certificate or no certificate.
      await check(
        head,
        `/reports/${pupil.id}`,
        404,
        "⚠ …but not the old school's own page about them",
      );

      // THE DOCUMENT ITSELF. The child opens it from their new school, and since the transfer demo of 6 October 2026
      // (39a2dcc2, school-record.ts certificateFor) so does the office of the school that has the child NOW, the way
      // a family does — the admitting office is who asks for the paper. The office of a school the child is not on
      // the roll of is still refused, as the old school's own page about them is above.
      await check(atNewSchool, `/certificate/${record.id}`, 200, "⚠ the child opens the certificate as a document");
      await check(head, `/certificate/${record.id}`, 200, "…and the receiving office, whose roll the child is on now");
    }
    await check(atOldSchool, `/certificate/${record.id}`, 200, "⚠ …and from the old cookie too: it is theirs, not the school's");
    await check(null, `/certificate/${record.id}`, 307, "signed-out certificate redirects to login");
  } finally {
    if (newMembershipId) await db.membership.deleteMany({ where: { id: newMembershipId } });
    await db.schoolRecord.deleteMany({ where: { id: record.id } });
    await db.membership.update({ where: { id: pupil.id }, data: { leftAt: null } });
  }
}

/**
 * ⚠ A BOOKING WITH AN EXPERT, ON BOTH OF ITS URLS.
 *
 * Neither `/experts/bookings/<id>` nor `/expert/bookings/<id>` had ever been
 * requested by this sweep, and that is where a pupil was found reading their
 * school's conversation with an adult from outside it: `assertBookingAccess`
 * matched on `schoolId` alone, so "may read this booking" meant "belongs to
 * this school". It is fixed and has nineteen library tests — but the library is
 * not what an attacker calls. This asserts the boundary at the ROUTE.
 *
 * BOTH SPELLINGS, because the two pages are one component and one entitlement,
 * and a future split must not quietly authorise one of them differently.
 *
 * `/expert/pending` rides along, because it needs the same thing this function
 * already builds — an expert to be signed in as — and the sweep had never
 * requested it either.
 */
async function expertBooking(
  schoolId: string,
  parent: Actor,
  admin: Actor,
  otherAdmin: Actor,
  student: Actor,
): Promise<void> {
  const EMAIL = "zz.sweep.booked@edulink.test";
  const booker = await db.membership.findFirst({
    where: { schoolId, role: "ADMIN", status: "ACTIVE" },
    select: { id: true },
  });
  if (!booker) return skip("the expert booking", "no admin to book with");

  const expertUser = await db.user.upsert({
    where: { email: EMAIL },
    create: { email: EMAIL, name: "ZZ Sweep Bookable", prefs: "{}", isTestFixture: true },
    update: { isTestFixture: true },
  });
  const profile = await db.expertProfile.upsert({
    where: { userId: expertUser.id },
    create: { userId: expertUser.id, headline: "ZZ bookable", offering: "SESSIONS", publishedAt: new Date() },
    update: { publishedAt: new Date(), offering: "SESSIONS" },
  });
  const startsAt = new Date(Date.now() + 21 * 86_400_000);
  const slot = await db.expertSlot.create({
    data: {
      expertProfileId: profile.id,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 3_600_000),
      bookedAt: new Date(),
    },
  });
  const booking = await db.expertBooking.create({
    data: {
      schoolId,
      expertProfileId: profile.id,
      expertUserId: expertUser.id,
      slotId: slot.id,
      bookedByMembershipId: booker.id,
      topic: "ZZ sweep booking",
      status: "CONFIRMED",
    },
    select: { id: true },
  });

  try {
    const expert = await mint(EMAIL, "EXPERT", null, "booked-expert");

    /**
     * ⚠ A GUARDIAN WITH THE SCHOOL BOUND TO THEIR SESSION, and the ordinary
     * `parent` actor cannot stand in for them.
     *
     * That actor is minted with no school — which is what `resolveContext`
     * gives a guardian on login — so the old tenant-only predicate
     * (`schoolId ?? "__none__"`) never matched and they got a 404 for a reason
     * that had nothing to do with the boundary. It passed while the bug was
     * live. A check that is right for the wrong reason is worth less than no
     * check, because it reads as covered.
     *
     * A session like this one is reachable: `setActiveContext` validates only
     * that a guardianship EXISTS when the role is PARENT, and takes the school
     * id from the switch form, so a guardian can carry one. What stops it being
     * a cross-tenant hole is the database — `resolveRequestTenant` builds a
     * parent's school set from their actual guardianships and ignores the
     * session's claim — which is the layering `tenant-request.ts` describes.
     */
    const guardianInSchool = await mint("parent@example.com", "PARENT", schoolId, "guardian-bound");

    for (const spelling of ["/experts/bookings", "/expert/bookings"]) {
      const path = `${spelling}/${booking.id}`;
      if (spelling === "/expert/bookings") {
        // ONE PAGE NOW. This spelling reads nothing and sends everybody on to
        // the other before any lookup, so every actor sees the same 307 and
        // the boundary is asserted once, on the page that actually renders.
        for (const [actor, note] of [
          [admin, "the school that booked it"],
          [expert, "and the expert it is with"],
          [student, "a pupil is sent on, to be refused there"],
          [guardianInSchool, "a guardian likewise"],
          [parent, "a guardian without a school likewise"],
          [otherAdmin, "another school likewise"],
          [null, "signed out"],
        ] as const) {
          await check(actor, path, 307, `redirects to /experts/bookings — ${note}`);
        }
        continue;
      }
      await check(admin, path, 200, "the school that booked it");
      await check(expert, path, 200, "and the expert it is with");
      // ⚠ THE BOUNDARY. Both of these were 200 before it was fixed.
      await check(student, path, 404, "⚠ NOT a pupil at that school");
      await check(guardianInSchool, path, 404, "⚠ nor a guardian, even with the school bound");
      await check(parent, path, 404, "nor a guardian without one");
      await check(otherAdmin, path, 404, "nor another school");
      await check(null, path, 307, "signed out");
    }

    await check(expert, "/expert/pending", 200, "an expert waiting to be reviewed");
  } finally {
    await db.expertMessage.deleteMany({ where: { bookingId: booking.id } });
    await db.expertBooking.deleteMany({ where: { id: booking.id } });
    await db.expertSlot.deleteMany({ where: { expertProfileId: profile.id } });
    await db.expertProfile.deleteMany({ where: { userId: expertUser.id } });
    await db.notification.deleteMany({ where: { userId: expertUser.id } });
    await db.session.deleteMany({ where: { userId: expertUser.id } });
    await db.user.deleteMany({ where: { id: expertUser.id } });
  }
}

/**
 * ⚠ SERVING A STORED FILE, which nothing automated has ever requested.
 *
 * This file's own header says every refusal is a 404 rather than a 403, because
 * a distinguishable error confirms the file exists. The README and §13 of the
 * checklist both claim another school's file 404s "even for an admin", and
 * until now **nothing asserted it**: `tests/uploads.test.ts` exercises the
 * storage library, not the route.
 *
 * ⚠ IT WRITES REAL BYTES, and that is the point rather than thoroughness for
 * its own sake. A fabricated id 404s for EVERYBODY — authorised or not — because
 * `readStoredFile` returns null, so a test using one would pass for the wrong
 * reason and keep passing with the authorisation removed. The 200 is what makes
 * the 404s mean something.
 *
 * THE PATH SCHEME IS DUPLICATED FROM `storage.ts` ON PURPOSE. That module is
 * `server-only` and cannot be imported into a plain Node script; the layout it
 * mirrors is `<STORAGE_DIR>/<first two chars>/<fileId>`, and if it ever changes
 * this check fails loudly by returning 404 where it expects 200, which is the
 * failure mode to want.
 */
async function storedFile(
  schoolId: string,
  admin: Actor,
  teacher: Actor,
  otherAdmin: Actor,
): Promise<void> {
  /**
   * ⚠ AN ASSIGNMENT THE SWEEP'S TEACHER DOES NOT TEACH, chosen deliberately.
   *
   * The first version took any assignment in the school and expected the
   * teacher to read it — and got a 404, because `authorizeFileRead` requires a
   * teacher to teach that assignment's CLASS. Being at the school is not
   * enough. That refusal is worth asserting rather than designing around, so
   * the admin carries the 200 (an admin at the owning school is allowed
   * unconditionally, which is exactly the claim the README makes) and the
   * teacher becomes a negative.
   */
  const tom = await db.user.findUnique({
    where: { email: "tom@riverside.school" },
    select: { id: true },
  });
  const hisClasses = tom
    ? (
        await db.classTeacher.findMany({
          where: { schoolId, teacher: { userId: tom.id } },
          select: { classId: true },
        })
      ).map((row) => row.classId)
    : [];

  const assignment = await db.assignment.findFirst({
    where: { schoolId, attachments: "[]", classId: { notIn: hisClasses } },
    select: { id: true, attachments: true },
  });
  if (!assignment) return skip("the file route", "no assignment outside the teacher's classes");
  // With a bucket configured the layout below is not where the app reads from;
  // the S3 suite covers that path, and this check keeps proving the disk one.
  if (process.env.STORAGE_BUCKET?.trim()) return skip("the file route", "uploads go to a bucket here; the storage-s3 suite covers that path");

  // A 1×1 PNG, small enough to inline and real enough to sniff as an image.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const fileId = `${randomUUID()}.png`;
  const root = resolve(process.cwd(), process.env.STORAGE_DIR ?? "./storage");
  const dir = join(root, fileId.slice(0, 2));
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, fileId), png);

  await db.assignment.update({
    where: { id: assignment.id },
    data: {
      attachments: JSON.stringify([
        { fileId, name: "zz-sweep.png", size: png.byteLength, mime: "image/png" },
      ]),
    },
  });

  try {
    const path = `/api/files/${fileId}`;
    /**
     * The 200 first: every 404 below is only evidence if this one works.
     *
     * ⚠ WHICH LAYER REFUSES WHICH, established by mutation rather than assumed.
     * Neutering the cross-school branch of `authorizeFileRead` does NOT turn
     * the other school's 404 green — ROW-LEVEL SECURITY has already hidden the
     * assignment, so that branch never runs and is defence in depth behind the
     * database. Neutering the teacher-teaches-this-class check DOES turn its
     * check red, because that refusal happens inside one school where RLS
     * cannot help. The teacher line is the one carrying its own weight here.
     */
    await check(admin, path, 200, "⚠ an admin at the owning school reads it");
    await check(teacher, path, 404, "⚠ …but NOT a teacher of a different class");
    await check(otherAdmin, path, 404, "⚠ …and not ANOTHER SCHOOL'S ADMIN");
    await check(null, path, 404, "⚠ …nor anybody signed out — 404, never 401");
    await check(teacher, `/api/files/${randomUUID()}.png`, 404, "an id that names nothing");
    // Traversal, since the id becomes a path segment.
    await check(teacher, "/api/files/..%2F..%2Fpackage.json", 404, "⚠ …and no way out of the folder");
  } finally {
    await db.assignment.update({
      where: { id: assignment.id },
      data: { attachments: assignment.attachments },
    });
    await rm(join(dir, fileId), { force: true });
  }
}

/**
 * ⚠ OPENING A MENTORING THREAD, WHICH THIS SWEEP HAD NEVER ONCE DONE.
 *
 * It visited `/mentoring` for four roles and stopped there — and that gap is
 * precisely how six notifications came to point at `/parent/mentoring/…`,
 * `/expert/mentoring/…` and `/student/margdarshak/…`, none of which have ever
 * been routes. Nearly 7,400 stored notifications carried a link to a 404.
 *
 * The sweep could not have caught it by walking navigation, because nothing in
 * the navigation ever mentions those URLs — they exist only inside a
 * notification. What it CAN do is prove the one real thread route serves every
 * reader `readerOf` grants, which is what makes collapsing all six onto it
 * correct rather than merely tidy.
 *
 * FOUR READERS, THREE OUTCOMES. The expert and the child are in the
 * conversation; the guardian and the school read it and cannot write. A pupil
 * from another family gets a 404 — the same 404 as an id that never existed,
 * because "that is not your thread" answers a question nobody asking it is
 * entitled to have answered.
 *
 * Everything here is made for the length of the check and removed in the
 * `finally`, including on the failure path.
 */
async function mentorshipThread(
  schoolId: string,
  parent: Actor,
  admin: Actor,
  otherAdmin: Actor,
): Promise<void> {
  const child = await db.guardianship.findFirst({
    where: { parent: { email: "parent@example.com" }, status: "ACTIVE", studentSchoolId: schoolId },
    select: { studentMembershipId: true },
  });
  if (!child) return skip("the mentoring thread", "no guardian-linked pupil to mentor");

  const expertUser = await db.user.upsert({
    where: { email: "zz.sweep.mentor@edulink.test" },
    create: { email: "zz.sweep.mentor@edulink.test", name: "ZZ Sweep Mentor", prefs: "{}", isTestFixture: true },
    update: { isTestFixture: true },
  });
  const profile = await db.expertProfile.upsert({
    where: { userId: expertUser.id },
    create: { userId: expertUser.id, headline: "ZZ Sweep mentor", publishedAt: new Date() },
    update: { publishedAt: new Date() },
  });

  // ACTIVE and consented: the state a notification actually links to. A
  // PENDING_CONSENT thread would 200 as well and would not prove the same thing.
  const thread = await db.mentorThread.create({
    data: {
      schoolId,
      expertProfileId: profile.id,
      expertUserId: expertUser.id,
      studentMembershipId: child.studentMembershipId,
      purpose: "ZZ sweep mentorship",
      status: "ACTIVE",
      parentConsentAt: new Date(),
    },
    select: { id: true },
  });

  try {
    const path = `/mentoring/${thread.id}`;

    // THE EXPERT. No membership and no school on their session — their tenant
    // access is derived from this very thread, so a 200 here also proves that
    // derivation still works.
    const mentor = await mint("zz.sweep.mentor@edulink.test", "EXPERT", null, "mentor");
    await check(mentor, path, 200, "⚠ the expert opens the thread a notification links to");

    // THE CHILD, whose notification says "your mentor sent you a message".
    const pupil = await db.membership.findUniqueOrThrow({
      where: { id: child.studentMembershipId },
      include: { user: { select: { email: true } } },
    });
    if (pupil.user.email) {
      const kid = await mint(pupil.user.email, "STUDENT", schoolId, "mentored-pupil");
      await check(kid, path, 200, "⚠ …and so does the child");
    }

    // THE GUARDIAN — the reader with the most notifications pointing here, and
    // the one whose links were dead: 6,826 of the 7,351 said /parent/mentoring/.
    await check(parent, path, 200, "⚠ …and the guardian, whose link was the broken one");

    // THE SCHOOL, which may always read.
    await check(admin, path, 200, "⚠ …and their school, which is never optional");

    // AND NOBODY ELSE.
    await check(otherAdmin, path, 404, "⚠ …but not another school");
    const stranger = await db.membership.findFirst({
      where: {
        schoolId,
        role: "STUDENT",
        status: "ACTIVE",
        id: { not: child.studentMembershipId },
      },
      include: { user: { select: { email: true } } },
    });
    if (stranger?.user.email) {
      const classmate = await mint(stranger.user.email, "STUDENT", schoolId, "not-mentored");
      await check(classmate, path, 404, "⚠ …nor a classmate who is not in it");
    }
    await check(null, path, 307, "signed out");
  } finally {
    await db.mentorMessage.deleteMany({ where: { threadId: thread.id } });
    await db.mentorThread.deleteMany({ where: { id: thread.id } });
    await db.expertProfile.deleteMany({ where: { userId: expertUser.id } });
    await db.session.deleteMany({ where: { userId: expertUser.id } });
    await db.user.deleteMany({ where: { id: expertUser.id } });
  }
}

/**
 * ⚠ AN ALUMNUS: SIGNED IN, NO SCHOOL, AND THEIR RECORD STILL THERE.
 *
 * The state nothing else in this sweep reaches. A pupil who has left every
 * school on this platform has no ACTIVE membership, so `getSession` hands back
 * no role and no school and the tenant is empty — which is why the record has
 * to be readable from the policies keyed on the PERSON rather than from a
 * bound school. A 200 on `/record` is the only check in this file that
 * exercises that.
 *
 * AND THE OTHER HALF, which matters just as much: the same cookie must open
 * NOTHING ELSE. The record is what they keep; the bulletin, practice and the
 * class pages were the school's, and they end with the membership.
 */
async function alumniRecord(schoolId: string) {
  const klass = await db.class.findFirst({ where: { schoolId }, select: { id: true } });
  if (!klass) {
    skip("the alumni record walk-through", `no class at ${schoolId}`);
    return;
  }

  const email = "zz.sweep.alumnus@edulink.test";
  const parentEmail = "zz.sweep.alumni.parent@edulink.test";
  const madeUserIds: string[] = [];

  try {
    const user = await db.user.create({
      data: { email, name: "Sweep Alumnus", preferredName: "Sweep", prefs: "{}", isTestFixture: true },
    });
    madeUserIds.push(user.id);

    // Left, and gone somewhere this platform has never heard of.
    const membership = await db.membership.create({
      data: {
        userId: user.id,
        schoolId,
        role: "STUDENT",
        status: "ACTIVE",
        gradeLevel: "5",
        joinedAt: new Date("2024-04-01T00:00:00Z"),
        leftAt: new Date("2026-03-20T00:00:00Z"),
      },
    });

    const card = await db.reportCard.create({
      data: {
        schoolId,
        classId: klass.id,
        studentMembershipId: membership.id,
        title: "ZZ Sweep Term",
        status: "PUBLISHED",
        publishedAt: new Date(),
        fromDateKey: "2026-01-05",
        toDateKey: "2026-03-01",
        attendancePresent: 9,
        attendanceTotal: 10,
        overallPercentMilli: 84_200,
      },
      select: { id: true },
    });
    await db.reportCardItem.create({
      data: { schoolId, reportCardId: card.id, title: "ZZ Sweep Maths", scoreMilli: 90_000 },
    });
    await db.earnedBadge.create({
      data: {
        schoolId,
        studentMembershipId: membership.id,
        badgeId: "zz-sweep",
        label: "ZZ Sweep Badge",
      },
    });

    // NO ROLE AND NO SCHOOL on the session, which is exactly what a leaver has.
    const alumnus = await mint(email, null, null, "alumnus");

    const page = await hit(alumnus, "/record");
    results.push({
      role: "alumnus",
      path: "/record",
      status: page.status,
      expected: 200,
      ok:
        page.status === 200 &&
        page.body.includes("ZZ Sweep Term") &&
        page.body.includes("ZZ Sweep Badge"),
      note: "⚠ a pupil who has left every school still reads their own record",
    });

    // …AND NOTHING ELSE. Each of these is a school's working surface and each
    // one independently requires a live membership.
    for (const path of ["/student", "/student/practice", "/bulletin", "/student/assignments"]) {
      await check(alumnus, path, 307, "⚠ …and the school's own pages are closed to them");
    }

    /**
     * ⚠ THEIR OWN ACCOUNT IS NOT ONE OF THOSE, and that is the distinction the
     * whole move rests on. A school's working surface needs a school. A
     * person's own settings do not — and an alumnus is the population this
     * created: they left the only school they were at, so they have no role,
     * and they were locked out of their own language, password and sign-out.
     */
    await check(alumnus, "/account", 200, "⚠ …but their OWN account is theirs, with no school at all");

    // A guardian follows the same child, across a school the child has left.
    const parent = await db.user.create({
      data: { email: parentEmail, name: "Sweep Alumni Parent", prefs: "{}", isTestFixture: true },
    });
    madeUserIds.push(parent.id);
    await db.guardianship.create({
      data: {
        parentUserId: parent.id,
        studentMembershipId: membership.id,
        studentSchoolId: schoolId,
        relation: "PARENT",
        status: "ACTIVE",
      },
    });

    const guardian = await mint(parentEmail, null, null, "alumni-parent");
    const childPage = await hit(guardian, `/record/${user.id}`);
    results.push({
      role: "alumni-parent",
      path: "/record/[child]",
      status: childPage.status,
      expected: 200,
      ok: childPage.status === 200 && childPage.body.includes("ZZ Sweep Term"),
      note: "⚠ a guardian follows their child through a school the child has LEFT",
    });

    // A guessed id is a 404, never "that is not your child" — which would
    // answer a question nobody asking it is entitled to have answered.
    const stranger = await db.membership.findFirst({
      where: { schoolId, role: "STUDENT", leftAt: null },
      select: { userId: true },
    });
    if (stranger) {
      await check(
        guardian,
        `/record/${stranger.userId}`,
        404,
        "⚠ …and no other family's child",
      );
      await check(
        alumnus,
        `/record/${stranger.userId}`,
        404,
        "⚠ …nor can a pupil read a classmate's",
      );
    } else {
      skip("the alumni cross-family check", "no other pupil at this school");
    }

    await check(null, "/record", 307, "signed-out record redirects to login");
  } finally {
    if (madeUserIds.length > 0) {
      await db.user.deleteMany({ where: { id: { in: madeUserIds } } });
    }
  }
}

async function staffingAndDuty(schoolId: string) {
  /* THE OLDEST CLASS, NOT ANY CLASS. `findFirst` with no order picked whatever
   * Postgres offered — three runs in a row that was a disposable class some
   * other section (or the unit suite, which shares this database) had just
   * made and was about to delete, and this check failed with a 404 or a
   * bounced session that looked like an app bug. The seed's first class
   * outlives every fixture. */
  const klass = await db.class.findFirst({
    where: { schoolId, archivedAt: null, NOT: { name: { startsWith: "ZZ" } } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!klass) return;

  const adminActor = await mintFor(schoolId, "ADMIN", "staffing-admin");
  if (adminActor) {
    await check(adminActor, `/admin/classes/${klass.id}`, 200, "an admin may staff a class");
  }

  const link = await db.classTeacher.findFirst({
    where: { schoolId, classId: klass.id, canTakeAttendance: true },
    include: { teacher: { include: { user: { select: { email: true } } } } },
  });
  if (!link?.teacher.user.email) return;

  const teacherActor = await mint(link.teacher.user.email, "TEACHER", schoolId, "duty-teacher");
  await check(teacherActor, "/teacher/attendance", 200, "the class teacher reaches the register");
  // Past registers: the class teacher reads their own class back, with a
  // month or without one; a class they are not on is refused with a
  // sentence, not a blank month.
  await check(teacherActor, `/attendance/history?classId=${klass.id}`, 200, "…and reads its past registers");
  await check(teacherActor, `/attendance/history?classId=${klass.id}&month=2026-07`, 200, "…for any month");
  await check(teacherActor, "/attendance/history", 200, "…from the history page itself");
  if (adminActor) {
    await check(adminActor, `/attendance/history?classId=${klass.id}`, 200, "an admin reads any class's past registers");
    await check(adminActor, "/admin/promotion", 200, "…and plans the year-end move");
    await check(adminActor, "/admin/intake", 200, "…and admits pupils from a list");
  }
  await check(teacherActor, "/admin/promotion", 307, "⚠ a teacher does not move the school up");
  await check(teacherActor, "/admin/intake", 307, "⚠ …nor admit pupils");
  if (adminActor) {
    await check(teacherActor, `/admin/classes/${klass.id}`, 307, "…but not the staffing page");
  }

  // Withdraw the duty and prove the WRITE path refuses, not just the list.
  try {
    await db.classTeacher.update({
      where: { id: link.id },
      data: { canTakeAttendance: false },
    });

    // A REAL MARK, not an empty array. The first version of this sent `marks:
    // []`, which zod rejects with 422 before the request reaches the duty check
    // at all — so it was asserting the payload was malformed, not that the
    // permission held. A check that fails for the wrong reason is as useless as
    // one that passes for the wrong reason.
    const pupil = await db.enrollment.findFirst({
      where: { classId: klass.id, status: "ACTIVE" },
      select: { studentMembershipId: true },
    });
    if (!pupil) return;

    const res = await fetch(`${BASE}/api/attendance`, {
      method: "POST",
      headers: { cookie: teacherActor.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        classId: klass.id,
        dateKey: "2020-01-06",
        // `clientId` is REQUIRED by the schema — it is the offline outbox's
        // idempotency key. Omitting it was the second way this check managed to
        // 422 before reaching the permission it exists to test.
        marks: [
          {
            studentMembershipId: pupil.studentMembershipId,
            status: "PRESENT",
            clientId: "sweep-duty-probe-0001",
          },
        ],
      }),
    });
    // 422 means the PAYLOAD was wrong, not the permission — and this check spent
    // three runs reporting that as a failure of the thing it was testing. Named
    // separately so the next person reads the right diagnosis off the line.
    const note =
      res.status === 422
        ? "payload rejected before the permission was reached — fix the probe, not the app"
        : "⚠ a withdrawn register duty is refused by the ENDPOINT, not merely hidden";
    results.push({
      role: teacherActor.label,
      path: "POST /api/attendance",
      status: res.status,
      expected: 403,
      // A 200 here means the duty check is decoration: the page hides the class
      // and the endpoint accepts the write anyway.
      ok: res.status === 403,
      note,
    });
  } finally {
    await db.classTeacher.update({
      where: { id: link.id },
      data: { canTakeAttendance: true },
    });
  }
}

/**
 * ⚠ EVERY LINK THE APP DRAWS, FOLLOWED.
 *
 * THIS IS THE CHECK THE OTHER 160 COULD NOT MAKE. A role-by-role audit turned up
 * eight gaps and six were the same shape: a capability built and authorised
 * correctly, with nothing linking to it — or, worse, a link in the side rail and
 * the ⌘K palette pointing at a route that did not exist. `/expert/profile` was a
 * 404 in both places for months.
 *
 * Nothing caught it, and the reason is structural. The unit suites test
 * functions that exist. The rest of this file tests URLs somebody thought to
 * type into it. A link that goes nowhere is invisible to both — it only shows up
 * when a person clicks it.
 *
 * So this does not take a list. It reads `NAV` and `QUICK_ACTIONS` — the single
 * definition the side rail, the bottom bar, the FAB and the palette all render
 * from — and requests every static href AS the role that is shown it. Add a nav
 * entry for a page you have not built and this fails on the next run.
 *
 * Dynamic hrefs are skipped: there are none today, and one added later would
 * need a real id, which the rest of this file already does per feature.
 */
/**
 * ⚠ THE MENU THE PERSON IS SHOWN, NOT EVERY ENTRY THERE IS (SWEEPS-2 and W-9,
 * 4 Oct 2026). The shell hides an entry whose `module` the school has off
 * (signed-in-shell.tsx: a guardian's by the children's schools), and the gate
 * keeps a module or college role whose OWN module is off to its home
 * (role-gate.ts). The walk used to ask for every entry regardless, and went
 * red twenty times on its own questions — /principal/college for a school's
 * office, a college role's pages at a school — where a real broken link would
 * have hidden among them. Now each walker carries the modules its school has
 * on; a hidden entry is not asked for, and an entry the gate would refuse is
 * said out loud as a skip. The college's roles are walked at ZZ Vidya
 * College, where their pages are, and the module roles at ZZ Northgate,
 * which has their modules on.
 */
/**
 * Menu entries whose page is a redirect by design, for every role shown them. None since website-two (16 Oct 2026):
 * the school website's entry is the editor itself, no longer a redirect to one of the six screens.
 */
const NAV_REDIRECTS: Record<string, number> = {};

type NavWalker = {
  role: Role;
  actor: Actor;
  modulesOn: readonly string[];
  where: string;
  expect?: Record<string, number>;
  also?: string[];
  /** A FACULTY's or HOD's duties (5 Oct 2026): an entry carrying `duty` is shown only to its holder. */
  duties?: readonly string[];
  /** The institution kinds the shell reads for this person (DS-4): the school's own, a guardian's children's schools', none without a school. */
  kinds: readonly string[];
};

async function everyNavLink(walkers: NavWalker[]) {
  for (const w of walkers) {
    const role = w.role;
    // What the shell shows this person, by its own rules (sweep-nav.ts). An entry it drops while its platform feature is
    // off (nav.ts hiddenByFeature) is not shown; typed in, its page is the app's 404 — asked below, so a hidden entry
    // whose page still opens is caught (16 Oct 2026). An entry it drops for the institution's kind (nav.ts hiddenByKind:
    // the school's exams, syllabus, substitutions and admissions at a college) is not asked as a link the person is shown
    // (E2 of the CI triage of 15 November 2026: /admin/admissions at ZZ Vidya College, which TA-269's layout answers
    // with the 404); each is asked typed in below, at the answer written down for it.
    const plan = navWalkPlan(role, { modulesOn: w.modulesOn, duties: w.duties, featuresOn: [...gate.on], kinds: w.kinds, also: w.also });
    // The head's pages an admin does not hold (owner-batch-item9): hidden from the menu and the palette, and typed in, the app's 404.
    for (const href of plan.headless) await check(w.actor, href, 404, `${role} at ${w.where} does not hold the head's pages: the menu hides this, and typed in it is the app's 404`);
    // A limited role whose own module is off keeps its home, the notices and the person's own pages (role-gate.ts modulePagePermitted).
    const own = isLimitedRole(role) ? (MODULE_OF_ROLE as Partial<Record<string, string>>)[role] : undefined;
    const ownOff = own !== undefined && !w.modulesOn.includes(own);
    const home = ROLE_HOME[role];
    const keptWhenOff = (href: string) => href === home || href.startsWith(`${home}/`) || href.startsWith("/notifications") || href.startsWith("/account");

    for (const href of plan.featureOff) {
      if (ownOff && !keptWhenOff(href)) continue;
      await check(w.actor, href, 404, `${role}'s menu hides this while its feature is off at ${w.where}; typed in, the app's 404`);
    }
    // A page the shell hides by kind that still opens by address (sweep-nav.ts OPEN_WHEN_HIDDEN_BY_KIND, empty since the
    // owner's word of 15 November 2026): asked typed in at 200, the page rendered and not a redirect.
    for (const href of plan.typedIn) {
      if (ownOff && !keptWhenOff(href)) continue;
      await check(w.actor, href, 200, `${role} is not shown this page at ${w.where} (hidden by kind), and typed in it still opens`);
    }
    // Every other page the shell hides by kind: typed in, the app's 404, as a feature's hidden page is: the admissions at a
    // college (TA-269, 3ccf78f4) and, since the owner's word of 15 November 2026, the school's exams, syllabus and
    // substitutions, whose layouts answer it through notFoundAtCollege (src/lib/school-only-page.ts).
    for (const href of plan.kindNotFound) {
      if (ownOff && !keptWhenOff(href)) continue;
      await check(w.actor, href, 404, `${role}'s menu hides this at ${w.where} (hidden by kind); typed in, the app's 404`);
    }
    for (const href of plan.shown) {
      if (ownOff && !keptWhenOff(href)) {
        skip(`${role} ${href} at ${w.where}`, `the role's own module ${own} is off there: the gate keeps only its home`);
        continue;
      }
      await check(w.actor, href, w.expect?.[href] ?? NAV_REDIRECTS[href] ?? 200, `⚠ ${role} is shown this link at ${w.where}`);
    }
  }
}

/** The modules a school has on, as the shell reads them. */
async function modulesAt(schoolId: string): Promise<string[]> {
  return (await db.schoolModule.findMany({ where: { schoolId }, select: { module: true } })).map((r) => r.module);
}

/** Whether a school has an active head: an admin holds the head's pages while it has none (owner-batch-item9). */
async function hasHead(schoolId: string): Promise<boolean> {
  return (await db.membership.count({ where: { schoolId, role: "PRINCIPAL", status: "ACTIVE", leftAt: null } })) > 0;
}

/** An admin's office duties at a school, as the session reads them (owner-batch-item9: given by the head, or every admin's with no head). */
async function officeDutiesAt(schoolId: string, email: string): Promise<string[]> {
  const m = await db.membership.findFirst({ where: { schoolId, role: "ADMIN", status: "ACTIVE", leftAt: null, user: { email } }, select: { dutiesJson: true } });
  return dutiesForRole("ADMIN", m?.dutiesJson, await hasHead(schoolId));
}

/** A guardian's menu follows the children's schools (enabledModulesForFamily). */
async function modulesForFamily(email: string): Promise<string[]> {
  const links = await db.guardianship.findMany({ where: { parent: { email }, status: "ACTIVE" }, select: { studentSchoolId: true } });
  const rows = await db.schoolModule.findMany({ where: { schoolId: { in: [...new Set(links.map((l) => l.studentSchoolId))] } }, select: { module: true } });
  return [...new Set(rows.map((r) => r.module))];
}

/** …and the kinds of the children's institutions (institutionKindsForFamily), which hiddenByKind reads for a guardian. */
async function kindsForFamily(email: string): Promise<string[]> {
  const links = await db.guardianship.findMany({ where: { parent: { email }, status: "ACTIVE" }, select: { studentSchoolId: true } });
  const schools = await db.school.findMany({ where: { id: { in: [...new Set(links.map((l) => l.studentSchoolId))] } }, select: { kind: true } });
  return [...new Set(schools.map((s) => s.kind))];
}

/** The slowest twenty pages by their slowest fetch, with the median and the number of fetches (SWEEPS-3). */
function printSlowest(): void {
  if (timings.length === 0) return;
  const all = timings.map((t) => t.ms).sort((a, b) => a - b);
  const at = (q: number) => all[Math.min(all.length - 1, Math.floor(q * all.length))]!;
  const byPage = new Map<string, { ms: number[]; worst: (typeof timings)[number] }>();
  for (const t of timings) {
    const row = byPage.get(t.path);
    if (!row) byPage.set(t.path, { ms: [t.ms], worst: t });
    else {
      row.ms.push(t.ms);
      if (t.ms > row.worst.ms) row.worst = t;
    }
  }
  const rows = [...byPage].map(([path, r]) => {
    const sorted = [...r.ms].sort((a, b) => a - b);
    return { path, max: sorted[sorted.length - 1]!, median: sorted[Math.floor(sorted.length / 2)]!, fetches: sorted.length, worst: r.worst };
  });
  rows.sort((a, b) => b.max - a.max);
  console.log(`timings: ${timings.length} fetches, median ${at(0.5)} ms, p95 ${at(0.95)} ms, max ${all[all.length - 1]} ms. Slowest twenty pages:`);
  console.log(`${"max ms".padStart(7)} ${"median".padStart(7)} ${"n".padStart(3)}  ${"status".padEnd(6)} ${"as".padEnd(22)} page`);
  for (const r of rows.slice(0, 20)) console.log(`${String(r.max).padStart(7)} ${String(r.median).padStart(7)} ${String(r.fetches).padStart(3)}  ${String(r.worst.status).padEnd(6)} ${r.worst.who.padEnd(22)} ${r.path}`);
  console.log("-".repeat(96));
}


/**
 * ⚠ THE SIGNPOSTS SOMEBODY NEEDS BEFORE THEY HAVE A SESSION — or while they
 * have the WRONG one.
 *
 * Every check here exists because walking the onboarding in a browser found the
 * screen saying too little. They are content checks rather than status checks:
 * each of these pages was a healthy 200 the whole time it was unusable, which is
 * exactly the class of bug a status sweep cannot see.
 */
async function onboardingSignposts(schoolId: string) {
  // 1. A reader who cannot read the page can change the language WITHOUT a
  //    session. `setLocale` always wrote the cookie; only the control was
  //    missing, and only on the page that most needs it.
  const login = await hit(null, "/login");
  results.push({
    role: "anonymous",
    path: "/login",
    status: login.status,
    expected: 200,
    ok: login.status === 200 && login.body.includes("मराठी") && login.body.includes("हिन्दी"),
    note: "⚠ the language switcher is reachable with no session",
  });

  // 1b. Every date box asks for dd/mm/yyyy, and the ISO value still goes to the
  //     server under the same name. `<input type="date">` renders in the
  //     BROWSER's locale and ignores `lang`, so a school in Pune was asked for
  //     the month first with no sign that it was — and 05/04 is two different
  //     days depending on who reads it.
  const admin = await db.membership.findFirst({
    where: { schoolId, role: "ADMIN", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { email: true } } },
  });
  if (!admin?.user.email) {
    skip("the dd/mm/yyyy date check", `no admin with an email at ${schoolId}`);
  } else {
    const actor = await mint(admin.user.email, "ADMIN", schoolId, "date-format");
    const cal = await hit(actor, "/admin/calendar");
    const boxes = (cal.body.match(/placeholder="dd\/mm\/yyyy"/g) ?? []).length;
    // The hidden ISO input is what actually submits — losing it would send the
    // typed text to a server that expects YYYY-MM-DD.
    const isoInputs = (cal.body.match(/type="date"[^>]*class="sr-only"/g) ?? []).length;
    results.push({
      role: "date-format",
      path: "/admin/calendar",
      status: cal.status,
      expected: 200,
      ok: cal.status === 200 && boxes > 0 && isoInputs >= boxes,
      note: `⚠ ${boxes} date box(es) ask dd/mm/yyyy, each backed by an ISO input`,
    });

    // 1b. The birthdays section renders at all. A 200 proves the page came
    //     back; it does not prove the section derived from User.birthdate is on
    //     it, and a heading that silently stopped rendering would look exactly
    //     like a school where nobody has a birthday on file.
    results.push({
      role: "date-format",
      path: "/admin/calendar (birthdays)",
      status: cal.status,
      expected: 200,
      // THE ID, NOT THE WORD — this is the check that taught the rule above.
      // `id="birthday-heading"` is what `aria-labelledby` points at, so it is
      // load-bearing rather than a convenience.
      ok: cal.status === 200 && cal.body.includes('id="birthday-heading"'),
      note: "⚠ the staff calendar carries a birthdays section",
    });
  }

  // 2. A school's FIRST invitation names its recipient. Operator invites carry
  //    `createdByMembershipId: null`, and the page used to show the email only
  //    when there was a sender — so the one invitation that starts a school
  //    said neither who sent it nor who it was for.
  const token = randomBytes(32).toString("base64url");
  const invite = await db.invite.create({
    data: {
      schoolId,
      email: "zz.sweep.first@edulink.test",
      role: "ADMIN",
      tokenHash: createHash("sha256").update(token).digest("hex"),
      createdByMembershipId: null,
      expiresAt: new Date(Date.now() + 86_400_000),
      status: "PENDING",
    },
    select: { id: true },
  });

  try {
    const page = await hit(null, `/invite/${token}`);
    results.push({
      role: "anonymous",
      path: "/invite/[operator-token]",
      status: page.status,
      expected: 200,
      ok:
        page.status === 200 &&
        // An address the sweep itself wrote, not app copy — safe to read.
        page.body.includes("zz.sweep.first@edulink.test") &&
        // The birthday field, which is what fills the calendar and gives a
        // guardian something to claim against. A 200 proves the page rendered,
        // not that the field somebody has to type into is on it. `name` is the
        // attribute `DateField` puts on the input that carries the ISO value.
        page.body.includes('name="birthdate"'),
      note: "⚠ an invitation names who it is for, and asks for a birthday",
    });
  } finally {
    await db.invite.deleteMany({ where: { id: invite.id } });
  }

  // 3. AN INVITATION TO AN ADDRESS THAT ALREADY HAS AN ACCOUNT IS A TRANSFER,
  //    and the page has to say so. `acceptInvite` has always attached the new
  //    school to the existing account rather than minting a second one — which
  //    is what stops a transferring pupil stranding their leaving certificate —
  //    but the page asked them to choose a password it then threw away. A 200
  //    proves neither half, so this reads the body for both.
  const existing = await db.membership.findFirst({
    where: { schoolId, role: "TEACHER", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { email: true, passwordHash: true } } },
  });

  if (!existing?.user.email || !existing.user.passwordHash) {
    skip("the transfer-by-invitation page", "no staff account with a password to invite");
  } else {
    const transferToken = randomBytes(32).toString("base64url");
    const transferInvite = await db.invite.create({
      data: {
        schoolId,
        email: existing.user.email,
        role: "TEACHER",
        tokenHash: createHash("sha256").update(transferToken).digest("hex"),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "PENDING",
      },
      select: { id: true },
    });

    try {
      const page = await hit(null, `/invite/${transferToken}`);
      results.push({
        role: "anonymous",
        path: "/invite/[known-address]",
        status: page.status,
        expected: 200,
        ok:
          page.status === 200 &&
          // The promise, by the id on the element that carries it…
          page.body.includes('id="password-unchanged"') &&
          // …no NEW password is asked for (`autoComplete="new-password"` is the
          // sign-up field's own markup, in any language)…
          !page.body.includes('autoComplete="new-password"') &&
          !page.body.includes('autocomplete="new-password"') &&
          // …and a holder who is not signed in proves it with the password they
          // already use, since 2026-09-24: the invitation is no longer a 14-day
          // magic link into a password-holding account.
          (page.body.includes('autocomplete="current-password"') || page.body.includes('autoComplete="current-password"')),
        note: "⚠ an invitation to a known address adds a school, asks no new password, and proves the holder with the one they have",
      });
    } finally {
      await db.invite.deleteMany({ where: { id: transferInvite.id } });
    }
  }
}

/**
 * ⚠ AND THE SIGNPOSTS FOR SOMEBODY HOLDING THE WRONG SESSION.
 *
 * A shared school laptop is the ordinary case, not the edge one.
 */
async function sharedDeviceSignposts(schoolId: string) {
  const staff = await db.membership.findFirst({
    where: { schoolId, role: "TEACHER", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { id: true, email: true } } },
  });
  if (!staff?.user.email) {
    skip("the shared-device signposts", `no teacher with an email at ${schoolId}`);
    return;
  }

  const actor = await mint(staff.user.email, "TEACHER", schoolId, "shared-device");

  // /join used to redirect a signed-in visitor to THEIR dashboard, silently.
  // A pupil sent to join on a teacher's laptop landed on the teacher's home
  // with nothing saying why — a dead end, which §7 forbids.
  const join = await hit(actor, "/join");
  results.push({
    role: "shared-device",
    path: "/join",
    status: join.status,
    expected: 200,
    ok: join.status === 200 && join.body.includes('id="signed-in-warning"'),
    note: "⚠ a signed-in visitor is told, not silently bounced",
  });

  // The operator entry on the page titled "Where would you like to go?" —
  // present for whoever runs the server, absent for everybody else.
  const plainSwitch = await hit(actor, "/switch");
  results.push({
    role: "shared-device",
    path: "/switch",
    status: plainSwitch.status,
    expected: 200,
    // THE DESTINATION, NOT ITS LABEL. `/root` is the one thing on this page that
    // is not a school, and the link to it is the whole feature — so the href is
    // both the most load-bearing thing to read and the same in every language.
    ok: plainSwitch.status === 200 && !plainSwitch.body.includes('href="/root"'),
    note: "⚠ …and an ordinary teacher is offered no operator area",
  });

  try {
    await db.user.update({ where: { id: staff.user.id }, data: { isSuperuser: true } });
    const asOperator = await hit(actor, "/switch");
    results.push({
      role: "shared-device",
      path: "/switch",
      status: asOperator.status,
      expected: 200,
      ok: asOperator.status === 200 && asOperator.body.includes('href="/root"'),
      note: "⚠ …while a superuser with a school role IS, on the page that asks where to go",
    });
  } finally {
    await db.user.update({ where: { id: staff.user.id }, data: { isSuperuser: false } });
  }
}

/** The operator area: reachable by a superuser, invisible to everybody else. */
async function operatorArea() {
  const staff = await db.membership.findFirst({
    where: { role: "TEACHER", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { id: true, email: true } } },
  });
  if (!staff?.user.email) return;

  const actor = await mint(staff.user.email, "TEACHER", staff.schoolId, "would-be-operator");
  await check(actor, "/root", 307, "⚠ /root is closed to ordinary staff");
  await check(null, "/root", 307, "…and to nobody at all");
  // The server log is as closed as the rest of it — it names every school on
  // the installation, which is precisely what a tenant must not see.
  await check(actor, "/root/audit", 307, "⚠ …as is the server log");
  await check(actor, "/root/jobs", 307, "⚠ …and the jobs page");
  await check(actor, "/root/jobs/schools", 307, "⚠ …and the cross-school job health page");
  await check(actor, "/root/plans", 307, "⚠ …and the plans page");
  await check(actor, "/root/metrics", 307, "⚠ …and the server's counters");
  // website-builder B (15 Oct 2026): every school's published site and own domain.
  await check(actor, "/root/sites", 307, "⚠ …and the school websites' table");
  // end website-builder B
  await check(null, "/root/audit", 307, "…to nobody at all either");
  // The marketplace queue names every expert on the installation, so it is as
  // closed as the rest of this area.
  await check(actor, "/root/experts", 307, "⚠ …as is the expert queue");
  await check(null, "/root/experts", 307, "…to nobody at all either");
  // The inside of a school is the widest thing in this area, so it is the
  // one most worth checking is shut to everybody else.
  await check(actor, `/root/${staff.schoolId}/inside`, 307, "⚠ …as is the inside of a school");
  await check(null, `/root/${staff.schoolId}/inside`, 307, "…to nobody at all either");

  try {
    await db.user.update({ where: { id: staff.user.id }, data: { isSuperuser: true } });
    await check(actor, "/root", 200, "…and open to somebody who runs the server");
    await check(actor, "/root/new", 200, "…who may add a school");
    // The operator's own trail. Written with schoolId NULL since superusers
    // existed, and until now nothing in the app could read it.
    await check(actor, "/root/audit", 200, "⚠ …and may read what they have done");
    await check(actor, "/root/jobs", 200, "…and whether the scheduled jobs have run");
    await check(actor, "/root/jobs/schools", 200, "…and what those runs did school by school");
    await check(actor, "/root/plans", 200, "…and the plans the operator offers, with this month's usage on /root");
    await check(actor, "/root/metrics", 200, "…and this process's counters");
    // website-builder B (15 Oct 2026)
    await check(actor, "/root/sites", 200, "…and every school website and school domain, read only");
    // end website-builder B
    // THE DOOR THAT HAD NO HANDLE. `publishedAt` has always gated the
    // marketplace and nothing in the app could set it — only the seed — so no
    // expert could ever be listed on a real installation.
    await check(actor, "/root/experts", 200, "⚠ …and may list an expert on the marketplace");
    /**
     * ⚠ THE DOOR IS GONE, AND THE LOOK IS WRITTEN DOWN.
     *
     * These two checks used to assert the request-a-grant flow — door shown
     * without a grant, school shown with one — and kept asserting it after
     * the design changed, which is how they went red against a page that was
     * behaving exactly as intended. The inside of a school is now ALWAYS
     * open to the operator; what remains of the door is the visitor book:
     * rendering the page records the visit through `withSchoolAccess` (at
     * most one row an hour), and the school reads the same list in its own
     * Safety Centre.
     *
     * So the check changes shape with the design. The page must show the
     * school — the overview section, which is the half that reads real rows
     * through the policies — and rendering it must have LEFT A ROW in the
     * visitor book. Both, because a page that opened without writing the row
     * is precisely the regression this area now exists to prevent.
     */
    const before = new Date();
    const inside = await hit(actor, `/root/${staff.schoolId}/inside`);
    const visit = await db.operatorAccess.findFirst({
      where: { userId: staff.user.id, schoolId: staff.schoolId, startedAt: { gte: before } },
      select: { id: true },
    });
    try {
      results.push({
        role: "would-be-operator",
        path: "/root/[school]/inside",
        status: inside.status,
        expected: 200,
        ok: inside.status === 200 && inside.body.includes('id="numbers-heading"'),
        note: "⚠ the inside of a school opens to the operator, through the real policies",
      });
      results.push({
        role: "would-be-operator",
        path: "/root/[school]/inside (visitor book)",
        status: inside.status,
        expected: 200,
        ok: visit !== null,
        note: "⚠ …and the look itself is recorded where the school can read it",
      });
    } finally {
      // The check's own visit does not belong in the school's book. Deleted as
      // the OWNER — the app role has no DELETE policy on this table, which is
      // the point of it.
      if (visit) await db.operatorAccess.deleteMany({ where: { id: visit.id } });
    }
  } finally {
    await db.user.update({ where: { id: staff.user.id }, data: { isSuperuser: false } });
  }
}

/**
 * THE COMPANY'S SITE AND THE SIGN-IN PAGE (company-site, 16 Oct 2026). Signed out, / is the company's own site with
 * its ways in; signed in, it sends the person to their own home, as the sign-in page does. The sign-in page carries the
 * "who signs in here" panel and no quotation. The app's host has a robots.txt naming its sitemap, and the sitemap
 * leads with the root. The company's details themselves are env-driven and unit-tested (tests/company-site.test.ts).
 */
async function companySite(admin: Actor, parent: Actor) {
  const root = await hit(null, "/");
  results.push({
    role: "anonymous",
    path: "/ (company site)",
    status: root.status,
    expected: 200,
    ok: root.status === 200 && root.body.includes('data-testid="company-site"') && ['href="/login"', 'href="/register"', 'href="/register/expert"', 'href="/join"', 'href="/privacy"'].every((h) => root.body.includes(h)) && !root.body.includes('href="/terms"'),
    note: "the company's site, with Log in, Register a school, Become an expert and join with a code",
  });
  for (const [actor, role] of [[admin, "ADMIN"], [parent, "PARENT"]] as const) {
    const home = await hit(actor, "/");
    results.push({
      role: actor.label,
      path: "/ (signed in)",
      status: home.status,
      expected: 307,
      ok: home.status === 307 && (home.loc ?? "").endsWith(ROLE_HOME[role]),
      note: `a signed-in person is sent to their own home (${ROLE_HOME[role]})${home.loc ? ` → ${home.loc}` : ""}`,
    });
  }
  const login = await hit(null, "/login");
  results.push({
    role: "anonymous",
    path: "/login (who signs in)",
    status: login.status,
    expected: 200,
    ok: login.status === 200 && login.body.includes('data-testid="login-who"') && !login.body.includes("<blockquote"),
    note: "the panel says who signs in here; the invented quotation is gone",
  });
  const robots = await hit(null, "/robots.txt");
  results.push({ role: "anonymous", path: "/robots.txt", status: robots.status, expected: 200, ok: robots.status === 200 && robots.body.includes("sitemap.xml"), note: "the app's host names its sitemap" });
  const sitemap = await hit(null, "/sitemap.xml");
  results.push({ role: "anonymous", path: "/sitemap.xml", status: sitemap.status, expected: 200, ok: sitemap.status === 200 && sitemap.body.includes("<urlset") && /<loc>[^<]*\/<\/loc>/.test(sitemap.body), note: "…and the sitemap lists the root" });
}

/**
 * THIS WEEK'S NEW SURFACES (16 Oct 2026), each asked as the people who should and should not reach it: the operator's
 * feature switches and plans (/root/features), sites and expert applications; the expert's application form, signed
 * out; the plan page; the school website's six screens and preview (WEBSITE is on at ZZ Northgate and off at
 * Riverside); the modules page without the assistant's switch; the Facebook and Instagram connection (ADMIN alone);
 * and the published website on its own host, through the middleware's rewrite, as a visitor sees it.
 */
async function paidSurfaces(riversideAdmin: Actor, riversideTeacher: Actor, devServer: boolean) {
  // Signed out: the expert's application is the one new page anyone may open; the rest send them to sign in.
  await check(null, "/register/expert", 200, "anyone may apply to be an expert, signed out");
  {
    const login = await hit(null, "/login");
    results.push({ role: "anonymous", path: "/login (expert link)", status: login.status, expected: 200, ok: login.status === 200 && login.body.includes('href="/register/expert"'), note: "the sign-in page leads to the expert's application" });
  }
  await check(null, "/account/plan", 307, "signed-out plan page redirects to login");
  await check(null, "/root/features", 307, "the feature switches are nobody's signed out");
  await check(riversideTeacher, "/root/features", 307, "⚠ …nor a teacher's");
  await check(riversideAdmin, "/root/features", 307, "⚠ …nor a school office's");
  await check(riversideTeacher, "/account/plan", 200, "a signed-in person reads the plan page");
  // The subscription console (decision 0010; phase 5): the operator's alone.
  for (const path of ["/root/subscriptions", "/root/subscriptions/prices"]) {
    await check(null, path, 307, "the subscription console is nobody's signed out");
    await check(riversideTeacher, path, 307, "⚠ …nor a teacher's");
    await check(riversideAdmin, path, 307, "⚠ …nor a school office's");
  }
  // Onboarding with the school's terms (phase 6, §2.5): the operator's alone too.
  await check(riversideTeacher, "/root/onboard", 307, "⚠ onboarding a school is not a teacher's");
  await check(riversideAdmin, "/root/onboard", 307, "⚠ …nor a school office's");

  // The ZZ operator (zz-fixtures.ts), signed in with no school and no role, the way the operator really is.
  const operator = await db.user.findUnique({ where: { email: "zz.operator@zz.test" }, select: { isSuperuser: true } });
  if (operator?.isSuperuser) {
    const op = await mint("zz.operator@zz.test", null, null, "zz-operator");
    if (op.userId) touched.delete(op.userId);
    const features = await hit(op, "/root/features");
    results.push({ role: op.label, path: "/root/features", status: features.status, expected: 200, ok: features.status === 200 && features.body.includes('data-testid="platform-features"') && features.body.includes('data-testid="person-plans"'), note: "the operator switches the platform's features and sets the plans" });
    await check(op, "/root/sites", 200, "…reads every school website and domain");
    const schools = await hit(op, "/root/subscriptions");
    results.push({ role: op.label, path: "/root/subscriptions", status: schools.status, expected: 200, ok: schools.status === 200 && schools.body.includes('data-testid="subscriptions-schools"'), note: "…reads every school's subscription and who may enroll on the Schools tab" });
    // A school's page with its subscription card, its sheets and Record payment (the review of phase 5, D8): a ZZ fixture's.
    const zz = await db.school.findFirst({ where: { isTestFixture: true, removedAt: null, name: { startsWith: "ZZ" } }, orderBy: { name: "asc" }, select: { id: true } });
    if (zz) {
      const card = await hit(op, `/root/${zz.id}`);
      results.push({ role: op.label, path: "/root/{zz school}", status: card.status, expected: 200, ok: card.status === 200 && card.body.includes('data-testid="terms-card"'), note: "…and a school's page with its subscription card" });
    } else skip("a school's page with its subscription card", "no ZZ school (run zz:fixtures)");
    const prices = await hit(op, "/root/subscriptions/prices");
    results.push({ role: op.label, path: "/root/subscriptions/prices", status: prices.status, expected: 200, ok: prices.status === 200 && prices.body.includes('data-testid="prices-form"'), note: "…and our prices on the Prices tab" });
    const onboard = await hit(op, "/root/onboard");
    results.push({ role: op.label, path: "/root/onboard", status: onboard.status, expected: 200, ok: onboard.status === 200 && onboard.body.includes('data-testid="onboard-terms"'), note: "…and onboarding, with the school's subscription and who may enroll (phase 6)" });
    const experts = await hit(op, "/root/experts");
    results.push({ role: op.label, path: "/root/experts", status: experts.status, expected: 200, ok: experts.status === 200 && experts.body.includes('id="expert-applications"'), note: "…and the expert applications above the curation queue" });
  } else {
    skip("the operator's new pages", "no ZZ operator (run zz:fixtures)");
  }

  const northgate = await db.school.findUnique({ where: { slug: "zz-northgate-school" }, select: { id: true } });
  if (!northgate) return skip("the website, modules and social pages", "no ZZ Northgate (run zz:fixtures)");
  const touchedBefore = new Set(touched);
  const zzAdmin = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
  const zzPrincipal = await mint("zz.principal@zz.test", "PRINCIPAL", northgate.id, "zz-principal");
  const teacherRow = await db.membership.findFirst({ where: { schoolId: northgate.id, role: "TEACHER", status: "ACTIVE", user: { email: "zz.teacher1@zz.test" } }, select: { id: true } });
  const zzTeacher = teacherRow ? await mint("zz.teacher1@zz.test", "TEACHER", northgate.id, "zz-teacher1") : null;
  // These pages read and cause no notice; the fixture people's notices are other suites' too, so the run's clean-up leaves them be.
  for (const a of [zzAdmin, zzPrincipal, zzTeacher]) if (a?.userId && !touchedBefore.has(a.userId)) touched.delete(a.userId);
  const websiteOn = (await db.schoolModule.count({ where: { schoolId: northgate.id, module: "WEBSITE" } })) > 0;

  // The school website's editor (website-two, 16 Oct 2026): the office and the head at a school with the module on, each
  // section of the one screen by ?s=, the six screens of 15 October sending on to their sections, the preview in a tab
  // with its other pages, the enquiries inbox, the domain screen; a review link to the draft opened signed out while it
  // is open and 404 once revoked; the module-off answer at Riverside.
  if (websiteOn) {
    const editor = await hit(zzAdmin, "/admin/website");
    results.push({ role: zzAdmin.label, path: "/admin/website", status: editor.status, expected: 200, ok: editor.status === 200 && editor.body.includes('data-testid="site-editor"') && editor.body.includes('data-testid="site-state"'), note: "the office opens the website editor: the state, Save, Publish and the rail" });
    for (const section of ["look", "about", "page:HOME", "page:ABOUT", "page:ACADEMICS", "page:ADMISSIONS", "page:FACILITIES", "page:GALLERY", "page:NEWS", "page:EVENTS", "page:ACHIEVEMENTS", "page:DOWNLOADS", "page:CONTACT", "publish", "enquiries"]) {
      const page = await hit(zzAdmin, `/admin/website?s=${encodeURIComponent(section)}`);
      results.push({ role: zzAdmin.label, path: `/admin/website?s=${section}`, status: page.status, expected: 200, ok: page.status === 200 && page.body.includes(`data-section="${section}"`), note: "a section of the editor, opened by its address" });
    }
    const inbox = await hit(zzAdmin, "/admin/website?s=enquiries");
    results.push({ role: zzAdmin.label, path: "/admin/website?s=enquiries (inbox)", status: inbox.status, expected: 200, ok: inbox.status === 200 && inbox.body.includes('data-testid="site-enquiries"') && inbox.body.includes("data-enquiry="), note: "the enquiries inbox lists the fixture's enquiries" });
    const ready = await hit(zzAdmin, "/admin/website?s=publish");
    results.push({ role: zzAdmin.label, path: "/admin/website?s=publish (checklist)", status: ready.status, expected: 200, ok: ready.status === 200 && ready.body.includes('data-testid="site-checklist"') && ready.body.includes('data-testid="site-versions"') && ready.body.includes('data-testid="site-visits"'), note: "Publish: the ready-to-publish card, the versions and the visits" });
    for (const [screen, section] of [["look", "look"], ["about", "about"], ["sections", "home"], ["review", "publish"], ["publish", "publish"]] as const) {
      const old = await hit(zzAdmin, `/admin/website/${screen}`);
      results.push({ role: zzAdmin.label, path: `/admin/website/${screen}`, status: old.status, expected: 307, ok: old.status === 307 && (old.loc ?? "").endsWith(`/admin/website?s=${section}`), note: `the screen of 15 October opens its section of the editor${old.loc ? ` → ${old.loc}` : ""}` });
    }
    const domainScreen = await hit(zzAdmin, "/admin/website/domain");
    results.push({ role: zzAdmin.label, path: "/admin/website/domain", status: domainScreen.status, expected: 200, ok: domainScreen.status === 200 && domainScreen.body.includes('data-testid="site-domain"'), note: "the domain screen, with the fixture's domain waiting for DNS" });
    await check(zzAdmin, "/admin/website/preview?lang=en", 200, "…the draft as the page it would publish");
    await check(zzAdmin, "/admin/website/preview/admissions?lang=hi", 200, "…and its other pages, in another language");
    await check(zzPrincipal, "/admin/website", 200, "the head builds the website too");
    await check(zzPrincipal, "/admin/website?s=enquiries", 200, "…and answers its enquiries");
    if (zzTeacher) await check(zzTeacher, "/admin/website", 307, "⚠ a teacher does not");
    if (zzTeacher) await check(zzTeacher, "/admin/website/preview", 404, "⚠ …nor reads its draft");
    await check(null, "/admin/website", 307, "signed-out website editor redirects to login");
    // website-three (17 Oct 2026): the Files panel with the count and where each upload is used, the replied enquiry's
    // thread of two replies (zz-website.ts), and a faculty member's own photo at ZZ Vidya (a school has no faculty pages).
    const filesPanel = await hit(zzAdmin, "/admin/website?s=files");
    results.push({ role: zzAdmin.label, path: "/admin/website?s=files (Files panel)", status: filesPanel.status, expected: 200, ok: filesPanel.status === 200 && filesPanel.body.includes('data-testid="site-files"') && filesPanel.body.includes("data-site-file=") && /\b\d+\b[^<]{0,40}\b120\b/.test(filesPanel.body.replace(/<[^>]+>/g, " ")), note: "the Files panel lists the uploads, where each is used, and the count against 120 (read as numbers, since the page may be served in any of the three languages)" });
    const thread = await hit(zzAdmin, "/admin/website?s=enquiries");
    results.push({ role: zzAdmin.label, path: "/admin/website?s=enquiries (thread)", status: thread.status, expected: 200, ok: thread.status === 200 && thread.body.includes('data-testid="site-enquiries"') && thread.body.includes("ZZ हाँ, तीन बसें हैं।") && thread.body.includes("ZZ बस का समय सुबह 7:30 है।"), note: "the replied enquiry carries its thread, both replies (the inbox opens on New; the thread is drawn on the Replied tab in the browser, so the page's data is read, not the list)" });
    const vidyaCollege = await db.school.findUnique({ where: { slug: "zz-vidya-college" }, select: { id: true } });
    const photoRecord = vidyaCollege ? await db.facultyRecord.findFirst({ where: { schoolId: vidyaCollege.id, publicPhotoFileId: { not: null }, membership: { user: { email: "zz.faculty01@zz.test" } } }, select: { publicPhotoFileId: true } }) : null;
    if (vidyaCollege && photoRecord) {
      const facultyActor = await mint("zz.faculty01@zz.test", "FACULTY", vidyaCollege.id, "zz-vidya-faculty01-photo");
      const profile = await hit(facultyActor, "/faculty/profile");
      results.push({ role: facultyActor.label, path: "/faculty/profile (photo)", status: profile.status, expected: 200, ok: profile.status === 200 && profile.body.includes('data-testid="faculty-photo"') && profile.body.includes(`/api/files/${photoRecord.publicPhotoFileId}`), note: "a faculty member's own photo, with their consent, on their profile page" });
      await check(facultyActor, `/api/files/${photoRecord.publicPhotoFileId}?w=320`, 200, "…readable by its owner");
      await check(null, "/public/faculty/zz-vidya-college", 200, "the public faculty page lists the published page (its photo only while the college's website is live)");
    } else {
      skip("the faculty photo", "zz.faculty01 at ZZ Vidya has no photo (run zz:fixtures)");
    }
    // One course's papers for its teacher (29 Dec 2026): the register, the shortage list and the internal marks, each drawn by the page itself.
    const taught = vidyaCollege ? await db.courseOffering.findFirst({ where: { schoolId: vidyaCollege.id, facultyMembershipId: { not: null } }, orderBy: { id: "asc" }, select: { id: true, facultyMembershipId: true } }) : null;
    const taughtBy = taught?.facultyMembershipId ? await db.membership.findFirst({ where: { id: taught.facultyMembershipId, role: "FACULTY", status: "ACTIVE", leftAt: null }, select: { user: { select: { email: true } } } }) : null;
    if (vidyaCollege && taught && taughtBy?.user.email?.endsWith("@zz.test")) {
      const teacherOfIt = await mint(taughtBy.user.email, "FACULTY", vidyaCollege.id, "zz-vidya-faculty-papers");
      for (const sheet of ["", "?sheet=shortage", "?sheet=marks"]) await check(teacherOfIt, `/faculty/offerings/${taught.id}/print${sheet}`, 200, "a course's paper for its teacher");
      await check(null, `/faculty/offerings/${taught.id}/print`, 307, "…and signed out it asks to sign in");
    } else {
      skip("a course's printed papers", "no course at ZZ Vidya with a ZZ teacher (run zz:fixtures)");
    }
    // end website-three

    // A review link, made here as the office would make it (only its hash is stored) and closed again before the run ends.
    const token = randomBytes(32).toString("base64url");
    const share = await db.schoolSiteShare.create({ data: { schoolId: northgate.id, tokenHash: createHash("sha256").update(token).digest("hex"), createdByUserId: zzAdmin.userId ?? "sweep", expiresAt: new Date(Date.now() + 60 * 60_000) }, select: { id: true } });
    try {
      const review = await hit(null, `/sites/review/${token}`);
      results.push({ role: "anonymous", path: "/sites/review/<token>", status: review.status, expected: 200, ok: review.status === 200 && !/<script/i.test(review.body) && review.body.includes(`/sites/review/${token}/`), note: "a link to review the draft opens it signed out, its pages linked under the link" });
      await check(null, `/sites/review/${token}/admissions`, 200, "…and its other pages");
      await check(null, `/sites/review/${token}/no-such-page`, 404, "…but not a page the draft does not show");
      await db.schoolSiteShare.update({ where: { id: share.id }, data: { revokedAt: new Date() } });
      await check(null, `/sites/review/${token}`, 404, "⚠ a revoked review link is the site's 404");
    } finally {
      await db.schoolSiteShare.deleteMany({ where: { id: share.id } });
    }
    await check(null, `/sites/review/${randomBytes(32).toString("base64url")}`, 404, "⚠ a review link nobody made is the site's 404");
  } else {
    skip("the website editor", "WEBSITE is not on at ZZ Northgate (run zz:fixtures)");
  }
  const riversideWebsite = await db.school.findFirst({ where: { name: { contains: "Riverside" } }, select: { id: true } });
  if (riversideWebsite && (await db.schoolModule.count({ where: { schoolId: riversideWebsite.id, module: "WEBSITE" } })) === 0) {
    // The layout draws the module-off answer and every screen under it returns nothing first (website-two, 16 Oct 2026),
    // so the answer is a plain 200 with no not-found marker: the link to Settings, Modules, and no editor.
    for (const path of ["/admin/website", "/admin/website/look", "/admin/website/domain"]) {
      const off = await hit(riversideAdmin, path);
      results.push({ role: riversideAdmin.label, path, status: off.status, expected: 200, ok: off.status === 200 && off.body.includes('href="/admin/settings/modules"') && !off.body.includes('data-testid="site-editor"'), note: "a school with the module off is told so and offered nothing else" });
    }
  }

  // The modules page: the office switches its own modules, never the assistant (the operator's, 16 Oct 2026).
  const modules = await hit(zzAdmin, "/admin/settings/modules");
  const assistantLine = modules.body.includes('data-testid="modules-assistant-by-operator"');
  results.push({
    role: zzAdmin.label,
    path: "/admin/settings/modules",
    status: modules.status,
    expected: 200,
    ok: modules.status === 200 && modules.body.includes('data-testid="module-switch-WEBSITE"') && !modules.body.includes('data-testid="module-switch-ASSISTANT"') && assistantLine === gate.on.has("ASSISTANT"),
    note: `the office's modules carry no assistant switch; the line saying the operator switches it ${gate.on.has("ASSISTANT") ? "is shown (ASSISTANT on)" : "is not (ASSISTANT off)"}`,
  });

  // Facebook and Instagram: the school's ADMIN alone.
  await check(zzAdmin, "/admin/settings/social", 200, "the office connects the school's Facebook Page");
  await check(zzPrincipal, "/admin/settings/social", 307, "⚠ …the head does not");
  if (zzTeacher) await check(zzTeacher, "/admin/settings/social", 307, "⚠ …nor a teacher");
  await check(null, "/admin/settings/social", 307, "signed-out social settings redirect to login");

  // The plan page names the plan a person holds; zz.teacher1 holds TEACHER (zz-plans.ts).
  if (zzTeacher) {
    const plan = await hit(zzTeacher, "/account/plan");
    results.push({ role: zzTeacher.label, path: "/account/plan", status: plan.status, expected: 200, ok: plan.status === 200 && plan.body.includes('data-testid="pass-offers"') && plan.body.includes('data-testid="your-plan-now"'), note: "the plan page: payment opens soon, and the plan held now" });
  }

  // plans-pay (17 Oct 2026): the plan page offers zz.teacher1 the Teacher plan's pass (or says why not) wherever the
  // sale lists one, the plan not asked for or ZZ Northgate enabled for its teachers (decision 0012, decision 3; no
  // school's premium covers anyone, decision 1), and no Teacher offer elsewhere; the guardian who bought zz.pupil01's month (zz-passes.ts) reads it
  // with its invoice; the invoice is a PDF to that guardian and "not found" to anybody else.
  if (zzTeacher) {
    const offers = await hit(zzTeacher, "/account/plan");
    const teacherOffer = !gate.activePlans.has("TEACHER") || (gate.plansOpen?.get(northgate.id)?.has("TEACHER") ?? false);
    results.push({ role: zzTeacher.label, path: "/account/plan (passes)", status: offers.status, expected: 200, ok: offers.status === 200 && offers.body.includes('data-testid="pass-offers"') && offers.body.includes('data-testid="pass-offer-TEACHER"') === teacherOffer, note: teacherOffer ? "the plan page offers the Teacher plan's pass, or says why it cannot be bought" : "the plan page offers no Teacher plan's pass where the sale lists none" });
  }
  const fixturePass = await db.passOrder.findUnique({ where: { gatewayOrderId: "order_zzfixturepupil01pass" }, select: { id: true } });
  if (fixturePass) {
    const before = new Set(touched);
    const zzParent = await mint("zz.parent01@zz.test", "PARENT", null, "zz-parent01");
    if (zzParent.userId && !before.has(zzParent.userId)) touched.delete(zzParent.userId);
    const bought = await hit(zzParent, "/account/plan");
    results.push({ role: zzParent.label, path: "/account/plan (a pass bought)", status: bought.status, expected: 200, ok: bought.status === 200 && bought.body.includes('data-testid="pass-orders"') && bought.body.includes('data-testid="pass-invoice"'), note: "the guardian who bought a pass reads it with its invoice" });
    await check(zzParent, `/api/v1/account/pass/orders/${fixturePass.id}/invoice`, 200, "…and downloads the invoice as a PDF");
    if (zzTeacher) await check(zzTeacher, `/api/v1/account/pass/orders/${fixturePass.id}/invoice`, 404, "⚠ …nobody else does");
  } else {
    skip("the fixture's pass", "no fixture pass order (run zz:fixtures)");
  }
  // end plans-pay

  // decision-189 (TA-189): a commission invoice opens at the door for the person it is addressed to, whatever their
  // role, and at the operator's door. The fixture's invoice is the ZZ expert's (zz-fixtures.ts buildGigSessions): a PDF
  // to that expert at the addressee's door, "not found" there to anybody else; a PDF to the operator at theirs, which
  // refuses a school role; and the operator's gigs page links it.
  const fixtureInvoice = await db.gigInvoice.findFirst({ where: { expert: { email: "zz.expert1@zz.test" } }, orderBy: { issuedAt: "asc" }, select: { id: true } });
  if (fixtureInvoice) {
    const before = new Set(touched);
    const zzExpert = await mint("zz.expert1@zz.test", "EXPERT", null, "zz-expert1");
    if (zzExpert.userId && !before.has(zzExpert.userId)) touched.delete(zzExpert.userId);
    // The addressee's door sits under both session switches ("any of", plan-free): not found while the operator has
    // both off. check() adjusts only a feature's pages, so the expectation is set here, as for COMPETITIONS.
    const invoiceDoor = gate.on.has("EXPERT_SESSIONS") || gate.on.has("TEACHER_SESSIONS") ? 200 : 404;
    await check(zzExpert, `/api/v1/account/gig-invoices/${fixtureInvoice.id}/pdf`, invoiceDoor, invoiceDoor === 200 ? "the person a commission invoice is addressed to downloads it as a PDF" : "the session features are off for everyone (EXPERT_SESSIONS, TEACHER_SESSIONS): the door is not found");
    if (zzTeacher) await check(zzTeacher, `/api/v1/account/gig-invoices/${fixtureInvoice.id}/pdf`, 404, "⚠ …nobody else does");
    if (zzTeacher) await check(zzTeacher, `/api/v1/operator/gigs/invoices/${fixtureInvoice.id}/pdf`, 403, "⚠ …nor opens it at the operator's door");
    if (operator?.isSuperuser) {
      const op = await mint("zz.operator@zz.test", null, null, "zz-operator");
      if (op.userId) touched.delete(op.userId);
      await check(op, `/api/v1/operator/gigs/invoices/${fixtureInvoice.id}/pdf`, 200, "the operator downloads any commission invoice as a PDF");
      const gigs = await hit(op, "/root/gigs");
      results.push({ role: op.label, path: "/root/gigs (invoice links)", status: gigs.status, expected: 200, ok: gigs.status === 200 && gigs.body.includes('data-testid="gig-invoices"') && gigs.body.includes(`/api/v1/operator/gigs/invoices/${fixtureInvoice.id}/pdf`), note: "…and the gigs page links each invoice's PDF" });
    }
  } else {
    skip("the fixture's commission invoice", "no fixture invoice (run zz:fixtures)");
  }
  // end decision-189

  // The published website by slug: the office's and the head's own view, 404 to the rest (16 Oct 2026).
  const zzSite = await db.schoolSiteVersion.findFirst({ where: { schoolId: northgate.id, liveAt: { not: null } }, select: { schoolSlug: true } });
  if (zzSite) {
    await check(zzPrincipal, `/sites/${zzSite.schoolSlug}`, 200, "the head sees the school's published website by slug");
    if (zzTeacher) await check(zzTeacher, `/sites/${zzSite.schoolSlug}`, 404, "⚠ …a teacher does not: it is the office's preview");

    // On its own host, as a visitor: <slug>.localhost in development (site-host-match.ts devSlugOfHost); a real domain
    // only once LIVE, and the fixture's www.zz-northgate.test waits for DNS, so it answers nothing of the site yet.
    if (devServer) {
      const host = `${zzSite.schoolSlug}.localhost${new URL(BASE).port ? `:${new URL(BASE).port}` : ""}`;
      const cache = (h: Record<string, string | string[] | undefined>) => String(h["cache-control"] ?? "");
      const noindex = (h: Record<string, string | string[] | undefined>) => String(h["x-robots-tag"] ?? "").includes("noindex");
      await checkHost(host, "/", 200, "the published site on its own host, public and without a script", (b, h) => cache(h).includes("public") && !/<script/i.test(b) && b.includes('href="/admissions"'));
      await checkHost(host, "/?lang=hi", 200, "…in another language");
      // website-two (16 Oct 2026): every page on its own path, the form on Admissions and Contact, a custom page.
      await checkHost(host, "/admissions", 200, "…its Admissions page, whose form posts to /enquiry", (b, h) => cache(h).includes("public") && !/<script/i.test(b) && b.includes('action="/enquiry"'));
      await checkHost(host, "/about?lang=mr", 200, "…its About page in another language");
      await checkHost(host, "/transport", 200, "…a page of the school's own");
      await checkHost(host, "/faculty", 404, "…a page with nothing to show is the 404", (_b, h) => noindex(h));
      await checkHost(host, "/about/deeper", 404, "…and so is a path below a page", (_b, h) => noindex(h));
      await checkHost(host, "/robots.txt", 200, "…its robots.txt names the sitemap", (b) => b.includes("sitemap.xml"));
      await checkHost(host, "/sitemap.xml", 200, "…and its sitemap lists the pages", (b) => b.includes("<urlset") && b.includes("/admissions"));
      await checkHost(host, "/login", 404, "⚠ the app's sign-in does not exist on a site's host", (_b, h) => noindex(h));
      await checkHost(host, "/api/v1/me", 404, "⚠ …nor the app's API", (_b, h) => noindex(h));
      await checkHost(host, `/sites/${zzSite.schoolSlug}`, 404, "⚠ …nor the office's view by slug", (_b, h) => noindex(h));
      await checkHost(host, "/enquiry", 404, "the enquiry form takes a POST, not a GET", (_b, h) => noindex(h));
      await checkHost("www.zz-northgate.test", "/", 404, "a domain still waiting for DNS serves nothing yet", (_b, h) => noindex(h));
      await check(null, `/sites/by-host/${host}`, 404, "⚠ the host rewrite's own path is not reachable from the app's host");
    } else {
      skip("the website on its own host", "the <slug>.localhost host is a site host on a dev server only");
    }
  } else {
    skip("the published website", "no ZZ fixture website is published (run zz:fixtures)");
  }
}

/** A session for whoever holds `role` at this school, when there is one. */
async function mintFor(schoolId: string, role: string, label: string) {
  const membership = await db.membership.findFirst({
    where: { schoolId, role, status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { email: true } } },
  });
  if (!membership?.user.email) return null;
  return mint(membership.user.email, role, schoolId, label);
}

/**
 * Staff leave, and the principal's area.
 *
 * The check that matters is the LAST one: approved leave must be invisible to a
 * pupil and a guardian. It is staff-only by construction — the data lives in
 * LeaveRequest, which no student page reads — but "by construction" is a claim,
 * and this asks the running app.
 */
async function leaveAndPrincipal(schoolId: string) {
  const teacherActor = await mintFor(schoolId, "TEACHER", "leave-teacher");
  if (teacherActor) {
    await check(teacherActor, "/teacher/leave", 200, "a teacher may apply for leave");
    await check(teacherActor, "/principal/leave", 307, "…but not decide anybody's");
    await check(teacherActor, "/principal/staff", 307, "⚠ …nor read colleagues' staff records");
    await check(teacherActor, "/principal", 307, "…nor open the principal's dashboard");
    await check(teacherActor, "/principal/classes", 307, "⚠ …nor the whole-school class figures");
  }

  const studentActor = await mintFor(schoolId, "STUDENT", "leave-pupil");
  if (studentActor) {
    await check(studentActor, "/teacher/leave", 307, "⚠ a pupil has no leave page");
    await check(studentActor, "/principal/leave", 307, "⚠ …and cannot read staff leave");
    await check(studentActor, "/admin/calendar", 307, "⚠ …nor the staff calendar it appears on");
    await check(studentActor, "/attendance/history", 307, "⚠ …nor any class's past registers");
  }

  // A principal, made for the sweep and removed afterwards.
  const teacher = await db.membership.findFirst({
    where: { schoolId, role: "TEACHER", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { id: true, email: true } } },
  });
  if (!teacher?.user.email) return;

  const made = await db.membership.upsert({
    where: {
      userId_schoolId_role: { userId: teacher.user.id, schoolId, role: "PRINCIPAL" },
    },
    create: { userId: teacher.user.id, schoolId, role: "PRINCIPAL", status: "ACTIVE" },
    update: { status: "ACTIVE" },
  });

  try {
    const head = await mint(teacher.user.email, "PRINCIPAL", schoolId, "principal");
    await check(head, "/principal", 200, "the principal's dashboard");
    await check(head, "/principal?days=90", 200, "…over a longer window");
    // Garbage in the window parameter must fall back, not 500: it lands in a
    // date range and then in a query.
    await check(head, "/principal?days=99999", 200, "…and a nonsense window falls back");
    await check(head, "/principal/classes", 200, "…the class list");
    await check(head, "/principal/leave", 200, "…and the requests waiting for them");
    await check(head, "/principal/staff", 200, "…and the staff roster with its records");
    await check(head, "/admin/calendar", 200, "…and the staff calendar, where leave shows");
    await check(head, "/teacher/leave", 200, "a principal takes leave like anybody else");
    // A principal READS the school; they do not mark registers or set it up. Since 72c9c968 (TA-031) the register page
    // admits a principal, for the class a cover row names them on that day, and nothing else (classesIMayTake): this
    // one is named on no cover, so the page is its empty state, with no register drawn and no class to pick (E1 of the
    // CI triage of 15 November 2026; it expected the role's redirect, 307, until then).
    {
      const page = await hit(head, "/teacher/attendance");
      const offered = page.body.includes('data-testid="register-sync"') || page.body.includes('href="/teacher/attendance?classId=');
      results.push({
        role: head.label,
        path: "/teacher/attendance",
        status: page.status,
        expected: 200,
        ok: page.status === 200 && page.body.includes('data-empty-state="true"') && !offered,
        note: offered ? "⚠ …a principal named on no cover was offered a register to take" : "⚠ …but, named on no cover, is given no register to take",
      });
    }
    await check(head, "/attendance/history", 200, "…yet reads every class's past registers");
    await check(head, "/admin/people", 307, "⚠ …nor run the directory");
    await check(head, "/admin/classes/new", 307, "⚠ …nor create classes");
    await check(head, "/admin/promotion", 307, "⚠ …nor move the school up a year");
    await check(head, "/admin/intake", 307, "⚠ …nor admit pupils from a list");
    // Hiring is read from the principal's desk alongside the admin's, but
    // posting is setting the school up — the admin's, like the directory
    // profile — so the desk shows no post or close button and the form page
    // redirects.
    await check(head, "/admin/vacancies", 200, "…and the principal reads the vacancy desk");
    await check(head, "/admin/vacancies/new", 307, "⚠ …but does not post to it");
    // The pages that set the school up — templates, the report card rules,
    // the staff clock, the chapter lists, the admission cycles — the head
    // reads with every form disabled or absent; designing one redirects.
    await check(head, "/admin/certificates", 200, "…reads the certificate templates");
    await check(head, "/admin/certificates/new", 307, "⚠ …but does not design one");
    await check(head, "/admin/report-cards", 200, "…reads the report card rules");
    await check(head, "/admin/staff-attendance", 200, "…reads and marks the staff register, without the clock's form");
    await check(head, "/admin/syllabus", 200, "…reads the chapter lists");
    await check(head, "/admin/admissions", 200, "…reads the admission cycles");
    await check(head, "/admin/admissions/new", 307, "⚠ …but does not design a cycle");
    await check(head, "/vacancies", 200, "…and reads the platform board");
    await check(head, "/enquiries", 200, "…and the school's enquiries");
    await check(head, "/admin/directory", 307, "⚠ …but does not edit the directory profile");
    await check(head, "/bulletin/global", 200, "…and reads the global feed, which once locked principals out by omission");

    const anyClass = await db.class.findFirst({
      where: { schoolId, archivedAt: null },
      select: { id: true },
    });
    if (anyClass) {
      await check(head, `/principal/classes/${anyClass.id}`, 200, "…and drills into one class");
    }
    const elsewhere = await db.class.findFirst({
      where: { schoolId: { not: schoolId } },
      select: { id: true },
    });
    if (elsewhere) {
      await check(
        head,
        `/principal/classes/${elsewhere.id}`,
        404,
        "⚠ …but never into another school's",
      );
    }
  } finally {
    await db.membership.deleteMany({ where: { id: made.id } });
  }
}

/**
 * Report cards.
 *
 * The check that carries the feature is the DRAFT one: a card that has not been
 * published must 404 for the child it is about and for their guardian. Not 403 —
 * a card somebody may not read should not confirm that it exists.
 */
async function reportCards(schoolId: string) {
  /**
   * A class with a LEAD teacher who can be signed in AS, and — preferred — a
   * pupil somebody actually guards.
   *
   * THE PREFERENCE IS NOT COSMETIC. The last check in this function is the one
   * that catches a notification pointing at a page with no report card on it,
   * and it needs a guardian. Taking the first LEAD class picked one whose pupils
   * have none, so that check silently did not run while the report said
   * everything passed.
   */
  const leadWhere = { schoolId, role: "LEAD" as const, teacher: { user: { email: { not: null } } } };
  const leadInclude = {
    teacher: { include: { user: { select: { email: true } } } },
    class: { select: { id: true } },
  };
  const link =
    (await db.classTeacher.findFirst({
      where: {
        ...leadWhere,
        class: {
          enrollments: {
            some: {
              status: "ACTIVE",
              student: {
                user: { email: { not: null } },
                guardianships: { some: { status: "ACTIVE", parent: { email: { not: null } } } },
              },
            },
          },
        },
      },
      include: leadInclude,
    })) ?? (await db.classTeacher.findFirst({ where: leadWhere, include: leadInclude }));

  if (!link?.teacher.user.email) {
    skip("every report-card check", "no LEAD class teacher with an email in this school");
    return;
  }

  const classId = link.class.id;
  const teacherActor = await mint(link.teacher.user.email, "TEACHER", schoolId, "card-teacher");
  await check(
    teacherActor,
    `/teacher/classes/${classId}/report-cards`,
    200,
    "the class teacher builds report cards",
  );

  // A teacher who is NOT this class's lead must be turned away.
  const stranger = await db.membership.findFirst({
    where: {
      schoolId,
      role: "TEACHER",
      status: "ACTIVE",
      user: { email: { not: null } },
      id: { not: link.teacherMembershipId },
      classTeachers: { none: { classId } },
    },
    include: { user: { select: { email: true } } },
  });
  if (stranger?.user.email) {
    const other = await mint(stranger.user.email, "TEACHER", schoolId, "card-stranger");
    // 404, not 403: a screen somebody may not use should not confirm it exists.
    await check(
      other,
      `/teacher/classes/${classId}/report-cards`,
      404,
      "⚠ …and nobody else's class teacher does",
    );
  }

  /**
   * ⚠ AN ADMIN CAN GET THERE.
   *
   * `assertMayWriteCards` has always let an admin through — a class whose
   * teacher left mid-term still has to issue report cards — and nothing linked
   * to the builder from the admin's side. The link now sits on the admin's own
   * class page; this asserts the destination answers them.
   */
  const adminMember = await db.membership.findFirst({
    where: { schoolId, role: "ADMIN", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { email: true } } },
  });
  if (adminMember?.user.email) {
    const adminActor = await mint(adminMember.user.email, "ADMIN", schoolId, "card-admin");
    await check(adminActor, `/admin/classes/${classId}`, 200, "the admin's class page…");
    await check(
      adminActor,
      `/teacher/classes/${classId}/report-cards`,
      200,
      "⚠ …links to report cards, and an admin may write them",
    );
  }

  /**
   * ⚠ A PRINCIPAL WHO IS THIS CLASS'S TEACHER CAN, AND ONE WHO IS NOT CANNOT.
   *
   * `cohort.ts` deliberately lets a school make a principal the LEAD — in a
   * small school the head takes Class 5 on Tuesdays — and the page's role gate
   * turned them away before `assertMayWriteCards` ever ran. Two decisions that
   * contradicted each other. Both halves are checked, because admitting the
   * role without keeping the LEAD test would be the opposite bug.
   */
  const headHost = await db.membership.findFirst({
    where: { schoolId, role: "TEACHER", status: "ACTIVE", user: { email: { not: null } } },
    include: { user: { select: { id: true, email: true } } },
  });
  if (headHost?.user.email) {
    const head = await db.membership.upsert({
      where: {
        userId_schoolId_role: { userId: headHost.user.id, schoolId, role: "PRINCIPAL" },
      },
      create: { userId: headHost.user.id, schoolId, role: "PRINCIPAL", status: "ACTIVE" },
      update: { status: "ACTIVE" },
    });
    try {
      const headActor = await mint(headHost.user.email, "PRINCIPAL", schoolId, "card-principal");
      await check(
        headActor,
        `/teacher/classes/${classId}/report-cards`,
        404,
        "⚠ a principal who is not this class's teacher still cannot write its cards",
      );

      const asLead = await db.classTeacher.upsert({
        where: { classId_teacherMembershipId: { classId, teacherMembershipId: head.id } },
        create: { classId, schoolId, teacherMembershipId: head.id, role: "LEAD" },
        update: { role: "LEAD" },
      });
      try {
        await check(
          headActor,
          `/teacher/classes/${classId}/report-cards`,
          200,
          "⚠ …but one the school made LEAD of it can",
        );
      } finally {
        await db.classTeacher.deleteMany({ where: { id: asLead.id } });
      }
    } finally {
      await db.membership.deleteMany({ where: { id: head.id } });
    }
  }

  // A live draft, and who may open it.
  //
  // A PUPIL WITH A GUARDIAN, preferred over the first one on the roll. The
  // guardian half of this block — the one that catches a notification pointing
  // at a page with no report card on it — is the reason the card exists at all,
  // and picking a pupil nobody guards skipped it silently.
  const pupil =
    (await db.enrollment.findFirst({
      where: {
        classId,
        status: "ACTIVE",
        student: {
          user: { email: { not: null } },
          guardianships: { some: { status: "ACTIVE", parent: { email: { not: null } } } },
        },
      },
      include: { student: { include: { user: { select: { email: true } } } } },
    })) ??
    (await db.enrollment.findFirst({
      where: { classId, status: "ACTIVE" },
      include: { student: { include: { user: { select: { email: true } } } } },
    }));
  if (!pupil?.student.user.email) {
    skip("the report-card reader checks", `no enrolled pupil with an email on class ${classId}`);
    return;
  }

  const draft = await db.reportCard.create({
    data: {
      schoolId,
      classId,
      studentMembershipId: pupil.studentMembershipId,
      title: "ZZ Sweep Draft",
      status: "DRAFT",
      fromDateKey: "2026-01-01",
      toDateKey: "2026-03-31",
    },
  });

  try {
    const pupilActor = await mint(pupil.student.user.email, "STUDENT", schoolId, "card-pupil");
    await check(
      pupilActor,
      `/report-cards/${draft.id}`,
      404,
      "⚠ an unpublished card is invisible to the child it is about",
    );
    await check(teacherActor, `/report-cards/${draft.id}`, 200, "…while their teacher may read it");

    await db.reportCard.update({
      where: { id: draft.id },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    });
    await check(
      pupilActor,
      `/report-cards/${draft.id}`,
      200,
      "…and they may read it once it is published",
    );

    /**
     * ⚠ THE NOTIFICATION'S DESTINATION ACTUALLY SHOWS THE CARD.
     *
     * `publishCards` sends every guardian a notification pointing at
     * /parent/grades, and that page did not read report cards at all. The
     * family tapped "your child's report card is ready" and landed on a page
     * with no report card on it — the one screen the whole feature exists to
     * deliver. A status check could never catch that: the page was a healthy
     * 200 throughout. So this looks at what came back.
     */
    const guardianship = await db.guardianship.findFirst({
      where: { studentMembershipId: pupil.studentMembershipId, status: "ACTIVE" },
      include: { parent: { select: { email: true } } },
    });
    if (!guardianship?.parent.email) {
      skip(
        "the guardian's view of a published report card",
        `no active guardian with an email for the pupil on class ${classId}`,
      );
    } else {
      const guardianActor = await mint(
        guardianship.parent.email,
        "PARENT",
        schoolId,
        "card-guardian",
      );
      const { status, body } = await hit(guardianActor, "/exams?tab=cards");
      results.push({
        role: "card-guardian",
        path: "/exams?tab=cards",
        status,
        expected: 200,
        ok: status === 200 && body.includes("ZZ Sweep Draft"),
        note: "⚠ the published card is ON the page the notification points at",
      });
    }
  } finally {
    await db.reportCard.deleteMany({ where: { id: draft.id } });
  }
}

async function twoSchoolTeacher(riversideId: string, oakfieldId: string) {
  const tom = await db.user.findUniqueOrThrow({ where: { email: "tom@riverside.school" } });
  const oakClass = await db.class.findFirstOrThrow({ where: { schoolId: oakfieldId } });
  const homeClass = await db.classTeacher.findFirstOrThrow({
    where: { teacher: { userId: tom.id, schoolId: riversideId } },
  });

  const second = await db.membership.create({
    data: { userId: tom.id, schoolId: oakfieldId, role: "TEACHER", status: "ACTIVE" },
  });
  // A class he genuinely teaches at the other school, so the only thing between
  // him and it is which school he is currently ACTING for.
  await db.classTeacher.create({
    data: { classId: oakClass.id, schoolId: oakfieldId, teacherMembershipId: second.id, role: "LEAD" },
  });

  try {
    const atRiverside = await mint("tom@riverside.school", "TEACHER", riversideId, "two-school");
    for (const p of ["/switch", "/teacher", "/account", "/teacher/classes"]) {
      await check(atRiverside, p, 200, "a teacher with a post at two schools");
    }

    const { body } = await hit(atRiverside, "/switch");
    results.push({
      role: "two-school",
      path: "/switch",
      status: 200,
      expected: 200,
      ok: body.includes("Riverside") && body.includes("Oakfield"),
      note: "the switcher offers BOTH schools",
    });

    // The widening must not escape listContexts: his OWN class at the other
    // school is still out of reach while he is being a Riverside teacher.
    await check(
      atRiverside,
      `/teacher/classes/${oakClass.id}`,
      404,
      "his own other-school class, while acting for this one",
    );

    // …and switching genuinely re-scopes, in both directions.
    const atOakfield = await mint("tom@riverside.school", "TEACHER", oakfieldId, "two-school");
    await check(atOakfield, `/teacher/classes/${oakClass.id}`, 200, "after switching schools");
    await check(atOakfield, `/teacher/classes/${homeClass.classId}`, 404, "and the first school is now out of reach");
  } finally {
    await db.classTeacher.deleteMany({ where: { teacherMembershipId: second.id } });
    await db.membership.delete({ where: { id: second.id } });
  }
}

/**
 * The front door: an unguessable code, presented by somebody with no session.
 *
 * These are the pages a child or a new member of staff meets FIRST, and they are
 * the ones tenant scoping breaks most quietly — the row a code names is the very
 * thing that would say which school to scope to, so a school-scoped policy
 * refuses the only query that could answer it. Every join code on the
 * installation read as "we could not find that code", and an invitation link as
 * "no longer valid".
 *
 * Signed out on purpose. That is the whole point.
 */
async function joinCodeBootstrap(riversideId: string) {
  const klass = await db.class.findFirstOrThrow({
    where: { schoolId: riversideId, archivedAt: null },
  });
  const creator = await db.membership.findFirstOrThrow({
    where: { schoolId: riversideId, role: "ADMIN" },
  });

  const token = randomBytes(24).toString("base64url");
  const invite = await db.invite.create({
    data: {
      schoolId: riversideId,
      classId: klass.id,
      email: "sweep-invitee@riverside.school",
      role: "TEACHER",
      status: "PENDING",
      tokenHash: createHash("sha256").update(token).digest("hex"),
      createdByMembershipId: creator.id,
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    },
  });

  try {
    const page = await hit(null, `/invite/${token}`);
    results.push({
      role: "anonymous",
      path: "/invite/<token>",
      status: page.status,
      expected: 200,
      // The page renders either way; what matters is whether it could READ the
      // invitation, or fell through to the refusal. Asserted the POSITIVE way
      // round now: the accept form only exists on the branch that read it, so
      // this says what the check means instead of naming the failure's wording.
      ok: page.status === 200 && page.body.includes('id="accept-invite"'),
      note: "a real invitation link, signed out",
    });

    await check(null, `/invite/${randomBytes(24).toString("base64url")}`, 200, "a forged one still renders its refusal");
  } finally {
    await db.invite.delete({ where: { id: invite.id } });
  }
}

/** `--features=on` / `--plans=on`: what this run switched on, put back before it exits, on a throw and on a signal. */
const switches = runSwitches(db, BASE, gateFlags(process.argv));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.once(signal, () => {
    void switches
      .restore()
      .catch((e) => console.error(`✗ could not switch back: ${(e as Error).message} — switch it off at /root/features`))
      .then(() => db.session.deleteMany({ where: { id: { in: minted } } }))
      .finally(() => process.exit(130));
  });
}

async function main() {
  const switched = await switches.on();
  if (switched.features.length || switched.plans.length) console.log(`· switched on for this run, as the ZZ operator: ${[...switched.features, ...switched.plans.map((p) => `plan ${p}`)].join(", ")}`);
  gate = await readGateState(db, "everyone");
  console.log(`· ${describeGateState(gate)}`);
  const riverside = await db.school.findFirst({ where: { name: { contains: "Riverside" } } });
  const oakfield = await db.school.findFirst({ where: { name: { contains: "Oakfield" } } });
  if (!riverside || !oakfield) throw new Error("seed missing");

  // A student who actually belongs to Riverside.
  const studentMembership = await db.membership.findFirst({
    where: { schoolId: riverside.id, role: "STUDENT", status: "ACTIVE" },
    include: { user: true },
  });
  if (!studentMembership?.user.email && !studentMembership) throw new Error("no student");

  const admin = await mint("priya@riverside.school", "ADMIN", riverside.id, "admin");
  const teacher = await mint("tom@riverside.school", "TEACHER", riverside.id, "teacher");
  const otherAdmin = await mint("sam@oakfield.school", "ADMIN", oakfield.id, "oakfield-admin");
  const parent = await mint("parent@example.com", "PARENT", null, "parent");

  // Students may have no email (self-joined), so mint straight off the user row.
  const studentUser = studentMembership!.user;
  touched.add(studentUser.id);
  const studentToken = randomBytes(32).toString("base64url");
  const studentSession = await db.session.create({
    data: {
      userId: studentUser.id,
      tokenHash: createHash("sha256").update(studentToken).digest("hex"),
      activeSchoolId: riverside.id,
      activeRole: "STUDENT",
      userAgent: "sweep",
      // 24h for the same reason as mint(): the run must outlast a slow server.
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  });
  minted.push(studentSession.id);
  const student: Actor = { label: "student", cookie: `edulink_session=${studentToken}; __Host-edulink_session=${studentToken}`, sessionId: "", role: "STUDENT", userId: studentUser.id, schoolId: riverside.id };

  // The warm pass before anything is counted (R-29, sweep-warm.ts): the cheap pages once, every answer thrown away.
  const warmed = await warmUp(BASE, warmPlan([
    { label: admin.label, cookie: admin.cookie, home: ROLE_HOME.ADMIN },
    { label: teacher.label, cookie: teacher.cookie, home: ROLE_HOME.TEACHER },
    { label: otherAdmin.label, cookie: otherAdmin.cookie, home: ROLE_HOME.ADMIN },
    { label: parent.label, cookie: parent.cookie, home: ROLE_HOME.PARENT },
    { label: student.label, cookie: student.cookie, home: ROLE_HOME.STUDENT },
  ]));
  console.log(`· warmed the server: ${warmed.answered} cheap pages in ${(warmed.ms / 1000).toFixed(1)} s, not counted`);

  // The uptime probe: signed out, 200, and it must say the database answered.
  await check(null, "/api/health", 200, "the uptime probe answers signed out");

  // Real ids for the dynamic routes.
  const klass = await db.class.findFirst({ where: { schoolId: riverside.id, archivedAt: null } });
  const teacherClasses = await db.classTeacher.findMany({
    where: { teacher: { user: { email: "tom@riverside.school" } } },
    include: { class: true },
  });
  const teacherClass = teacherClasses[0] ?? null;

  // ALL of this teacher's classes, not just the first, and that distinction was
  // a live bug in this file. It picked any assignment in the school and expected
  // a 404 on the grounds that it belonged to "another teacher's class" — but Tom
  // teaches two, and once the seed put the first assignment in the second of
  // them he legitimately got a 200 and the sweep reported a failure in code that
  // had not changed. The check is only meaningful against a class he does not
  // teach at all.
  const teacherClassIdSet = new Set(teacherClasses.map((t) => t.classId));
  const assignment = await db.assignment.findFirst({
    where: { schoolId: riverside.id, classId: { notIn: [...teacherClassIdSet] } },
  });
  // An assignment in a class this teacher actually teaches. Picking any
  // assignment gets a correct 404 and reads as a bug — teachers are scoped to
  // their own classes, not merely to their school.
  // NOT a GLOBAL post: /bulletin/[postId] is the SCHOOL bulletin, and a post
  // published to the global feed correctly 404s there — it lives at
  // /bulletin/global instead.
  const post = await db.post.findFirst({
    where: { schoolId: riverside.id, status: "APPROVED", scope: { not: "GLOBAL" } },
  });
  const thread = await db.remarkThread.findFirst({ where: { schoolId: riverside.id } });

  /* ---- public routes, signed out ---- */
  for (const p of [
    "/", "/login", "/register", "/join", "/join/student", "/join/parent", "/offline",
    // The two pages the stores need a signed-out URL for: PRIVACY_URL and ACCOUNT_DELETION_URL in apps/mobile/store.
    "/privacy", "/delete-account",
    "/manifest.webmanifest",
    // Getting back in, which by definition nobody signed in is doing — and
    // which has to work for somebody whose sessions their own reset just
    // revoked.
    "/forgot", "/first-signin", "/first-signin?handle=amara.k4f9", "/forgot?id=someone%40example.test", "/login?reset=1",
    /**
     * ⚠ THE TWO ROUTES THAT DID NOT EXIST while the app emailed links to them.
     * Registration sent `/verify?token=…` and the login page sent
     * `/magic?token=…`, and both 404ed — which this sweep did not catch for the
     * only reason it could not: a route nothing links to INSIDE the app is a
     * route a link-following sweep never visits. They are listed by hand now.
     *
     * Bare and with a junk token, because both have to answer a person holding
     * a mangled link, and both must do it signed out.
     */
    "/verify", "/verify?token=not-a-real-token",
    // The three ways a sign-in link can fail, each landing on the login form
    // with its own sentence. `/magic` itself is a route handler and redirects.
    "/login?link=expired", "/login?link=used", "/login?link=bad",
  ]) {
    await check(null, p);
  }
  /**
   * ⚠ A DEAD SIGN-IN LINK REDIRECTS, IT DOES NOT RENDER. `/magic` is a route
   * handler because signing somebody in writes a cookie, which Next.js refuses
   * from a Server Component. The first version was a page, and it rendered
   * perfectly for every FAILING token — so a junk token here went green while
   * the success path 500ed. That is why this asserts the redirect rather than a
   * 200, and why a real emailed link was opened by hand.
   */
  // Since 2026-09-24 a magic link shows a "Continue" page on GET and is spent on POST, so a mail scanner following it burns nothing; a dead token is refused at the POST.
  await check(null, "/magic?token=not-a-real-token", 200, "a sign-in link shows the continue page; the token is spent on POST");
  await check(null, "/magic", 307, "no token at all goes to the form");
  /**
   * The mailbox is NODE_ENV-gated, so the right answer depends on which server
   * the sweep was pointed at: it must 404 in production and must OPEN in dev,
   * where it is the only way to read the links the app "sent". Asserting the
   * production answer unconditionally kept this line red on every dev run,
   * which is how a real failure learns to hide behind an expected one. The
   * sweep tells the servers apart by a fingerprint in any page's own HTML:
   * webpack's `next dev` cache-busts its static chunks with `?v=<timestamp>`,
   * Turbopack's `next dev` ships its HMR client as a chunk that names itself
   * (`[turbopack]…hmr-client`, URL-encoded in the HTML), and a production
   * build does neither — it serves hashed filenames only.
   */
  const probe = await hit(null, "/login");
  const devServer =
    /\/_next\/static\/[^"]*\?v=/.test(probe.body) ||
    /%5Bturbopack%5D[^"]*hmr-client/.test(probe.body);
  await check(
    null,
    "/dev/mailbox",
    devServer ? 200 : 404,
    devServer ? "the dev mailbox opens on a dev server" : "must 404 in production",
  );
  await check(null, "/admin", 307, "signed-out admin redirects to login");
  await check(null, "/api/push", 401, "unauthenticated push registration");
  // Joining two accounts needs one of them to be signed in ALREADY — that is
  // half the authorisation. A signed-out merge form would be a password
  // prompt for arbitrary accounts, offered to anybody.
  await check(null, "/account/merge", 307, "signed-out account merge redirects to login");

  /* ---- admin ---- */
  for (const p of [
    "/admin", "/admin/classes", "/admin/classes/new", "/admin/invites", "/admin/invites/new",
    "/admin/people", "/admin/people?q=a", "/admin/people?role=STUDENT",
    "/admin/settings", "/admin/calendar", "/bulletin", "/bulletin/global", "/experts", "/mentoring", "/bulletin?filter=mine", "/bulletin?filter=pending",
    "/bulletin/new", "/notifications", "/notifications?tab=unread", "/account", "/account/merge", "/switch",
    "/remarks", "/admin/people/export",
    // Cross-school outreach: the directory desk, the vacancy desk, the board.
    "/admin/vacancies", "/admin/vacancies/new", "/vacancies", "/explore", "/enquiries",
    // People who typed a code, or asked to be linked to a pupil, and wait for a yes.
    "/joins",
  ]) {
    await check(admin, p);
  }
  // The safety centre is one of the head's pages (owner-batch-item9): Riverside's admin opens it only holding them (or
  // while the school has no head); without them, typed in, it is the app's 404.
  {
    const holds = (await officeDutiesAt(riverside.id, "priya@riverside.school")).includes("HEAD_PAGES");
    await check(admin, "/admin/safety", holds ? 200 : 404, holds ? "the safety centre, for an admin holding the head's pages" : "the safety centre is the head's: an admin without the head's pages is answered 404");
  }
  // The queue is the deciders': a pupil and a guardian are sent home, and
  // somebody signed out to the login page.
  await check(student, "/joins", 307, "a pupil decides nobody's join");
  await check(parent, "/joins", 307, "a guardian's queue is /parent/claims");
  await check(null, "/joins", 307, "signed out");
  await check(null, "/join/waiting", 307, "signed out");
  // The directory profile moved onto Settings; the old route lands on the card.
  await check(admin, "/admin/directory", 307, "directory profile edited on Settings now");
  // Messages are teacher↔parent, so an admin is sent to pick a role rather than
  // shown a compose box they cannot post from.
  await check(admin, "/remarks/new", 307, "admin is not a teacher here");
  if (klass) await check(admin, `/teacher/classes/${klass.id}`, 200, "admin viewing a class");

  /* ---- teacher ---- */
  for (const p of [
    "/teacher", "/teacher/attendance", "/teacher/assignments", "/teacher/assignments/new",
    "/teacher/classes", "/bulletin", "/bulletin/global", "/experts", "/mentoring", "/bulletin/new", "/remarks", "/remarks/new",
    "/notifications", "/account", "/account/merge", "/switch", "/mentoring",
    // A teacher browses the platform-wide board and their own enquiries.
    "/vacancies", "/explore", "/enquiries", "/joins",
  ]) {
    await check(teacher, p);
  }
  if (teacherClass) await check(teacher, `/teacher/classes/${teacherClass.classId}`);
  const ownAssignment = teacherClass
    ? await db.assignment.findFirst({ where: { classId: teacherClass.classId } })
    : null;
  if (ownAssignment) {
    await check(teacher, `/teacher/assignments/${ownAssignment.id}`, 200, "gradebook");
  }
  if (assignment) {
    await check(teacher, `/teacher/assignments/${assignment.id}`, 404, "another teacher's class");
  }
  if (assignment) await check(admin, `/teacher/assignments/${assignment.id}`, 200, "gradebook");

  /* ---- student ---- */
  for (const p of [
    "/student", "/student/assignments", "/student/assignments?tab=marked", "/exams?tab=cards", "/student/profile",
    "/student/practice", "/student/practice?subject=MATHS", "/mentoring", "/bulletin", "/bulletin/global",
    "/bulletin/new", "/notifications", "/account", "/account/merge", "/record",
    // A pupil is now a participant in their own conversations with a teacher,
    // and may ask for a mentor.
    "/remarks", "/remarks/new", "/mentoring",
  ]) {
    await check(student, p);
  }
  if (post) await check(student, `/bulletin/${post.id}`);

  /* ---- practice: the question bank is shared, the practising is not ---- */
  const topic = await db.quizTopic.findFirst({ orderBy: { slug: "asc" }, select: { slug: true } });
  if (topic) {
    await check(student, `/student/practice/${topic.slug}`, 200, "a pupil may practise");
    // The bank is global, so a pupil at the OTHER school reaches the same topic.
    // What must never cross is their attempts, which are school-scoped rows.
    await check(teacher, `/student/practice/${topic.slug}`, 307, "practice is not a teacher's page");
    await check(parent, `/student/practice/${topic.slug}`, 307, "nor a guardian's");
  }
  await check(student, "/student/practice/no-such-topic", 404, "an invented topic slug");
  // decision 0008 (7 Nov 2026): a set a teacher assigned opens once at its own page, outside the practice layout; an invented one is not found.
  await check(student, "/student/practice-once/czzsweepnoassignment0000000", 404, "an invented one-time set");

  /* ---- parent ---- */
  for (const p of [
    "/parent", "/parent/attendance", "/parent/assignments", "/parent/assignments?tab=marked", "/exams?tab=cards", "/parent/settings", "/remarks",
    "/notifications", "/account", "/account/merge", "/switch", "/record",
    // A guardian can now START a conversation, not only reply to one.
    "/remarks/new",
    // A parent explores other schools and keeps their enquiry threads.
    "/explore", "/enquiries",
    // Somebody asking to be linked to their child waits on them as well as the office.
    "/parent/claims",
  ]) {
    await check(parent, p);
  }

  // A guardian reads the global feed through their CHILDREN'S schools: the
  // hide set is the union across them, so nothing a child's school took down
  // is shown. The old answer here — 307 to a switcher that had no school to
  // offer a parent — was a locked door with a sign saying "use the door",
  // found by a person testing with children at two schools.
  await check(parent, "/bulletin/global", 200, "⚠ a guardian reads the global feed through their children's schools");
  if (thread) await check(parent, `/remarks/${thread.id}`, 200, "own thread");

  /* ---- health card: the printable document, opened by the people the lib admits ---- */
  const healthChild = await db.guardianship.findFirst({
    // Their child AT RIVERSIDE, by name: they have one at Oakfield too, and
    // which came first was the database's choice and not the sweep's.
    where: { parent: { email: "parent@example.com" }, status: "ACTIVE", studentSchoolId: riverside.id },
    select: { studentMembershipId: true },
  });
  if (healthChild) {
    await check(parent, `/parent/health?child=${healthChild.studentMembershipId}`, 200, "a guardian reads the child's health card");
    await check(parent, `/health/cards/${healthChild.studentMembershipId}`, 200, "…and prints it");
    await check(admin, `/health/cards/${healthChild.studentMembershipId}`, 200, "the office prints any pupil's card");
    await check(otherAdmin, `/health/cards/${healthChild.studentMembershipId}`, 404, "⚠ another school's office cannot, by id");
    await check(null, `/health/cards/${healthChild.studentMembershipId}`, 307, "signed-out card redirects to login");
  }
  if (teacherClass) {
    const taught = await db.enrollment.findFirst({ where: { classId: teacherClass.classId, status: "ACTIVE" }, select: { studentMembershipId: true } });
    if (taught) await check(teacher, `/health/cards/${taught.studentMembershipId}`, 200, "a teacher prints the card of a pupil they teach");
    const notTaught = await db.enrollment.findFirst({
      where: { schoolId: riverside.id, status: "ACTIVE", classId: { notIn: [...teacherClassIdSet] } },
      select: { studentMembershipId: true },
    });
    if (notTaught) await check(teacher, `/health/cards/${notTaught.studentMembershipId}`, 404, "⚠ …and not one they do not");
  }
  await check(parent, "/health/cards/cnope00000000000000000000", 404, "an invented card id");

  /* ---- incident log: the pupil's file, read by the people the lib admits ---- */
  // The fixtures' two incidents are ZZ Northgate's (a closed grazed knee on
  // pupil01, an open sick-room visit on pupil02), so the actors here are that
  // school's office, a teacher of pupil02's class and pupil02's guardian, minted
  // for the length of this block; Riverside's own log is walked by everyNavLink.
  const northgate = await db.school.findFirst({ where: { name: "ZZ Northgate School" }, select: { id: true } });
  const openIncident = northgate
    ? await db.incident.findFirst({ where: { schoolId: northgate.id, status: "OPEN" }, select: { id: true, studentMembershipId: true } })
    : null;
  if (northgate && openIncident) {
    const zzAdmin = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    const zzGuardian = await db.guardianship.findFirst({
      where: { studentMembershipId: openIncident.studentMembershipId, status: "ACTIVE" },
      select: { parent: { select: { email: true } } },
    });
    const zzTeaching = await db.classTeacher.findFirst({
      where: { class: { schoolId: northgate.id, enrollments: { some: { studentMembershipId: openIncident.studentMembershipId, status: "ACTIVE" } } }, teacher: { status: "ACTIVE" } },
      select: { classId: true, teacher: { select: { user: { select: { email: true } } } } },
    });
    await check(zzAdmin, "/admin/incidents", 200, "the office reads the school's incident log");
    await check(zzAdmin, "/admin/incidents?status=CLOSED", 200, "…and the closed ones");
    await check(zzAdmin, `/admin/incidents?status=ALL&student=${openIncident.studentMembershipId}`, 200, "…and one pupil's file");
    await check(zzAdmin, `/incidents/${openIncident.id}`, 200, "…and opens an incident");
    await check(zzAdmin, `/incidents/new?student=${openIncident.studentMembershipId}`, 200, "…and records one for any pupil");
    await check(admin, `/incidents/${openIncident.id}`, 404, "⚠ another school's office cannot, by id");
    await check(otherAdmin, `/incidents/${openIncident.id}`, 404, "⚠ …nor a third school's");
    await check(null, `/incidents/${openIncident.id}`, 307, "signed-out incident redirects to login");
    await check(null, "/admin/incidents", 307, "signed-out log redirects to login");
    if (zzGuardian?.parent.email) {
      const zzParent = await mint(zzGuardian.parent.email, "PARENT", null, "zz-parent");
      await check(zzParent, `/parent/incidents?child=${openIncident.studentMembershipId}`, 200, "a guardian reads the child's incidents");
      await check(zzParent, `/parent/incidents?child=${openIncident.studentMembershipId}&incident=${openIncident.id}`, 200, "…landing from the notification");
      await check(zzParent, `/incidents/${openIncident.id}`, 307, "⚠ …but the staff record is not a guardian's page");
    }
    if (zzTeaching?.teacher.user.email) {
      const zzTeacher = await mint(zzTeaching.teacher.user.email, "TEACHER", northgate.id, "zz-teacher");
      await check(zzTeacher, "/teacher/incidents", 200, "a teacher reads their own pupils' incidents");
      await check(zzTeacher, `/incidents/${openIncident.id}`, 200, "…and opens one on a pupil they teach");
      await check(zzTeacher, `/incidents/new?student=${openIncident.studentMembershipId}`, 200, "…and records one for a pupil they teach");
      await check(zzTeacher, "/admin/incidents", 307, "⚠ …but not the whole school's log");
      // A pupil in none of this teacher's classes, not merely in another class: since 27 October 2026 (item 1 of the
      // owner's batch) a teacher teaches a class through a ClassTeacher row OR a timetable lesson, so the pupil's class
      // must name this teacher neither way.
      const notTaught = await db.enrollment.findFirst({
        where: {
          schoolId: northgate.id,
          status: "ACTIVE",
          student: {
            enrollments: {
              none: {
                status: "ACTIVE",
                class: {
                  OR: [
                    { teachers: { some: { teacher: { user: { email: zzTeaching.teacher.user.email } } } } },
                    { timetableSlots: { some: { teacher: { user: { email: zzTeaching.teacher.user.email } } } } },
                  ],
                },
              },
            },
          },
        },
        select: { studentMembershipId: true },
      });
      if (notTaught) await check(zzTeacher, `/incidents/new?student=${notTaught.studentMembershipId}`, 404, "⚠ …and not for one they do not");
      else skip("incident for a pupil not taught", "every ZZ Northgate pupil is in a class this teacher takes on the register or the timetable");
    }
  } else {
    skip("incident log", "no ZZ fixtures with an open incident (run zz:fixtures)");
  }
  await check(admin, "/incidents/cnope00000000000000000000", 404, "an invented incident id");
  await check(admin, "/incidents/new", 404, "recording with no pupil named");

  /* ---- circular reach: the notice, its report, the print sheet and the waiting list ---- */
  // The fixtures' circular is ZZ Northgate's (annual-day consent, audience
  // PARENTS, told a day ago), so the actors are that school's office, a
  // teacher with a class and a guardian, minted for the length of this block.
  const circular = northgate
    ? await db.post.findFirst({ where: { schoolId: northgate.id, requiresAck: true, status: "APPROVED" }, select: { id: true } })
    : null;
  if (northgate && circular) {
    const zzAdmin = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzAdmin, "/admin/circulars", 200, "the office reads the school's circulars");
    await check(zzAdmin, `/bulletin/${circular.id}`, 200, "…and opens a circular with its reach report");
    await check(zzAdmin, `/bulletin/${circular.id}/print`, 200, "…and the print sheet for the notice board");
    await check(zzAdmin, `/bulletin/${circular.id}/outstanding`, 200, "…and downloads the waiting list");
    await check(zzAdmin, `/bulletin/${circular.id}/outstanding?format=xlsx`, 200, "…and as a workbook");
    await check(admin, `/bulletin/${circular.id}/print`, 404, "⚠ another school's office cannot print it");
    await check(admin, `/bulletin/${circular.id}/outstanding`, 404, "⚠ …nor download its waiting list");
    await check(null, `/bulletin/${circular.id}/print`, 307, "signed-out print sheet redirects to login");
    await check(null, "/admin/circulars", 307, "signed-out circulars list redirects to login");
    const zzTeaching = await db.classTeacher.findFirst({
      where: { class: { schoolId: northgate.id, archivedAt: null }, teacher: { status: "ACTIVE" } },
      select: { teacher: { select: { user: { select: { email: true } } } } },
    });
    if (zzTeaching?.teacher.user.email) {
      const zzTeacher = await mint(zzTeaching.teacher.user.email, "TEACHER", northgate.id, "zz-teacher");
      await check(zzTeacher, `/bulletin/${circular.id}`, 200, "a teacher reads the circular and their classes' reach");
      await check(zzTeacher, "/admin/circulars", 307, "⚠ …but not the office's list");
    }
    const zzGuardian = await db.guardianship.findFirst({ where: { studentSchoolId: northgate.id, status: "ACTIVE" }, select: { parent: { select: { email: true } } } });
    if (zzGuardian?.parent.email) {
      const zzParent = await mint(zzGuardian.parent.email, "PARENT", null, "zz-parent");
      await check(zzParent, `/bulletin/${circular.id}`, 200, "a guardian reads the circular");
      await check(zzParent, "/admin/circulars", 307, "⚠ …but not the office's list");
      await check(zzParent, `/bulletin/${circular.id}/outstanding`, 404, "⚠ …nor the waiting list");
    }
  } else {
    skip("circular reach", "no ZZ fixtures with a circular (run zz:fixtures)");
  }

  /* ---- staff attendance: the office's register and the month, a teacher's own days ---- */
  // Riverside's own office, teacher and guardian; the dates are the server's
  // calendar, which the library clamps to the school's own today.
  {
    const staffToday = new Date();
    const staffYesterday = new Date(staffToday.getTime() - 86_400_000).toISOString().slice(0, 10);
    const staffMonth = staffToday.toISOString().slice(0, 7);
    await check(admin, "/admin/staff-attendance", 200, "the office reads today's staff register");
    await check(admin, `/admin/staff-attendance?date=${staffYesterday}`, 200, "…and yesterday's");
    await check(admin, `/admin/staff-attendance?month=${staffMonth}`, 200, "…and this month, person by person");
    await check(admin, `/admin/staff-attendance/export?month=${staffMonth}`, 200, "…and downloads the month");
    await check(admin, `/admin/staff-attendance/export?month=${staffMonth}&format=xlsx`, 200, "…and as a workbook");
    await check(teacher, "/teacher/attendance/me", 200, "a teacher reads their own attendance");
    await check(teacher, "/admin/staff-attendance", 307, "⚠ …but not the office's register");
    await check(parent, "/teacher/attendance/me", 307, "⚠ a guardian has no staff attendance");
    await check(parent, "/admin/staff-attendance", 307, "⚠ …nor the register");
    await check(null, "/admin/staff-attendance", 307, "signed-out register redirects to login");
    await check(null, "/teacher/attendance/me", 307, "signed-out own attendance redirects to login");
  }

  /* ---- substitutions: the board for the day, its print, a teacher's covers; the teaching week on settings ---- */
  // Riverside's own office, teacher and guardian. The board is empty on a
  // day nobody is away, and closed on a day the school does not teach, and
  // both render; the pages are the office's alone.
  {
    // The school's own today, on its clock (TA-463), as the board reads it; the UTC date is its yesterday before 05:30 IST.
    const boardToday = todayKey(riverside.timezone);
    await check(admin, "/admin/substitutions", 200, "the office reads today's substitution board");
    await check(admin, `/admin/substitutions?date=${boardToday}`, 200, "…and by date");
    await check(admin, `/admin/substitutions/print?date=${boardToday}`, 200, "…and prints it");
    await check(admin, "/admin/settings", 200, "the settings page carries the teaching week");
    await check(teacher, "/admin/substitutions", 307, "⚠ a teacher is not shown the board");
    await check(teacher, "/teacher", 200, "a teacher's Today carries their covers");
    await check(parent, "/admin/substitutions", 307, "⚠ a guardian has no board");
    await check(parent, `/admin/substitutions/print?date=${boardToday}`, 307, "⚠ …nor its print");
    await check(null, "/admin/substitutions", 307, "signed-out board redirects to login");
  }

  /* ---- report card rules: the office's editor; the configurable card and its PDF ---- */
  // ZZ Northgate carries a published Term 1 set for its grade-3 class; the
  // actors are its office, that class's lead teacher, and the guardian of a
  // pupil on it. The PDF endpoints answer as documents, so the sweep asks
  // only for the status.
  const cardsClass = northgate
    ? await db.reportCard.findFirst({ where: { schoolId: northgate.id, status: "PUBLISHED" }, orderBy: { createdAt: "asc" }, select: { id: true, classId: true, title: true, studentMembershipId: true } })
    : null;
  if (northgate && cardsClass) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzOffice, "/admin/report-cards", 200, "the office reads the report card rules");
    await check(zzOffice, `/report-cards/${cardsClass.id}`, 200, "…and a published card with its subjects and grades");
    await check(zzOffice, `/api/v1/shared/report-cards/${cardsClass.id}/pdf`, 200, "…and downloads it as a PDF");
    await check(zzOffice, `/api/v1/teaching/classes/${cardsClass.classId}/report-cards/pdf?title=${encodeURIComponent(cardsClass.title)}`, 200, "…and the whole set as one PDF");
    await check(zzOffice, `/teacher/classes/${cardsClass.classId}/report-cards`, 200, "…and the builder with its build modes and co-scholastic entry");
    const lead = await db.classTeacher.findFirst({ where: { classId: cardsClass.classId, role: "LEAD" }, select: { teacher: { select: { user: { select: { email: true } } } } } });
    const guardian = await db.guardianship.findFirst({ where: { studentMembershipId: cardsClass.studentMembershipId, status: "ACTIVE" }, select: { parent: { select: { email: true } } } });
    if (lead?.teacher.user.email) {
      const zzLead = await mint(lead.teacher.user.email, "TEACHER", northgate.id, "zz-lead");
      await check(zzLead, `/teacher/classes/${cardsClass.classId}/report-cards`, 200, "the class teacher opens the builder");
      await check(zzLead, "/admin/report-cards", 307, "⚠ …but not the rules");
    }
    if (guardian?.parent.email) {
      const zzParent = await mint(guardian.parent.email, "PARENT", null, "zz-parent");
      await check(zzParent, `/report-cards/${cardsClass.id}`, 200, "a guardian reads the child's card");
      await check(zzParent, `/api/v1/shared/report-cards/${cardsClass.id}/pdf`, 200, "…and downloads its PDF");
      await check(zzParent, "/admin/report-cards", 307, "⚠ …but not the rules");
    }
    await check(null, "/admin/report-cards", 307, "signed-out rules redirect to login");
  } else {
    skip("report card rules", "no ZZ fixtures with a published report card (run zz:fixtures)");
  }

  /* ---- the school website by slug: the office's own view, never public (16 Oct 2026) ---- */
  // A site is public only on its school's own domain (/sites/by-host/<host> through the middleware); /sites/<slug>
  // on the app's host is the published version for that school's office and head alone, 404 for anyone else.
  const zzSite = northgate ? await db.schoolSiteVersion.findFirst({ where: { schoolId: northgate.id, liveAt: { not: null } }, select: { schoolSlug: true } }) : null;
  if (northgate && zzSite) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzOffice, `/sites/${zzSite.schoolSlug}`, 200, "the office sees its own published website by slug");
    await check(null, `/sites/${zzSite.schoolSlug}`, 404, "⚠ …which is not public: a site is public only on its school's own domain");
    await check(otherAdmin, `/sites/${zzSite.schoolSlug}`, 404, "⚠ …nor another school's office's");
  } else {
    skip("school website by slug", "no ZZ fixture website is published (run zz:fixtures)");
  }

  /* ---- certificates: the office's templates, records and issue pages; the document, its PDF and the public check ---- */
  // ZZ Northgate carries templates in three languages and issued certificates
  // on its grade-3 pupils; the actors are its office, the class's lead
  // teacher, a guardian of a pupil with a certificate, and nobody at all for
  // the public check.
  const zzCert = northgate ? await db.issuedCertificate.findFirst({ where: { schoolId: northgate.id, revokedAt: null }, orderBy: { issuedAt: "asc" }, select: { id: true, code: true, studentMembershipId: true, student: { select: { enrollments: { where: { status: "ACTIVE" }, select: { classId: true }, take: 1 } } } } }) : null;
  if (northgate && zzCert) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzOffice, "/admin/certificates", 200, "the office reads its certificate templates");
    await check(zzOffice, "/admin/certificates/issue", 200, "…and the issue page");
    await check(zzOffice, `/admin/certificates/issue?membershipId=${zzCert.studentMembershipId}`, 200, "…for one pupil");
    await check(zzOffice, "/admin/certificates/issued", 200, "…and the issued list");
    await check(zzOffice, "/admin/records", 200, "…and the pupil records with what is blank");
    await check(zzOffice, `/admin/records/${zzCert.studentMembershipId}`, 200, "…and one pupil's record");
    await check(zzOffice, `/certificates/${zzCert.id}`, 200, "…and an issued certificate");
    await check(zzOffice, `/api/v1/shared/certificates/${zzCert.id}/pdf`, 200, "…and its PDF");
    const zzClassId = zzCert.student.enrollments[0]?.classId;
    const lead = zzClassId ? await db.classTeacher.findFirst({ where: { classId: zzClassId, role: "LEAD" }, select: { teacher: { select: { user: { select: { email: true } } } } } }) : null;
    if (lead?.teacher.user.email) {
      const zzLead = await mint(lead.teacher.user.email, "TEACHER", northgate.id, "zz-lead");
      await check(zzLead, `/certificates/${zzCert.id}`, 200, "the class teacher reads a pupil's certificate");
      await check(zzLead, "/admin/certificates", 307, "⚠ …but not the templates");
      await check(zzLead, "/admin/records", 307, "⚠ …nor the records list");
    }
    const guardian = await db.guardianship.findFirst({ where: { studentMembershipId: zzCert.studentMembershipId, status: "ACTIVE" }, select: { parent: { select: { email: true } } } });
    if (guardian?.parent.email) {
      const zzParent = await mint(guardian.parent.email, "PARENT", null, "zz-parent");
      await check(zzParent, `/parent/record?child=${zzCert.studentMembershipId}`, 200, "a guardian fills the child's record");
      await check(zzParent, "/parent/certificates", 200, "…and reads the child's certificates");
      await check(zzParent, `/certificates/${zzCert.id}`, 200, "…and one of them");
      await check(zzParent, `/api/v1/shared/certificates/${zzCert.id}/pdf`, 200, "…and its PDF");
      await check(zzParent, "/admin/certificates", 307, "⚠ …but not the templates");
    }
    const zzPupil = await db.membership.findUnique({ where: { id: zzCert.studentMembershipId }, select: { user: { select: { email: true } } } });
    if (zzPupil?.user.email) {
      const zzStudent = await mint(zzPupil.user.email, "STUDENT", northgate.id, "zz-pupil");
      await check(zzStudent, "/student/record", 200, "a pupil fills their own record");
      await check(zzStudent, "/student/certificates", 200, "…and reads their certificates");
    }
    await check(null, `/certificates/check?code=${zzCert.code}`, 200, "anyone checks a printed code");
    await check(null, "/certificates/check", 200, "…or opens the check page");
    await check(null, `/certificates/${zzCert.id}`, 307, "signed-out certificate redirects to login");
    await check(null, "/admin/certificates", 307, "signed-out templates redirect to login");
  } else {
    skip("certificates", "no ZZ fixtures with an issued certificate (run zz:fixtures)");
  }

  /* ---- certificate requests: the family's ask on their certificates page, the office's queue and the issue page pre-filled from it ---- */
  // ZZ Northgate carries a pending request from one of its pupils; the
  // actors are its office, that pupil, the pupil's guardian and the class's
  // lead teacher, who has no certificates page of their own.
  const zzRequest = northgate
    ? await db.certificateRequest.findFirst({ where: { schoolId: northgate.id, status: "PENDING" }, select: { id: true, studentMembershipId: true, student: { select: { user: { select: { email: true } }, enrollments: { where: { status: "ACTIVE" }, select: { classId: true }, take: 1 } } } } })
    : null;
  if (northgate && zzRequest) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzOffice, "/admin/certificates/issue", 200, "the office reads the issue page with the families' queue");
    await check(zzOffice, `/admin/certificates/issue?membershipId=${zzRequest.studentMembershipId}&requestId=${zzRequest.id}`, 200, "…pre-filled from a pending request");
    if (zzRequest.student.user.email) {
      const zzStudent = await mint(zzRequest.student.user.email, "STUDENT", northgate.id, "zz-pupil");
      await check(zzStudent, "/student/certificates", 200, "the pupil who asked reads their request");
      await check(zzStudent, "/admin/certificates/issue", 307, "⚠ …but not the office's queue");
    }
    const asker = await db.guardianship.findFirst({ where: { studentMembershipId: zzRequest.studentMembershipId, status: "ACTIVE" }, select: { parent: { select: { email: true } } } });
    if (asker?.parent.email) {
      const zzParent = await mint(asker.parent.email, "PARENT", null, "zz-parent");
      await check(zzParent, `/parent/certificates?child=${zzRequest.studentMembershipId}`, 200, "the pupil's guardian reads the child's request");
    }
    const requestClassId = zzRequest.student.enrollments[0]?.classId;
    const requestLead = requestClassId ? await db.classTeacher.findFirst({ where: { classId: requestClassId, role: "LEAD" }, select: { teacher: { select: { user: { select: { email: true } } } } } }) : null;
    if (requestLead?.teacher.user.email) {
      const zzLead = await mint(requestLead.teacher.user.email, "TEACHER", northgate.id, "zz-lead");
      await check(zzLead, "/student/certificates", 307, "⚠ the class teacher has no pupil's certificates page");
      await check(zzLead, "/admin/certificates/issue", 307, "⚠ …nor the office's queue");
    }
    await check(null, "/student/certificates", 307, "signed-out certificates redirect to login");
  } else {
    skip("certificate requests", "no ZZ fixtures with a pending certificate request (run zz:fixtures)");
  }

  /* ---- the UDISE+ PEN: the office finds a pupil by it, a wrong shape is a sentence, the person page carries it, a teacher is turned away ---- */
  // ZZ Northgate's grade-3 records carry PENs on their accounts; the actors
  // are its office, whose page answers the lookup, and a lead teacher, who
  // has no records page.
  const zzPenHolder = northgate
    ? await db.user.findFirst({ where: { penNumber: { not: null }, memberships: { some: { schoolId: northgate.id, role: "STUDENT", status: "ACTIVE", leftAt: null } } }, select: { penNumber: true, memberships: { where: { schoolId: northgate.id, role: "STUDENT", status: "ACTIVE", leftAt: null }, select: { id: true }, take: 1 } } })
    : null;
  const zzPenMembership = zzPenHolder?.memberships[0];
  if (northgate && zzPenHolder?.penNumber && zzPenMembership) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzOffice, `/admin/records?pen=${zzPenHolder.penNumber}`, 200, "the office finds a pupil on the roll by their PEN");
    await check(zzOffice, "/admin/records?pen=123", 200, "…and a wrong shape is the format sentence, not a broken page");
    await check(zzOffice, `/people/${zzPenMembership.id}`, 200, "…and the pupil's person page carries the PEN");
    const penLeadClass = await db.class.findFirst({ where: { schoolId: northgate.id, archivedAt: null, teachers: { some: { role: "LEAD" } } }, select: { teachers: { where: { role: "LEAD" }, select: { teacher: { select: { user: { select: { email: true } } } } }, take: 1 } } });
    const penLeadEmail = penLeadClass?.teachers[0]?.teacher.user.email;
    if (penLeadEmail) {
      const zzLead = await mint(penLeadEmail, "TEACHER", northgate.id, "zz-lead");
      await check(zzLead, `/admin/records?pen=${zzPenHolder.penNumber}`, 307, "⚠ a class teacher cannot look a PEN up");
    } else {
      skip("pen teacher", "no lead teacher at ZZ Northgate");
    }
  } else {
    skip("pen", "no ZZ pupil with a PEN on the account (run zz:fixtures)");
  }

  /* ---- PEN change approval: the office and the head read the pending correction on the pupil's record, the guardian on the child's ---- */
  // ZZ Northgate carries one pending correction; the actors are its office,
  // its head, who decides on the same page, and the pupil's guardian, whose
  // word is the other half.
  // Pending first, else the newest: the API sweep settles the fixture's request, and the pages read a settled one too.
  const zzPenChange = northgate ? (await db.penChangeRequest.findFirst({ where: { schoolId: northgate.id, status: "PENDING" }, select: { id: true, studentMembershipId: true } })) ?? (await db.penChangeRequest.findFirst({ where: { schoolId: northgate.id }, orderBy: { createdAt: "desc" }, select: { id: true, studentMembershipId: true } })) : null;
  if (northgate && zzPenChange) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzOffice, `/admin/records/${zzPenChange.studentMembershipId}`, 200, "the office reads the pupil's record with the pending PEN correction and its withdraw");
    await check(zzOffice, "/admin/records", 200, "…and the records page lists the corrections waiting");
    const zzPrincipal = await mint("zz.principal@zz.test", "PRINCIPAL", northgate.id, "zz-principal");
    await check(zzPrincipal, `/admin/records/${zzPenChange.studentMembershipId}`, 200, "the head reads the same page with approve and reject");
    await check(zzPrincipal, "/principal", 200, "…and the overview counts the correction waiting");
    const penGuardian = await db.guardianship.findFirst({ where: { studentMembershipId: zzPenChange.studentMembershipId, status: "ACTIVE" }, select: { parent: { select: { email: true } } } });
    if (penGuardian?.parent.email) {
      const zzParent = await mint(penGuardian.parent.email, "PARENT", null, "zz-parent");
      await check(zzParent, `/parent/record?child=${zzPenChange.studentMembershipId}`, 200, "the guardian reads the correction on the child's record with their own decision");
      await check(zzParent, "/parent", 200, "…and the overview carries the notice");
    } else {
      skip("pen change guardian", "the pupil with the pending PEN change has no active guardian");
    }
  } else {
    skip("pen change", "no ZZ pending PEN change request (run zz:fixtures)");
  }

  /* ---- admissions: the office's cycles, sittings and pipeline; the family's applications and the school's door ---- */
  // ZZ Northgate carries an open cycle with sittings and applications from
  // its first guardian in every state plus a walk-in; the actors are its
  // office, the class's lead teacher, that guardian minted with no school,
  // and nobody at all.
  const zzCycle = northgate ? await db.admissionCycle.findFirst({ where: { schoolId: northgate.id, status: "OPEN" }, orderBy: { createdAt: "desc" }, select: { id: true } }) : null;
  const zzApplicant = northgate ? await db.guardianship.findFirst({ where: { studentSchoolId: northgate.id, status: "ACTIVE" }, select: { parentUserId: true, parent: { select: { email: true } } } }) : null;
  const zzApplication = northgate && zzApplicant ? await db.application.findFirst({ where: { schoolId: northgate.id, applicantUserId: zzApplicant.parentUserId, status: "SUBMITTED" }, orderBy: { number: "asc" }, select: { id: true } }) : null;
  if (northgate && zzCycle && zzApplicant?.parent.email && zzApplication) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzOffice, "/admin/admissions", 200, "the office reads its admission cycles");
    await check(zzOffice, "/admin/admissions/new", 200, "…and starts a new one");
    await check(zzOffice, `/admin/admissions/${zzCycle.id}`, 200, "…and edits the open cycle with its sittings");
    await check(zzOffice, "/admin/admissions/applications", 200, "…and reads the pipeline");
    await check(zzOffice, `/admin/admissions/applications?cycleId=${zzCycle.id}&status=SUBMITTED&grade=3`, 200, "…filtered by cycle, stage and grade");
    await check(zzOffice, "/admin/admissions/applications/new", 200, "…and the walk-in form");
    await check(zzOffice, `/admin/admissions/applications/${zzApplication.id}`, 200, "…and one application with its steps");
    const zzLeadClass = await db.class.findFirst({ where: { schoolId: northgate.id, archivedAt: null, teachers: { some: { role: "LEAD" } } }, select: { teachers: { where: { role: "LEAD" }, select: { teacher: { select: { user: { select: { email: true } } } } }, take: 1 } } });
    const zzLeadEmail = zzLeadClass?.teachers[0]?.teacher.user.email;
    if (zzLeadEmail) {
      const zzLead = await mint(zzLeadEmail, "TEACHER", northgate.id, "zz-lead");
      await check(zzLead, "/admin/admissions", 307, "⚠ a class teacher does not run admissions");
      await check(zzLead, "/admin/admissions/applications", 307, "⚠ …nor read the pipeline");
    } else {
      skip("admissions teacher", "no lead teacher at ZZ Northgate");
    }
    const zzParent = await mint(zzApplicant.parent.email, "PARENT", null, "zz-parent");
    await check(zzParent, "/parent/applications", 200, "the guardian who applied reads their applications");
    await check(zzParent, `/parent/applications/${zzApplication.id}`, 200, "…and one of them with the sittings to book");
    await check(zzParent, `/explore/${northgate.id}`, 200, "…and the school's page carrying the open cycle");
    await check(zzParent, `/explore/${northgate.id}/apply`, 200, "…and the application form");
    await check(zzParent, "/admin/admissions", 307, "⚠ …but not the office's cycles");
    await check(zzParent, `/admin/admissions/applications/${zzApplication.id}`, 307, "⚠ …nor the office's view of their own application");
    await check(null, "/parent/applications", 307, "signed-out applications redirect to login");
    await check(null, "/admin/admissions", 307, "signed-out admissions redirect to login");
    await check(null, `/explore/${northgate.id}/apply`, 307, "signed-out application form redirects to login");
  } else {
    skip("admissions", "no ZZ fixtures with an open cycle and a submitted application (run zz:fixtures)");
  }

  /* ---- filings: the office's UDISE+ and board sheets, the identity and the readiness ---- */
  // ZZ Northgate is enough on its own: the page needs no fixture beyond the
  // school, and every export answers with at least its header row. The
  // actors are its admin, its principal — who reads the page and is refused
  // the downloads — the class's lead teacher, and nobody at all.
  if (northgate) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-admin");
    await check(zzOffice, "/admin/filings", 200, "the office reads its filings page");
    await check(zzOffice, "/admin/filings/export/udise-students", 200, "…and downloads the UDISE+ student sheet");
    await check(zzOffice, "/admin/filings/export/udise-enrolment", 200, "…and the enrolment tables");
    await check(zzOffice, "/admin/filings/export/udise-teachers", 200, "…and the teacher profile");
    await check(zzOffice, "/admin/filings/export/cbse-candidates?grade=10", 200, "…and a grade's CBSE candidates");
    await check(zzOffice, "/admin/filings/export/msbshse-candidates?grade=10", 200, "…and the Maharashtra board's pre-list");
    await check(zzOffice, "/admin/filings/export/udise-teachers?format=xlsx", 200, "…and a sheet as a workbook");
    await check(zzOffice, "/admin/records?missing=filing", 200, "…and the pupils the sheet cannot be filled for");
    const zzPrincipal = await mint("zz.principal@zz.test", "PRINCIPAL", northgate.id, "zz-principal");
    await check(zzPrincipal, "/admin/filings", 200, "the principal reads the filings page");
    await check(zzPrincipal, "/admin/filings/export/udise-students", 403, "⚠ …but may not download a sheet that names children");
    const zzFilingLead = await db.class.findFirst({ where: { schoolId: northgate.id, archivedAt: null, teachers: { some: { role: "LEAD" } } }, select: { teachers: { where: { role: "LEAD" }, select: { teacher: { select: { user: { select: { email: true } } } } }, take: 1 } } });
    const zzFilingLeadEmail = zzFilingLead?.teachers[0]?.teacher.user.email;
    if (zzFilingLeadEmail) {
      const zzLead = await mint(zzFilingLeadEmail, "TEACHER", northgate.id, "zz-lead");
      await check(zzLead, "/admin/filings", 307, "⚠ a class teacher does not file returns");
    } else {
      skip("filings teacher", "no lead teacher at ZZ Northgate");
    }
    await check(null, "/admin/filings", 307, "signed-out filings redirect to login");
  } else {
    skip("filings", "no ZZ Northgate (run zz:fixtures)");
  }

  /* ---- syllabus: the office's lists and coverage, a class's chapters and lessons ---- */
  // ZZ Northgate carries Mathematics and English lists for grade 3 and its
  // grade-3 class is two chapters in; the actors are that school's office,
  // the class's lead teacher, a teacher with no class of that grade, and a
  // guardian, minted for the length of this block.
  const syllabusClass = northgate
    ? await db.class.findFirst({
        where: { schoolId: northgate.id, gradeLevel: "3", archivedAt: null },
        select: { id: true, teachers: { where: { role: "LEAD" }, select: { teacher: { select: { user: { select: { email: true } } } } }, take: 1 } },
        orderBy: { name: "asc" },
      })
    : null;
  const syllabusUnits = northgate ? await db.syllabusUnit.count({ where: { schoolId: northgate.id, gradeLevel: "3" } }) : 0;
  if (northgate && syllabusClass && syllabusUnits > 0) {
    const zzOffice = await mint("zz.admin@zz.test", "ADMIN", northgate.id, "zz-office");
    await check(zzOffice, "/admin/syllabus", 200, "the office reads the syllabus lists");
    await check(zzOffice, "/admin/syllabus?gradeLevel=3&subject=Mathematics", 200, "…and opens grade 3 Mathematics to edit");
    await check(zzOffice, "/admin/syllabus?gradeLevel=3&subject=Nothing%20Yet", 200, "…and a pair with no list yet, to start one");
    await check(zzOffice, "/admin/syllabus/coverage", 200, "…and the coverage table");
    await check(zzOffice, `/teacher/classes/${syllabusClass.id}/syllabus?subject=Mathematics`, 200, "…and a class's page from the table");
    const leadEmail = syllabusClass.teachers[0]?.teacher.user.email;
    if (leadEmail) {
      const lead = await mint(leadEmail, "TEACHER", northgate.id, "zz-lead-teacher");
      await check(lead, `/teacher/classes/${syllabusClass.id}/syllabus`, 200, "the class's teacher reads its syllabus");
      await check(lead, `/teacher/classes/${syllabusClass.id}/syllabus?subject=English`, 200, "…and the English tab");
      await check(lead, `/teacher/classes/${syllabusClass.id}`, 200, "…and the class page carrying the syllabus button");
      await check(lead, "/admin/syllabus", 307, "⚠ …but not the office's lists");
      await check(lead, "/admin/syllabus/coverage", 307, "⚠ …nor the coverage table");
      // A teacher of the school who takes this class neither on the register nor on the timetable (a timetable lesson
      // opens the syllabus to read since 27 October 2026, item 1 of the owner's batch), not merely another class.
      const stranger = await db.membership.findFirst({
        where: { schoolId: northgate.id, role: "TEACHER", status: "ACTIVE", user: { email: { not: leadEmail } }, classTeachers: { none: { classId: syllabusClass.id } }, timetableSlots: { none: { classId: syllabusClass.id } } },
        select: { user: { select: { email: true } } },
      });
      if (stranger?.user.email) {
        const other = await mint(stranger.user.email, "TEACHER", northgate.id, "zz-other-teacher");
        await check(other, `/teacher/classes/${syllabusClass.id}/syllabus`, 404, "⚠ a teacher who does not teach the class must NOT find its syllabus");
      } else {
        skip("syllabus stranger", "no second teacher at ZZ Northgate");
      }
    } else {
      skip("syllabus teacher", "the ZZ grade-3 class has no lead teacher");
    }
    const syllabusGuardian = await db.guardianship.findFirst({ where: { studentSchoolId: northgate.id, status: "ACTIVE" }, select: { parent: { select: { email: true } } } });
    if (syllabusGuardian?.parent.email) {
      const zzParent = await mint(syllabusGuardian.parent.email, "PARENT", null, "zz-parent");
      await check(zzParent, `/teacher/classes/${syllabusClass.id}/syllabus`, 307, "⚠ a guardian has no class syllabus page");
      await check(zzParent, "/admin/syllabus", 307, "⚠ …nor the office's lists");
    }
    await check(null, "/admin/syllabus", 307, "signed-out syllabus redirects to login");
    await check(null, "/admin/syllabus/coverage", 307, "signed-out coverage redirects to login");
    await check(null, `/teacher/classes/${syllabusClass.id}/syllabus`, 307, "signed-out class syllabus redirects to login");
  } else {
    skip("syllabus", "no ZZ fixtures with a grade-3 syllabus (run zz:fixtures)");
  }

  /* ---- negative: cross-tenant and cross-role ---- */
  if (klass) await check(otherAdmin, `/teacher/classes/${klass.id}`, 404, "other school's class must NOT be found");
  if (thread) await check(otherAdmin, `/remarks/${thread.id}`, 404, "other school's remark thread");
  await check(teacher, "/admin/people/export", 403, "teacher on the admin export");
  await check(student, "/admin/people", 307, "student on an admin page");
  // Outreach edges: the board is staff's, the directory desk the admin's.
  await check(student, "/vacancies", 307, "⚠ a pupil is not on the job market");
  await check(parent, "/vacancies", 307, "⚠ nor is a guardian");
  await check(student, "/explore", 200, "a pupil may read the public directory");
  await check(teacher, "/admin/directory", 307, "⚠ a teacher does not run the directory profile");
  await check(teacher, "/admin/vacancies", 307, "⚠ …nor the vacancy desk");

  await reportCards(riverside.id);
  await leaveAndPrincipal(riverside.id);
  await staffingAndDuty(riverside.id);
  await operatorArea();
  await paidSurfaces(admin, teacher, devServer);
  await companySite(admin, parent);
  await onboardingSignposts(riverside.id);
  await sharedDeviceSignposts(riverside.id);

  /**
   * Every link the app draws, followed as the role that is shown it.
   *
   * A PRINCIPAL is made for the length of this check, the same way
   * `leaveAndPrincipal` does, because the seed has none and adding one would
   * move counts that other suites assert. An EXPERT is minted from a published
   * profile if the seed has one.
   */
  const principalHost = await db.membership.findFirst({
    where: {
      schoolId: riverside.id,
      role: "TEACHER",
      status: "ACTIVE",
      user: { email: { not: null } },
    },
    include: { user: { select: { id: true, email: true } } },
  });
  const madePrincipal = principalHost?.user.email
    ? await db.membership.upsert({
        where: {
          userId_schoolId_role: {
            userId: principalHost.user.id,
            schoolId: riverside.id,
            role: "PRINCIPAL",
          },
        },
        create: {
          userId: principalHost.user.id,
          schoolId: riverside.id,
          role: "PRINCIPAL",
          status: "ACTIVE",
        },
        update: { status: "ACTIVE" },
      })
    : null;

  // A published expert, made for the length of this check. `/expert/*` is
  // reachable only by somebody holding an ExpertProfile, and the seed has none.
  const sweepExpertUser = await db.user.upsert({
    where: { email: SWEEP_EXPERT_EMAIL },
    create: { email: SWEEP_EXPERT_EMAIL, name: "ZZ Sweep Expert", prefs: "{}", isTestFixture: true },
    update: { isTestFixture: true },
  });
  await db.expertProfile.upsert({
    where: { userId: sweepExpertUser.id },
    create: {
      userId: sweepExpertUser.id,
      headline: "ZZ Sweep expert",
      publishedAt: new Date(),
    },
    update: { publishedAt: new Date() },
  });

  /**
   * The module roles and the college (SWEEPS-2, 4 Oct 2026). The four module roles were ZZ people made at
   * Riverside for the walk, where only ALUMNI is on, so they saw their homes say "switched off" and nothing
   * else; the six college staff roles likewise, at a school. Now the module roles are ZZ Northgate's own
   * fixture people, where transport, the library and the hostel are on, and the college's roles — the six
   * staff, the registrar (ADMIN), the principal, a student and a former student — are ZZ Vidya College's.
   * No membership is made at Riverside for them any more.
   */
  const zzWalker = async (slug: string, role: Role, email: string, extra: Partial<NavWalker> = {}): Promise<NavWalker | null> => {
    const at = await db.school.findUnique({ where: { slug }, select: { id: true, kind: true } });
    const member = at ? await db.membership.findFirst({ where: { schoolId: at.id, role, status: "ACTIVE", leftAt: null, user: { email } }, select: { id: true, dutiesJson: true } }) : null;
    if (!at || !member) {
      skip(`the nav walk of ${role} at ${slug}`, `${email} is not an active ${role} there (npm run zz:fixtures)`);
      return null;
    }
    const where = slug.replace(/^zz-/, "");
    const actor = await mint(email, role, at.id, `nav-${role.toLowerCase()}@${where}`);
    // A walk of menu links reads and causes no notice; these fixture people share their notices with every other
    // suite running at the time, so the run's clean-up of "the notices it caused" leaves theirs alone.
    const person = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (person) touched.delete(person.id);
    return { role, actor, modulesOn: await modulesAt(at.id), where, duties: dutiesForRole(role, member.dutiesJson, await hasHead(at.id)), kinds: [at.kind], ...extra };
  };

  // The recruiter (4 Oct 2026): an outside account like the expert's, made for the walk and taken away again.
  const sweepRecruiterEmail = "zz.sweep.recruiter@edulink.test";
  const sweepRecruiter = await db.user.upsert({ where: { email: sweepRecruiterEmail }, create: { email: sweepRecruiterEmail, name: "ZZ Sweep recruiter", prefs: "{}", isTestFixture: true }, update: { isTestFixture: true } });
  await db.recruiterProfile.upsert({ where: { userId: sweepRecruiter.id }, create: { userId: sweepRecruiter.id, companyName: "ZZ Sweep Company" }, update: { disabledAt: null } });

  try {
    const riversideModules = await modulesAt(riverside.id);
    const walkers: (NavWalker | null)[] = [
      { role: "ADMIN", actor: admin, modulesOn: riversideModules, where: "riverside", duties: await officeDutiesAt(riverside.id, "priya@riverside.school"), kinds: [riverside.kind] },
      { role: "TEACHER", actor: teacher, modulesOn: riversideModules, where: "riverside", kinds: [riverside.kind] },
      { role: "STUDENT", actor: student, modulesOn: riversideModules, where: "riverside", kinds: [riverside.kind] },
      { role: "PARENT", actor: parent, modulesOn: await modulesForFamily("parent@example.com"), where: "riverside", kinds: await kindsForFamily("parent@example.com") },
      principalHost?.user.email ? { role: "PRINCIPAL", actor: await mint(principalHost.user.email, "PRINCIPAL", riverside.id, "nav-principal"), modulesOn: riversideModules, where: "riverside", kinds: [riverside.kind] } : null,
      // The seed has no expert, and this is the exact role whose nav pointed at
      // a 404 for months. Skipping it would recreate the blind spot that let
      // that happen, so one is made and taken away again.
      { role: "EXPERT", actor: await mint(SWEEP_EXPERT_EMAIL, "EXPERT", null, "nav-expert"), modulesOn: [], where: "no school", kinds: [] },
      { role: "RECRUITER", actor: await mint(sweepRecruiterEmail, "RECRUITER", null, "nav-recruiter"), modulesOn: [], where: "no school", kinds: [] },
      // The module roles at ZZ Northgate (zz-fixtures.ts buildModuleRoles), whose modules are on there.
      await zzWalker("zz-northgate-school", "DRIVER", "zz.driver01@zz.test"),
      await zzWalker("zz-northgate-school", "LIBRARIAN", "zz.librarian@zz.test"),
      await zzWalker("zz-northgate-school", "WARDEN", "zz.warden@zz.test"),
      await zzWalker("zz-northgate-school", "ALUMNUS", "zz.alumni01@zz.test"),
      // The college at ZZ Vidya College (zz-college.ts), every module on.
      await zzWalker("zz-vidya-college", "FACULTY", "zz.faculty01@zz.test"),
      await zzWalker("zz-vidya-college", "HOD", "zz.hod01@zz.test", { also: ["/hod/defaulters/print"] }),
      await zzWalker("zz-vidya-college", "EXAM_CONTROLLER", "zz.examctrl@zz.test"),
      await zzWalker("zz-vidya-college", "IQAC", "zz.iqac@zz.test", { also: ["/iqac/documents/compare", "/iqac/plan/annual", "/iqac/plan/committee"] }),
      await zzWalker("zz-vidya-college", "TPO", "zz.tpo@zz.test"),
      // What stands under `also` is opened from another page and is in no menu: the deposits from the desk's home, the rest from a link.
      await zzWalker("zz-vidya-college", "ACCOUNTS", "zz.accounts@zz.test", { also: ["/accounts/deposits"] }),
      await zzWalker("zz-vidya-college", "ADMIN", "zz.cadmin@zz.test", { also: ["/admin/academics/placing", "/admin/academics/condonations/print", "/admin/academics/credits", "/admin/academics/credits/print", "/admin/academics/tracks", "/admin/academics/points", "/admin/academics/attendance/print", "/admin/academics/timetable/print", "/admin/posts/by-category", "/admin/posts/new", "/admin/safety-register/new", "/cases/report/sent", "/duties/anti-ragging/mentors", "/duties/anti-ragging/surveys"] }),
      // A college's head is sent from the school dashboard to the college's (principal/page.tsx), which is asked for too.
      await zzWalker("zz-vidya-college", "PRINCIPAL", "zz.cprincipal@zz.test", { expect: { "/principal": 307 }, also: ["/principal/college"] }),
      await zzWalker("zz-vidya-college", "STUDENT", "zz.cstudent02@zz.test"),
      await zzWalker("zz-vidya-college", "ALUMNUS", "zz.calumni01@zz.test"),
    ];
    await everyNavLink(walkers.filter((w): w is NavWalker => w !== null));
  } finally {
    if (madePrincipal) await db.membership.deleteMany({ where: { id: madePrincipal.id } });
    await db.expertProfile.deleteMany({ where: { userId: sweepExpertUser.id } });
    await db.session.deleteMany({ where: { userId: sweepExpertUser.id } });
    await db.user.deleteMany({ where: { id: sweepExpertUser.id } });
    // The recruiter's profile and sessions cascade from the User row.
    await db.user.deleteMany({ where: { id: sweepRecruiter.id, email: { startsWith: "zz.sweep." } } });
  }

  await mentorshipThread(riverside.id, parent, admin, otherAdmin);
  await expertBooking(riverside.id, parent, admin, otherAdmin, student);
  await storedFile(riverside.id, admin, teacher, otherAdmin);

  /**
   * ⚠ TWO PAGES THIS SWEEP HAD NEVER REQUESTED. Both are reached from outside
   * the navigation — `/parent/link` from a claim email and the join flow,
   * `/expert/pending` from an expert's own landing after they accept an
   * invitation — so `everyNavLink` was never going to find either.
   */
  await check(parent, "/parent/link", 200, "a guardian links another child");
  await check(null, "/parent/link", 307, "⚠ signed out, it sends them to sign up first");

  await suspension(riverside.id);
  await transfer(riverside.id, oakfield.id);
  await alumniRecord(riverside.id);

  await twoSchoolTeacher(riverside.id, oakfield.id);
  await joinCodeBootstrap(riverside.id);

  /* ---- progress reports: a summary must not outrank its parts ---- */
  const reportChild = await db.guardianship.findFirst({
    where: { parent: { email: "parent@example.com" }, status: "ACTIVE", studentSchoolId: riverside.id },
    select: { studentMembershipId: true },
  });
  if (reportChild) {
    const id = reportChild.studentMembershipId;
    await check(parent, `/reports/${id}`, 200, "their own child");
    await check(admin, `/reports/${id}`, 200, "their school's pupil");
    // A DIFFERENT pupil: the sweep's own student actor may well be this child,
    // and "you can read your own report" is not the check being made here.
    const otherPupil = await db.membership.findFirst({
      where: { schoolId: riverside.id, role: "STUDENT", status: "ACTIVE", id: { not: id } },
      include: { user: { select: { email: true } } },
    });
    if (otherPupil?.user.email) {
      const classmate = await mint(otherPupil.user.email, "STUDENT", riverside.id, "classmate");
      await check(classmate, `/reports/${id}`, 404, "another pupil's report");
      await check(classmate, `/reports/${otherPupil.id}`, 200, "…but their own is fine");
    }
    await check(otherAdmin, `/reports/${id}`, 404, "another school's pupil");
    await check(null, `/reports/${id}`, 307, "signed out");
    await check(parent, `/reports/${id}?from=2026-05-01&to=2026-06-30`, 200, "a narrower window");
  }

  /* ---- competitions: the one thing that is NOT school-scoped ---- */
  // A PLATFORM competition for every audience: a school's own competition is another school's 404 by design
  // (competitions.ts getCompetition), and "the first published one" had come to be Riverside's own spelling bee.
  const openComp = await db.competition.findFirst({ where: { status: "PUBLISHED", organizerSchoolId: null, audience: null }, orderBy: { id: "asc" } });
  const ownComp = await db.competition.findFirst({ where: { status: "PUBLISHED", organizerSchoolId: riverside.id }, orderBy: { id: "asc" } });
  if (ownComp) {
    await check(student, `/competitions/${ownComp.id}`, 200, "a school's own competition, to its pupils");
    await check(otherAdmin, `/competitions/${ownComp.id}`, 404, "⚠ …is another school's not-found, not its catalogue");
  }
  const draftComp = await db.competition.findFirst({ where: { status: "DRAFT" } });

  for (const actor of [admin, teacher, student, parent]) {
    await check(actor, "/competitions");
  }
  await check(student, "/competitions?show=all", 200, "including closed ones");
  // decision 0007 (6 Nov 2026): a competition is added on the calendar; the old form sends the office there (307).
  await check(admin, "/competitions/new", 307, "the office is sent to the calendar to add one");
  await check(teacher, "/competitions/new", 307, "a teacher cannot post one");
  await check(student, "/competitions/new", 307, "nor can a pupil");

  // decision 0007 (6 Nov 2026): the platform's competitions are the marketplace, behind the COMPETITIONS switch — not
  // found by anyone while the operator has it off (a page under a plan lock is still a 200: the plan card).
  const marketplace = gate.on.has("COMPETITIONS") ? 200 : 404;
  if (openComp) {
    // EVERY role, at BOTH schools. A competition is not school-owned, and this
    // is the check that would fail if somebody "helpfully" scoped it.
    for (const actor of [admin, teacher, student, parent, otherAdmin]) {
      await check(actor, `/competitions/${openComp.id}`, marketplace, marketplace === 200 ? "the catalogue is shared" : "the marketplace is off for everyone (COMPETITIONS)");
    }
  }
  if (openComp) {
    // The results page is staff-only, and school-scoped by the policy rather
    // than by anything the page does.
    await check(admin, `/competitions/${openComp.id}/entries`, marketplace, "this school's entries");
    await check(teacher, `/competitions/${openComp.id}/entries`, marketplace, "staff record results");
    await check(student, `/competitions/${openComp.id}/entries`, 404, "not a pupil's page");
    await check(parent, `/competitions/${openComp.id}/entries`, 404, "nor a guardian's");
  }

  if (draftComp) {
    // …but an unpublished one is nobody's business, and 404 rather than 403 so
    // it does not confirm itself.
    for (const actor of [teacher, student, parent, otherAdmin]) {
      await check(actor, `/competitions/${draftComp.id}`, 404, "a draft is not visible");
    }
  }

  /* ---- report ---- */
  const pad = (s: string, n: number) => s.padEnd(n);
  console.log("\n" + pad("ROLE", 16) + pad("STATUS", 14) + "PATH");
  console.log("-".repeat(96));
  for (const r of results) {
    const mark = r.ok ? "ok  " : "FAIL";
    // A handful of checks assert what came BACK, not merely the status — a page
    // can be a healthy 200 and still be missing the one thing it exists to
    // show. "FAIL 200 (want 200)" reads as a bug in this script; it is not.
    const status = r.ok
      ? `${mark} ${r.status}`
      : r.status === r.expected
        ? `${mark} ${r.status} (body)`
        : `${mark} ${r.status} (want ${r.expected})`;
    console.log(pad(r.role, 16) + pad(status, 14) + r.path + (r.note ? `   — ${r.note}` : ""));
  }
  const failed = results.filter((r) => !r.ok);
  console.log("-".repeat(96));
  if (skipped.length > 0) {
    // Said out loud, because a count that does not mention what it left out
    // reads as coverage it does not have.
    console.log(`${skipped.length} check(s) NOT made:`);
    for (const line of skipped) console.log(`  skip  ${line}`);
    console.log("-".repeat(96));
  }
  printSlowest();
  console.log(`· judged by the platform's switches and plans (${describeGateState(gate)}): ${gatedLines.off} pages the app's not-found for a feature that is off, ${gatedLines.plan} the plan card, as expected`);
  console.log(
    `${results.length - failed.length}/${results.length} as expected, ${failed.length} unexpected` +
      (skipped.length > 0 ? `, ${skipped.length} skipped.` : "."),
  );

  // Never leave a feature or a plan on that this run switched on.
  await switches.restore();
  await db.session.deleteMany({ where: { id: { in: minted } } });
  // The notices this run caused its actors — a restored access, a suggested mentor — are the run's, not theirs to keep.
  const notices = await db.notification.deleteMany({ where: { userId: { in: [...touched] }, createdAt: { gte: startedAt } } });
  console.log(`swept away ${notices.count} notices the run caused.`);
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (e) => {
  if (e instanceof ServerGone) console.error(`✗ ${e.message}: nothing after it was tried. Restart the server (check ${BASE}/api/health) and rerun.`);
  else console.error(e);
  await switches.restore().catch((err) => console.error(`✗ could not switch back what this run switched on: ${(err as Error).message} — switch it off at /root/features`));
  await db.session.deleteMany({ where: { id: { in: minted } } });
  process.exit(e instanceof ServerGone ? 2 : 1);
});

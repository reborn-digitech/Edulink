import "server-only";
import type { CircularReach, ReachState } from "@edulink/contracts";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { AccessError } from "./tenancy";
import { audit } from "./audit";
import { notify } from "./notify";
import { consume } from "./rate-limit";
import { studentTokensMany } from "./college-audience";
import { guardiansToTell } from "./student-consent";
import type { ActiveContext } from "./session";
import { COLLEGE_ROLES, type Role } from "./constants";

/**
 * Circular reach: the loop a school could not close.
 *
 * A post that asks for an acknowledgement is a circular. Publishing one now
 * TELLS its audience — a push to everyone with the app, and a text to a
 * guardian where the school has the channel on — and the office can then
 * read, family by family and class by class, how far the notice got: told,
 * seen (opened on the web or the phone, PostRead), or acknowledged
 * (PostAck), and chase the rest once a day on the second channel.
 *
 * THE UNIT IS THE FAMILY, as in ackReport: a pupil counts as reached when
 * any guardian got there. Nothing here ranks anybody; it is a delivery
 * checklist, and the names on it are the families the school still has to
 * telephone.
 */

const OFFICE: readonly Role[] = ["ADMIN", "PRINCIPAL"];
const STAFF: readonly Role[] = ["ADMIN", "PRINCIPAL", "TEACHER"];
/** A circular to this many readers or fewer is told in the request; more waits for the job within the minute. */
export const INLINE_DELIVERY_MAX = 60;
const REMIND_EVERY_MS = 20 * 3_600_000;
const CHUNK = 20;

/**
 * The staff a circular is for: these roles of the school, and a college's own six, who read the feed as a teacher does
 * (bulletin.ts asFeedReader). A college role is counted for a class's circular only where it teaches the class: it
 * could not open another's.
 */
export function circularStaffWhere(post: { schoolId: string; scope: string; classId: string | null }, roles: readonly Role[] = STAFF): Prisma.MembershipWhereInput {
  const college: Prisma.MembershipWhereInput = { role: { in: [...COLLEGE_ROLES] }, ...(post.scope === "CLASS" && post.classId ? { classTeachers: { some: { classId: post.classId } } } : {}) };
  return { schoolId: post.schoolId, status: "ACTIVE", leftAt: null, OR: [{ role: { in: [...roles] } }, college] };
}

type PostRow = { id: string; schoolId: string | null; scope: string; classId: string | null; audience: string; audienceGrade: string | null; audienceTarget: string | null; title: string; requiresAck: boolean; status: string; createdAt: Date; deliveredAt: Date | null; deliveryQueuedAt: Date | null; remindedAt: Date | null; remindCount: number };

const postSelect = { id: true, schoolId: true, scope: true, classId: true, audience: true, audienceGrade: true, audienceTarget: true, title: true, requiresAck: true, status: true, createdAt: true, deliveredAt: true, deliveryQueuedAt: true, remindedAt: true, remindCount: true } as const;

/** `withheld`: guardians are linked but an adult college student has not granted MESSAGES, so none is listed or told (TA-094). */
type Family = { studentMembershipId: string; studentUserId: string; studentName: string; guardians: { userId: string; name: string; phone: string | null }[]; withheld: boolean };
type Group = { classId: string | null; className: string; families: Family[] };

type Viewer = { role: Role; membershipId: string };
type Roster = Awaited<ReturnType<typeof loadRoster>>;

/**
 * The school's rosters for a page of circulars, read ONCE however many circulars are on it (TA-260, testing analysis
 * of 13 November 2026, decided 14 November 2026): the classes any of them can be for, with every enrolment any of
 * them can count (today's, and those live when the earliest was told) and each pupil's guardians, the college tokens
 * when one of them names a target, and who may be told on each pupil's behalf. `familyGroupsOf` then cuts each
 * circular's own roster out of it. A teacher's read holds only their own classes.
 */
async function loadRoster(schoolId: string, posts: readonly PostRow[], viewer?: Viewer) {
  const toldAt = posts.flatMap((p) => (p.deliveredAt ? [p.deliveredAt.getTime()] : []));
  const earliest = toldAt.length ? new Date(Math.min(...toldAt)) : null;
  const rosterWhere: Prisma.EnrollmentWhereInput =
    earliest === null
      ? { status: "ACTIVE" }
      : toldAt.length === posts.length
        ? { enrolledAt: { lte: new Date(Math.max(...toldAt)) }, OR: [{ status: "ACTIVE" }, { removedAt: { gt: earliest } }] }
        : { OR: [{ status: "ACTIVE" }, { removedAt: { gt: earliest } }] };
  const classIds = posts.map((p) => (p.scope === "CLASS" && p.classId ? p.classId : null));
  const grades = posts.map((p) => p.audienceGrade);
  const classes = await db.class.findMany({
    where: {
      schoolId,
      archivedAt: null,
      ...(classIds.every((id) => id !== null) ? { id: { in: [...new Set(classIds as string[])] } } : {}),
      ...(grades.every((g) => g) ? { gradeLevel: { in: [...new Set(grades as string[])] } } : {}),
      ...(viewer?.role === "TEACHER" ? { teachers: { some: { teacherMembershipId: viewer.membershipId } } } : {}),
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      gradeLevel: true,
      enrollments: {
        where: rosterWhere,
        select: {
          status: true,
          enrolledAt: true,
          removedAt: true,
          student: {
            select: {
              id: true,
              userId: true,
              user: { select: { name: true, preferredName: true } },
              guardianships: { where: { status: "ACTIVE" }, select: { parent: { select: { id: true, name: true, preferredName: true, phone: true } } } },
            },
          },
        },
      },
    },
  });
  // A college notice's programme, department, division or batch (TA-094): the students it names, as the feed and a
  // permission slip read it; and an adult's guardians only while MESSAGES is granted, as the feed reads that too.
  const studentIds = [...new Set(classes.flatMap((k) => k.enrollments.map((e) => e.student.id)))];
  const tokens = posts.some((p) => p.audienceTarget) ? await studentTokensMany(studentIds) : null;
  // Each guardian on their own grant (TA-555): the guardians a notice may reach, per student.
  const guardiansMay = await guardiansToTell(studentIds, "MESSAGES");
  return { classes, tokens, guardiansMay };
}

/**
 * The classes a circular is for, with each pupil's guardians, cut from the page's roster. A teacher sees
 * only their own classes. Once the circular has been told, the roster is the
 * one it was told to — pupils on the class at delivery, including any who have
 * since left it — so a child who joined on Monday is not "unreached" for a
 * notice that went out the Friday before, and one who left is still chased
 * for what they were sent. Before delivery it is today's roster.
 */
function familyGroupsOf(post: PostRow, roster: Roster): Group[] {
  const at = post.deliveredAt;
  const onRoster = (e: { status: string; enrolledAt: Date; removedAt: Date | null }) =>
    at ? e.enrolledAt.getTime() <= at.getTime() && (e.status === "ACTIVE" || (e.removedAt !== null && e.removedAt.getTime() > at.getTime())) : e.status === "ACTIVE";
  const classes = roster.classes.filter((k) => (!(post.scope === "CLASS" && post.classId) || k.id === post.classId) && (!post.audienceGrade || k.gradeLevel === post.audienceGrade));
  const tokens = post.audienceTarget ? roster.tokens : null;
  const told = (studentId: string) => new Set(roster.guardiansMay.get(studentId) ?? []);
  return classes.map((k) => ({
    classId: k.id,
    className: k.name,
    families: k.enrollments
      .filter(onRoster)
      .filter(({ student }) => !tokens || (tokens.get(student.id) ?? []).includes(post.audienceTarget!))
      .map(({ student }) => ({
        studentMembershipId: student.id,
        studentUserId: student.userId,
        studentName: student.user.preferredName ?? student.user.name,
        guardians: student.guardianships.filter((g) => told(student.id).has(g.parent.id)).map((g) => ({ userId: g.parent.id, name: g.parent.preferredName ?? g.parent.name, phone: g.parent.phone })),
        withheld: told(student.id).size === 0 && student.guardianships.length > 0,
      })),
  }));
}

/** Every reader the circular is addressed to, by kind: guardians get a text too, the rest a push. */
async function recipients(post: PostRow): Promise<{ guardianIds: string[]; otherIds: string[] }> {
  const schoolId = post.schoolId!;
  const guardianIds = new Set<string>();
  const otherIds = new Set<string>();
  if (post.audience !== "TEACHERS") {
    for (const group of familyGroupsOf(post, await loadRoster(schoolId, [post]))) {
      for (const f of group.families) {
        if (post.audience !== "STUDENTS") f.guardians.forEach((g) => guardianIds.add(g.userId));
        if (post.audience === "STUDENTS" || post.audience === "ALL") otherIds.add(f.studentUserId);
      }
    }
  }
  if (post.audience === "TEACHERS" || post.audience === "ALL") {
    const staff = await db.membership.findMany({ where: circularStaffWhere({ ...post, schoolId }), select: { userId: true } });
    staff.forEach((m) => otherIds.add(m.userId));
  }
  return { guardianIds: [...guardianIds], otherIds: [...otherIds].filter((id) => !guardianIds.has(id)) };
}

async function inChunks<T>(items: T[], run: (item: T) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < items.length; i += CHUNK) await Promise.all(items.slice(i, i + CHUNK).map(run));
}

async function tell(post: PostRow, purpose: string, guardianIds: string[], otherIds: string[]): Promise<{ pushed: number }> {
  const schoolId = post.schoolId!;
  const school = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { name: true } });
  const base = { schoolId, kind: "POST" as const, titleKey: "bulletin.notifCircular" as const, titleVars: { school: school.name }, body: post.title, url: `/bulletin/${post.id}` };
  await inChunks(guardianIds, (userId) => notify({ ...base, userId, text: { templateKey: "circular", vars: { notice: post.title.slice(0, 300) }, purpose } }));
  await inChunks(otherIds, (userId) => notify({ ...base, userId }));
  return { pushed: guardianIds.length + otherIds.length };
}

/**
 * Called when a circular is published: told now when the audience is small,
 * otherwise marked for the job. Safe to call twice — a delivered post is
 * left alone.
 */
export async function queueCircularDelivery(postId: string): Promise<{ delivered: boolean; recipients: number }> {
  const post = await db.post.findUnique({ where: { id: postId }, select: postSelect });
  if (!post || !post.schoolId || !post.requiresAck || post.status !== "APPROVED" || post.deliveredAt) return { delivered: false, recipients: 0 };
  const { guardianIds, otherIds } = await recipients(post);
  const total = guardianIds.length + otherIds.length;
  await db.post.update({ where: { id: postId }, data: { deliveryQueuedAt: post.deliveryQueuedAt ?? new Date() } });
  if (total > INLINE_DELIVERY_MAX) return { delivered: false, recipients: total };
  // Another teller (the job) holds it: it is being told, and is not told twice.
  if ((await deliverCircular(post)) === null) return { delivered: false, recipients: total };
  return { delivered: true, recipients: total };
}

/** How long one teller holds a circular's delivery; a teller that died is taken over by the job after it (TA-096). */
export const DELIVERY_CLAIM_MS = 10 * 60_000;

/**
 * Tells a circular's readers once. Null when another teller holds it.
 *
 * ONE TELLER, AND REPEATABLE (TA-096, testing analysis of 13 November 2026). The request told a small circular while
 * the minute job, seeing it queued and not delivered, told everyone again; and a delivery cut off half-way began
 * again from the first family. The delivery is now claimed first (a lease on the circular, in the limiter's table,
 * which a teller that died lets go after DELIVERY_CLAIM_MS), and a reader who already holds this circular's notice
 * is not told again, so a delivery taken over goes on from where the last one stopped.
 */
async function deliverCircular(post: PostRow): Promise<number | null> {
  const lease = await consume(`circular-deliver:${post.id}`, 1, DELIVERY_CLAIM_MS);
  if (!lease.allowed) return null;
  // Read again under the lease: a teller that finished while this one waited has stamped it.
  const fresh = await db.post.findUnique({ where: { id: post.id }, select: { deliveredAt: true } });
  if (fresh?.deliveredAt) return null;
  const { guardianIds, otherIds } = await recipients(post);
  const told = new Set(
    (
      await db.notification.findMany({
        where: { userId: { in: [...guardianIds, ...otherIds] }, schoolId: post.schoolId, url: `/bulletin/${post.id}`, titleKey: "bulletin.notifCircular" },
        select: { userId: true },
      })
    ).map((n) => n.userId),
  );
  const { pushed } = await tell(post, `circular:${post.id}`, guardianIds.filter((id) => !told.has(id)), otherIds.filter((id) => !told.has(id)));
  await db.post.update({ where: { id: post.id }, data: { deliveredAt: new Date() } });
  await audit({ schoolId: post.schoolId, actorUserId: null, action: "circular.deliver", targetType: "Post", targetId: post.id, meta: { recipients: pushed, guardians: guardianIds.length } });
  return pushed;
}

/** The job: every circular queued and not yet told, oldest first. */
export async function deliverQueuedCirculars(): Promise<{ delivered: number; recipients: number; perSchool: Record<string, { delivered: number; recipients: number }> }> {
  const queued = await db.post.findMany({ where: { requiresAck: true, status: "APPROVED", deliveryQueuedAt: { not: null }, deliveredAt: null }, select: postSelect, orderBy: { deliveryQueuedAt: "asc" }, take: 20 });
  const perSchool: Record<string, { delivered: number; recipients: number }> = {};
  let delivered = 0;
  let total = 0;
  for (const post of queued) {
    if (!post.schoolId) continue;
    const n = await deliverCircular(post);
    if (n === null) continue;
    delivered += 1;
    total += n;
    const s = (perSchool[post.schoolId] ??= { delivered: 0, recipients: 0 });
    s.delivered += 1;
    s.recipients += n;
  }
  return { delivered, recipients: total, perSchool };
}

/** A reader opened a circular. Idempotent; a plain post records nothing. */
export async function recordPostRead(session: ActiveContext, post: { id: string; schoolId: string | null; requiresAck: boolean; status: string }): Promise<void> {
  if (!post.requiresAck || post.status !== "APPROVED" || !post.schoolId) return;
  await db.postRead.upsert({ where: { postId_userId: { postId: post.id, userId: session.user.id } }, create: { postId: post.id, schoolId: post.schoolId, userId: session.user.id }, update: {} }).catch(() => {});
}

async function loadCircular(session: ActiveContext, postId: string): Promise<{ post: PostRow; viewer: { role: Role; membershipId: string; schoolId: string } }> {
  const { schoolId, membershipId, role } = session;
  if (!schoolId || !membershipId || !role || !STAFF.includes(role)) throw new AccessError("access.postNotFound", "NOT_FOUND");
  const post = await db.post.findFirst({ where: { id: postId, schoolId, requiresAck: true, status: "APPROVED" }, select: postSelect });
  if (!post) throw new AccessError("access.postNotFound", "NOT_FOUND");
  if (role === "TEACHER" && post.scope === "CLASS" && post.classId) {
    const mine = await db.classTeacher.findFirst({ where: { classId: post.classId, teacherMembershipId: membershipId }, select: { id: true } });
    if (!mine) throw new AccessError("access.postNotFound", "NOT_FOUND");
  }
  return { post, viewer: { role, membershipId, schoolId } };
}

const RANK: Record<ReachState, number> = { UNREACHED: 0, TOLD: 1, SEEN: 2, ACKED: 3 };
const best = (a: ReachState, b: ReachState) => (RANK[a] >= RANK[b] ? a : b);

/** The reach report: told, seen, acked and the outstanding families, class by class. */
export async function circularReach(session: ActiveContext, postId: string): Promise<CircularReach> {
  const { post, viewer } = await loadCircular(session, postId);
  return (await countReach([post], viewer)).get(post.id)!;
}

type StaffRow = { id: string; userId: string; user: { name: string; preferredName: string | null; phone: string | null } };
const NO_ONE: ReadonlySet<string> = new Set();

/**
 * THE ONE COUNTING ROUTINE (TA-260, testing analysis of 13 November 2026, decided 14 November 2026): the reach of
 * every circular of a page, for the office's list, a circular's detail page (a page of one) and the reminder, which
 * reads the detail. The office's list worked out each of fifty circulars one after another, each rebuilding its
 * roster and searching the notices by school and link; now the rosters are read once (loadRoster) and each circular
 * cut its own from them, and who was told, opened, acknowledged or got a text is asked once for the page, by the
 * page's circulars, so the list's figures are the detail page's by construction.
 *
 * OPENED IS AN OPENING (the owner's yes of 14 November 2026, added to TA-260's decision): seen is a PostRead, the
 * circular opened on the web, the phone or its print page, as the page's hint and decision 0002 row 11 say. A notice
 * merely marked read — by hand, by "mark all read" or by the nightly clean-up — is no longer counted as opened.
 */
async function countReach(posts: readonly PostRow[], viewer: Viewer & { schoolId: string }): Promise<Map<string, CircularReach>> {
  const out = new Map<string, CircularReach>();
  if (posts.length === 0) return out;
  const schoolId = viewer.schoolId;
  const office = OFFICE.includes(viewer.role);
  const toFamilies = posts.filter((p) => p.audience !== "TEACHERS");
  // Who is on the lists first, then one lookup per fact for exactly those people and those circulars.
  // Read once for the school's circulars, and once for each class that has one of its own (circularStaffWhere).
  const staffOf = new Map<string | null, StaffRow[]>();
  const staffKey = (p: PostRow) => (p.scope === "CLASS" ? p.classId : null);
  for (const p of posts) {
    if (p.audience !== "TEACHERS" || staffOf.has(staffKey(p))) continue;
    staffOf.set(staffKey(p), await db.membership.findMany({ where: circularStaffWhere({ ...p, schoolId }), select: { id: true, userId: true, user: { select: { name: true, preferredName: true, phone: true } } } }));
  }
  const roster = toFamilies.length ? await loadRoster(schoolId, toFamilies, viewer) : null;
  const groupsOf = new Map<string, Group[]>(toFamilies.map((p) => [p.id, familyGroupsOf(p, roster!)]));
  const everyone = new Set<string>([...staffOf.values()].flat().map((m) => m.userId));
  for (const fgroups of groupsOf.values()) for (const g of fgroups) for (const f of g.families) { everyone.add(f.studentUserId); f.guardians.forEach((x) => everyone.add(x.userId)); }
  const ids = [...everyone];
  const postIds = posts.map((p) => p.id);
  const [acks, reads, told, texted, pushDevices, pushSubs] = await Promise.all([
    db.postAck.findMany({ where: { postId: { in: postIds } }, select: { postId: true, userId: true } }),
    db.postRead.findMany({ where: { postId: { in: postIds } }, select: { postId: true, userId: true } }),
    db.notification.findMany({ where: { schoolId, url: { in: postIds.map((id) => `/bulletin/${id}`) } }, select: { userId: true, url: true } }),
    db.outboundMessage.findMany({ where: { schoolId, purpose: { in: postIds.flatMap((id) => [`circular:${id}`, `circular-remind:${id}`]) }, status: { in: ["SENT", "DELIVERED"] } }, select: { userId: true, purpose: true } }),
    ids.length ? db.deviceToken.findMany({ where: { userId: { in: ids } }, select: { userId: true } }) : [],
    ids.length ? db.pushSubscription.findMany({ where: { userId: { in: ids } }, select: { userId: true } }) : [],
  ]);
  const byPost = (rows: { postId: string; userId: string | null }[]) => {
    const map = new Map<string, Set<string>>();
    for (const r of rows) if (r.userId) (map.get(r.postId) ?? map.set(r.postId, new Set()).get(r.postId)!).add(r.userId);
    return map;
  };
  const ackedBy = byPost(acks);
  const seenBy = byPost(reads);
  const toldBy = byPost(told.map((n) => ({ postId: (n.url ?? "").slice("/bulletin/".length), userId: n.userId })));
  const textedBy = byPost(texted.map((m) => ({ postId: m.purpose.slice(m.purpose.indexOf(":") + 1), userId: m.userId })));
  const hasApp = new Set([...pushDevices.map((d) => d.userId), ...pushSubs.map((s) => s.userId)]);
  for (const post of posts) {
    out.set(post.id, reachFrom(post, office, groupsOf.get(post.id) ?? [], staffOf.get(staffKey(post)) ?? [], { acked: ackedBy.get(post.id) ?? NO_ONE, seen: seenBy.get(post.id) ?? NO_ONE, told: toldBy.get(post.id) ?? NO_ONE, texted: textedBy.get(post.id) ?? NO_ONE, hasApp }));
  }
  return out;
}

/** One circular's report from the facts read for its page. */
function reachFrom(post: PostRow, office: boolean, fgroups: Group[], staff: StaffRow[], facts: { acked: ReadonlySet<string>; seen: ReadonlySet<string>; told: ReadonlySet<string>; texted: ReadonlySet<string>; hasApp: ReadonlySet<string> }): CircularReach {
  const postId = post.id;
  const { acked, seen, told: toldSet, texted: textedSet, hasApp } = facts;
  const stateOf = (userId: string): ReachState => (acked.has(userId) ? "ACKED" : seen.has(userId) ? "SEEN" : toldSet.has(userId) || textedSet.has(userId) ? "TOLD" : "UNREACHED");

  const groups: CircularReach["groups"] = [];
  if (post.audience === "TEACHERS") {
    const byUser = new Map(staff.map((m) => [m.userId, m]));
    const fams = [...byUser.values()].map((m) => ({ studentMembershipId: m.id, studentName: m.user.preferredName ?? m.user.name, state: stateOf(m.userId), guardians: [{ userId: m.userId, name: m.user.preferredName ?? m.user.name, phone: office ? m.user.phone : null, hasApp: hasApp.has(m.userId), texted: textedSet.has(m.userId), state: stateOf(m.userId) }], noGuardian: false }));
    groups.push({ classId: null, className: "", total: fams.length, told: fams.filter((f) => RANK[f.state] >= 1).length, seen: fams.filter((f) => RANK[f.state] >= 2).length, acked: fams.filter((f) => f.state === "ACKED").length, noGuardian: 0, outstanding: fams.filter((f) => f.state !== "ACKED").sort((a, b) => a.studentName.localeCompare(b.studentName)) });
  } else {
    for (const group of fgroups) {
      // A family whose guardians an adult has not let be told (TA-094) is not one with none linked: no invitation is asked
      // for, and for a circular to parents it is neither counted nor listed, since nothing the office does moves it.
      const fams = group.families.filter((f) => !(post.audience === "PARENTS" && f.withheld)).map((f) => {
        const guardians = post.audience === "STUDENTS" ? [] : f.guardians.map((g) => ({ userId: g.userId, name: g.name, phone: office ? g.phone : null, hasApp: hasApp.has(g.userId), texted: textedSet.has(g.userId), state: stateOf(g.userId) }));
        let state: ReachState = "UNREACHED";
        for (const g of guardians) state = best(state, g.state);
        if (post.audience !== "PARENTS") state = best(state, stateOf(f.studentUserId));
        // A family nobody can be told on behalf of. Flagged for every audience
        // a guardian is part of; for a circular to parents it is also kept out
        // of the counts, because "82 % reached" must be a figure a reminder can
        // move, and the office's move here is an invitation, not a chase.
        const noGuardian = post.audience !== "STUDENTS" && f.guardians.length === 0 && !f.withheld;
        return { studentMembershipId: f.studentMembershipId, studentName: f.studentName, state, guardians, noGuardian };
      });
      const counted = post.audience === "PARENTS" ? fams.filter((f) => !f.noGuardian) : fams;
      groups.push({ classId: group.classId, className: group.className, total: counted.length, told: counted.filter((f) => RANK[f.state] >= 1).length, seen: counted.filter((f) => RANK[f.state] >= 2).length, acked: counted.filter((f) => f.state === "ACKED").length, noGuardian: fams.filter((f) => f.noGuardian).length, outstanding: fams.filter((f) => f.state !== "ACKED").sort((a, b) => a.studentName.localeCompare(b.studentName)) });
    }
  }
  const totals = groups.reduce((t, g) => ({ total: t.total + g.total, told: t.told + g.told, seen: t.seen + g.seen, acked: t.acked + g.acked, noGuardian: t.noGuardian + g.noGuardian }), { total: 0, told: 0, seen: 0, acked: 0, noGuardian: 0 });
  const outstanding = totals.total - totals.acked;
  const remindBlocked: CircularReach["remindBlocked"] = !office ? "not-office" : !post.deliveredAt ? "not-delivered" : outstanding === 0 ? "nothing-outstanding" : post.remindedAt && Date.now() - post.remindedAt.getTime() < REMIND_EVERY_MS ? "too-soon" : "none";
  return {
    postId,
    title: post.title,
    audience: post.audience,
    publishedAt: post.createdAt.toISOString(),
    deliveredAt: post.deliveredAt?.toISOString() ?? null,
    deliveryQueuedAt: post.deliveryQueuedAt?.toISOString() ?? null,
    remindedAt: post.remindedAt?.toISOString() ?? null,
    remindCount: post.remindCount,
    totals,
    groups,
    canRemind: remindBlocked === "none",
    remindBlocked,
  };
}

/**
 * The chase: the office or the head tells the outstanding families again —
 * a push, and the text on the second channel — once a day at most, after
 * which it is a no-op until the day is up. The whole outstanding set, not
 * one class: the office chases, the class teacher telephones.
 */
export async function remindCircular(session: ActiveContext, postId: string): Promise<{ reminded: number; texted: number; remindedAt: Date }> {
  const reach = await circularReach(session, postId);
  if (reach.remindBlocked === "not-office") throw new AccessError("access.notAllowed");
  // Nothing to chase, or chased within the day: a no-op with the last time,
  // not a refusal — a second tap and the sweep's second role both get 200.
  if (!reach.canRemind) return { reminded: 0, texted: 0, remindedAt: reach.remindedAt ? new Date(reach.remindedAt) : new Date() };
  const { post } = await loadCircular(session, postId);
  // Every full report, not the teacher-scoped one: the office sees every class.
  const guardianIds = new Set<string>();
  const otherIds = new Set<string>();
  for (const g of reach.groups) {
    for (const f of g.outstanding) {
      if (post.audience === "TEACHERS") f.guardians.forEach((x) => otherIds.add(x.userId));
      else {
        f.guardians.filter((x) => x.state !== "ACKED").forEach((x) => guardianIds.add(x.userId));
        if (post.audience !== "PARENTS") {
          const pupil = await db.membership.findUnique({ where: { id: f.studentMembershipId }, select: { userId: true } });
          if (pupil) otherIds.add(pupil.userId);
        }
      }
    }
  }
  // THE DAY IS CLAIMED BEFORE ANYONE IS TOLD, and conditionally: the write
  // lands only if the last reminder is older than the window, so two taps
  // landing together — or the sweep and a tap — send one round, not two.
  // The second writer matches zero rows and answers as the no-op above does.
  const remindedAt = new Date();
  const claimed = await db.post.updateMany({
    where: { id: postId, OR: [{ remindedAt: null }, { remindedAt: { lt: new Date(remindedAt.getTime() - REMIND_EVERY_MS) } }] },
    data: { remindedAt, remindCount: { increment: 1 } },
  });
  if (claimed.count === 0) return { reminded: 0, texted: 0, remindedAt: reach.remindedAt ? new Date(reach.remindedAt) : remindedAt };
  const { pushed } = await tell(post, `circular-remind:${postId}`, [...guardianIds], [...otherIds].filter((id) => !guardianIds.has(id)));
  // `texted` is the texts this round handed to the sender (queued, sent or delivered), not the guardians it tried: a
  // text skipped (texts off, no proved number, a cap) or failed is not one (QA-41), as the reach report counts them.
  const texted = await db.outboundMessage.count({ where: { schoolId: post.schoolId!, purpose: `circular-remind:${postId}`, createdAt: { gte: new Date(remindedAt.getTime() - 60_000) }, status: { in: ["QUEUED", "SENT", "DELIVERED"] } } });
  await audit({ schoolId: post.schoolId, actorUserId: session.user.id, action: "circular.remind", targetType: "Post", targetId: postId, meta: { reminded: pushed, texted, families: reach.totals.total - reach.totals.acked } });
  return { reminded: pushed, texted, remindedAt };
}

/** The office's list: every circular of the school with its reach, newest first. */
export async function officeCirculars(session: ActiveContext): Promise<{ rows: { postId: string; title: string; audience: string; className: string | null; publishedAt: string; deliveredAt: string | null; remindedAt: string | null; total: number; told: number; seen: number; acked: number; noGuardian: number }[] }> {
  const { schoolId, role } = session;
  if (!schoolId || !role || !OFFICE.includes(role)) throw new AccessError("access.notAllowed");
  const posts = await db.post.findMany({ where: { schoolId, requiresAck: true, status: "APPROVED" }, select: { ...postSelect, class: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 50 });
  // The whole page through the one counting routine the detail page uses (TA-260): one roster read and one read per fact.
  const reach = await countReach(posts, { role, membershipId: session.membershipId ?? "", schoolId });
  const rows = posts.map((post) => ({ postId: post.id, title: post.title, audience: post.audience, className: post.class?.name ?? null, publishedAt: post.createdAt.toISOString(), deliveredAt: post.deliveredAt?.toISOString() ?? null, remindedAt: post.remindedAt?.toISOString() ?? null, ...reach.get(post.id)!.totals }));
  return { rows };
}

import "server-only";
import type { z } from "zod";
import type { BirthdateNotOnRecord, slipReportSchema, slipViewSchema } from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { audit } from "./audit";
import { assertGuardianAccess } from "./tenancy";
import { countsUnderEighteen } from "./under-eighteen";
import { birthdateNotOnRecord, refusalOrNotOnRecord } from "./birthdate-not-on-record";
import { forSchool } from "./tenant-context";
import { todayKey } from "./dates";
import { studentTokensMany, studentTokensOf } from "./college-audience";
import { canReadPost } from "./bulletin";
import type { ActiveContext } from "./session";

/**
 * PERMISSION SLIPS (5 October 2026; the campaign's parent recommendation: "a
 * circular with a yes/no per child and a deadline; the acknowledgement
 * machinery exists"). A circular may ask one yes-or-no question
 * (Post.consentQuestion) until a day (Post.consentBy): a trip, a vaccination
 * camp, a photograph in the annual magazine. Each child in the circular's
 * audience gets one answer (PostConsent), given by any of their guardians and
 * changeable until the day; the last answer stands and says who gave it.
 * Answering is also the circular's "seen and understood" (PostAck). An adult
 * at a college answers for themself; their guardians do not (the default of
 * every family door with no grant, tenancy.ts). The staff who may read a
 * circular's reach read the slip's answers child by child, with who has not
 * answered — the class teacher's list the morning of the trip.
 */

type SlipView = z.infer<typeof slipViewSchema>;
type SlipReport = z.infer<typeof slipReportSchema>;
type SlipPost = { id: string; schoolId: string; scope: string; classId: string | null; audience: string; audienceGrade: string | null; audienceTarget: string | null; consentQuestion: string; consentBy: string | null };

const SLIP_SELECT = { id: true, schoolId: true, scope: true, classId: true, audience: true, audienceGrade: true, audienceTarget: true, consentQuestion: true, consentBy: true, status: true } as const;

async function slipPost(postId: string, schoolId?: string): Promise<SlipPost> {
  const p = await db.post.findFirst({ where: { id: postId, ...(schoolId ? { schoolId } : {}), status: "APPROVED", consentQuestion: { not: null } }, select: SLIP_SELECT });
  if (!p || !p.schoolId || !p.consentQuestion) throw new AccessError("access.postNotFound", "NOT_FOUND");
  return { ...p, schoolId: p.schoolId, consentQuestion: p.consentQuestion };
}

/** Whether the slip still takes answers: through its day, in the school's zone; no day, no end. */
async function isOpen(post: SlipPost, now: Date): Promise<boolean> {
  if (!post.consentBy) return true;
  const tz = (await db.school.findUnique({ where: { id: post.schoolId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
  return todayKey(tz, now) <= post.consentBy;
}

/** The students a slip asks about: the class's, or the school's (by grade, or a college notice's target). */
async function audienceOf(post: SlipPost): Promise<{ membershipId: string; name: string; className: string | null }[]> {
  if (post.scope === "CLASS" && post.classId) {
    const rows = await db.enrollment.findMany({ where: { schoolId: post.schoolId, classId: post.classId, status: "ACTIVE", student: { status: "ACTIVE", leftAt: null } }, select: { studentMembershipId: true, class: { select: { name: true } }, student: { select: { user: { select: { name: true, preferredName: true } } } } } });
    return rows.map((r) => ({ membershipId: r.studentMembershipId, name: r.student.user.preferredName ?? r.student.user.name, className: r.class.name }));
  }
  const students = await db.membership.findMany({
    where: { schoolId: post.schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null, ...(post.audienceGrade ? { enrollments: { some: { status: "ACTIVE", class: { gradeLevel: post.audienceGrade, archivedAt: null } } } } : {}) },
    select: { id: true, user: { select: { name: true, preferredName: true } }, enrollments: { where: { status: "ACTIVE", class: { archivedAt: null } }, select: { class: { select: { name: true } } }, take: 1 } },
    take: 5000,
  });
  let rows = students.map((m) => ({ membershipId: m.id, name: m.user.preferredName ?? m.user.name, className: m.enrollments[0]?.class.name ?? null }));
  if (post.audienceTarget) {
    // Every student's tokens in a few reads, not a few each (R-54).
    const target = post.audienceTarget;
    const tokens = await studentTokensMany(rows.map((r) => r.membershipId));
    rows = rows.filter((r) => (tokens.get(r.membershipId) ?? []).includes(target));
  }
  return rows;
}

/**
 * One student in the slip's audience, or null: the same tests as `audienceOf` asked of that student alone — their
 * seat in the class, or their active place at the school (in the grade), and their own tokens against a college
 * notice's target (A3-S-9: answering and reading a slip used to load up to 5,000 students and ask each one's tokens).
 */
async function audienceMember(post: SlipPost, studentMembershipId: string): Promise<{ membershipId: string; name: string; className: string | null } | null> {
  if (post.scope === "CLASS" && post.classId) {
    const row = await db.enrollment.findFirst({ where: { schoolId: post.schoolId, classId: post.classId, studentMembershipId, status: "ACTIVE", student: { status: "ACTIVE", leftAt: null } }, select: { class: { select: { name: true } }, student: { select: { user: { select: { name: true, preferredName: true } } } } } });
    return row ? { membershipId: studentMembershipId, name: row.student.user.preferredName ?? row.student.user.name, className: row.class.name } : null;
  }
  const m = await db.membership.findFirst({
    where: { id: studentMembershipId, schoolId: post.schoolId, role: "STUDENT", status: "ACTIVE", leftAt: null, ...(post.audienceGrade ? { enrollments: { some: { status: "ACTIVE", class: { gradeLevel: post.audienceGrade, archivedAt: null } } } } : {}) },
    select: { id: true, user: { select: { name: true, preferredName: true } }, enrollments: { where: { status: "ACTIVE", class: { archivedAt: null } }, select: { class: { select: { name: true } } }, take: 1 } },
  });
  if (!m) return null;
  if (post.audienceTarget && !(await studentTokensOf(m.id)).includes(post.audienceTarget)) return null;
  return { membershipId: m.id, name: m.user.preferredName ?? m.user.name, className: m.enrollments[0]?.class.name ?? null };
}

async function inAudience(post: SlipPost, studentMembershipId: string): Promise<boolean> {
  return (await audienceMember(post, studentMembershipId)) !== null;
}

/** The given students who are in the slip's audience, each asked alone. */
async function audienceAmong(post: SlipPost, studentMembershipIds: readonly string[]) {
  const found = await Promise.all([...new Set(studentMembershipIds)].map((id) => audienceMember(post, id)));
  return found.filter((x): x is NonNullable<typeof x> => x !== null).sort((a, b) => a.name.localeCompare(b.name));
}

/** A family's answer for one child (a guardian), or an adult student's own. Changing it until the day is allowed. */
/**
 * Only a guardian or a student ever answers a slip. The door calls this before
 * it reads the body, so the wrong role gets 403 and never learns the body's
 * fields from a 422 (STREAMS-2).
 */
export function assertSlipAnswerRole(ctx: ActiveContext): void {
  if (ctx.role !== "PARENT" && ctx.role !== "STUDENT") throw new AccessError("access.wrongRoleForThisAction");
}

export async function answerSlip(ctx: ActiveContext, postId: string, input: { studentMembershipId: string; answer: "YES" | "NO" }, now: Date = new Date()): Promise<SlipView> {
  assertSlipAnswerRole(ctx);
  let schoolId: string;
  if (ctx.role === "PARENT") {
    // No grant names a slip: an adult at a college answers for themself.
    const link = await assertGuardianAccess(ctx.user.id, input.studentMembershipId);
    schoolId = link.student.school.id;
  } else if (ctx.role === "STUDENT" && ctx.schoolId && ctx.membershipId === input.studentMembershipId) {
    const me = await db.membership.findUniqueOrThrow({ where: { id: ctx.membershipId }, select: { user: { select: { id: true, birthdate: true, isMinor: true } }, school: { select: { timezone: true } } } });
    // With no date of birth on record the refusal is the sentence that says so, in place of its own words.
    if (await countsUnderEighteen(me.user, me.school.timezone, now)) throw new AccessError(await refusalOrNotOnRecord("a permission slip", me.user.id, ctx.schoolId, "collegeDesks.refuseSlipMinor"));
    schoolId = ctx.schoolId;
  } else throw new AccessError("access.wrongRoleForThisAction");
  return forSchool(schoolId, async () => {
    const post = await slipPost(postId, schoolId);
    if (!(await inAudience(post, input.studentMembershipId))) throw new AccessError("access.postNotFound", "NOT_FOUND");
    if (!(await isOpen(post, now))) throw new AccessError("collegeDesks.refuseSlipClosed", "FORBIDDEN", { date: post.consentBy ?? "" });
    await db.postConsent.upsert({
      where: { postId_studentMembershipId: { postId, studentMembershipId: input.studentMembershipId } },
      create: { postId, schoolId, studentMembershipId: input.studentMembershipId, answeredByUserId: ctx.user.id, answer: input.answer },
      update: { answeredByUserId: ctx.user.id, answer: input.answer },
    });
    // Answering is seeing: the circular's reach counts the family.
    await db.postAck.upsert({ where: { postId_userId: { postId, userId: ctx.user.id } }, update: {}, create: { postId, userId: ctx.user.id, schoolId } });
    await audit({ schoolId, actorUserId: ctx.user.id, action: "circular.slip.answer", targetType: "Post", targetId: postId, meta: { studentMembershipId: input.studentMembershipId, answer: input.answer } });
    return slipFor(ctx, post, now);
  });
}

async function slipFor(ctx: ActiveContext, post: SlipPost, now: Date): Promise<SlipView> {
  let mine: { membershipId: string; name: string }[];
  let notOnRecord: BirthdateNotOnRecord | null = null;
  if (ctx.role === "PARENT") {
    const links = await db.guardianship.findMany({ where: { parentUserId: ctx.user.id, status: "ACTIVE", studentSchoolId: post.schoolId }, select: { studentMembershipId: true } });
    mine = [];
    for (const s of await audienceAmong(post, links.map((l) => l.studentMembershipId))) {
      try {
        await assertGuardianAccess(ctx.user.id, s.membershipId);
        mine.push(s);
      } catch {
        // An adult at a college answers for themself.
      }
    }
  } else if (ctx.role === "STUDENT" && ctx.membershipId) {
    const self = await audienceMember(post, ctx.membershipId);
    const me = self ? await db.membership.findUniqueOrThrow({ where: { id: self.membershipId }, select: { user: { select: { id: true, birthdate: true, isMinor: true } }, school: { select: { timezone: true } } } }) : null;
    // The slip is a guardian's to answer for a student who counts as under eighteen, and is withheld from the student:
    // with no date of birth on record, the student is told so.
    const under = self && me ? await countsUnderEighteen(me.user, me.school.timezone, now) : false;
    mine = self && !under ? [self] : [];
    if (me && under) notOnRecord = await birthdateNotOnRecord("a permission slip", me.user.id, post.schoolId);
  } else mine = [];
  const answers = await db.postConsent.findMany({ where: { postId: post.id, studentMembershipId: { in: mine.map((m) => m.membershipId) } }, select: { studentMembershipId: true, answer: true, answeredByUserId: true } });
  const names = new Map((await db.user.findMany({ where: { id: { in: [...new Set(answers.map((a) => a.answeredByUserId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const byChild = new Map(answers.map((a) => [a.studentMembershipId, a]));
  return {
    question: post.consentQuestion,
    consentBy: post.consentBy,
    open: await isOpen(post, now),
    children: mine.map((m) => {
      const a = byChild.get(m.membershipId);
      return { studentMembershipId: m.membershipId, name: m.name, answer: (a?.answer as "YES" | "NO" | undefined) ?? null, answeredByName: a ? (names.get(a.answeredByUserId) ?? null) : null };
    }),
    ...(notOnRecord ? { birthdateNotOnRecord: notOnRecord } : {}),
  };
}

/** The reader's view of a slip: their children in its audience (a student: themself, if an adult) and each one's answer. */
export async function slipForReader(ctx: ActiveContext, postId: string, now: Date = new Date()): Promise<SlipView> {
  if (ctx.role === "PARENT") {
    const p = await db.post.findFirst({ where: { id: postId, consentQuestion: { not: null } }, select: { schoolId: true } });
    // A guardian reaches the post through a child at its school, as the feed does.
    const linked = p?.schoolId ? await db.guardianship.findFirst({ where: { parentUserId: ctx.user.id, status: "ACTIVE", studentSchoolId: p.schoolId }, select: { id: true } }) : null;
    if (!p?.schoolId || !linked) throw new AccessError("access.postNotFound", "NOT_FOUND");
    // A child at the school is not a child in the class: the post's own visibility decides (A3-S-9).
    if (!(await canReadPost(ctx, postId))) throw new AccessError("access.postNotFound", "NOT_FOUND");
    return forSchool(p.schoolId, async () => slipFor(ctx, await slipPost(postId, p.schoolId!), now));
  }
  if (ctx.role !== "STUDENT") throw new AccessError("access.wrongRoleForThisAction");
  if (!ctx.schoolId) throw new AccessError("access.postNotFound", "NOT_FOUND");
  if (!(await canReadPost(ctx, postId))) throw new AccessError("access.postNotFound", "NOT_FOUND");
  return slipFor(ctx, await slipPost(postId, ctx.schoolId), now);
}

/** The staff's list: every child in the audience, their answer and who gave it, the unanswered first. A teacher reads a class slip of their own class; the office and the head every slip. */
export async function slipReport(ctx: ActiveContext, postId: string, now: Date = new Date()): Promise<SlipReport> {
  if (!ctx.schoolId || !ctx.role || !["ADMIN", "PRINCIPAL", "TEACHER"].includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  const post = await slipPost(postId, ctx.schoolId);
  if (ctx.role === "TEACHER") {
    const own = post.classId ? await db.classTeacher.findFirst({ where: { classId: post.classId, teacherMembershipId: ctx.membershipId ?? "" }, select: { id: true } }) : null;
    const author = await db.post.findFirst({ where: { id: post.id, authorMembershipId: ctx.membershipId }, select: { id: true } });
    if (!own && !author) throw new AccessError("access.postNotFound", "NOT_FOUND");
  }
  const audience = await audienceOf(post);
  const answers = await db.postConsent.findMany({ where: { postId: post.id }, select: { studentMembershipId: true, answer: true, answeredByUserId: true, updatedAt: true } });
  const names = new Map((await db.user.findMany({ where: { id: { in: [...new Set(answers.map((a) => a.answeredByUserId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const byChild = new Map(answers.map((a) => [a.studentMembershipId, a]));
  const rows = audience
    .map((s) => {
      const a = byChild.get(s.membershipId);
      return { studentMembershipId: s.membershipId, name: s.name, className: s.className, answer: (a?.answer as "YES" | "NO" | undefined) ?? null, answeredByName: a ? (names.get(a.answeredByUserId) ?? null) : null, answeredAt: a?.updatedAt.toISOString() ?? null };
    })
    .sort((x, y) => Number(x.answer !== null) - Number(y.answer !== null) || (x.className ?? "").localeCompare(y.className ?? "") || x.name.localeCompare(y.name));
  return { question: post.consentQuestion, consentBy: post.consentBy, open: await isOpen(post, now), yes: rows.filter((r) => r.answer === "YES").length, no: rows.filter((r) => r.answer === "NO").length, none: rows.filter((r) => r.answer === null).length, rows };
}

import "server-only";
import { NextResponse } from "next/server";
import { defaultErrorMap, type z } from "zod";
import { apiErrorSchema, sessionResponseSchema as apiSessionSchema, meSchema, type ApiError, type FeatureCode, type InstitutionKind, COMMITTEE_STAFF_ROLES, isCollegeKind } from "@edulink/contracts";
import { AccessError } from "@/lib/tenancy";
import { FeatureOffError, ModuleOffError, PlanRequiredError } from "@/lib/access-error";
import { MODULE_META } from "@/lib/module-meta";
import { enabledModules, enabledModulesForFamily, institutionKindOf } from "@/lib/modules";
import { schoolZone } from "@/lib/school-zone";
import { institutionKindsForFamily } from "@/lib/family-child";
import { streamsOf } from "@/lib/streams";
import { committeeSeatsOf, sitsOnGrievances } from "@/lib/committee-members";
import { myAdminDuties, myDuties } from "@/lib/duties";
import { featuresFor, hiddenFor, lockedFor } from "@/lib/platform-features";
import { hasOnceSets } from "@/lib/practice-once";
import { holdsMentorship } from "@/lib/mentorship-held";
import type { ActiveContext } from "@/lib/session";
import { createApiSession, listContexts, bearerToken, getSession } from "@/lib/session";
import { resolveContext } from "@/lib/resolve-context";
import type { Role } from "@/lib/constants";
import { db } from "@/lib/db";
import { forOwnSchools } from "@/lib/tenant-context";
import { audit } from "@/lib/audit";
import { clientAddress, consume } from "@/lib/rate-limit";
import { getT } from "@/lib/i18n/server";
import { schoolMark } from "@/lib/unchecked-school";
import { DICTIONARIES, type Translate, type TranslationKey } from "@/lib/i18n/dictionary";
import { lookup } from "@/lib/i18n/core";
import { kindOfStatus, recordError, reportError } from "@/lib/metrics";

/**
 * What every /api/v1 handler shares: one error envelope, one way to read a
 * body, one way to say "invalid".
 *
 * The envelope is the contract in packages/contracts, so the phone parses the
 * same shape the handler writes; `apiErrorSchema.parse` on the way out is the
 * handler checking its own homework. Messages are in the caller's language,
 * as the server actions' are, because a refusal is something a person reads.
 *
 * Every handler is thin: parse, call the same src/lib function the server
 * action calls, answer. Rules — tenancy, duty, quiet hours — stay in the
 * library where the suites already prove them.
 */
export async function apiFailure(error: unknown, where: string): Promise<NextResponse> {
  const t = await getT();
  // A module the school has not switched on: 403, said as MODULE_OFF, naming the module in the reader's language.
  if (error instanceof ModuleOffError) {
    recordError(kindOfStatus(403));
    // …or a college's door at a school (NotACollegeError), which says so in its own sentence.
    const sentence = error.key === "modules.refuseOff" ? t("modules.refuseOff", { module: t(MODULE_META[error.module].nameKey) }) : t(error.key);
    return envelope({ error: sentence, code: "MODULE_OFF" }, 403);
  }
  // A platform feature the operator has not switched on (15 Oct 2026): 404, said as FEATURE_OFF.
  if (error instanceof FeatureOffError) {
    recordError(kindOfStatus(404));
    return envelope({ error: t(error.key), code: "FEATURE_OFF" }, 404, { "x-edulink-code": "FEATURE_OFF" });
  }
  // A feature that is on, behind a plan this person does not hold (16 Oct 2026; person-plans.ts): 402, said as PLAN_REQUIRED with the plan and the feature (the phone draws its plan card from both, QA-18).
  if (error instanceof PlanRequiredError) {
    recordError(kindOfStatus(403));
    return envelope({ error: t(error.key), code: "PLAN_REQUIRED", plan: error.plan, feature: error.feature }, 402, { "x-edulink-code": "PLAN_REQUIRED" });
  }
  if (error instanceof AccessError) {
    const status = error.code === "UNAUTHENTICATED" ? 401 : error.code === "NOT_FOUND" ? 404 : 403;
    const code: ApiError["code"] = status === 401 ? "UNAUTHORIZED" : status === 404 ? "NOT_FOUND" : "FORBIDDEN";
    recordError(kindOfStatus(status));
    return envelope({ error: t(error.key, error.vars), code }, status);
  }
  if (error instanceof BodyTooLarge) {
    recordError("too-large");
    return envelope({ error: t("common.bodyTooLarge"), code: "TOO_LARGE" }, 413);
  }
  // THE ONE SEAM EVERY FAILED HANDLER PASSES THROUGH: counted here, and
  // posted to the error tracker when SENTRY_DSN is set (else the log line
  // this always wrote) — with the person's and the school's ids as tags
  // and nothing of the request. The ids are best-effort: a failure before
  // the session resolved is reported without them.
  recordError("unexpected");
  let who: { userId: string | null; schoolId: string | null } = { userId: null, schoolId: null };
  try {
    const ctx = await getSession();
    if (ctx) who = { userId: ctx.user.id, schoolId: ctx.schoolId };
  } catch {
    // Reporting must never fail the failure.
  }
  await reportError(error, { where, kind: "unexpected", userId: who.userId, schoolId: who.schoolId });
  return envelope({ error: t("common.somethingWrong"), code: "SERVER" }, 500);
}

export async function apiInvalid(result: z.SafeParseError<unknown>): Promise<NextResponse> {
  const t = await getT();
  const issues: Record<string, string> = {};
  for (const issue of result.error.issues) issues[issue.path.join(".") || "_form"] = issueSentence(issue, t);
  return envelope({ error: t("common.checkTheForm"), code: "BAD_REQUEST", issues }, 422);
}

/**
 * What a refused field says, in the reader's language (TA-328). The phone prints it under the field. A contract's
 * message that is a dictionary key ("refusal.useHHMM") is translated; the validator's own English ("Invalid email",
 * "String must contain at least 3 character(s)") and a bare tag never meant for a person ("date", "id") become one
 * sentence for the field, and so does a tag naming two fields one of which is wanted ("classId or
 * studentMembershipIds", "membershipId or code"). A contract's own written sentence is passed as it is.
 */
function issueSentence(issue: z.ZodIssue, t: Translate): string {
  const message = issue.message;
  if (lookup(DICTIONARIES.en, message) !== undefined) return t(message as TranslationKey);
  const validatorsOwn = defaultErrorMap(issue, { defaultError: message, data: undefined }).message;
  if (message === validatorsOwn || !/\s/.test(message.trim()) || FIELD_CHOICE_TAG.test(message.trim())) return t("common.checkThisField");
  return message;
}

/** A tag of field names joined by "or" ("slug or assignmentId"), never meant for a person (TA-328). */
const FIELD_CHOICE_TAG = /^[A-Za-z][A-Za-z0-9]*(?: or [A-Za-z][A-Za-z0-9]*)+$/;

/**
 * The most a JSON body may be. A question with three languages and a worked
 * solution is a few kilobytes; the largest honest bodies are a pasted
 * intake sheet (the contract allows 500,000 characters) and the seal as a
 * PNG in base64 (250 KB of picture is 340 KB of text), so a megabyte. A 3 MB
 * body was once parsed and saved whole (the campaign of 2026-10-01); a body
 * over the cap is refused before it is read, by its declared length and
 * again by what actually arrives.
 */
export const JSON_BODY_LIMIT = 1024 * 1024;
/** A gateway's or a carrier's event is a few kilobytes. */
export const WEBHOOK_BODY_LIMIT = 64 * 1024;

export async function readJson(request: Request, limit = JSON_BODY_LIMIT): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > limit) throw new BodyTooLarge();
  const text = await readBounded(request, limit);
  if (text === null) throw new BodyTooLarge();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Thrown by readJson and caught by apiFailure, which answers 413. */
/**
 * A per-person budget on work the server does for one call — a PDF render
 * takes a core for a second or two, and a loop over the endpoint would take
 * the process. Refused with 429 and Retry-After, counted by the person, so a
 * school's other users keep theirs. Fails open as the limiter does.
 */
export async function budget(bucket: string, limit: number, windowMs: number): Promise<NextResponse | null> {
  const gate = await consume(bucket, limit, windowMs);
  if (gate.allowed) return null;
  const t = await getT();
  return NextResponse.json(
    apiErrorSchema.parse({ error: t("common.tryAgainMoment"), code: "RATE_LIMITED", retryAfterSeconds: gate.retryAfterSeconds }),
    { status: 429, headers: { "Retry-After": String(gate.retryAfterSeconds), "Cache-Control": "no-store" } },
  );
}

/** Renders a person may ask for in an hour: one card or certificate at a time. */
export const PDF_BUDGET = { limit: 120, windowMs: 60 * 60 * 1000 };
/** Class bundles are a page per pupil; a handful an hour is a whole school's worth. */
export const PDF_BUNDLE_BUDGET = { limit: 20, windowMs: 60 * 60 * 1000 };
/**
 * The college batch's heavier doors (campaign S-18), per person an hour. An
 * export or a report sheet: a desk downloads a few a day. A write that tells
 * many people (a requirement to thirty colleges, a colleague's invitation): a
 * recruiter's working day is a handful. Round results and offers, which tell
 * each student: a drive day's worth. A read that recomputes across a roll
 * (eligibility for every drive, no-dues for every student, the predictor,
 * a filing cut from live rows): a page opened every half-minute.
 */
export const EXPORT_BUDGET = { limit: 60, windowMs: 60 * 60 * 1000 };
export const FANOUT_BUDGET = { limit: 30, windowMs: 60 * 60 * 1000 };
export const NOTICE_WRITE_BUDGET = { limit: 240, windowMs: 60 * 60 * 1000 };
export const HEAVY_READ_BUDGET = { limit: 120, windowMs: 60 * 60 * 1000 };

export class BodyTooLarge extends Error {
  constructor() {
    super("body too large");
  }
}

/** The body as text, or null once it has grown past the limit. */
export async function readBounded(request: Request, limit: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function envelope(body: ApiError, status: number, extra: Record<string, string> = {}): NextResponse {
  return NextResponse.json(apiErrorSchema.parse(body), { status, headers: { "Cache-Control": "no-store", ...extra } });
}

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * The tail every sign-in shares once the person is known: the same context
 * resolution the browser gets (last role, last school, or the only one),
 * a Session row handed back as a bearer token, and the audit row that says
 * how they came in. `meta` adds coded facts to that row (the magic link's
 * reclaimed: true, TA-035), never free text.
 */
export async function issueApiSession(
  request: Request,
  userId: string,
  last: { lastRole: string | null; lastSchoolId: string | null },
  via: string,
  device?: string,
  meta?: Record<string, boolean>,
): Promise<NextResponse> {
  const context = await resolveContext(userId, last.lastRole, last.lastSchoolId);
  const session = await createApiSession(userId, {
    schoolId: context.schoolId,
    role: context.role,
    userAgent: device?.trim() || request.headers.get("user-agent"),
    ip: clientAddress(request.headers),
  });
  await audit({ schoolId: context.schoolId, actorUserId: userId, action: "auth.login", meta: { via, role: context.role, api: true, ...meta } });
  return ok(
    apiSessionSchema.parse({
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      sessionId: session.sessionId,
      context: { schoolId: context.schoolId, role: context.role },
    }),
  );
}

/** GET /api/v1/me's body, from a context. */
export async function meBody(ctx: ActiveContext) {
  const found = await listContexts(ctx.user.id);
  const contexts: { schoolId: string | null; schoolName: string | null; role: Role }[] = found.memberships.map((m) => ({
    schoolId: m.schoolId,
    schoolName: m.schoolName,
    role: m.role,
  }));
  // A guardian's context is the same PARENT role whichever child they open;
  // one entry per school the children attend, so the picker has a name.
  const parentSchools = new Set<string>();
  for (const child of found.children) {
    if (parentSchools.has(child.schoolId)) continue;
    parentSchools.add(child.schoolId);
    contexts.push({ schoolId: child.schoolId, schoolName: child.schoolName, role: "PARENT" });
  }
  // The ways in with no school (TA-038), as the web's /switch lists them: a live expert profile and a live recruiter
  // account, so the phone's chooser can offer them to somebody who also belongs to a school or a family.
  const [expertProfile, recruiterProfile] = await Promise.all([
    db.expertProfile.findFirst({ where: { userId: ctx.user.id, disabledAt: null }, select: { id: true } }),
    db.recruiterProfile.findUnique({ where: { userId: ctx.user.id }, select: { disabledAt: true } }),
  ]);
  if (expertProfile) contexts.push({ schoolId: null, schoolName: null, role: "EXPERT" });
  if (recruiterProfile && !recruiterProfile.disabledAt) contexts.push({ schoolId: null, schoolName: null, role: "RECRUITER" });
  // Each context's kind of institution (4 Oct 2026), so the phone's picker reads "ZZ Vidya College · College":
  // read under this person's own schools, as listContexts reads their names.
  const contextSchoolIds = [...new Set(contexts.map((c) => c.schoolId).filter((id): id is string => Boolean(id)))];
  const kinds = new Map(
    contextSchoolIds.length === 0
      ? []
      : (await forOwnSchools(ctx.user.id, contextSchoolIds, () => db.school.findMany({ where: { id: { in: contextSchoolIds } }, select: { id: true, kind: true } }))).map((s) => [s.id, s.kind as InstitutionKind]),
  );
  const familyKinds = ctx.role === "PARENT" ? await institutionKindsForFamily(ctx.user.id) : [];
  return meSchema.parse({
    user: {
      id: ctx.user.id,
      name: ctx.user.name,
      preferredName: ctx.user.preferredName,
      email: ctx.user.email,
      avatarKey: ctx.user.avatarKey,
      isMinor: ctx.user.isMinor,
      locale: ctx.user.prefs.locale ?? "en",
      isSuperuser: ctx.user.isSuperuser,
      isAppAdmin: ctx.user.isAppAdmin,
    },
    active: { schoolId: ctx.schoolId, role: ctx.role as Role | null, membershipId: ctx.membershipId },
    contexts: contexts.map((c) => ({ ...c, institutionKind: c.schoolId ? (kinds.get(c.schoolId) ?? null) : null })),
    // The ACTIVE school's switched-on modules, or for a guardian the union over the children's schools; the phone hides a module's tabs by them.
    modules: ctx.role === "PARENT" ? await enabledModulesForFamily(ctx.user.id) : await enabledModules(ctx.schoolId),
    // What kind of institution the active school is (4 Oct 2026); null with none on the session.
    institutionKind: await institutionKindOf(ctx.schoolId),
    // A guardian's session names no school, so what their menu leaves out follows the children's (the web's menuKinds).
    ...(ctx.role === "PARENT" ? { childrenAtCollegesOnly: familyKinds.length > 0 && familyKinds.every((kind) => isCollegeKind(kind)) } : {}),
    // Whether the operator has checked the active school (decision 0013), for the line the intake screen draws; null with none.
    schoolChecked: ctx.schoolId ? (await schoolMark(ctx.schoolId)).checked : null,
    // Whose day an instant is of: the phone writes its dates by the school's own zone.
    ...(ctx.schoolId ? { timeZone: await schoolZone(ctx.schoolId) } : {}),
    // The active college's streams and the active membership's duties (5 Oct 2026); empty at a school and for every role but FACULTY and HOD.
    streams: await streamsOf(ctx.schoolId),
    duties: await myDuties(ctx),
    // The office's duties (owner-batch-item9): HEAD_PAGES while the head has given this admin the head's pages, or the school has no head.
    adminDuties: await myAdminDuties(ctx),
    // The internal and the anti-ragging committee, and the grievance committee, while this person sits on them with a confirmed seat (24 Dec 2026).
    ...(ctx.schoolId && ctx.membershipId && (COMMITTEE_STAFF_ROLES as readonly string[]).includes(ctx.role ?? "") && isCollegeKind(await institutionKindOf(ctx.schoolId)) ? { committeeSeats: await committeeSeatsOf({ schoolId: ctx.schoolId, membershipId: ctx.membershipId }), grievanceSeat: await sitsOnGrievances({ schoolId: ctx.schoolId, membershipId: ctx.membershipId }) } : {}),
    // The platform features this person may use (15 Oct 2026); the phone hides a feature's tabs and screens by them.
    features: await featuresFor(ctx),
    // Of those, the ones this person reaches only with a plan they do not hold (16 Oct 2026): their doors answer 402 PLAN_REQUIRED.
    locked: await lockedFor(ctx),
    // …and the ones hidden from this person at their school (decision 0012, decision 3), never in `locked`.
    hidden: await hiddenOf(ctx),
  });
}

/**
 * What /api/v1/me's `hidden` says (decision 0012, decisions 3 and 8): the features hidden from this person at their
 * school, and, for a pupil from whom practice is hidden, whether a teacher has assigned them a set, which the pupil
 * still opens and which keeps their Practice entry; for a pupil from whom signing up with an expert is hidden, whether
 * a mentorship their school paired for them lasts, which keeps their Mentoring entry (18 Dec 2026). Each is read for
 * such a pupil alone.
 */
async function hiddenOf(ctx: ActiveContext): Promise<{ features: FeatureCode[]; onceSets: boolean; mentorships: boolean }> {
  const features = await hiddenFor(ctx);
  const practiceHidden = ctx.role === "STUDENT" && features.includes("QUESTION_BANK");
  const mentoringHidden = ctx.role === "STUDENT" && features.includes("EXPERT_SESSIONS");
  return { features, onceSets: practiceHidden ? await hasOnceSets(ctx) : false, mentorships: mentoringHidden ? await holdsMentorship(ctx) : false };
}

/** The session row behind this request, for logout and device listing. */
export async function currentSessionId(request: Request, ctx: ActiveContext): Promise<string> {
  void bearerToken(request.headers);
  return ctx.sessionId;
}

export { db };

import { z } from "zod";
import { PLATFORM_FEATURES, platformFeatureSchema, type FeatureCode } from "./platform-features";

/**
 * PLANS SOLD PER PERSON (the owner's decisions of 15–16 October 2026; docs/decisions/0006-plans-and-paid-seats.md).
 * Not the plans a SCHOOL is put on (caps and a recorded price, the `Plan` table and apps/web src/lib/plans.ts):
 * these three are bought by one person for themselves, or by a guardian for a pupil under eighteen.
 *
 *   STUDENT  the question bank's practice, the assistant and, since decision 0007 (6 Nov 2026), the platform's
 *            competition marketplace (a school's own competitions, which are calendar events, are free), and, since
 *            the owner's word of 16 December 2026 (decision 0008, amendment), signing up for an expert: booking a seat
 *            in an expert's time and asking for a mentor. A seat already held stays the pupil's to read, join, give
 *            up and rate without the plan; a teacher's or an alumni mentor's time needs none
 *   TEACHER  the assistant, the question bank (setting work from it, worksheets), the teachers' question gig,
 *            offering teaching sessions (a single session, a series or a weekly session, each sold per seat),
 *            the job board as a reader — decision 0008 (7 Nov 2026) added the bank
 *   EXPERT   offering time as an expert (sessions and mentoring), the same session shapes
 *
 * Every plan is ₹99 a month or ₹999 a year (decision 0008; PLAN_PRICE_PAISE below seeds a plan row the operator
 * has not priced). Sessions are sold per seat for everyone, and no plan pays for a seat: signing up with an expert is
 * in the Student plan (above). A school posting a vacancy needs no plan. The
 * platform's feature switches (v1/platform-features.ts) stay above the plans: a feature the operator has off
 * is off for everyone, plan or not. What each word says to a person is a dictionary key (`plans.<CODE>.name`).
 */
export const PERSON_PLANS = ["STUDENT", "TEACHER", "EXPERT"] as const;
export const personPlanSchema = z.enum(PERSON_PLANS);
export type PlanCode = z.infer<typeof personPlanSchema>;

/** The features each plan opens, in the contracts' feature order. The plan rows start from this list. */
export const PLAN_FEATURES: Record<PlanCode, readonly FeatureCode[]> = {
  STUDENT: ["ASSISTANT", "QUESTION_BANK", "EXPERT_SESSIONS", "COMPETITIONS"],
  TEACHER: ["ASSISTANT", "QUESTION_BANK", "QUESTION_GIG", "TEACHER_SESSIONS", "JOB_BOARD"],
  EXPERT: ["EXPERT_SESSIONS"],
};

/** The features a plan row opens, held to the contracts' list: the row's own list where it names any, else PLAN_FEATURES. */
export function featuresOfPlanRow(row: { code: string; features: unknown }): FeatureCode[] {
  const raw = Array.isArray(row.features) ? row.features : [];
  const listed = raw.filter((f): f is FeatureCode => typeof f === "string" && (PLATFORM_FEATURES as readonly string[]).includes(f));
  return listed.length ? listed : (PERSON_PLANS as readonly string[]).includes(row.code) ? [...PLAN_FEATURES[row.code as PlanCode]] : [];
}

/**
 * The features a person holds from their entitlement rows in force now (TA-185): every unrevoked row's feature, and, for
 * each plan held through an unrevoked row, every feature that plan lists today which the person's rows for that plan do
 * not name (a feature added to the plan after the window was written), while a row the operator revoked keeps its
 * feature shut. The one rule for the server's gate (apps/web/src/lib/person-plans.ts entitledFeatures) and for the
 * sweeps' expectations (apps/web/scripts/sweep-features.ts readGateState), which had drifted apart (the features-on
 * API sweep, 15 November 2026).
 */
export function entitledFromRows(
  rows: readonly { feature: string; planCode: string | null; revokedAt: Date | null }[],
  featuresOfPlan: (plan: PlanCode) => readonly FeatureCode[],
): Set<FeatureCode> {
  const isFeature = (f: string): f is FeatureCode => (PLATFORM_FEATURES as readonly string[]).includes(f);
  const isPlan = (p: string): p is PlanCode => (PERSON_PLANS as readonly string[]).includes(p);
  const out = new Set(rows.filter((r) => !r.revokedAt).map((r) => r.feature).filter(isFeature));
  const held = new Set(rows.flatMap((r) => (!r.revokedAt && r.planCode && isPlan(r.planCode) ? [r.planCode] : [])));
  for (const plan of held) {
    const written = new Set(rows.filter((r) => r.planCode === plan).map((r) => r.feature));
    for (const feature of featuresOfPlan(plan)) if (!written.has(feature)) out.add(feature);
  }
  return out;
}

/**
 * THE PRICE LIST (decision 0008, the owner's decision of 7 November 2026): every plan ₹99 a month and ₹999 a year.
 * The migration of that day wrote these onto the three PersonPlan rows; the library seeds a missing row with them;
 * the operator may still change a row's prices on /root/features, which is then what the card shows.
 */
export const PLAN_PRICE_PAISE = { MONTH: 9900, YEAR: 99900 } as const;

/**
 * Where an entitlement came from: ORDER (a paid pass, the second half's Razorpay order), GRANT (the operator's
 * or the office's grant, this half), SEAT (one paid session seat, the second half).
 */
export const ENTITLEMENT_SOURCES = ["ORDER", "GRANT", "SEAT"] as const;
export const entitlementSourceSchema = z.enum(ENTITLEMENT_SOURCES);
export type EntitlementSource = z.infer<typeof entitlementSourceSchema>;

/** The periods the operator's grant offers, in months. */
export const GRANT_MONTHS = [1, 3, 6, 12] as const;

/** The most a plan may cost, in paise (₹1,00,000): a typing slip guard, not a policy. */
export const PLAN_PRICE_MAX_PAISE = 10_000_000;

const iso = z.string().datetime();
const count = z.number().int().nonnegative();
const paise = z.number().int().min(0).max(PLAN_PRICE_MAX_PAISE);

/** GET /api/v1/operator/plans: each plan with its prices, whether it is active, and how many hold it. */
export const operatorPersonPlanSchema = z.object({
  code: personPlanSchema,
  pricePaise: paise,
  yearlyPricePaise: paise,
  features: z.array(platformFeatureSchema),
  /** Active: the plan is asked for. An inactive plan asks nothing; its features follow the platform switch alone. */
  active: z.boolean(),
  updatedAt: iso.nullable(),
  updatedByName: z.string().nullable(),
  /** People holding an entitlement from this plan that covers now. */
  entitledNow: count,
  /** …of whom this many end within seven days. */
  expiringSoon: count,
});
export const operatorPersonPlansSchema = z.object({ plans: z.array(operatorPersonPlanSchema) });
export type OperatorPersonPlan = z.infer<typeof operatorPersonPlanSchema>;

/**
 * PUT /api/v1/operator/person-plans: one plan's prices and its active switch; a field left out stays as it is. Audited.
 * `preview` writes nothing and answers what the change would do (decision 0010, rule 12: every sentence is the server's).
 * `expect` is the switch as the form read it: optional here and in the library, so a caller that sends none switches as
 * before (the features sweep's exact body), and required by the console's own form; a save whose `expect` no longer holds is
 * refused by name, plans.changedMeanwhile (C4 point 4, C4a point 5).
 */
export const operatorPersonPlanBodySchema = z
  .object({
    code: personPlanSchema,
    pricePaise: paise.optional(),
    yearlyPricePaise: paise.optional(),
    active: z.boolean().optional(),
    expect: z.object({ active: z.boolean() }).strict().optional(),
    preview: z.boolean().optional(),
  })
  .strict();
export type OperatorPersonPlanBody = z.infer<typeof operatorPersonPlanBodySchema>;

/**
 * What moving a plan's "Asked for" switch does, for any plan (C4 point 4): `holders`, the people holding it now; `onSale`
 * and `price`, whether a person can buy it here and at what ("Nobody can buy this plan yet: payment is not set up." while not,
 * C3a).
 */
export const planMoveSchema = z.object({ holders: count, onSale: z.boolean(), price: z.object({ monthlyPaise: paise, yearlyPaise: paise }).nullable() });
export type PlanMove = z.infer<typeof planMoveSchema>;

/**
 * What asking for the Student or Teacher plan, or ceasing to, does through premium (decision 0010 decisions 10 and 11; the
 * coordinating session's C2, C3's fourth point, C3a, C4 point 4 and C4a point 3). Counts are of live schools, test fixtures
 * included, since the lock, the cover and the notice reach them alike. `covered`: live cover for the plan's role (contracts
 * liveCover); `others`: live schools without it where the plan can lock someone (every kind for the Student plan; for the
 * Teacher plan never a college, whose staff no plan locks); `billed`: schools where premium starts (asking) or stops
 * (ceasing) being billed with a premium price above ₹0, the status not read; `noBillYet`: how many of those have no bill yet
 * (no count, no renewal, or a college with no tier); `toldSchools`: those less an ended school, and `told` their offices and
 * heads, both nought where the acting operator is a test fixture (C4b point 1). The Expert plan is no part of premium.
 */
export const planAskEffectSchema = z.object({ covered: count, others: count, billed: count, noBillYet: count, toldSchools: count, told: count });
export type PlanAskEffect = z.infer<typeof planAskEffectSchema>;

/** A saved change: the plan as it now stands, whether anything changed, and, for a moved switch, what the move did (`premium.told`: the offices and heads told). */
export const operatorPersonPlanSetSchema = z.object({
  preview: z.literal(false).default(false),
  plan: operatorPersonPlanSchema,
  changed: z.boolean(),
  move: planMoveSchema.nullable().default(null),
  premium: planAskEffectSchema.nullable().default(null),
});
/** A preview: the plan as it stands, whether the change would change anything, and what a moved switch would do. Writes nothing. */
export const operatorPersonPlanPreviewSchema = z.object({
  preview: z.literal(true),
  plan: operatorPersonPlanSchema,
  changed: z.boolean(),
  move: planMoveSchema.nullable(),
  premium: planAskEffectSchema.nullable(),
});
/** The door's answer: a save or a preview. */
export const operatorPersonPlanAnswerSchema = z.union([operatorPersonPlanPreviewSchema, operatorPersonPlanSetSchema]);
export type OperatorPersonPlanAnswer = z.infer<typeof operatorPersonPlanAnswerSchema>;

/** GET /api/v1/operator/entitlements?email=: one person's entitlements, newest first. */
export const operatorEntitlementsQuerySchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) });
export const entitlementSchema = z.object({
  id: z.string(),
  feature: platformFeatureSchema,
  source: entitlementSourceSchema,
  planCode: personPlanSchema.nullable(),
  validFrom: iso,
  validTo: iso,
  grantedByName: z.string().nullable(),
  note: z.string().nullable(),
  revokedAt: iso.nullable(),
  createdAt: iso,
  /** Unrevoked and covering now. */
  live: z.boolean(),
});
export const operatorEntitlementsSchema = z.object({
  /** Null when no account has the address. An account found by its phone number may have no email address. */
  person: z.object({ id: z.string(), name: z.string(), email: z.string().nullable() }).nullable(),
  entitlements: z.array(entitlementSchema),
});
export type Entitlement = z.infer<typeof entitlementSchema>;
export type OperatorEntitlements = z.infer<typeof operatorEntitlementsSchema>;

/** An email address as the grant by email takes one: a grant's line with "@" is looked up only where it is one. */
export const grantEmailSchema = z.string().trim().toLowerCase().email().max(254);
/** POST /api/v1/operator/entitlements: grant a plan to a person by email for 1, 3, 6 or 12 months, with a note. Audited. */
export const operatorGrantBodySchema = z
  .object({
    email: grantEmailSchema,
    plan: personPlanSchema,
    months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
    note: z.string().trim().max(300).optional(),
  })
  .strict();
export const operatorGrantSchema = z.object({
  userId: z.string(),
  plan: personPlanSchema,
  validFrom: iso,
  validTo: iso,
  /** One entitlement row per feature of the plan. */
  created: count,
});

/** The most lines one grant may carry. */
export const GRANT_LIST_MAX = 100;
/** A place's state in a grant's answer: held, waiting for approval, paused, left, or ended. */
export const GRANT_PLACE_STATES = ["HELD", "WAITING", "PAUSED", "LEFT", "ENDED"] as const;
export type GrantPlaceState = (typeof GRANT_PLACE_STATES)[number];
/**
 * POST /api/v1/operator/entitlements/lines: a plan to people named by email address or phone number, one a line, at
 * most GRANT_LIST_MAX; `preview` names whom each line finds, writes nothing and answers its time. A grant sends back,
 * for each line in order, the account its preview found (null where it found nobody) and the preview's time, not
 * later than now; a preview sends neither. A phone number goes in a body, never in an address.
 */
export const operatorGrantLinesBodySchema = z
  .object({
    lines: z.array(z.string().trim().min(1).max(254)).min(1).max(GRANT_LIST_MAX),
    plan: personPlanSchema,
    months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
    note: z.string().trim().max(300).optional(),
    preview: z.boolean().optional(),
    accounts: z.array(z.string().min(1).max(64).nullable()).max(GRANT_LIST_MAX).optional(),
    previewedAt: z.string().datetime().optional(),
  })
  .strict()
  .refine((b) => (b.preview ? b.accounts === undefined && b.previewedAt === undefined : b.accounts?.length === b.lines.length && b.previewedAt !== undefined && Date.parse(b.previewedAt) <= Date.now()), { path: ["accounts"], message: "preview" });
export const operatorGrantLineSchema = z.object({
  /** The line's number in what was sent, from 1. */
  n: z.number().int().min(1),
  /**
   * Whom the line found: their name, and each role at a school or college with its state (a guardian's at the child's
   * school).
   */
  found: z.object({ userId: z.string(), name: z.string(), places: z.array(z.object({ role: z.string(), school: z.string(), left: z.boolean(), state: z.enum(GRANT_PLACE_STATES) })) }).nullable(),
  /** Why the line gives nothing, in the reader's words; null where it gives (or would give) the plan. */
  refused: z.string().nullable(),
  /** The window given; null in a preview and on a line that gives nothing. */
  granted: z.object({ validFrom: iso, validTo: iso }).nullable(),
});
export const operatorGrantLinesSchema = z.object({
  preview: z.boolean(),
  lines: z.array(operatorGrantLineSchema),
  granted: count,
  /** The preview's time, on a preview's answer alone: a grant of the preview's lines sends it back. */
  previewedAt: iso.optional(),
});
export type OperatorGrantLines = z.infer<typeof operatorGrantLinesSchema>;
export type OperatorGrantLine = z.infer<typeof operatorGrantLineSchema>;

/** POST /api/v1/operator/entitlements/{id}/revoke: ends one entitlement now. Revoking a revoked row changes nothing. Audited. */
export const operatorRevokeSchema = z.object({ id: z.string(), revokedAt: iso, changed: z.boolean() });

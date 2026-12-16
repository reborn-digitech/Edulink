-- EXPERT_SESSIONS in the STUDENT plan (the owner's word of 16 December 2026; decision 0008, amendment; packages/contracts
-- v1/person-plans.ts PLAN_FEATURES): a pupil signs up with an expert, a seat in an expert's time or the ask for a mentor,
-- only while holding the plan. The STUDENT plan row, from which grants and passes write their entitlements and the plan
-- card reads what the plan includes, lists it beside the others. A row that already names it is left alone. Written by
-- hand, as the competitions migration of 6 November 2026 was: the row's list is not in the Prisma schema, and the
-- Entitlement check already admits the feature.

UPDATE "PersonPlan"
   SET "features" = "features" || '["EXPERT_SESSIONS"]'::jsonb
 WHERE "code" = 'STUDENT'
   AND NOT ("features" @> '["EXPERT_SESSIONS"]'::jsonb);

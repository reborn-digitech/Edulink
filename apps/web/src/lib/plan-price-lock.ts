import "server-only";

/**
 * ONE LOCK FOR A PLAN'S PRICES (decision 0012, point 18 and invariant 5): our price for the Student or the Teacher plan and
 * every school's price for it are judged against each other, so the writer of either takes this lock inside its own
 * transaction and judges again under it. Two saves at the same moment, a school's own price and a change of ours, then
 * meet in turn, and the second is judged against what the first wrote, never against a read made before it. The writer of
 * our price reads no removed school; a removed school's settings are judged when it is restored, under this lock too
 * (takeOffPlanPricesAtRestore, school-terms.ts). Taken in the order STUDENT, then TEACHER, where one save moves both.
 */
export async function lockPlanPrices(tx: { $queryRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown> }, plans: readonly ("STUDENT" | "TEACHER")[]): Promise<void> {
  for (const plan of (["STUDENT", "TEACHER"] as const).filter((p) => plans.includes(p))) {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`plan-price:${plan}`}))`;
  }
}

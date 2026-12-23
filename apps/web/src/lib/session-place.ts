import type { ActiveContext } from "./session";

/**
 * Where the person of a refused request was. The gate takes the school and the role out of the session it hands on
 * (session.ts), which is right for every read; the refusal's own words still have to be those of the place it was
 * said at, a college's at a college. Only i18n/server.ts reads this, and only to choose words.
 */
type Place = Pick<ActiveContext, "schoolId" | "role">;
const refusedAt = new WeakMap<ActiveContext, Place>();

export function rememberPlace(ctx: ActiveContext, place: Place): void {
  refusedAt.set(ctx, place);
}

export function placeOf(ctx: ActiveContext): Place {
  return refusedAt.get(ctx) ?? { schoolId: ctx.schoolId, role: ctx.role };
}

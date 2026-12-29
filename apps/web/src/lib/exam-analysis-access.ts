import "server-only";
import type { RoleCode } from "@edulink/contracts";
import { AccessError } from "./access-error";
import { assertModuleOn } from "./modules";
import type { ActiveContext } from "./session";

/**
 * WHO READS THE ANALYSIS OF RESULTS. The exam cell, the office and the principal, as every page of the cell; the quality
 * cell too, whose accreditation reports ask for these figures. Results by gender and by category are not the office's;
 * the rank list names students, and is not the quality cell's, nor is a pass rate by course, teacher, division or
 * examination of so few that it is those students' own.
 */
export const ANALYSIS_READERS = ["EXAM_CONTROLLER", "ADMIN", "PRINCIPAL", "IQAC"] as const satisfies readonly RoleCode[];
const GROUP_READERS: readonly string[] = ["EXAM_CONTROLLER", "PRINCIPAL", "IQAC"];
const RANK_READERS: readonly string[] = ["EXAM_CONTROLLER", "ADMIN", "PRINCIPAL"];

/** A group smaller than this shows how many sat and not how many passed. */
export const LEAST_IN_GROUP = 5;

export async function analysisReader(ctx: ActiveContext): Promise<{ schoolId: string; userId: string; groups: boolean; ranks: boolean; small: boolean }> {
  if (!ctx.schoolId || !ctx.membershipId || !ctx.role || !(ANALYSIS_READERS as readonly string[]).includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
  await assertModuleOn(ctx.schoolId, "EXAMS");
  return { schoolId: ctx.schoolId, userId: ctx.user.id, groups: GROUP_READERS.includes(ctx.role), ranks: RANK_READERS.includes(ctx.role), small: ctx.role !== "IQAC" };
}

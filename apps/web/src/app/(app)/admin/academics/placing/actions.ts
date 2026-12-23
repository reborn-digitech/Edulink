"use server";

import { revalidatePath } from "next/cache";
import { placingSaveSchema, placingSheetSchema, type PlacingResult } from "@edulink/contracts";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { AccessError, requireApiUser } from "@/lib/tenancy";
import { RuleRefusal } from "@/lib/rule-refusal";
import { placeFromSheet, placeStudents } from "@/lib/college-placing";
import type { ActiveContext } from "@/lib/session";

/**
 * "Category and seat": the office's two ways in, both shown first and saved second. Who may write is the library's to
 * say. Only async functions and types are exported (tests/use-server-exports).
 */
export type PlacingActionResult = { ok: true; result: PlacingResult } | { ok: false; errorKey: TranslationKey; errorVars?: Record<string, string | number> };

async function answer(work: (ctx: ActiveContext) => Promise<PlacingResult>): Promise<PlacingActionResult> {
  try {
    const result = await work(await requireApiUser());
    if (!result.preview) {
      revalidatePath("/admin/academics/placing");
      revalidatePath("/accounts/structures");
    }
    return { ok: true, result };
  } catch (error) {
    if (error instanceof AccessError || error instanceof RuleRefusal) return { ok: false, errorKey: error.key, errorVars: error.vars };
    console.error("[placing]", error);
    return { ok: false, errorKey: "common.tryAgain" };
  }
}

export async function placeStudentsAction(input: unknown): Promise<PlacingActionResult> {
  const parsed = placingSaveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errorKey: "common.checkTheForm" };
  return answer((ctx) => placeStudents(ctx, parsed.data));
}

export async function placingSheetAction(input: unknown): Promise<PlacingActionResult> {
  const parsed = placingSheetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errorKey: "common.checkTheForm" };
  return answer((ctx) => placeFromSheet(ctx, parsed.data));
}

"use server";

import { revalidatePath } from "next/cache";
import { studentNumbersSaveSchema, studentNumbersSheetSchema, universitySaveSchema, universitySheetSchema, universityStepSchema, type StudentLinesResult } from "@edulink/contracts";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { RuleRefusal } from "@/lib/rule-refusal";
import type { ActiveContext } from "@/lib/session";
import { pasteStudentNumbers, saveStudentNumbers } from "@/lib/student-numbers";
import { AccessError, requireApiUser } from "@/lib/tenancy";
import { pasteUniversity, saveUniversity, stepUniversity } from "@/lib/university-registration";

/**
 * The office's writes of a college student's numbers and registration with the university (24 December 2026). Who may
 * write is the library's to say. Only async functions and types are exported (tests/use-server-exports).
 */
type Refused = { ok: false; errorKey: TranslationKey; errorVars?: Record<string, string | number>; field?: string };
export type LinesActionResult = { ok: true; result: StudentLinesResult } | Refused;
export type OneActionResult = { ok: true } | Refused;

const CHECK: Refused = { ok: false, errorKey: "common.checkTheForm" };

async function answer<T extends { ok: true }>(work: (ctx: ActiveContext) => Promise<T>): Promise<T | Refused> {
  try {
    const done = await work(await requireApiUser());
    revalidatePath("/admin/records", "layout");
    return done;
  } catch (error) {
    if (error instanceof AccessError) return { ok: false, errorKey: error.key };
    if (error instanceof RuleRefusal) return { ok: false, errorKey: error.key, errorVars: error.vars, field: error.field };
    console.error("[student-numbers]", error);
    return { ok: false, errorKey: "common.tryAgain" };
  }
}

export async function numbersSheetAction(input: unknown): Promise<LinesActionResult> {
  const parsed = studentNumbersSheetSchema.safeParse(input);
  return parsed.success ? answer(async (ctx) => ({ ok: true as const, result: await pasteStudentNumbers(ctx, parsed.data) })) : CHECK;
}
export async function universitySheetAction(input: unknown): Promise<LinesActionResult> {
  const parsed = universitySheetSchema.safeParse(input);
  return parsed.success ? answer(async (ctx) => ({ ok: true as const, result: await pasteUniversity(ctx, parsed.data) })) : CHECK;
}
export async function universityStepAction(input: unknown): Promise<LinesActionResult> {
  const parsed = universityStepSchema.safeParse(input);
  return parsed.success ? answer(async (ctx) => ({ ok: true as const, result: await stepUniversity(ctx, parsed.data) })) : CHECK;
}
export async function saveNumbersAction(studentMembershipId: string, input: unknown): Promise<OneActionResult> {
  const parsed = studentNumbersSaveSchema.safeParse(input);
  return parsed.success ? answer(async (ctx) => (await saveStudentNumbers(ctx, studentMembershipId, parsed.data), { ok: true as const })) : CHECK;
}
export async function saveUniversityAction(studentMembershipId: string, input: unknown): Promise<OneActionResult> {
  const parsed = universitySaveSchema.safeParse(input);
  return parsed.success ? answer(async (ctx) => (await saveUniversity(ctx, studentMembershipId, parsed.data), { ok: true as const })) : CHECK;
}

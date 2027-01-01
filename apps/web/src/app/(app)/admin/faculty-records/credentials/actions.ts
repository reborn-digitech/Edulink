"use server";

import { teacherCredentialAddSchema, teacherCredentialChangeSchema, teacherCredentialEndSchema, teacherCredentialLeavingSchema, teacherCredentialRenewSchema, teacherCredentialReopenSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { saveTeacherCredential } from "@/lib/teacher-credentials";
import { answerForm, type FormDone } from "@/lib/form-action";
import { withPaper } from "@/lib/form-paper";
import type { FormState } from "@/lib/form-state";

/** The office's writes on teachers' registrations and approvals (lib/teacher-credentials.ts); each answers in place on its own form. */

const said = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const day = (form: FormData, name: string) => said(form, name) || null;
const row = (form: FormData) => ({ id: said(form, "id"), version: said(form, "version") });
const letter = (form: FormData, fileId: string | null) => ({ number: said(form, "number") || null, approvalType: said(form, "approvalType") || null, issuedOn: day(form, "issuedOn"), validUntil: day(form, "validUntil"), proposalSentOn: day(form, "proposalSentOn"), fileId });
const names = (form: FormData) => ({ body: said(form, "body"), subject: said(form, "subject"), portalJoinedOn: day(form, "portalJoinedOn") });

const answer = (previous: FormState, form: FormData, work: () => Promise<FormDone>) => answerForm(previous, form, work, { revalidate: ["/admin/faculty-records/credentials", "/faculty/profile"], fields: { fileId: "file" } });

export async function addCredentialAction(previous: FormState, form: FormData): Promise<FormState> {
  return answer(previous, form, async () => {
    const ctx = await requireApiUser();
    await withPaper(ctx, form, (fileId) => saveTeacherCredential(ctx, { add: teacherCredentialAddSchema.parse({ membershipId: said(form, "membershipId"), kind: said(form, "kind"), ...names(form), ...letter(form, fileId) }) }));
    return "teacherCredential.saved";
  });
}

export async function changeCredentialAction(previous: FormState, form: FormData): Promise<FormState> {
  return answer(previous, form, async () => {
    const ctx = await requireApiUser();
    await withPaper(ctx, form, (fileId) => saveTeacherCredential(ctx, { change: teacherCredentialChangeSchema.parse({ ...row(form), ...names(form), ...letter(form, fileId), dropFile: form.get("dropFile") === "on" }) }));
    return "teacherCredential.saved";
  });
}

export async function renewCredentialAction(previous: FormState, form: FormData): Promise<FormState> {
  return answer(previous, form, async () => {
    const ctx = await requireApiUser();
    await withPaper(ctx, form, (fileId) => saveTeacherCredential(ctx, { renew: teacherCredentialRenewSchema.parse({ ...row(form), ...letter(form, fileId) }) }));
    return "teacherCredential.renewed";
  });
}

export async function endCredentialAction(previous: FormState, form: FormData): Promise<FormState> {
  return answer(previous, form, async () => {
    await saveTeacherCredential(await requireApiUser(), { end: teacherCredentialEndSchema.parse({ ...row(form), reason: said(form, "reason") }) });
    return "teacherCredential.closed";
  });
}

export async function reopenCredentialAction(previous: FormState, form: FormData): Promise<FormState> {
  return answer(previous, form, async () => {
    await saveTeacherCredential(await requireApiUser(), { reopen: teacherCredentialReopenSchema.parse(row(form)) });
    return "teacherCredential.reopened";
  });
}

export async function leavingCredentialAction(previous: FormState, form: FormData): Promise<FormState> {
  return answer(previous, form, async () => {
    await saveTeacherCredential(await requireApiUser(), { leaving: teacherCredentialLeavingSchema.parse({ ...row(form), portalLeftOn: day(form, "portalLeftOn") }) });
    return "teacherCredential.saved";
  });
}

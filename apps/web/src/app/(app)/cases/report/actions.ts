"use server";

import { committeeReportSaveSchema, portalEntrySaveSchema } from "@edulink/contracts";
import { savePortalEntry } from "@/lib/committee-portal";
import { removeCommitteeReport, saveCommitteeReport } from "@/lib/committee-reports";
import { answerForm } from "@/lib/form-action";
import { withPaper } from "@/lib/form-paper";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";
import { requireApiUser } from "@/lib/tenancy";

/** The committees' reports recorded as sent, and the internal committee's entry on the portal, from the web (29 Dec 2026). Only async functions are exported. */
const PAGE = "/cases/report/sent";

export async function committeeReportAction(previous: FormState, form: FormData): Promise<FormState> {
  const seen = field(form, "seen") || undefined;
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const input = committeeReportSaveSchema.parse({ kind: field(form, "kind"), periodFrom: field(form, "periodFrom"), sentOn: field(form, "sentOn"), sentTo: field(form, "sentTo"), seen });
      await withPaper(ctx, form, (fileId) => saveCommitteeReport(ctx, { ...input, ...(fileId ? { fileId } : field(form, "dropPaper") === "on" ? { fileId: null } : {}) }));
      return seen ? "committeeReports.corrected" : "committeeReports.recorded";
    },
    { revalidate: [PAGE] },
  );
}

export async function removeCommitteeReportAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await removeCommitteeReport(await requireApiUser(), field(form, "id"));
      return "committeeReports.removed";
    },
    { revalidate: [PAGE] },
  );
}

export async function portalEntryAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      // A name typed stands for somebody who is not chosen from the list.
      const officerName = field(form, "officerName");
      await savePortalEntry(await requireApiUser(), field(form, "committeeId"), portalEntrySaveSchema.parse({ registeredOn: field(form, "registeredOn") || null, updatedOn: field(form, "updatedOn") || null, officerMembershipId: officerName ? null : field(form, "officerMembershipId") || null, officerName, seen: field(form, "seen") }));
      return "committeePortal.saved";
    },
    { revalidate: ["/admin/committees"] },
  );
}

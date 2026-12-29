"use server";

import { visitItemSaveSchema, visitSaveSchema, visitUpdateSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { field, intField } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { addVisitItem, createVisit, removeVisitItem, updateVisit } from "@/lib/peer-visits";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import { storeAttachments } from "@/lib/uploads";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";

/**
 * The peer-team visit file's writes from the web (R-2, 5 Oct 2026), for the
 * IQAC's pages and an HOD's. Who may make each is lib/peer-visits.ts's to
 * decide; `base` is the page the form came from. Only async functions exported.
 */
const base = (form: FormData) => (field(form, "base") === "/hod/visits" ? "/hod/visits" : "/iqac/visits");

/** The team as typed, one a line: "name, role". */
const teamOf = (form: FormData) =>
  field(form, "team")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, ...role] = line.split(",");
      return { name: (name ?? "").trim(), role: role.join(",").trim() };
    });

/** "HH:mm" as minutes from midnight. */
function minutes(raw: string, name: string): number {
  const m = /^(\d{2}):(\d{2})$/.exec(raw);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new RuleRefusal("refusal.notValid", 422, undefined, name);
  return Number(m[1]) * 60 + Number(m[2]);
}

export async function createVisitAction(previous: FormState, form: FormData): Promise<FormState> {
  const b = base(form);
  return answerForm(
    previous,
    form,
    async () => {
      await createVisit(await requireApiUser(), visitSaveSchema.parse({ framework: field(form, "framework"), cycleId: field(form, "cycleId") || null, departmentId: field(form, "departmentId") || null, programmeId: field(form, "programmeId") || null, year: intField(form, "year"), title: field(form, "title"), fromDate: field(form, "fromDate"), toDate: field(form, "toDate"), team: teamOf(form) }));
      return "peerVisit.created";
    },
    { revalidate: [b] },
  );
}

/** The title, the days and the team. A box that stands as it was drawn is not sent, so what somebody else corrected meanwhile stays. */
export async function editVisitAction(previous: FormState, form: FormData): Promise<FormState> {
  const b = base(form);
  const id = field(form, "visitId");
  return answerForm(
    previous,
    form,
    async () => {
      const same = (k: string) => field(form, k).replace(/\r\n?/g, "\n") === field(form, `${k}Was`).replace(/\r\n?/g, "\n");
      const typed = { title: field(form, "title"), fromDate: field(form, "fromDate"), toDate: field(form, "toDate"), team: teamOf(form) };
      const ctx = await requireApiUser();
      const input = visitUpdateSchema.parse(Object.fromEntries(Object.entries(typed).filter(([k]) => !same(k))));
      if (Object.keys(input).length) await updateVisit(ctx, id, input);
      return "peerVisit.editSaved";
    },
    { revalidate: [`${b}/${id}`, b] },
  );
}

/** Done, planned again or called off, from the status the page was drawn with. */
export async function setVisitStatusAction(previous: FormState, form: FormData): Promise<FormState> {
  const b = base(form);
  const id = field(form, "visitId");
  return answerForm(
    previous,
    form,
    async () => {
      const status = field(form, "status");
      await updateVisit(await requireApiUser(), id, visitUpdateSchema.parse({ status, statusWas: field(form, "statusWas") || undefined, ...(status === "CANCELLED" ? { cancelledReason: field(form, "cancelledReason") } : {}) }));
      return status === "DONE" ? "peerVisit.markedDone" : status === "CANCELLED" ? "peerVisit.markedCancelled" : "peerVisit.markedPlanned";
    },
    { revalidate: [`${b}/${id}`, b] },
  );
}

/** After the visit: the report, its day and the outcome. The words are checked before the file is stored, and a refusal throws the stored one away. */
export async function afterVisitAction(previous: FormState, form: FormData): Promise<FormState> {
  const b = base(form);
  const id = field(form, "visitId");
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      // A box that stands as it was drawn is not sent: the coordinator and the head both write here, and what the other recorded meanwhile stays.
      const typed = (k: string) => field(form, k).replace(/\r\n?/g, "\n");
      const input = visitUpdateSchema.parse(Object.fromEntries(["reportOn", "outcome"].flatMap((k) => (form.has(`${k}Was`) && typed(k) === typed(`${k}Was`) ? [] : [[k, typed(k) || null]]))));
      const file = form.get("report");
      const stored = file instanceof File && file.size > 0 ? (await storeAttachments([file], { max: 1 }))[0] : undefined;
      try {
        await updateVisit(ctx, id, stored ? { ...input, reportFileId: await ticketForStored(ctx.user.id, stored) } : input);
      } catch (error) {
        if (stored) await dropUnlessHeld(stored);
        throw error;
      }
      return "peerVisit.afterSaved";
    },
    { revalidate: [`${b}/${id}`, b], fields: { reportFileId: "report", fileId: "report" } },
  );
}

export async function addScheduleAction(previous: FormState, form: FormData): Promise<FormState> {
  const b = base(form);
  const id = field(form, "visitId");
  return answerForm(
    previous,
    form,
    async () => {
      await addVisitItem(await requireApiUser(), id, visitItemSaveSchema.parse({ kind: "SCHEDULE", dayKey: field(form, "dayKey"), startMinute: minutes(field(form, "start"), "start"), endMinute: minutes(field(form, "end"), "end"), activity: field(form, "activity"), venue: field(form, "venue"), ownerName: field(form, "ownerName") }));
      return "peerVisit.slotAdded";
    },
    { revalidate: [`${b}/${id}`], fields: { endMinute: "end", startMinute: "start" } },
  );
}

export async function addEvidenceAction(previous: FormState, form: FormData): Promise<FormState> {
  const b = base(form);
  const id = field(form, "visitId");
  return answerForm(
    previous,
    form,
    async () => {
      const linkKind = field(form, "linkKind");
      const linkId = linkKind === "FILING" ? field(form, "filingId") : linkKind === "FILE" ? field(form, "fileId") : linkKind === "METRIC" ? field(form, "criterion") : "";
      await addVisitItem(await requireApiUser(), id, visitItemSaveSchema.parse({ kind: "EVIDENCE", criterion: field(form, "criterion"), title: field(form, "title"), linkKind, linkId: linkId || null, url: linkKind === "LINK" ? field(form, "url") || null : null, note: field(form, "note") }));
      return "peerVisit.evidenceAdded";
    },
    { revalidate: [`${b}/${id}`], fields: { linkId: "linkKind" } },
  );
}

export async function removeItemAction(previous: FormState, form: FormData): Promise<FormState> {
  const b = base(form);
  const id = field(form, "visitId");
  return answerForm(
    previous,
    form,
    async () => {
      await removeVisitItem(await requireApiUser(), id, field(form, "itemId"));
      return "peerVisit.removed";
    },
    { revalidate: [`${b}/${id}`] },
  );
}

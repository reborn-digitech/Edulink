"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { realDateKey, safetyEventSaveSchema, safetyEventStrikeSchema, type SafetyFault } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { answerForm } from "@/lib/form-action";
import { withPaper } from "@/lib/form-paper";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { zoneInstantOfLocalInput } from "@/lib/dates";
import { saveSafetyEvent, strikeSafetyEvent } from "@/lib/safety-register";
import { schoolZone } from "@/lib/school-zone";

/** The safety register's writes from the web (29 Dec 2026). Who may make each is the library's to decide. Only async functions are exported. */
const PAGE = "/admin/safety-register";

/** The lines of the form in which a fault is written: an empty line is none. */
const faultLines = (form: FormData) => Array.from({ length: Math.min(Number(field(form, "faultLines")) || 0, 60) }, (_, i) => i).filter((i) => ["item", "where", "note", "right"].some((k) => field(form, `${k}${i}`)));

/** The faults of a hostel check; a line half filled is refused with the box it lacks. */
function faultsIn(form: FormData): SafetyFault[] {
  return faultLines(form).map((i) => {
    const f = { item: field(form, `item${i}`), where: field(form, `where${i}`), note: field(form, `note${i}`), rightOn: field(form, `right${i}`) || null };
    if (!f.item || !f.where) throw new RuleRefusal("safetyRegister.refuseFaultLine", 422, undefined, f.item ? `where${i}` : `item${i}`);
    if (f.rightOn && !realDateKey.safeParse(f.rightOn).success) throw new RuleRefusal("safetyRegister.refuseRightOn", 422, undefined, `right${i}`);
    return f as SafetyFault;
  });
}

export async function safetyEventAction(previous: FormState, form: FormData): Promise<FormState> {
  const id = field(form, "id");
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const zone = await schoolZone(ctx.schoolId);
      const police = field(form, "policeToldAt");
      const people = field(form, "participants");
      const input = safetyEventSaveSchema.parse({
        id: id || undefined,
        version: field(form, "version") || undefined,
        kind: field(form, "kind"),
        at: zoneInstantOfLocalInput(field(form, "at"), zone) ?? "",
        place: field(form, "place"),
        hostelId: field(form, "hostelId") || null,
        what: field(form, "what"),
        done: field(form, "done"),
        policeToldAt: police ? (zoneInstantOfLocalInput(police, zone) ?? "") : null,
        participants: people ? Number(people) : null,
        faults: faultsIn(form),
        closedOn: field(form, "closedOn") || null,
      });
      const kept = await withPaper(ctx, form, (fileId) => saveSafetyEvent(ctx, { ...input, ...(fileId ? { fileId } : field(form, "dropPaper") === "on" ? { fileId: null } : {}) }));
      if (id) return "safetyRegister.corrected";
      // The new entry opens as it is saved, a hostel check with more lines; the empty form is not drawn again.
      revalidatePath(PAGE);
      return redirect(`${PAGE}/${kept.id}?saved=1`);
    },
    {
      revalidate: [PAGE, ...(id ? [`${PAGE}/${id}`] : [])],
      // The register counts the faults it is sent; the form's own line is the box to point at.
      fields: Object.fromEntries(faultLines(form).flatMap((i, at) => [["item", "item"], ["where", "where"], ["note", "note"], ["rightOn", "right"]].map(([k, box]) => [`faults.${at}.${k}`, `${box}${i}`]))),
    },
  );
}

export async function strikeSafetyEventAction(previous: FormState, form: FormData): Promise<FormState> {
  const id = field(form, "id");
  return answerForm(
    previous,
    form,
    async () => {
      await strikeSafetyEvent(await requireApiUser(), id, safetyEventStrikeSchema.parse({ reason: field(form, "reason") }).reason);
      return "safetyRegister.struck";
    },
    { revalidate: [PAGE, `${PAGE}/${id}`] },
  );
}

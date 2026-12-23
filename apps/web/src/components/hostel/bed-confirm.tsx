"use client";

import { CheckboxField } from "@/components/ui/field";
import { useFormAnswer } from "@/components/ui/action-form";
import { useT } from "@/lib/i18n";

/**
 * The yes a person gives before a bed that the student's record does not settle (EXTRA-P09): drawn only once the form
 * has been answered with that question. Its value names the student and the bed it was asked about, so that a tick left
 * standing while another student or bed is chosen is not taken for a yes to those: the question is asked again.
 */
export function BedConfirm({ about }: { about: readonly string[] }) {
  const t = useT();
  const answer = useFormAnswer();
  if (!answer || answer.ok || answer.field !== "confirmed") return null;
  const value = about.map((name) => answer.values?.[name] ?? "").join("|");
  return <CheckboxField key={value} name="confirmed" value={value} label={t("hostel.bedFitsYes")} className="col-span-full basis-full" />;
}

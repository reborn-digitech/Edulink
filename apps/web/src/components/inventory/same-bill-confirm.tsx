"use client";

import { CheckboxField } from "@/components/ui/field";
import { useFormAnswer } from "@/components/ui/action-form";
import { useT } from "@/lib/i18n";

/**
 * The office's yes to a bill whose number is already recorded for the vendor, as components/hostel/bed-confirm.tsx asks
 * about a bed: drawn only once the form was answered with that question, its value naming the bill it was about.
 */
export function SameBillConfirm() {
  const t = useT();
  const answer = useFormAnswer();
  if (!answer || answer.ok || answer.field !== "confirmed") return null;
  const value = ["vendorId", "vendorName", "invoiceRef"].map((name) => (answer.values?.[name] ?? "").trim()).join("|");
  return <CheckboxField key={value} name="confirmed" value={value} label={t("inventory.sameBillYes")} />;
}

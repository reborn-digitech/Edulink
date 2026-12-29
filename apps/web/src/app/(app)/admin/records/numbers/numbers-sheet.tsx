"use client";

import { useT } from "@/lib/i18n";
import { numbersSheetAction } from "../college-actions";
import { StudentSheet } from "../student-lines";

/** A class's two numbers pasted: by roll number where a division is chosen above, by PRN or college code anywhere. */
export function NumbersSheet({ division }: { division: { id: string; name: string } | null }) {
  const t = useT();
  return (
    <StudentSheet
      what="numbers"
      title={t("collegeOffice.placingSheetTitle")}
      body={t("collegeOffice.numbersSheetBody")}
      call={(text, preview) => numbersSheetAction({ text, preview, ...(division ? { divisionId: division.id } : {}) })}
    >
      <p className="text-sm font-medium text-fg">{division ? t("collegeOffice.numbersRollsOf", { name: division.name }) : t("collegeOffice.numbersNoRolls")}</p>
    </StudentSheet>
  );
}

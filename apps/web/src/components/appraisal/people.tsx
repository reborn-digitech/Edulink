import Link from "next/link";
import type { AppraisalRoundView } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { TableScroll } from "@/components/ui/table-scroll";
import type { Translate } from "@/lib/i18n/dictionary";
import { STAGE_TONE, word } from "./words";

/** Whose sheet stands where, those with something to do first (26 Dec 2026): the principal's and the head's lists. */
export function PeopleTable({ t, round, base }: { t: Translate; round: AppraisalRoundView; base: string }) {
  return (
    <TableScroll label={t("appraisalRound.peopleTitle")}>
      <table className="w-full text-sm">
        <thead className="text-left text-fg-muted">
          <tr className="border-b border-border">
            <th scope="col" className="py-2 pr-3 font-medium">{t("appraisalRound.colPerson")}</th>
            <th scope="col" className="py-2 pr-3 font-medium">{t("appraisalRound.colDepartment")}</th>
            <th scope="col" className="py-2 pr-3 font-medium">{t("appraisalRound.colStage")}</th>
          </tr>
        </thead>
        <tbody>
          {round.people.map((p) => (
            <tr key={p.sheetId} className="border-b border-border align-top">
              <th scope="row" className="py-2 pr-3 text-left font-medium">
                <Link href={`${base}/${p.sheetId}`} className="text-accent-strong underline underline-offset-4">{p.name}</Link>
              </th>
              <td className="py-2 pr-3">{p.departmentName ?? t("appraisalRound.noDepartment")}</td>
              <td className="py-2 pr-3">
                <Badge tone={STAGE_TONE[p.stage]}>{word(t, "stage", p.stage)}</Badge>
                {p.waitsFor ? <span className="ml-2 text-fg-muted">{p.waitsFor}</span> : null}
                {p.returned ? <span className="ml-2 text-fg-muted">{t("appraisalRound.cameBack")}</span> : null}
                {p.left ? <span className="ml-2 text-fg-muted">{t("appraisalRound.hasLeft")}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

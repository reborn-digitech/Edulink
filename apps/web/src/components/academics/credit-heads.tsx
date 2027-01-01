import type { StudentCreditHeads } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { TableScroll } from "@/components/ui/table-scroll";
import { NUM, TD, TH } from "@/components/module-flash";
import { headKey, headShare, type HeadTable } from "@/lib/academics-credits";
import type { Translate } from "@/lib/i18n/dictionary";

/** A student's credits under each head of their scheme, beside the least it asks where it asks any. */
export function StudentHeads({ t, heads }: { t: Translate; heads: StudentCreditHeads }) {
  const asks = heads.rows.some((r) => r.leastTenths !== null);
  if (!heads.hasResult && !asks) return <p className="text-sm text-fg-muted">{t("academics.headsNoResult")}</p>;
  return (
    <div className="space-y-2">
      {heads.hasResult ? null : <p className="text-sm text-fg-muted">{t("academics.headsNoResult")}</p>}
      <TableScroll>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className={TH}>{t("academics.fieldHead")}</th>
              <th scope="col" className={`${TH} text-right`}>{t("academics.colEarned")}</th>
              {asks ? <th scope="col" className={`${TH} text-right`}>{t("academics.colLeast")}</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {heads.rows.map((r) => (
              <tr key={r.head}>
                <th scope="row" className={`${TD} text-left font-normal`}>{t(headKey(r.head))}</th>
                <td className={NUM}>{heads.hasResult ? r.earnedTenths / 10 : "—"}</td>
                {asks ? (
                  <td className={NUM}>
                    {r.leastTenths === null ? "—" : r.leastTenths / 10}
                    {r.leastTenths !== null && heads.hasResult ? <span className="block"><Badge tone={r.earnedTenths >= r.leastTenths ? "ok" : "neutral"}>{r.earnedTenths >= r.leastTenths ? t("academics.headReached") : t("academics.headToGo", { n: (r.leastTenths - r.earnedTenths) / 10 })}</Badge></span> : null}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {heads.noHeadTenths ? <p className="text-sm text-fg-muted">{t("academics.headsNoHeadMine", { n: heads.noHeadTenths / 10 })}</p> : null}
    </div>
  );
}

/** A scheme's credits by head, as the accreditation board's table of curriculum components has them. */
export function HeadTableView({ t, table }: { t: Translate; table: HeadTable }) {
  const n = (tenths: number) => tenths / 10;
  return (
    <TableScroll>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border print:border-black/20">
            <th scope="col" className={TH}>{t("academics.fieldHead")}</th>
            {(["colHeadCourses", "colHeadCore", "colHeadChoice", "colLeast", "colHeadCounted", "colHeadShare", "colHeadHours"] as const).map((k) => <th key={k} scope="col" className={`${TH} text-right`}>{t(`academics.${k}`)}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-border print:divide-black/20">
          {table.rows.map((r) => (
            <tr key={r.head ?? "none"} className="break-inside-avoid">
              <th scope="row" className={`${TD} text-left font-normal`}>{r.head ? t(headKey(r.head)) : t("academics.headNone")}</th>
              <td className={NUM}>{r.courses}</td>
              <td className={NUM}>{n(r.coreTenths)}</td>
              <td className={NUM}>{n(r.choiceTenths)}</td>
              <td className={NUM}>{r.leastTenths === null ? "—" : n(r.leastTenths)}</td>
              <td className={NUM}>{n(r.countedTenths)}</td>
              <td className={NUM}>{r.countedTenths ? `${headShare(table, r)}%` : "—"}</td>
              <td className={NUM}>
                {r.coreHours || "—"}
                {r.coreWithoutHours ? <span className="block text-xs text-fg-muted print:text-black/70">{t(r.coreWithoutHours === 1 ? "academics.headHoursLackingOne" : "academics.headHoursLacking", { n: r.coreWithoutHours })}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-border font-semibold print:border-black/20">
            <th scope="row" className={`${TD} text-left`}>{t("academics.headTotal")}</th>
            <td className={NUM}>{table.rows.reduce((a, r) => a + r.courses, 0)}</td>
            <td className={NUM}>{n(table.rows.reduce((a, r) => a + r.coreTenths, 0))}</td>
            <td className={NUM}>{n(table.rows.reduce((a, r) => a + r.choiceTenths, 0))}</td>
            <td className={NUM}>{table.rows.some((r) => r.leastTenths !== null) ? n(table.rows.reduce((a, r) => a + (r.leastTenths ?? 0), 0)) : "—"}</td>
            <td className={NUM}>{n(table.countedTenths)}</td>
            <td className={NUM}>{table.countedTenths ? "100%" : "—"}</td>
            <td className={NUM}>{table.rows.reduce((a, r) => a + r.coreHours, 0) || "—"}</td>
          </tr>
        </tfoot>
      </table>
    </TableScroll>
  );
}

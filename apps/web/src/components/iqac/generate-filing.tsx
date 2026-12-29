import type { CouncilOverview, IqacCycle } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextField } from "@/components/ui/field";
import { ActionForm } from "@/components/ui/action-form";
import { day, keyed } from "@/components/iqac/parts";
import { NaacNotice } from "@/components/iqac/naac-notice";
import { generateFilingAction } from "@/app/(app)/iqac/actions";

/** Generate a filing: only the kinds that apply, and a course, or a department in the former format, for the NBA report. `year` is the academic year now running. */
export function GenerateFilingCard({ t, locale, council, cycles, year, back }: { t: Translate; locale: string; council: CouncilOverview; cycles: IqacCycle[]; year: number; back: string }) {
  const tt = keyed(t);
  // A course whose report is made here, once the Board's present format is open; the department's former report stays for a college that still waits for its own format.
  const courses = council.nbaProgrammes?.filter((p) => p.none === null) ?? [];
  const byDepartment = council.nbaDepartments.length > 0 && (!council.nbaProgrammes || council.nbaProgrammes.some((p) => p.level === "UG" && p.none !== null));
  return (
    <Card id="generate">
      <CardHeader title={t("iqac.generateTitle")} />
      <CardBody className="space-y-4">
        {council.items.some((i) => i.applies && (i.kind === "IIQA" || i.kind === "SSR")) ? <NaacNotice t={t} locale={locale} /> : null}
        <ActionForm action={generateFilingAction} className="grid items-start gap-3 sm:grid-cols-2">
          <input type="hidden" name="back" value={back} />
          <SelectField name="kind" label={t("iqac.kindField")} defaultValue="AQAR">
            {council.items.filter((i) => i.applies).map(({ kind: k }) => (
              <option key={k} value={k}>
                {tt("iqac.filingKind." + k)}
              </option>
            ))}
          </SelectField>
          <TextField name="year" type="number" min={2000} max={2100} required label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={year - 1} />
          <SelectField name="cycleId" label={t("iqac.cycleTitle")} defaultValue={cycles[0]?.id ?? ""}>
            <option value="">—</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {day(c.windowFrom, locale)} – {day(c.windowTo, locale)}
              </option>
            ))}
          </SelectField>
          {courses.length ? (
            <SelectField name="programmeId" label={t("nbaReport.page.courseField")} hint={t("nbaReport.page.courseHint")} defaultValue="">
              <option value="">—</option>
              {courses.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          {byDepartment ? (
            <SelectField name="departmentId" label={t("councilFilings.departmentField")} hint={t(council.nbaProgrammes ? "nbaReport.page.departmentHint" : "councilFilings.departmentHint")} defaultValue="">
              <option value="">—</option>
              {council.nbaDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} · {d.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          {council.nbaDiplomaDepartments?.length ? <p className="text-sm text-fg-muted sm:col-span-2">{t("councilFilings.diplomaDepartments", { departments: council.nbaDiplomaDepartments.map((d) => `${d.code} · ${d.name}`).join(", ") })}</p> : null}
          {/* A year already filed is made again only when asked (A3-journeys-35). */}
          <CheckboxField name="again" value="1" label={t("iqac.againField")} description={t("iqac.againHint")} className="sm:col-span-2" />
          <div className="sm:col-span-2">
            <Button type="submit">{t("iqac.generateButton")}</Button>
          </div>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

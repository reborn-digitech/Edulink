import type { ReactNode } from "react";
import { SEAT_KINDS, type CouncilView, type NbaFormat } from "@edulink/contracts";
import { seatWords } from "@/lib/category-seat";
import type { Translate } from "@/lib/i18n/dictionary";
import { FIRST_YEAR_TYPED } from "@/lib/nba-facts";
import { storedMark } from "@/lib/nba-pages";
import { formatWords } from "@/lib/nba-report-words";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CheckboxField, SelectField, TextField } from "@/components/ui/field";
import { saveNbaSetUpAction } from "@/app/(app)/iqac/documents/nba-actions";

/** The set-up's lists that are ticked, by the names their boxes are sent under. */
type Listed = "engineeringProgrammeIds" | "alliedDepartmentIds" | "seatKindsAboveApproved";

/**
 * The set-up of an engineering report, the coordinator's alone: what is suggested before the first save, what stands
 * after it. The teachers taken off have forms of their own beside the teachers counted (nba-report-parts.tsx).
 */
export function NbaSetUpForm({ t, view, departments }: { t: Translate; view: CouncilView; /** The college's other departments, one of which may be allied to the course's. */ departments: { id: string; code: string; name: string }[] }) {
  const { setUp, courses, programme, setUpDone, format, formatChoices, scope } = view.report!;
  const counted = courses.filter((c) => c.id === scope || setUp.engineeringProgrammeIds.includes(c.id));
  const firstOf = (id: string) => setUp.firstSessions.find((f) => f.programmeId === id)?.year ?? "";
  // The report's own course is counted whatever is ticked: it is shown so, and sent with the rest.
  const always = (name: Listed) => (name === "engineeringProgrammeIds" && programme ? [scope] : []);
  const list = (name: Listed, legend: string, hint: string, choices: { value: string; label: string; description?: string }[]) =>
    choices.length ? (
      <Group legend={legend} hint={hint}>
        <input type="hidden" name={`was.${name}`} value={[...new Set([...setUp[name], ...always(name)])].filter((x) => choices.some((c) => c.value === x)).sort().join(",")} />
        {always(name).map((x) => (
          <input key={x} type="hidden" name={name} value={x} />
        ))}
        {choices.map((c) =>
          always(name).includes(c.value) ? (
            <CheckboxField key={c.value} label={c.label} description={t("nbaReport.page.ownCourse")} checked disabled readOnly />
          ) : (
            <CheckboxField key={c.value} name={name} value={c.value} label={c.label} description={c.description} defaultChecked={setUp[name].includes(c.value)} />
          ),
        )}
      </Group>
    ) : null;
  return (
    <Card id="nba-set-up" data-testid="nba-set-up">
      <CardHeader title={t("nbaReport.page.setUpTitle")} description={t("nbaReport.page.setUpIntro")} />
      <CardBody>
        <details open={!setUpDone}>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-accent-strong">{t("nbaReport.page.setUpOpen")}</summary>
          <ActionForm key={storedMark(JSON.stringify(setUp), format)} action={saveNbaSetUpAction} className="space-y-5 pt-2">
            <input type="hidden" name="programmeId" value={scope} />
            <input type="hidden" name="year" value={view.year} />
            <SelectField name="format" label={t("nbaReport.page.formatField")} defaultValue={format ?? ""}>
              {format === null ? <option value="">{t("nbaReport.page.formatChoose")}</option> : null}
              {formatChoices.map((f) => (
                <option key={f} value={f}>{formatWords({ t }, f as NbaFormat)}</option>
              ))}
            </SelectField>
            {list("engineeringProgrammeIds", t("nbaReport.page.coursesLegend"), t("nbaReport.page.coursesHint"), courses.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}`, description: c.departmentName })))}
            {list("alliedDepartmentIds", t("nbaReport.page.alliedLegend"), t("nbaReport.page.alliedHint"), departments.map((d) => ({ value: d.id, label: `${d.code} · ${d.name}` })))}
            {programme ? list("seatKindsAboveApproved", t("nbaReport.page.seatKindsLegend"), t("nbaReport.page.seatKindsHint"), SEAT_KINDS.map((k) => ({ value: k, label: seatWords(t, k) }))) : null}
            <Group legend={t("nbaReport.page.firstLegend")} hint={t("nbaReport.page.firstHint")}>
              {counted.map((c) => (
                <div key={c.id}>
                  <input type="hidden" name={`was.first.${c.id}`} value={firstOf(c.id)} />
                  <TextField name={`first.${c.id}`} type="number" min={FIRST_YEAR_TYPED} max={view.year} label={`${c.code} · ${c.name}`} defaultValue={firstOf(c.id)} />
                </div>
              ))}
            </Group>
            <Button type="submit">{t("nbaReport.page.saveSetUp")}</Button>
          </ActionForm>
        </details>
      </CardBody>
    </Card>
  );
}

function Group({ legend, hint, children }: { legend: string; hint: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-fg">{legend}</legend>
      <p className="text-xs text-fg-muted">{hint}</p>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

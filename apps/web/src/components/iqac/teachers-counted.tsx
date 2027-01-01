import type { ReactNode } from "react";
import { TEACHER_LEFT_OUT_REASONS, teachersCountedQuerySchema, type TeachersCountedView } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { teachersCounted } from "@/lib/teachers-counted";
import { RuleRefusal } from "@/lib/rule-refusal";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { ActionForm } from "@/components/ui/action-form";
import { day, keyed } from "@/components/iqac/parts";
import { saveTeachersCountedAction } from "@/app/(app)/iqac/documents/council-actions";

/**
 * THE TEACHERS COUNTED (the owner's answer of 22 December 2026): on the documents page, the teachers of a year, those who
 * served part of it first with their dates, from which the college takes off those it does not count.
 */
export async function TeachersCounted({ ctx, t, locale, back, asked }: { ctx: ActiveContext; t: Translate; locale: string; back: string; /** The year in the page's address, as it was typed. */ asked?: string }): Promise<ReactNode> {
  const query = teachersCountedQuerySchema.safeParse({ year: asked || undefined });
  let view: TeachersCountedView;
  let refusal: string | null = null;
  try {
    view = await teachersCounted(ctx, query.success ? query.data.year : undefined);
  } catch (error) {
    if (!(error instanceof RuleRefusal)) throw error;
    refusal = t(error.key);
    view = await teachersCounted(ctx);
  }
  // Without a year the view is of the last one that is over, so the running year is the one after it.
  if (!query.success) refusal = Number(asked) > view.year + 1 ? t("iqac.countedRefuseYear") : t("iqac.countedYearRange", { last: view.year + 1 });
  const part = view.items.filter((i) => i.partOfYear);
  const others = view.items.filter((i) => !i.partOfYear);
  // Keyed on the stored answer too: a list box keeps its choice when the page is refreshed under it, and its old answer would then read as a change and undo somebody else's.
  const rows = (items: TeachersCountedView["items"]) => <div className="grid gap-3 sm:grid-cols-2">{items.map((i) => <TeacherRow key={`${i.membershipId}:${i.reason ?? ""}`} t={t} locale={locale} item={i} canEdit={view.canEdit} />)}</div>;
  return (
    <Card id="teachers-counted" data-testid="teachers-counted">
      <CardHeader title={t("iqac.countedTitle")} description={t("iqac.countedIntro")} />
      <CardBody className="space-y-4">
        <form method="get" action={`${back}#teachers-counted`} className="grid items-start gap-3 sm:grid-cols-4">
          <TextField name="year" type="number" min={2000} max={2100} required label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={refusal ? asked : view.year} error={refusal ?? undefined} />
          <Button type="submit" variant="secondary" className={BESIDE_BOX}>{t("councilFilings.showButton")}</Button>
        </form>
        <p className="text-sm font-medium tabular-nums">{t("iqac.countedLine", { year: `${view.year}-${String((view.year + 1) % 100).padStart(2, "0")}`, counted: view.counted, off: view.items.length - view.counted })}</p>
        <ActionForm key={view.year} action={saveTeachersCountedAction} className="space-y-4">
          <input type="hidden" name="year" value={view.year} />
          <p className="text-sm font-medium">{t("iqac.countedPart")}</p>
          {part.length ? rows(part) : <p className="text-sm text-fg-muted">{t("iqac.countedNoPart")}</p>}
          {others.length ? (
            <details open={others.some((i) => i.reason !== null)}>
              <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-accent-strong">{t("iqac.countedOthers", { count: others.length })}</summary>
              {rows(others)}
            </details>
          ) : null}
          {view.canEdit && view.items.length ? <Button type="submit">{t("iqac.countedSave")}</Button> : null}
        </ActionForm>
      </CardBody>
    </Card>
  );
}

function TeacherRow({ t, locale, item, canEdit }: { t: Translate; locale: string; item: TeachersCountedView["items"][number]; canEdit: boolean }) {
  const tt = keyed(t);
  const dates = [item.joinedOn ? t("iqac.countedJoined", { date: day(item.joinedOn, locale) }) : t("iqac.countedNoJoining"), ...(item.leftOn ? [t("iqac.countedLeft", { date: day(item.leftOn, locale) })] : [])];
  return (
    <div>
      <input type="hidden" name={`was.${item.membershipId}`} value={item.reason ?? ""} />
      <SelectField name={`reason.${item.membershipId}`} label={item.designation ? `${item.name} · ${tt("iqac.designation." + item.designation)}` : item.name} hint={dates.join(" · ")} defaultValue={item.reason ?? ""} disabled={!canEdit}>
        <option value="">{t("iqac.countedAs")}</option>
        {TEACHER_LEFT_OUT_REASONS.map((r) => (
          <option key={r} value={r}>
            {tt("iqac.countedReason." + r)}
          </option>
        ))}
      </SelectField>
    </div>
  );
}

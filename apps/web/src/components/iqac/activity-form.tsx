import Link from "next/link";
import { ACTIVITY_HELD, ACTIVITY_KINDS, ACTIVITY_MARKS, ACTIVITY_PARTS, ACTIVITY_THEMES, AWARENESS_SUBJECTS, CAPACITY_THEMES, DEVELOPMENT_GOALS, type activitySchema, type ActivityDetailView } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import type { Translate } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { addActivityAction, updateActivityAction } from "@/app/(app)/iqac/actions";
import { day, keyed } from "./parts";

export type RegisterActivity = z.infer<typeof activitySchema>;
type Named = { id: string; name: string };

const options = (codes: readonly string[], label: (code: string) => string) =>
  codes.map((k) => (
    <option key={k} value={k}>
      {label(k)}
    </option>
  ));

/** The fields every activity takes besides its own, for the register and for the NSS and NCC units alike; folded where nothing is said yet. `unit`: the page where the students are ticked and no head count is typed. */
export function ActivityMoreFields({ t, detail = {}, unit = false }: { t: Translate; detail?: ActivityDetailView; unit?: boolean }) {
  const tt = keyed(t);
  const tick = (name: string, value: string, label: string, on: boolean) => (
    <li key={value}>
      <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
        <input type="checkbox" name={name} value={value} defaultChecked={on} className="size-4 accent-[var(--accent)]" />
        {label}
      </label>
    </li>
  );
  return (
    <details open={Object.keys(detail).length > 0} className="sm:col-span-3">
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-accent-strong">{t("iqac.activityDetail.more")}</summary>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField name="organiser" maxLength={200} defaultValue={detail.organiser} label={t("iqac.activityDetail.organiserField")} />
        <SelectField name="held" label={t("iqac.activityDetail.heldField")} hint={t("iqac.activityDetail.heldHint")} defaultValue={detail.held ?? ""}>
          <option value="">{t("iqac.activityDetail.notSaid")}</option>
          {options(ACTIVITY_HELD, (k) => tt("iqac.activityDetail.held." + k))}
        </SelectField>
        <TextField name="place" maxLength={200} defaultValue={detail.place} label={t("iqac.activityDetail.placeField")} />
        <TextField name="partner" maxLength={200} defaultValue={detail.partner} label={t("iqac.activityDetail.partnerField")} hint={t("iqac.activityDetail.partnerHint")} />
        <TextField name="sponsor" maxLength={200} defaultValue={detail.sponsor} label={t("iqac.activityDetail.sponsorField")} />
        <TextField name="budget" inputMode="decimal" maxLength={20} defaultValue={detail.budgetPaise === undefined ? undefined : String(detail.budgetPaise / 100)} label={t("iqac.activityDetail.budgetField")} />
        <TextField name="men" type="number" min={0} max={100000} defaultValue={detail.men} label={t("iqac.activityDetail.menField")} hint={t(unit ? "iqac.activityDetail.headsHintUnit" : "iqac.activityDetail.headsHint")} />
        <TextField name="women" type="number" min={0} max={100000} defaultValue={detail.women} label={t("iqac.activityDetail.womenField")} />
        <TextAreaField name="outcome" rows={3} maxLength={2000} defaultValue={detail.outcome} label={t("iqac.activityDetail.outcomeField")} hint={t("iqac.activityDetail.outcomeHint")} className="sm:col-span-3" />
        <fieldset className="sm:col-span-3">
          <legend className="mb-1 text-sm font-medium text-fg">{t("iqac.activityDetail.themesField")}</legend>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{ACTIVITY_THEMES.map((k) => tick("themeOf", k, tt("iqac.activityDetail.theme." + k), Boolean(detail.themes?.includes(k))))}</ul>
        </fieldset>
        <fieldset className="sm:col-span-3">
          <legend className="mb-1 text-sm font-medium text-fg">{t("iqac.activityDetail.goalsField")}</legend>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{DEVELOPMENT_GOALS.map((g) => tick("goal", String(g), `${g}. ${tt("iqac.activityDetail.goal." + g)}`, Boolean(detail.goals?.includes(g))))}</ul>
        </fieldset>
      </div>
    </details>
  );
}

/** What was said of an activity, for whoever reads the list. Nothing at all where nothing was said. */
export function ActivityMore({ t, a, locale }: { t: Translate; a: Pick<RegisterActivity, "detail" | "people">; locale: Locale }) {
  const tt = keyed(t);
  const d = a.detail ?? {};
  const people = (a.people ?? []).map((p) => (p.part ? `${p.name} (${tt("iqac.activityDetail.part." + p.part)})` : p.name));
  const lines = (
    [
      ["iqac.activityDetail.peopleField", people.join(", ")],
      ["iqac.activityDetail.organiserField", d.organiser],
      ["iqac.activityDetail.heldField", d.held && tt("iqac.activityDetail.held." + d.held)],
      ["iqac.activityDetail.placeField", d.place],
      ["iqac.activityDetail.partnerField", d.partner],
      ["iqac.activityDetail.sponsorField", d.sponsor],
      ["iqac.activityDetail.budgetField", d.budgetPaise === undefined ? "" : formatPaise(d.budgetPaise, locale)],
      ["iqac.activityDetail.menField", d.men],
      ["iqac.activityDetail.womenField", d.women],
      ["iqac.activityDetail.outcomeField", d.outcome],
      ["iqac.activityDetail.themesField", d.themes?.map((k) => tt("iqac.activityDetail.theme." + k)).join(", ")],
      ["iqac.activityDetail.goalsField", d.goals?.map((g) => `${g}. ${tt("iqac.activityDetail.goal." + g)}`).join(", ")],
    ] as const
  ).filter(([, v]) => v !== undefined && v !== "");
  if (!lines.length) return null;
  return (
    <details className="w-full">
      <summary className="min-h-11 cursor-pointer py-2 text-sm text-accent-strong">{t("iqac.activityDetail.more")}</summary>
      <dl className="grid gap-x-4 gap-y-1 pb-2 text-sm sm:grid-cols-[max-content_1fr]">
        {lines.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-fg-muted">{t(label)}</dt>
            <dd className="whitespace-pre-line text-fg">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** The register's one form: a new activity, or `a` put right. */
export function ActivityForm({ t, back, a, staff, agreements }: { t: Translate; back: string; a?: RegisterActivity; staff: Named[]; agreements: { id: string; title: string; year: number }[] }) {
  const tt = keyed(t);
  const named = a?.people ?? [];
  const others = staff.filter((p) => !named.some((n) => n.membershipId === p.id));
  const partOptions = options(ACTIVITY_PARTS, (k) => tt("iqac.activityDetail.part." + k));
  return (
    <ActionForm key={a?.version ?? "new"} id="activity-form" action={a ? updateActivityAction : addActivityAction} className="grid scroll-mt-24 gap-3 sm:grid-cols-3">
      <input type="hidden" name="back" value={back} />
      {a ? (
        <>
          <h3 className="text-base font-semibold text-fg sm:col-span-3">{t("iqac.activityDetail.changeTitle", { title: a.title })}</h3>
          <input type="hidden" name="activityId" value={a.id} />
          <input type="hidden" name="version" value={a.version} />
        </>
      ) : null}
      <SelectField name="kind" label={t("iqac.activityKindField")} defaultValue={a?.kind ?? "EXTENSION"}>
        {options(ACTIVITY_KINDS, (k) => tt("iqac.activityKind." + k))}
      </SelectField>
      <TextField name="title" required minLength={3} maxLength={300} defaultValue={a?.title} label={t("iqac.titleField")} hint={t("iqac.titleHint")} className="sm:col-span-2" />
      <DateField name="at" required defaultValue={a?.at} label={t("iqac.dateField")} hint={t("iqac.activityDetail.countedIn")} />
      <DateField name="endsOn" defaultValue={a?.endsOn ?? undefined} label={t("iqac.activityDetail.endsOnField")} hint={t("iqac.activityDetail.endsOnHint")} />
      <TextField name="participants" type="number" min={0} defaultValue={a?.participants ?? 0} label={t("iqac.participantsField")} />
      <SelectField name="theme" label={t("iqac.themeField")} defaultValue={a?.theme ?? ""}>
        <option value="">{t("iqac.themeNone")}</option>
        {options(CAPACITY_THEMES, (k) => tt("iqac.theme." + k))}
      </SelectField>
      <TextField name="hours" type="number" min={0.5} max={5000} step="any" defaultValue={a?.hours ?? undefined} label={t("iqac.hoursField")} hint={t("iqac.hoursHint")} />
      <SelectField name="mark" label={t("iqac.markField")} defaultValue={a?.mark ?? ""}>
        <option value="">{t("iqac.markNone")}</option>
        {options(ACTIVITY_MARKS, (k) => tt("iqac.mark." + k))}
      </SelectField>
      <SelectField name="awareness" label={t("casePapers.awarenessField")} hint={t("casePapers.awarenessHint")} defaultValue={a?.awareness ?? ""}>
        <option value="">{t("casePapers.awarenessNone")}</option>
        {options(AWARENESS_SUBJECTS, (k) => tt("casePapers.awareness." + k))}
      </SelectField>
      <SelectField name="agreementId" label={t("iqac.agreementField")} defaultValue={a?.agreementId ?? ""}>
        <option value="">{t("iqac.agreementNone")}</option>
        {agreements.map((m) => (
          <option key={m.id} value={m.id}>
            {`${m.title} (${m.year})`}
          </option>
        ))}
      </SelectField>
      {named.map((p) => (
        <div key={p.membershipId} className="contents">
          <input type="hidden" name="named" value={p.membershipId} />
          <SelectField name={`part:${p.membershipId}`} label={t("iqac.activityDetail.partOf", { name: p.name })} defaultValue={p.part ?? ""}>
            <option value="">{t("iqac.activityDetail.notSaid")}</option>
            {partOptions}
            <option value="OFF">{t("iqac.activityDetail.partOff")}</option>
          </SelectField>
        </div>
      ))}
      {others.length ? (
        <>
          <SelectField name="staff" multiple label={t(named.length ? "iqac.activityDetail.addStaffField" : "iqac.staffField")} className="sm:col-span-2">
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <SelectField name="part" label={t("iqac.activityDetail.partField")} hint={t(a ? "iqac.activityDetail.partHintMore" : "iqac.activityDetail.partHint")} defaultValue="">
            <option value="">{t("iqac.activityDetail.notSaid")}</option>
            {partOptions}
          </SelectField>
        </>
      ) : null}
      <FileField name="file" label={t("iqac.fileField")} hint={a?.fileId ? t("iqac.activityDetail.keepFile") : undefined} accept="application/pdf,image/*" />
      {a?.fileId ? <CheckboxField name="dropFile" label={t("iqac.activityDetail.dropFile")} className="self-end sm:col-span-2" /> : null}
      <ActivityMoreFields t={t} detail={a?.detail} />
      <div className="flex flex-wrap gap-2 sm:col-span-3">
        <Button type="submit">{t(a ? "iqac.activityDetail.save" : "iqac.addActivity")}</Button>
        {a ? (
          <Button asChild variant="secondary">
            <Link href={back}>{t("iqac.activityDetail.close")}</Link>
          </Button>
        ) : null}
      </div>
    </ActionForm>
  );
}

/** The days of an activity in the reader's words: one, or from the first to the last. */
export const daysLine = (t: Translate, a: { at: string; endsOn?: string | null }, locale: Locale): string => (a.endsOn && a.endsOn !== a.at ? t("iqac.activityDetail.datesLine", { from: day(a.at, locale), to: day(a.endsOn, locale) }) : day(a.at, locale));

/** Why an activity is neither corrected nor removed, where a report that counts it is on its way or gone, and what opens it. */
export const closedWords = (t: Translate, a: Pick<RegisterActivity, "closedBy" | "closedAs"> | undefined): string | null =>
  a?.closedBy === "YEARLY_REPORT" || a?.closedBy === "SELF_STUDY" ? [t(`iqac.activityDetail.closed.${a.closedBy}`), a.closedAs ? keyed(t)(`iqac.activityDetail.closedNow.${a.closedAs}`) : null].filter(Boolean).join(" ") : null;

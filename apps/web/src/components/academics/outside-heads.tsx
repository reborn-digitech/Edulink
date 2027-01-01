import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { registrationHeadAction } from "@/app/(app)/admin/academics/actions";
import { headKey, type outsideCourses } from "@/lib/academics-credits";
import type { Translate } from "@/lib/i18n/dictionary";

/** The head each course of another programme counts under for one student, for the office to put right. Nothing where there is none. */
export function OutsideHeads({ t, courses }: { t: Translate; courses: Awaited<ReturnType<typeof outsideCourses>> }) {
  if (!courses?.rows.length) return null;
  return (
    <section aria-labelledby="outside-heads" className="space-y-2">
      <h3 id="outside-heads" className="text-sm font-semibold text-fg">{t("academics.outsideHeadsTitle")}</h3>
      <p className="text-sm text-fg-muted">{t("academics.outsideHeadsBody")}</p>
      <ul className="divide-y divide-border">
        {courses.rows.map((r) => (
          <li key={r.registrationId} className="py-2">
            <ActionForm action={registrationHeadAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="registrationId" value={r.registrationId} />
              <SelectField key={r.head} label={`${r.code} ${r.name} · ${r.programme} · ${r.termName}`} name="head" defaultValue={r.head}>
                {courses.heads.map((h) => <option key={h} value={h}>{t(headKey(h))}</option>)}
              </SelectField>
              <Button type="submit" size="sm" variant="secondary">{t("common.save")}</Button>
            </ActionForm>
          </li>
        ))}
      </ul>
    </section>
  );
}

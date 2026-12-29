import Link from "next/link";
import { SelectField, TextField } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import type { getT } from "@/lib/i18n/server";

type T = Awaited<ReturnType<typeof getT>>;
type Listed = { page: number; pages: number; canEdit: boolean; programmes: { id: string; code: string }[]; divisions: { id: string; name: string; programmeId: string }[] };

/** The programme, division, what to show and the search above both of the office's lists of college students. */
export function ListFilter({ t, desk, asked, shows, first }: { t: T; desk: Listed; asked: Record<string, string>; shows: { value: string; label: string }[]; first: string }) {
  return (
    <form method="get" className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <SelectField label={t("collegeOffice.placingProgramme")} name="programmeId" defaultValue={asked.programmeId ?? ""}>
        <option value="">{t("collegeOffice.placingAllProgrammes")}</option>
        {desk.programmes.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
      </SelectField>
      <SelectField label={t("collegeOffice.numbersDivision")} hint={desk.canEdit ? t("collegeOffice.numbersDivisionHint") : undefined} name="divisionId" defaultValue={asked.divisionId ?? ""}>
        <option value="">{t("collegeOffice.numbersAllDivisions")}</option>
        {desk.divisions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </SelectField>
      <SelectField label={t("collegeOffice.placingShow")} name="show" defaultValue={asked.show ?? first}>
        {shows.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </SelectField>
      <TextField label={t("collegeOffice.numbersSearch")} name="q" defaultValue={asked.q ?? ""} maxLength={80} />
      <Button type="submit" variant="secondary" className="self-end">{t("collegeOffice.placingFind")}</Button>
    </form>
  );
}

export function ListPages({ t, desk, asked, path }: { t: T; desk: Listed; asked: Record<string, string>; path: string }) {
  if (desk.pages < 2) return null;
  const href = (page: number) => `${path}?${new URLSearchParams({ ...asked, page: String(page) })}`;
  const label = t("collegeOffice.placingPages", { page: desk.page, pages: desk.pages });
  return (
    <nav className="flex items-center gap-3 text-sm" aria-label={label}>
      {desk.page > 1 ? <Link href={href(desk.page - 1)} className="font-medium text-accent-strong hover:underline">{t("collegeOffice.placingPrevious")}</Link> : null}
      <span>{label}</span>
      {desk.page < desk.pages ? <Link href={href(desk.page + 1)} className="font-medium text-accent-strong hover:underline">{t("collegeOffice.placingNext")}</Link> : null}
    </nav>
  );
}

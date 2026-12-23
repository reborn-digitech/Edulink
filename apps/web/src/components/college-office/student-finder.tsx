import Link from "next/link";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import type { Translate } from "@/lib/i18n/dictionary";
import type { StudentFind } from "@/lib/student-finder";

/** The desk's search for the student a form is about. `keep` is the page's own filters, `anchor` the card the form is in. */
export function StudentFinder({ t, find, path, keep = {}, anchor = "" }: { t: Translate; find: StudentFind; path: string; keep?: Record<string, string>; anchor?: string }) {
  const href = (more: Record<string, string>) => `${path}?${new URLSearchParams({ ...keep, ...more })}${anchor}`;
  return (
    <div className="space-y-3" data-testid="student-finder">
      {find.chosen ? (
        <p className="text-sm text-fg">
          {t("collegeOffice.colName")}: <span className="font-medium">{[find.chosen.name, find.chosen.studentCode ? `(${find.chosen.studentCode})` : ""].filter(Boolean).join(" ")}</span>
        </p>
      ) : null}
      <form action={`${path}${anchor}`} className="flex flex-wrap items-end gap-3">
        {Object.entries(keep).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <TextField name="find" type="search" required minLength={2} maxLength={60} label={t("collegeDesks.lookupField")} defaultValue={find.q} />
        <Button type="submit" variant="secondary">{t("collegeDesks.lookupButton")}</Button>
      </form>
      {find.found && find.found.length === 0 ? <p className="text-sm text-fg-muted">{t("collegeDesks.lookupNone", { q: find.q })}</p> : null}
      {find.found && find.found.length > 0 ? (
        <ul className="divide-y divide-border rounded-[var(--radius-md)] border border-border text-sm">
          {find.found.map((s) => (
            <li key={s.studentMembershipId} className="px-3 py-2">
              <Link className="font-medium text-accent-strong hover:underline" href={href({ student: s.studentMembershipId })}>
                {s.name}
              </Link>
              <span className="text-fg-muted">{[s.studentCode, s.prn, s.programme].filter(Boolean).map((x) => ` · ${x}`)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {find.found && find.found.length >= 20 ? <p className="text-sm text-fg-muted">{t("collegeDesks.lookupFirstTwenty")}</p> : null}
    </div>
  );
}

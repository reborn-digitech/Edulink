import Link from "next/link";
import { UserMinusIcon } from "@phosphor-icons/react/ssr";
import type { NotRegistered } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField } from "@/components/ui/field";
import { Pager } from "@/components/ui/pager";
import { EmptyState } from "@/components/ui/states";
import { isoToDisplayDate } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";

const PAGE = "/admin/academics/registration";

/** Who is registered on nothing this term though courses of their semester are offered to them, a page at a time; the office goes from a name to that student's registration. */
export function NotRegisteredCard({ t, list, programmes, programmeId, canEdit }: { t: Translate; list: NotRegistered; programmes: readonly { id: string; code: string; name: string }[]; programmeId?: string; canEdit: boolean }) {
  if (!list.term) return null;
  const from = (list.page - 1) * list.pageSize + 1;
  const to = from + list.items.length - 1;
  const pages = Math.ceil(list.total / list.pageSize);
  return (
    <Card id="missing">
      <CardHeader icon={<UserMinusIcon weight="duotone" className="size-5" />} title={t("academics.missingTitle")} description={`${list.term.name}. ${t("academics.missingBody")}`} />
      <CardBody className="space-y-4">
        {programmes.length > 1 && list.begun ? (
          <form method="get" action={PAGE} className="flex flex-wrap items-end gap-3">
            <SelectField label={t("academics.fieldProgramme")} name="missingProgramme" defaultValue={programmeId ?? ""}>
              <option value="">{t("academics.missingAll")}</option>
              {programmes.map((p) => <option key={p.id} value={p.id}>{`${p.code} · ${p.name}`}</option>)}
            </SelectField>
            <Button type="submit" variant="secondary">{t("academics.show")}</Button>
          </form>
        ) : null}
        {!list.begun ? (
          <EmptyState className="border-0 bg-transparent py-4" title={t("academics.missingNotBegun")} description={t("academics.missingNotBegunBody", { date: isoToDisplayDate(list.term.registrationOpensOn) })} />
        ) : list.items.length === 0 ? (
          <EmptyState className="border-0 bg-transparent py-4" title={t("academics.missingNone")} description={t("academics.missingNoneBody")} />
        ) : (
          <>
            <p className="text-sm text-fg-muted">{t("academics.missingCount", { n: list.total })}</p>
            <ul className="divide-y divide-border text-sm">
              {list.items.map((x) => (
                <li key={x.studentMembershipId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="font-medium text-fg">{x.name}</span>
                    {x.studentCode ? <span className="text-fg-muted"> · {x.studentCode}</span> : null}
                    <span className="block text-fg-muted">{[x.programmeCode, t("academics.againSemester", { semester: x.semester }), x.divisionName].filter(Boolean).join(" · ")}</span>
                  </span>
                  {canEdit ? (
                    <Link href={`${PAGE}?student=${x.studentMembershipId}`} className="inline-flex min-h-11 items-center text-accent-strong underline-offset-4 hover:underline">
                      {t("academics.againListRegister", { name: x.name })}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
            <Pager page={list.page} pages={pages} from={from} to={to} total={list.total} hrefFor={(page) => `${PAGE}?missing=${page}${programmeId ? `&missingProgramme=${programmeId}` : ""}#missing`} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: list.total }), pageOf: t("people.pageOf", { page: list.page, pages }) }} />
          </>
        )}
        {list.notOffered ? <p className="text-sm text-fg-muted">{t("academics.missingNotOffered", { n: list.notOffered })}</p> : null}
      </CardBody>
    </Card>
  );
}

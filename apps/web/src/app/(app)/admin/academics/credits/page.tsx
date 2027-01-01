import type { Metadata } from "next";
import Link from "next/link";
import { BooksIcon, ListChecksIcon } from "@phosphor-icons/react/ssr";
import { CREDIT_HEAD_LISTS, CREDIT_HEAD_LIST_CODES, INTERNSHIP_HEAD } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { SelectField, TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { TableScroll } from "@/components/ui/table-scroll";
import { ModuleOff } from "@/components/module-off";
import { LINK, TD, TH } from "@/components/module-flash";
import { HeadTableView } from "@/components/academics/credit-heads";
import { KIND_KEY, OfficeTop } from "@/components/academics/parts";
import { creditHeadsView, headKey } from "@/lib/academics-credits";
import { getT } from "@/lib/i18n/server";
import { academicsGate, one, type SearchParams } from "../shared";
import { saveCourseHeadsAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("academics.headsTitle") };
}

const PAGE = "/admin/academics/credits";

/** The credit head of every course of a scheme, the least credits asked under each, and the table made of them (ACAD-03). The office writes, the principal reads. */
export default async function CreditHeadsPage({ searchParams }: { searchParams: SearchParams }) {
  const { ctx, t, on, college, canEdit } = await academicsGate();
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={college} />;
  const params = await searchParams;
  const { schemes, scheme: s } = await creditHeadsView(ctx, { schemeId: one(params.scheme), list: one(params.list) });
  if (!s) {
    return (
      <div className="space-y-6">
        <OfficeTop t={t} current="programmes" params={params} />
        <EmptyState title={t("academics.schemesNone")} description={t("academics.schemesNoneBody")} action={<Link className={LINK} href="/admin/academics/programmes">{t("academics.tabProgrammes")}</Link>} />
      </div>
    );
  }
  const heads = CREDIT_HEAD_LISTS[s.list];
  const asks = Object.keys(s.least).length > 0;
  const noHead = s.courses.filter((k) => !k.head && k.tenths > 0).length;
  // What nobody could reach: the courses under the head carry fewer credits than it asks. An internship's come from outside the scheme.
  const tooFew = s.table.rows.filter((r) => r.leastTenths !== null && r.head !== INTERNSHIP_HEAD[s.list] && r.coreTenths + r.choiceTenths < r.leastTenths);
  return (
    <div className="space-y-6">
      <OfficeTop t={t} current="programmes" params={params} />
      <Card>
        <CardHeader icon={<ListChecksIcon weight="duotone" className="size-5" />} title={t("academics.headsTitle")} description={t("academics.headsBody")} />
        <CardBody className="space-y-4">
          {/* Two forms: a list chosen for one scheme is not carried to the next. */}
          <form method="get" className="grid gap-3 sm:grid-cols-3">
            <SelectField key={s.id} className="sm:col-span-2" label={t("academics.fieldScheme")} name="scheme" defaultValue={s.id}>
              {schemes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </SelectField>
            <div className={BESIDE_BOX}>
              <Button type="submit" variant="secondary">{t("academics.headsShowScheme")}</Button>
            </div>
          </form>
          <form method="get" className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="scheme" value={s.id} />
            <SelectField label={t("academics.fieldHeadList")} className="sm:col-span-2" key={`${s.id}|${s.list}`} name="list" defaultValue={s.list} hint={t("academics.fieldHeadListHint")}>
              {CREDIT_HEAD_LIST_CODES.map((l) => <option key={l} value={l}>{t(`academics.headList${l}`)}</option>)}
            </SelectField>
            <div className={BESIDE_BOX}>
              <Button type="submit" variant="secondary">{t("academics.headsShowList")}</Button>
            </div>
          </form>
          {s.used && s.used !== s.list ? <p className="text-sm font-medium text-warn">{t("academics.headsOtherList", { list: t(`academics.headList${s.used}`) })}</p> : null}
          {s.byCourses ? <p className="text-sm text-fg-muted">{t("academics.headsByCourses")}</p> : null}
          {!s.byCourses && asks && noHead ? <p className="text-sm font-medium text-warn">{t(noHead === 1 ? "academics.headsLackingOne" : "academics.headsLacking", { n: noHead })}</p> : null}
          {!s.byCourses && tooFew.length ? <p className="text-sm font-medium text-warn">{t("academics.headsTooFew", { heads: tooFew.map((r) => t(headKey(r.head!))).join(", ") })}</p> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader icon={<BooksIcon weight="duotone" className="size-5" />} title={`${s.programme} · ${s.name}`} description={canEdit ? t("academics.headsFormBody") : undefined} />
        <CardBody>
          {s.courses.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("academics.coursesNone")} description={t("academics.coursesNoneBody")} action={<Link className={LINK} href="/admin/academics/programmes">{t("academics.tabProgrammes")}</Link>} />
          ) : canEdit ? (
            // Another scheme or list draws a form of its own: the boxes of the last one are not carried over.
            <ActionForm key={`${s.id}|${s.list}`} action={saveCourseHeadsAction} className="space-y-6">
              <input type="hidden" name="schemeId" value={s.id} />
              <input type="hidden" name="version" value={s.version} />
              <TableScroll>
                <table className="w-full text-sm">
                  <CourseHead t={t} />
                  <tbody className="divide-y divide-border">
                    {s.courses.map((k) => (
                      <tr key={k.id}>
                        <CourseCells t={t} k={k} />
                        <td className={TD}>
                          <SelectField className="min-w-52" label={t("academics.headOf", { code: k.code })} name={`head-${k.id}`} defaultValue={k.head ?? ""}>
                            <option value="">{t("academics.headNone")}</option>
                            {heads.map((h) => <option key={h} value={h}>{t(headKey(h))}</option>)}
                          </SelectField>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
              <fieldset className="space-y-3">
                <legend className="text-sm font-semibold text-fg">{t("academics.headsLeastTitle")}</legend>
                <p className="text-sm text-fg-muted">{t("academics.headsLeastBody")}</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {heads.map((h) => <TextField key={h} label={t(headKey(h))} name={`least-${h}`} type="number" min={0} max={400} step={0.1} defaultValue={s.least[h] === undefined ? "" : s.least[h] / 10} />)}
                </div>
              </fieldset>
              <Button type="submit">{t("academics.headsSave")}</Button>
            </ActionForm>
          ) : (
            <TableScroll>
              <table className="w-full text-sm">
                <CourseHead t={t} />
                <tbody className="divide-y divide-border">
                  {s.courses.map((k) => <tr key={k.id}><CourseCells t={t} k={k} /><td className={TD}>{k.head ? t(headKey(k.head)) : t("academics.headNone")}</td></tr>)}
                </tbody>
              </table>
            </TableScroll>
          )}
        </CardBody>
      </Card>

      {s.used === s.list ? (
        <Card>
          <CardHeader icon={<ListChecksIcon weight="duotone" className="size-5" />} title={t("academics.headTableTitle")} description={t("academics.headTableBody")} />
          <CardBody className="space-y-3">
            <HeadTableView t={t} table={s.table} />
            <p className="text-sm"><Link className={LINK} href={`${PAGE}/print?scheme=${s.id}`}>{t("academics.headTablePrint")}</Link></p>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

type T = Awaited<ReturnType<typeof getT>>;
type CourseRow = NonNullable<Awaited<ReturnType<typeof creditHeadsView>>["scheme"]>["courses"][number];
const CourseHead = ({ t }: { t: T }) => (
  <thead>
    <tr className="border-b border-border">
      {(["fieldCode", "fieldName", "fieldSemester", "fieldCredits", "fieldKind", "fieldHead"] as const).map((k) => <th key={k} scope="col" className={TH}>{t(`academics.${k}`)}</th>)}
    </tr>
  </thead>
);
const CourseCells = ({ t, k }: { t: T; k: CourseRow }) => (
  <>
    <td className={TD}>{k.code}</td>
    <td className={TD}>{k.name}</td>
    <td className={TD}>{k.semester}</td>
    <td className={TD}>{k.tenths ? k.tenths / 10 : t("academics.noCredit")}</td>
    <td className={TD}>{t(KIND_KEY[k.kind]!)}</td>
  </>
);

import type { Metadata } from "next";
import { ScalesIcon } from "@phosphor-icons/react/ssr";
import type { LibraryStock } from "@edulink/contracts";
import { getT } from "@/lib/i18n/server";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { libraryStock } from "@/lib/library-register";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { ActionForm } from "@/components/ui/action-form";
import { TableScroll } from "@/components/ui/table-scroll";
import { NUM, TD, TH } from "@/components/module-flash";
import { NotCollege } from "@/components/college-office/parts";
import { DeskFrame, deskContext } from "@/components/library/desk";
import { minimumAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("library.stockTitle"), robots: { index: false, follow: false } };
}

type Measure = LibraryStock["college"]["titles"];
type Line = { departmentId: string; name: string; version: string; of: [TranslationKey, string, Measure][] };

/** A college's books by department beside what AICTE and the college itself ask (29 Dec 2026; CAMPUS-14). */
export default async function LibraryStockPage() {
  const { ctx, t, on, viewer } = await deskContext(true);
  if (!viewer.college) return <NotCollege t={t} />;
  if (!on) return <DeskFrame viewer={viewer} t={t} on={false} current="stock" title={t("library.stockTitle")}>{null}</DeskFrame>;
  const s = await libraryStock(ctx);
  const lines: Line[] = [
    { departmentId: "", name: t("library.wholeCollege"), version: s.college.version, of: [["library.measureTitles", "titles", s.college.titles], ["library.measureVolumes", "volumes", s.college.volumes], ["library.measureJournals", "journals", s.college.journals], ["library.measureEResources", "eResources", s.college.eResources], ["library.measureSeats", "seats", s.college.seats]] },
    ...s.departments.map((d) => ({ departmentId: d.departmentId, name: d.name, version: d.version, of: [["library.measureTitles", "titles", d.titles], ["library.measureVolumes", "volumes", d.volumes], ["library.measureJournals", "journals", d.journals]] as Line["of"] })),
  ];
  const none = s.noDepartment;
  return (
    <DeskFrame viewer={viewer} t={t} on current="stock" title={t("library.stockTitle")} description={t("library.stockPageIntro")}>
      {none.titles + none.journals > 0 && s.departments.length > 0 ? <p className="text-sm text-fg-muted">{t(s.canEdit ? "library.stockNoDepartment" : "library.stockNoDepartmentRead", { titles: none.titles, volumes: none.volumes, journals: none.journals })}</p> : null}
      {lines.map((l) => (
        <Card key={l.departmentId || "college"}>
          <CardHeader wrap icon={<ScalesIcon weight="duotone" className="size-5" />} title={l.name} />
          <CardBody className="space-y-3">
            <TableScroll>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className={TH}><span className="sr-only">{t("library.colMeasure")}</span></th>
                    {(["colHeld", "colAicte", "colOwn", "colShort"] as const).map((k) => <th key={k} scope="col" className={`${TH} text-right`}>{t(`library.${k}`)}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {l.of.map(([key, , m]) => (
                    <tr key={key}>
                      <th scope="row" className={`${TD} text-left font-medium text-fg`}>{t(key)}</th>
                      <td className={NUM}>{m.held ?? t("library.notOnRecord")}</td>
                      <td className={NUM}>{m.aicte ?? "—"}</td>
                      <td className={NUM}>{m.own ?? "—"}</td>
                      <td className={`${NUM} ${m.short ? "font-medium text-danger" : ""}`}>{m.short === null ? "—" : m.short === 0 ? t("library.shortNone") : m.short}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            {s.canEdit ? <OwnNumbers line={l} t={t} /> : null}
          </CardBody>
        </Card>
      ))}
      <Card>
        <CardHeader title={t("library.aicteTitle")} description={s.courses.length ? t("library.aicteBody") : t(s.canEdit ? "library.aicteNone" : "library.aicteNoneRead")} />
        {s.courses.length || s.noFirstYear.length || s.notBegun?.length || s.noRow.length ? (
          <CardBody className="space-y-2 text-sm text-fg">
            {s.courses.length ? <ul className="list-disc space-y-1 pl-5">{s.courses.map((c) => <li key={c.code}>{t(c.years === 1 ? "library.aicteCourseOne" : "library.aicteCourse", { course: c.name, years: c.years, divisions: c.divisions, titles: c.titles, volumes: c.volumes })}</li>)}</ul> : null}
            {s.noFirstYear.length ? <p>{t("library.aicteNoStart", { courses: s.noFirstYear.join(", ") })}</p> : null}
            {s.notBegun?.length ? <p>{t("library.aicteNotBegun", { courses: s.notBegun.map((c) => `${c.code} (${c.session})`).join(", ") })}</p> : null}
            {s.noRow.length ? <p>{t("library.aicteNoRow", { courses: s.noRow.join(", ") })}</p> : null}
            {s.courses.length ? <p className="text-fg-muted">{t("library.aicteNotCounted")}</p> : null}
          </CardBody>
        ) : null}
      </Card>
    </DeskFrame>
  );
}

function OwnNumbers({ line, t }: { line: Line; t: Translate }) {
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-accent-strong">
        {t("library.ownNumbers")}
        <span className="sr-only">: {line.name}</span>
      </summary>
      <ActionForm action={minimumAction} className="mt-2 grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="back" value="/library/stock" />
        <input type="hidden" name="departmentId" value={line.departmentId} />
        <input type="hidden" name="version" value={line.version} />
        {line.of.map(([key, name, m]) => <TextField key={name} name={name} label={t(key)} inputMode="numeric" maxLength={8} defaultValue={m.own ?? ""} />)}
        <div className="flex items-end">
          <Button type="submit" size="sm" variant="secondary">{t("library.saveNumbers")}</Button>
        </div>
      </ActionForm>
    </details>
  );
}

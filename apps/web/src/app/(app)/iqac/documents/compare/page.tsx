import type { Metadata } from "next";
import Link from "next/link";
import { teacherListQuerySchema, type TeacherList, type TeacherListGap } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { returnsSideBySide, type SideBySide, type SideFigure } from "@/lib/returns-side-by-side";
import { teacherList, TEACHER_LIST_READERS } from "@/lib/teacher-list";
import { RuleRefusal } from "@/lib/rule-refusal";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { schoolZone } from "@/lib/school-zone";
import { dateKeyInZone } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { TableScroll } from "@/components/ui/table-scroll";
import { ModuleOff } from "@/components/module-off";
import { day, DeskNav } from "@/components/iqac/parts";
import { facultyCard } from "@/lib/joining-day";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("sideBySide.title"), robots: { index: false, follow: false } };
}

const HERE = "/iqac/documents/compare";
const yearWords = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
/** The gaps mended in the faculty record; the others are mended in the staff record. */
const IN_FACULTY_RECORD: readonly TeacherListGap[] = ["RECORD", "SELECTION", "SUBJECT"];

/**
 * The students, the teachers and the students placed of one year in each return, side by side (24 December 2026), with
 * what each counts and why they differ; and for the office and the principal the list of teachers the returns ask for.
 */
export default async function ComparePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [{ year: asked }, t, locale] = await Promise.all([searchParams, getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("sideBySide.title")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const query = teacherListQuerySchema.safeParse({ year: asked || undefined });
  let view: SideBySide;
  let refusal: string | null = null;
  try {
    view = await returnsSideBySide(ctx, t, locale, query.success ? query.data.year : undefined);
  } catch (error) {
    if (!(error instanceof RuleRefusal)) throw error;
    refusal = t(error.key, error.vars);
    view = await returnsSideBySide(ctx, t, locale);
  }
  // Without a year the view is of the last one that is over, so the running year is the one after it.
  if (!query.success) refusal = t("iqac.countedYearRange", { last: view.year + 1 });
  const readsList = (TEACHER_LIST_READERS as readonly string[]).includes(ctx.role);
  const list = readsList ? await teacherList(ctx, view.year) : null;
  const zone = await schoolZone(ctx.schoolId);
  return (
    <div className="space-y-5">
      <PageHeader title={t("sideBySide.title")} description={t("sideBySide.intro")} />
      <DeskNav t={t} here="/iqac/documents" />
      <Button asChild size="sm" variant="ghost">
        <Link href="/iqac/documents">{t("councilFilings.backToDocuments")}</Link>
      </Button>
      <Card>
        <CardBody className="pt-5">
          <form method="get" action={HERE} className="grid items-start gap-3 sm:grid-cols-4">
            <TextField name="year" type="number" min={2000} max={2100} required label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={refusal ? asked : view.year} error={refusal ?? undefined} />
            <Button type="submit" variant="secondary" className={BESIDE_BOX}>{t("councilFilings.showButton")}</Button>
          </form>
        </CardBody>
      </Card>
      <Card data-testid="side-by-side">
        <CardHeader title={t("sideBySide.tableTitle", { year: yearWords(view.year) })} description={t("sideBySide.tableIntro")} />
        <CardBody className="space-y-4">
          <TableScroll label={t("sideBySide.tableTitle", { year: yearWords(view.year) })}>
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead>
                <tr className="align-bottom">
                  {(["return", "students", "teachers", "placed", "last"] as const).map((k) => (
                    <th key={k} scope="col" className="p-2 font-medium">{t(`sideBySide.head.${k}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {view.rows.map((r) => (
                  <tr key={r.kind} data-testid={`side-${r.kind}`} className="border-t border-border align-top">
                    <th scope="row" className="p-2 font-medium">{t(`iqac.filingKind.${r.kind}`)}</th>
                    {(["students", "teachers", "placed"] as const).map((k) => (
                      <td key={k} data-testid={`side-${r.kind}-${k}`} className="p-2"><Figure t={t} of={r[k]} /></td>
                    ))}
                    <td className="p-2">
                      {r.last ? (
                        <>
                          <p>{t("sideBySide.lastMade", { date: day(dateKeyInZone(new Date(r.last.generatedAt), zone), locale), status: t(`iqac.filingStatus.${r.last.status}` as TranslationKey) })}</p>
                          {r.last.students === null && r.last.teachers === null ? null : (
                            <p className="tabular-nums">{t("sideBySide.lastSaid", { students: r.last.students ?? t("sideBySide.notKept"), teachers: r.last.teachers ?? t("sideBySide.notKept") })}</p>
                          )}
                          {r.last.changed ? <p className="font-medium text-warn">{t("sideBySide.lastChanged")}</p> : null}
                        </>
                      ) : (
                        <p className="text-fg-muted">{t("sideBySide.lastNone")}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <p className="text-sm text-fg-muted">{t("sideBySide.notHere")}</p>
        </CardBody>
      </Card>
      <Card data-testid="side-why">
        <CardHeader title={t("sideBySide.whyTitle")} description={t("sideBySide.whyIntro")} />
        <CardBody className="space-y-4 text-sm">
          {view.students.length ? <ul className="list-disc space-y-1 pl-5">{view.students.map((line) => <li key={line}>{line}</li>)}</ul> : null}
          {view.teachers.length ? (
            <details open={view.teachers.length <= 12}>
              <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-accent-strong">{t("sideBySide.teachersApart", { count: view.teachers.length })}</summary>
              <ul className="space-y-1">
                {view.teachers.map((p) => (
                  <li key={p.membershipId}>{t("sideBySide.teacherIn", { name: p.name, returns: p.in.map((k) => t(`iqac.filingKind.${k}`)).join(", ") })}</li>
                ))}
              </ul>
            </details>
          ) : null}
          {view.students.length || view.teachers.length ? null : <p className="text-fg-muted">{t("sideBySide.noneApart")}</p>}
        </CardBody>
      </Card>
      {list ? <ListCard t={t} locale={locale} list={list} office={ctx.role === "ADMIN"} /> : <p id="teacher-list" className="text-sm text-fg-muted">{t("teacherList.officeOnly")}</p>}
    </div>
  );
}

function Figure({ t, of }: { t: Translate; of: SideFigure | null }) {
  if (!of) return <p className="text-fg-muted">{t("sideBySide.notAsked")}</p>;
  return (
    <>
      <p className="text-base font-semibold tabular-nums">{of.n === null ? t("iqac.notRecorded") : of.n}</p>
      {of.rule.map((line) => (
        <p key={line} className="text-xs leading-relaxed text-fg-muted">{line}</p>
      ))}
    </>
  );
}

function ListCard({ t, locale, list, office }: { t: Translate; locale: string; list: TeacherList; office: boolean }) {
  const file = (of: "teachers" | "others", xlsx: boolean) => `/iqac/documents/teachers?year=${list.year}${of === "others" ? "&list=others" : ""}${xlsx ? "&format=xlsx" : ""}`;
  const lacking = list.teachers.filter((r) => r.missing.length);
  const link = "inline-flex min-h-11 items-center text-accent-strong underline";
  return (
    <Card id="teacher-list" data-testid="teacher-list">
      <CardHeader title={t("teacherList.title")} description={t("teacherList.intro")} />
      <CardBody className="space-y-4 text-sm">
        <p className="font-medium tabular-nums">{t("teacherList.summary", { date: day(list.day, locale), here: list.teachers.filter((r) => r.onTheDay).length, rest: list.teachers.filter((r) => !r.onTheDay).length, others: list.others.total })}</p>
        <div className="flex flex-wrap gap-2">
          {(["teachers", "others"] as const).flatMap((of) =>
            [false, true].map((xlsx) => (
              <Button key={`${of}${xlsx}`} asChild size="sm" variant="secondary">
                <a href={file(of, xlsx)}>{t(`teacherList.${of}${xlsx ? "Xlsx" : "Csv"}`)}</a>
              </Button>
            )),
          )}
        </div>
        <p className="text-fg-muted">{t("teacherList.blankNote")}</p>
        {lacking.length ? (
          <details>
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-accent-strong">{t("teacherList.lacking", { count: lacking.length })}</summary>
            <ul className="space-y-2">
              {lacking.map((r) => (
                <li key={r.membershipId} data-testid={`lacks-${r.membershipId}`}>
                  <p>{t("teacherList.lacks", { name: r.name, what: r.missing.map((m) => t(`teacherList.missing.${m}`)).join(", ") })}</p>
                  <p className="flex flex-wrap gap-x-4">
                    {r.missing.some((m) => IN_FACULTY_RECORD.includes(m)) ? <Link className={link} href={facultyCard(r.membershipId)}>{t("teacherList.openFacultyRecord")}</Link> : null}
                    {office && r.missing.some((m) => !IN_FACULTY_RECORD.includes(m)) ? <Link className={link} href={`/admin/people?member=${r.membershipId}`}>{t("teacherList.openStaffRecord")}</Link> : null}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {list.others.noGroup.length ? (
          <details>
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-accent-strong">{t("teacherList.noGroup", { count: list.others.noGroup.length })}</summary>
            <ul className="space-y-1">
              {list.others.noGroup.map((p) => (
                <li key={p.membershipId}>{office ? <Link className={link} href={`/admin/people?member=${p.membershipId}`}>{p.name}</Link> : p.name}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </CardBody>
    </Card>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { AISHE_QUESTIONS, aisheAnswersQuerySchema, COUNTRY_CODES, type AisheBlockCode, type AisheSurvey } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { aisheSurvey } from "@/lib/aishe-answers";
import { blockKey, questionKey } from "@/lib/aishe-blocks";
import { AccessError } from "@/lib/access-error";
import { RuleRefusal } from "@/lib/rule-refusal";
import { TEACHER_LIST_READERS } from "@/lib/teacher-list";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { schoolZone } from "@/lib/school-zone";
import { dateKeyInZone } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n/dictionary";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ActionForm } from "@/components/ui/action-form";
import { SelectField, TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { TableScroll } from "@/components/ui/table-scroll";
import { ModuleOff } from "@/components/module-off";
import { day, DeskNav } from "@/components/iqac/parts";
import { saveForeignCollaborationsAction, saveForeignStudentsAction, saveIndustryPartnersAction, saveSurveyAnswersAction } from "../survey-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("aisheSurvey.title"), robots: { index: false, follow: false } };
}

const HERE = "/iqac/documents/survey";
const yearWords = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
/** Empty lines under each list: saving gives as many again. */
const SPARE = 3;

/**
 * The national survey before its sheet is made (24 December 2026): each block with what the records give and what it
 * still lacks, what the form's own checks would not accept, and the answers no record holds, typed once a year.
 */
export default async function SurveyPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [{ year: asked }, t, locale] = await Promise.all([searchParams, getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("aisheSurvey.title")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const query = aisheAnswersQuerySchema.safeParse({ year: asked || undefined });
  let view: AisheSurvey | null = null;
  let refusal: string | null = null;
  try {
    view = await aisheSurvey(ctx, query.success ? query.data.year : undefined);
  } catch (error) {
    if (!(error instanceof RuleRefusal) && !(error instanceof AccessError)) throw error;
    refusal = t(error.key);
    // A year not begun is refused beside its box, with the last finished year underneath; a college the survey is not for has nothing else to show.
    if (error instanceof RuleRefusal) view = await aisheSurvey(ctx);
  }
  const zone = await schoolZone(ctx.schoolId);
  // Without a year the view is of the last one that is over, so the running year is the one after it.
  if (!query.success && view) refusal = t("iqac.countedYearRange", { last: view.year + 1 });
  return (
    <div className="space-y-5">
      <PageHeader title={t("aisheSurvey.title")} description={t("aisheSurvey.intro")} />
      <DeskNav t={t} here="/iqac/documents" />
      <Button asChild size="sm" variant="ghost">
        <Link href="/iqac/documents">{t("councilFilings.backToDocuments")}</Link>
      </Button>
      {view ? (
        <>
          <Card>
            <CardBody className="space-y-3 pt-5">
              <form method="get" action={HERE} className="grid items-start gap-3 sm:grid-cols-4">
                <TextField name="year" type="number" min={2000} max={2100} required label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={refusal ? asked : view.year} error={refusal ?? undefined} />
                <Button type="submit" variant="secondary" className={BESIDE_BOX}>{t("councilFilings.showButton")}</Button>
              </form>
              <p className="font-medium tabular-nums">{t("aisheSurvey.summary", { complete: view.blocks.filter((b) => !b.missing.length).length, total: view.blocks.length, year: yearWords(view.year) })}</p>
              {ctx.role === "PRINCIPAL" ? <p className="text-sm">{t("aisheSurvey.readOnly")}</p> : null}
              {view.filed ? <p className="text-sm">{t("aisheSurvey.filedNote")}</p> : null}
              {view.sheet?.behind ? <p className="text-sm">{t("aisheSurvey.behindNote", { date: day(dateKeyInZone(new Date(view.sheet.generatedAt), zone), locale) })}</p> : null}
              <p className="text-sm text-fg-muted">{t("aisheSurvey.notHeld")}</p>
              {/* The survey's block 6 asks for the teachers one by one: that file is made on the page of the figures side by side. */}
              {(TEACHER_LIST_READERS as readonly string[]).includes(ctx.role) ? (
                <Link className="inline-flex min-h-11 items-center text-sm text-accent-strong underline" href={`/iqac/documents/compare?year=${view.year}#teacher-list`}>
                  {t("teacherList.title")}
                </Link>
              ) : (
                <p className="text-sm text-fg-muted">{t("teacherList.officeOnly")}</p>
              )}
            </CardBody>
          </Card>
          {view.warnings.length ? (
            <Card data-testid="survey-checks">
              <CardHeader title={t("aisheSurvey.checksTitle")} description={t("aisheSurvey.checksIntro")} />
              <CardBody>
                <ul className="list-disc space-y-1 pl-5 text-sm">{view.warnings.map((w) => <li key={w.text}>{w.text}</li>)}</ul>
              </CardBody>
            </Card>
          ) : null}
          <Blocks t={t} view={view} />
          <Questions t={t} view={view} />
          <Lists t={t} view={view} locale={locale} />
        </>
      ) : (
        <p role="alert">{refusal}</p>
      )}
    </div>
  );
}

function Blocks({ t, view }: { t: Translate; view: AisheSurvey }) {
  return (
    <Card>
      <CardBody className="pt-5">
        <ul className="space-y-4" data-testid="survey-blocks">
          {view.blocks.map((b) => (
            <li key={b.code} data-testid={`survey-block-${b.code}`} data-complete={b.missing.length ? "0" : "1"} className="space-y-2 border-b border-border pb-4 text-sm last:border-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-medium">{t(blockKey(b.code))}</h2>
                <Badge tone={b.missing.length ? "warn" : "ok"}>{t(b.missing.length ? "aisheSurvey.incomplete" : "aisheSurvey.complete")}</Badge>
              </div>
              {b.missing.map((m) => (
                <div key={m.text}>
                  <p>{m.text}</p>
                  {m.href && view.canEdit ? (
                    <a className="inline-flex min-h-11 items-center text-accent-strong underline" href={m.href.slice(m.href.indexOf("#"))}>
                      {t("aisheSurvey.answerHere")}
                    </a>
                  ) : null}
                </div>
              ))}
              {b.lines.length ? (
                <details>
                  <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-accent-strong">{t("aisheSurvey.showLines")}</summary>
                  {/* The sheet's own words, in English as the survey prints them. */}
                  <TableScroll label={t(blockKey(b.code))}>
                    <table className="w-full text-left" lang="en">
                      <tbody>
                        {b.lines.map((l, i) => (
                          <tr key={i} className="border-t border-border align-top">
                            <th scope="row" className="py-2 pr-3 font-medium">{l.field}</th>
                            <td className="py-2 pr-3 text-fg-muted">{l.fact}</td>
                            <td className="py-2 tabular-nums">{l.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableScroll>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function Questions({ t, view }: { t: Translate; view: AisheSurvey }) {
  const answers = view.answers.policy ?? {};
  const blocks = view.blocks.filter((b) => AISHE_QUESTIONS.some((q) => q.block === b.code));
  return (
    <Card>
      <CardHeader title={t("aisheSurvey.questionsTitle")} description={t("aisheSurvey.questionsIntro")} />
      <CardBody>
        <ActionForm key={view.year} action={saveSurveyAnswersAction} className="space-y-5">
          <input type="hidden" name="year" value={view.year} />
          {blocks.map((b) => (
            <fieldset key={b.code} id={`survey-${b.code}`} className="space-y-3">
              <legend className="text-sm font-medium">{t(blockKey(b.code))}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {AISHE_QUESTIONS.filter((q) => q.block === b.code).map((q) => {
                  const name = `policy.${q.code}`;
                  const value = answers[q.code] ?? "";
                  // Keyed on the stored answer: a list box keeps its choice when the page is refreshed under it.
                  return (
                    <div key={`${q.code}:${value}`}>
                      <input type="hidden" name={`was.${name}`} value={value} />
                      {q.kind === "NUMBER" ? (
                        <TextField name={name} type="number" min={0} max={999_999} step={1} label={t(questionKey(q.code))} defaultValue={value} disabled={!view.canEdit} />
                      ) : (
                        <SelectField name={name} label={t(questionKey(q.code))} hint={q.fromRecords ? t("aisheSurvey.onlyIfNone") : undefined} defaultValue={value} disabled={!view.canEdit}>
                          <option value="">{t("aisheSurvey.notAnswered")}</option>
                          <option value="YES">{t("iqac.answerYes")}</option>
                          <option value="NO">{t("iqac.answerNo")}</option>
                        </SelectField>
                      )}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
          {view.canEdit ? <Button type="submit">{t("aisheSurvey.save")}</Button> : null}
        </ActionForm>
      </CardBody>
    </Card>
  );
}

function Lists({ t, view, locale }: { t: Translate; view: AisheSurvey; locale: string }) {
  const { canEdit } = view;
  const names = new Intl.DisplayNames([`${locale}-IN`, "en"], { type: "region" });
  const countries = COUNTRY_CODES.filter((code) => code !== "IN").map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name, locale));
  const country = (name: string, label: string, value: string | undefined) => (
    <SelectField name={name} label={label} defaultValue={value ?? ""} disabled={!canEdit}>
      <option value="">{t("aisheSurvey.chooseCountry")}</option>
      {countries.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
    </SelectField>
  );
  const partners = view.answers.industryPartners ?? [];
  const collaborations = view.answers.foreignCollaborations ?? [];
  const foreign = view.answers.foreignStudents ?? [];
  // What an empty line does and how one is taken off is said to whoever can.
  const hint = canEdit ? t("aisheSurvey.listHint") : "";
  const lines = (stored: number) => Array.from({ length: stored + (canEdit ? SPARE : 0) }, (_, i) => i);
  const list = (block: AisheBlockCode, title: string, intro: string, action: typeof saveIndustryPartnersAction, kept: readonly object[], row: (i: number) => React.ReactNode) =>
    canEdit || kept.length ? (
      <Card id={`survey-list-${block}`}>
        <CardHeader title={title} description={intro} />
        <CardBody>
          {/* Keyed on what is stored of this list alone: after a save its lines stand as they were kept, and what is typed and not yet saved in the other lists stays. */}
          <ActionForm key={`${view.year}:${JSON.stringify(kept)}`} action={action} className="space-y-4">
            <input type="hidden" name="year" value={view.year} />
            <input type="hidden" name="listsVersion" value={view.listsVersion} />
            <input type="hidden" name="lines" value={lines(kept.length).length} />
            {lines(kept.length).map((i) => <div key={i} className="grid gap-3 border-b border-border pb-4 sm:grid-cols-4">{row(i)}</div>)}
            {canEdit ? <Button type="submit">{t("aisheSurvey.saveList")}</Button> : null}
          </ActionForm>
        </CardBody>
      </Card>
    ) : null;
  return (
    <>
      {list("APPRENTICES", t("aisheSurvey.partnersTitle"), hint, saveIndustryPartnersAction, partners, (i) => (
        <>
          <TextField className="sm:col-span-2" name={`name.${i}`} maxLength={200} label={t("aisheSurvey.partnerName", { n: i + 1 })} defaultValue={partners[i]?.name} disabled={!canEdit} />
          <TextField name={`since.${i}`} type="number" min={1900} max={2100} label={t("aisheSurvey.partnerSince")} defaultValue={partners[i]?.since} disabled={!canEdit} />
          <TextField name={`programme.${i}`} maxLength={200} label={t("aisheSurvey.partnerProgramme")} defaultValue={partners[i]?.programme} disabled={!canEdit} />
        </>
      ))}
      {list("FOREIGN_COLLABORATIONS", t("aisheSurvey.collaborationsTitle"), hint, saveForeignCollaborationsAction, collaborations, (i) => (
        <>
          <TextField name={`name.${i}`} maxLength={200} label={t("aisheSurvey.collaborationName", { n: i + 1 })} defaultValue={collaborations[i]?.name} disabled={!canEdit} />
          {country(`country.${i}`, t("aisheSurvey.country"), collaborations[i]?.country)}
          <TextField name={`area.${i}`} maxLength={200} label={t("aisheSurvey.area")} defaultValue={collaborations[i]?.area} disabled={!canEdit} />
          <TextField name={`students.${i}`} type="number" min={0} max={100_000} label={t("aisheSurvey.students")} defaultValue={collaborations[i]?.students} disabled={!canEdit} />
        </>
      ))}
      {list("FOREIGN_STUDENTS", t("aisheSurvey.foreignTitle"), `${t("aisheSurvey.foreignIntro")} ${hint}`.trim(), saveForeignStudentsAction, foreign, (i) => (
        <>
          {country(`country.${i}`, t("aisheSurvey.countryN", { n: i + 1 }), foreign[i]?.country)}
          <TextField name={`men.${i}`} type="number" min={0} max={100_000} label={t("aisheSurvey.men")} defaultValue={foreign[i]?.men} disabled={!canEdit} />
          <TextField name={`women.${i}`} type="number" min={0} max={100_000} label={t("aisheSurvey.women")} defaultValue={foreign[i]?.women} disabled={!canEdit} />
        </>
      ))}
    </>
  );
}

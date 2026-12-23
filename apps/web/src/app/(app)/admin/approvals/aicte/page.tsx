import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DownloadSimpleIcon } from "@phosphor-icons/react/ssr";
import { AICTE_ADJUNCT_PERCENT, AICTE_FEW_ADMISSIONS, aicteSheetQuerySchema, type AicteSheet } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { CheckboxField, DateField, SelectField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { aicteSheet, computersFrom, computersNote, editionWords, needWords, notComparedWords, paperLines, serviceWords, teacherNotes } from "@/lib/aicte-sheet";
import { peopleToName, pointParents } from "@/lib/approval-points";
import { sessionLabel } from "@/lib/approvals";
import { formatDateKey } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import type { ActiveContext } from "@/lib/session";
import { requireRole } from "@/lib/tenancy";
import { word } from "../words";
import { aictePointsAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("aicteSheet.title"), robots: { index: false, follow: false } };
}

const LINK = "text-accent-strong underline underline-offset-4";
const NUMBER = "px-3 py-2 text-right tabular-nums";
type Day = (key: string) => string;
type Of = { t: Translate; day: Day; s: AicteSheet };

/** What AICTE asks of a session beside what the college's records hold (24 Dec 2026): the college's own reckoning. The office and the coordinator make points of what is short; the principal reads. */
export default async function AicteSheetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("ADMIN", "IQAC", "PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const asked = aicteSheetQuerySchema.safeParse({ session: (await searchParams).session || undefined });
  const session = asked.success ? asked.data.session : undefined;
  const [t, locale, s] = await Promise.all([getT(), getLocale(), aicteSheet(ctx, session === undefined ? {} : { session })]);
  const day: Day = (key) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const of = { t, day, s };
  const download = (format: string) => `/api/v1/approvals/aicte/export?${new URLSearchParams({ session: String(s.session), format })}`;
  return (
    <div className="space-y-5">
      <PageHeader title={t("aicteSheet.title")} description={t("aicteSheet.intro")} />
      <Card>
        <CardBody className="space-y-3 pt-5 text-sm">
          <DataToolbar label={t("approvals.sessionOther")} facets={[{ key: "session", label: t("approvals.sessionField"), as: "select", value: session ? String(session) : "", options: [{ value: "", label: t("approvals.sessionOther") }, ...s.sessions.map((y) => ({ value: String(y), label: sessionLabel(y) }))] }]} labels={{ clearAll: t("common.clearAll"), clearSearch: t("common.clearSearch"), activeFilters: t("common.activeFilters") }} />
          {editionWords(t, s).map((line, i) => (
            <p key={line} className={i === 0 ? "text-fg-muted" : "text-warn"}>{line}</p>
          ))}
          {s.underAicte ? (
            <p className="flex flex-wrap gap-x-5">
              {([["pdf", "downloadPdf"], ["xlsx", "downloadSheet"]] as const).map(([format, key]) => (
                <a key={format} className={`${LINK} inline-flex min-h-11 items-center gap-1.5`} href={download(format)}>
                  <DownloadSimpleIcon className="size-4" aria-hidden />
                  {t(`aicteSheet.${key}`)}
                </a>
              ))}
            </p>
          ) : null}
        </CardBody>
      </Card>
      {s.underAicte ? (
        <>
          <Short {...of} ctx={ctx} />
          <Papers {...of} />
          <Seats {...of} />
          <Teachers {...of} />
          <Departments {...of} />
          <Computers {...of} />
        </>
      ) : (
        <EmptyState title={t("aicteSheet.noneTitle", { session: sessionLabel(s.session) })} description={t("aicteSheet.noneBody")} />
      )}
    </div>
  );
}

async function Short({ t, s, ctx }: Of & { ctx: ActiveContext }) {
  const open = s.shortfalls.filter((x) => !x.pointId);
  const points = s.shortfalls.filter((x) => x.pointId);
  return (
    <Card data-testid="aicte-short">
      <CardHeader title={t("aicteSheet.shortTitle")} description={s.shortfalls.length && s.canWrite ? t("aicteSheet.shortBody") : undefined} />
      <CardBody className="space-y-5 text-sm">
        {s.shortfalls.length === 0 ? <p className="text-fg-muted">{t("aicteSheet.shortNone")}</p> : null}
        {points.length || (open.length && !s.canWrite) ? (
          <ul className="divide-y divide-border">
            {(s.canWrite ? points : s.shortfalls).map((x) => (
              <li key={x.code} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                <span className="min-w-0 break-words">{x.text}</span>
                {x.pointId ? (
                  <Link className={`${LINK} inline-flex min-h-11 items-center`} href={`/admin/approvals/points/${x.pointId}`} aria-label={`${t("aicteSheet.isPoint")}: ${x.text}`}>
                    {t("aicteSheet.isPoint")}
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {open.length && s.canWrite ? <PointsForm t={t} s={s} open={open} ctx={ctx} /> : null}
      </CardBody>
    </Card>
  );
}

async function PointsForm({ t, s, open, ctx }: { t: Translate; s: AicteSheet; open: AicteSheet["shortfalls"]; ctx: ActiveContext }) {
  const [parents, people] = await Promise.all([pointParents(ctx, s.standsUnder ? { approvalId: s.standsUnder } : undefined), peopleToName(ctx)]);
  const groups = ([["groupLetters", parents.letters], ["groupFilings", parents.filings], ["groupVisits", parents.visits]] as const).filter(([, options]) => options.length > 0);
  if (groups.length === 0) {
    return (
      <>
        <ul className="list-disc space-y-1 pl-5">{open.map((x) => <li key={x.code}>{x.text}</li>)}</ul>
        <p>
          {t("aicteSheet.noParent")} <Link className={LINK} href="/admin/approvals/new">{t("approvals.add")}</Link>
        </p>
      </>
    );
  }
  return (
    <ActionForm action={aictePointsAction} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="session" value={s.session} />
      <fieldset className="space-y-1 sm:col-span-2">
        <legend className="font-medium">{t("aicteSheet.shortWhich")}</legend>
        {open.map((x) => (
          <CheckboxField key={x.code} name="codes" value={x.code} label={x.text} />
        ))}
      </fieldset>
      <SelectField name="under" required label={t("approvalPoints.fieldUnder")} hint={t(parents.cut ? "approvalPoints.fieldUnderCut" : "approvalPoints.fieldUnderHint")} defaultValue={s.standsUnder ? `approvalId:${s.standsUnder}` : ""}>
        <option value="">{t("approvalPoints.choose")}</option>
        {groups.map(([key, options]) => (
          <optgroup key={key} label={t(`approvalPoints.${key}`)}>
            {options.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </optgroup>
        ))}
      </SelectField>
      <DateField name="dueOn" label={t("approvalPoints.fieldDue")} hint={t("aicteSheet.fieldDueHint")} />
      <SelectField name="ownerMembershipId" label={t("approvalPoints.fieldOwner")} hint={t("approvalPoints.fieldOwnerHint")} defaultValue="">
        <option value="">{t("approvalPoints.nobodyYet")}</option>
        {people.map((p) => (
          <option key={p.membershipId} value={p.membershipId}>{`${p.name} (${p.role})`}</option>
        ))}
      </SelectField>
      <div className="flex items-end">
        <Button type="submit">{t("aicteSheet.makePoints")}</Button>
      </div>
    </ActionForm>
  );
}

function Papers({ t, day, s }: Of) {
  return (
    <Card data-testid="aicte-papers">
      <CardHeader title={t("aicteSheet.papersTitle")} description={t("aicteSheet.papersBody")} />
      <CardBody>
        <ul className="divide-y divide-border text-sm">
          {paperLines(t, s).map((p) => {
            // The structural certificate may not be asked of this building, so its absence is not said in the colour of a warning.
            const tone = p.standing === "IN_FORCE" ? "ok" : p.standing === "ENDED" ? "danger" : p.standing === "APPLIED" || p.standing === "PLANNED" ? "info" : p.onlyOld ? "neutral" : "warn";
            return (
              <li key={p.name} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5">
                <span className="min-w-0 break-words">
                  {p.letterId ? <Link className={`${LINK} font-medium`} href={`/admin/approvals/${p.letterId}`}>{p.name}</Link> : <span className="font-medium">{p.name}</span>}
                  {p.endsOn ? <span className="block text-fg-muted">{t(p.standing === "ENDED" ? "approvals.ended" : "approvals.ends", { date: day(p.endsOn) })}</span> : null}
                  {p.onlyOld ? <span className="block text-fg-muted">{t("aicteSheet.onlyOld")}</span> : null}
                </span>
                <Badge tone={tone}>{word(t, "standing", p.standing)}</Badge>
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
}

/** A table with its first column as the row's name and numbers after it. */
function Numbers({ label, heads, rows }: { label: string; heads: string[]; rows: { key: string; name: React.ReactNode; cells: React.ReactNode[]; short?: boolean }[] }) {
  return (
    <TableScroll label={label}>
      <table className="w-full text-sm">
        <thead className="text-left text-fg-muted">
          <tr className="border-b border-border">
            {heads.map((h, i) => (
              <th key={h} scope="col" className={i === 0 ? "px-3 py-2" : NUMBER}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-border align-top">
              <th scope="row" className="px-3 py-2 text-left font-medium">{r.name}</th>
              {r.cells.map((c, i) => (
                <td key={i} className={`${NUMBER} ${r.short && i === r.cells.length - 1 ? "font-semibold text-danger" : ""}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

function Seats({ t, s }: Of) {
  const percent = AICTE_FEW_ADMISSIONS.belowPercent;
  return (
    <Card data-testid="aicte-seats">
      <CardHeader title={t("aicteSheet.seatsTitle")} description={t("aicteSheet.seatsBody", { session: sessionLabel(s.session) })} />
      <CardBody className="space-y-3 text-sm">
        <Numbers
          label={t("aicteSheet.seatsTitle")}
          heads={[t("approvals.colCourse"), t("approvals.colSeatsUsed"), t("approvals.colAdmitted"), t("aicteSheet.colSupernumerary"), t("aicteSheet.colFilled"), t("aicteSheet.colFewYears", { percent })]}
          rows={s.courses.map((c) => ({
            key: c.programmeId,
            name: (
              <>
                {c.name} <span className="font-normal text-fg-muted">{c.code}</span>
                {c.missing.length ? <span className="block text-xs font-normal text-warn">{t("approvals.missing", { bodies: c.missing.map((b) => word(t, "body", b)).join(", ") })}</span> : null}
              </>
            ),
            cells: [
              c.seats === null ? t("approvals.noLimit") : (
                <>
                  <span className="font-semibold">{c.seats}</span>
                  <span className="block text-xs">{t(c.seatsFrom === "letter" ? "approvals.fromLetter" : "approvals.fromTyped")}</span>
                </>
              ),
              c.admitted,
              c.supernumerary,
              c.percent === null ? "–" : (
                <>
                  {`${c.percent} %`}
                  {c.few ? <span className="block text-xs text-warn">{t("aicteSheet.under", { percent })}</span> : null}
                </>
              ),
              <span key="years" className={c.fewYears >= AICTE_FEW_ADMISSIONS.yearsRunning ? "font-semibold text-danger" : ""}>{c.fewYears}</span>,
            ],
          }))}
        />
        <p className="text-fg-muted">{t("aicteSheet.fewBody", { years: AICTE_FEW_ADMISSIONS.yearsRunning, percent })}</p>
        {s.notCompared.length ? <p className="text-warn">{notComparedWords(t, s)}</p> : null}
      </CardBody>
    </Card>
  );
}

function Teachers({ t, day, s }: Of) {
  const x = s.teachers;
  return (
    <Card data-testid="aicte-teachers">
      <CardHeader title={t("aicteSheet.teachersTitle")} description={t("aicteSheet.teachersBody", { session: sessionLabel(s.session) })} />
      <CardBody className="space-y-3 text-sm">
        {x.needed === 0 ? (
          <p className="text-fg-muted">{t("aicteSheet.teachersNone")}</p>
        ) : (
          <>
            <Numbers
              label={t("aicteSheet.teachersTitle")}
              heads={[t("aicteSheet.colRank"), t("aicteSheet.colAsked"), t("aicteSheet.colStaff"), t("aicteSheet.colShort")]}
              rows={[
                ...x.ranks.map((r) => ({ key: r.rank, name: t(`iqac.designation.${r.rank}` as TranslationKey), cells: [r.needed, r.there, r.short], short: r.short > 0 })),
                { key: "all", name: t("aicteSheet.allTeachers"), cells: [x.needed, x.counted, x.short], short: x.short > 0 },
              ]}
            />
            <ul className="space-y-1 text-fg-muted">
              {teacherNotes(t, s).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {x.partOfYear.length ? (
              <section aria-labelledby="aicte-part-year">
                <h3 id="aicte-part-year" className="font-semibold">{t("aicteSheet.partYearTitle")}</h3>
                <ul className="mt-1 space-y-1">
                  {x.partOfYear.map((p, i) => (
                    <li key={i}>{`${p.name}: ${serviceWords(t, p, day)}`}</li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </CardBody>
    </Card>
  );
}

function Departments({ t, s }: Of) {
  if (s.departments.length === 0) return null;
  return (
    <Card data-testid="aicte-departments">
      <CardHeader title={t("aicteSheet.departmentsTitle")} description={t("aicteSheet.departmentsBody", { percent: AICTE_ADJUNCT_PERCENT.ENGINEERING, design: AICTE_ADJUNCT_PERCENT.DESIGN, planning: AICTE_ADJUNCT_PERCENT.PLANNING })} />
      <CardBody>
        <Numbers
          label={t("aicteSheet.departmentsTitle")}
          heads={[t("aicteSheet.colDepartment"), t("aicteSheet.colAsked"), t("aicteSheet.colStaff")]}
          rows={s.departments.map((d) => ({
            key: d.departmentId,
            name: (
              <>
                {d.name}
                {d.courses.map((c) => (
                  <span key={c.code} className="block text-xs font-normal text-fg-muted">{needWords(t, c)}</span>
                ))}
                {d.others ? <span className="block text-xs font-normal text-fg-muted">{t("aicteSheet.othersLine", { n: d.others })}</span> : null}
              </>
            ),
            cells: [d.needed, d.there],
          }))}
        />
      </CardBody>
    </Card>
  );
}

function Computers({ t, s }: Of) {
  const c = s.computers;
  return (
    <Card data-testid="aicte-computers">
      <CardHeader title={t("aicteSheet.computersTitle")} description={computersNote(t)} />
      <CardBody className="space-y-3 text-sm">
        {c.courses.length === 0 ? (
          <p className="text-fg-muted">{t("aicteSheet.computersNoStudents")}</p>
        ) : (
          <>
            <Numbers label={t("aicteSheet.computersTitle")} heads={[t("aicteSheet.computersTitle"), t("aicteSheet.colAsked"), t("aicteSheet.colThere"), t("aicteSheet.colShort")]} rows={[{ key: "all", name: t("aicteSheet.computersAll"), cells: [c.needed, c.there ?? t("aicteSheet.notTyped"), c.short ?? "–"], short: Boolean(c.short) }]} />
            <ul className="space-y-1 text-fg-muted">
              {c.courses.map((x) => (
                <li key={x.code}>{t("aicteSheet.studentsLine", { code: x.code, students: x.students, per: x.studentsPerComputer })}</li>
              ))}
            </ul>
            <p className={c.there === null ? "text-warn" : "text-fg-muted"}>{computersFrom(t, c)}</p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

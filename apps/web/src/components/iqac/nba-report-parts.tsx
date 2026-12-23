import Link from "next/link";
import { TAKE_OFF_REASONS, nbaItem, type CouncilView, type NbaBands, type NbaFormat, type NbaReport, type NbaReportItem } from "@edulink/contracts";
import { sessionWords } from "@/lib/approval-seats";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { itemOfTyped, type NbaTypable } from "@/lib/nba-facts";
import { storedMark } from "@/lib/nba-pages";
import { figureWords, leftOutReason, yearOfFigureWords } from "@/lib/nba-report-words";
import type { NbaPart } from "@/lib/nba-rules";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { TableScroll } from "@/components/ui/table-scroll";
import { keyed } from "@/components/iqac/parts";
import { totalWords } from "@/components/iqac/nba-total";
import { saveNbaAnswersAction, saveNbaFiguresAction, saveNbaTeachersAction } from "@/app/(app)/iqac/documents/nba-actions";

/** The parts of the engineering report's page: its items by criterion, the figures typed, the seats and the teachers behind the marks. */

/** Which report and year a form is of. */
export const Which = ({ view }: { view: CouncilView }) => (
  <>
    <input type="hidden" name="programmeId" value={view.report!.scope} />
    <input type="hidden" name="year" value={view.year} />
    <input type="hidden" name="format" value={view.report!.format ?? ""} />
  </>
);

/* ---------------------------------------------------------- the items */

const TONE = { WORKED: "ok", TYPED: "info", JUDGED: "neutral", OPEN: "warn" } as const;
/** The worked items that rest on the approved seats (the divisor of 4.2 and 4.6, the teachers required in 5.2, 5.3 and 5.5), and on the teachers counted: the same codes in both formats, open or not. */
const BY_SEATS: readonly string[] = ["4.1", "4.2", "4.6", "5.1", "5.2", "5.3", "5.5"];
const BY_TEACHERS: readonly string[] = ["5.1", "5.2", "5.3", "5.5"];

function stepWords(t: Translate, bands: NbaBands): string {
  const steps = bands.steps.map((s) => t(`nbaReport.page.step.${bands.measure}`, { edge: bands.measure === "PAISE" ? s.edge / 10_000_000 : s.edge, marks: s.marks })).join("; ");
  return bands.outOf === undefined ? t("nbaReport.page.steps", { steps }) : t("nbaReport.page.stepsPart", { outOf: bands.outOf, steps });
}

/** A card a criterion, each with a form of its own, so that saving one leaves what is being written in another. */
export function NbaCriteria({ t, view, collegeHref }: { t: Translate; view: CouncilView; collegeHref: string }) {
  const report = view.report!;
  const own = report.programme ? "PROGRAMME" : "COLLEGE";
  return (
    <>
      {report.criteria.map((c) => {
        const items = report.items.filter((i) => i.criterion === c.code);
        const mayWrite = view.canEdit && c.scope === own;
        // Drawn afresh when its own answers change, and not when another criterion's do.
        const held = storedMark(...items.flatMap((i) => [i.code, i.markedBy === "JUDGED" ? i.score : null, i.words]));
        const list = items.map((i) => <Item key={i.code} t={t} item={i} report={report} college={c.scope === "COLLEGE"} mayWrite={mayWrite} />);
        return (
          <Card key={c.code} id={`criterion-${c.code}`} data-testid={`nba-criterion-${c.code}`}>
            <CardHeader title={`${c.code}. ${c.text}`} description={totalWords(t, { all: Math.round((c.worked + c.typed + c.judged) * 100) / 100, max: c.marks, openItems: c.openItems })} />
            <CardBody className="space-y-4">
              {c.scope !== own ? (
                <p className="text-sm">
                  {t("nbaReport.page.nineElsewhere")} <Link href={collegeHref} className="text-accent-strong underline underline-offset-2">{t("nbaReport.page.nineOpen")}</Link>
                </p>
              ) : null}
              {mayWrite ? (
                <ActionForm key={held} action={saveNbaAnswersAction} className="space-y-5">
                  <Which view={view} />
                  {list}
                  <Button type="submit">{t("nbaReport.page.saveCriterion", { code: c.code })}</Button>
                </ActionForm>
              ) : (
                <div className="space-y-5">{list}</div>
              )}
            </CardBody>
          </Card>
        );
      })}
    </>
  );
}

function Item({ t, item: i, report, college, mayWrite }: { t: Translate; item: NbaReportItem; report: NbaReport; college: boolean; mayWrite: boolean }) {
  const judged = i.markedBy === "JUDGED";
  const bands = nbaItem(report.format as NbaFormat, i.code)?.bands;
  const more = i.working.length + i.open.length + i.notes.length;
  return (
    <section className="space-y-2 border-b border-border pb-4 text-sm last:border-0 last:pb-0" data-testid={`nba-item-${i.code}`}>
      <h3 className="flex flex-wrap items-center gap-2 font-medium text-fg">
        <span className="tabular-nums text-fg-muted">{i.code}</span>
        <span>{i.text}</span>
        <Badge tone={TONE[i.label as keyof typeof TONE] ?? "neutral"}>{keyed(t)(`nbaReport.page.label.${i.label === "JUDGED" && college ? "JUDGED_COLLEGE" : i.label}`)}</Badge>
      </h3>
      <p className="tabular-nums">{i.score === null ? t("nbaReport.page.itemOpen", { marks: i.marks }) : t("nbaReport.page.itemMark", { score: i.score, marks: i.marks })}</p>
      {bands ? <p className="text-fg-muted">{[stepWords(t, bands), ...(judged ? [t("nbaReport.page.stepsJudged")] : [])].join(" ")}</p> : null}
      {more ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-accent-strong">{t(i.score === null ? "nbaReport.page.howOpen" : "nbaReport.page.howWorked")}</summary>
          <ul className="list-inside list-disc space-y-1">
            {[...i.working.map((w) => w.words).filter(Boolean), ...i.open, ...i.notes].map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="flex flex-wrap gap-x-4">
            {BY_SEATS.includes(i.code) || (i.code === "9.1" && !report.programme) ? <a href="#nba-seats" className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-2">{t("nbaReport.page.toSeats")}</a> : null}
            {BY_TEACHERS.includes(i.code) ? <a href="#nba-teachers" className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-2">{t("nbaReport.page.toTeachers")}</a> : null}
          </p>
        </details>
      ) : null}
      {mayWrite ? (
        <div className="grid gap-3 sm:grid-cols-4">
          <input type="hidden" name={`was.answer.${i.code}`} value={storedMark(judged ? i.score : null, i.words)} />
          {judged ? <TextField name={`score.${i.code}`} type="number" min={0} max={i.marks} step="any" label={t(college ? "nbaReport.page.markFieldCollege" : "nbaReport.page.markField")} hint={t("nbaReport.page.markHint", { marks: i.marks })} defaultValue={i.score ?? ""} /> : null}
          <TextAreaField name={`words.${i.code}`} label={t("nbaReport.page.wordsField", { code: i.code })} defaultValue={i.words} maxLength={8000} className={judged ? "sm:col-span-3" : "sm:col-span-4"} />
        </div>
      ) : i.words ? (
        <p className="whitespace-pre-wrap">{i.words}</p>
      ) : null}
    </section>
  );
}

/* ---------------------------------------------------------- the figures typed */

const BLANK: readonly string[] = ["MOVED_OUT", "LEFT_WITH_CERTIFICATE"];
export function NbaTypedFigures({ t, view }: { t: Translate; view: CouncilView }) {
  const report = view.report!;
  // Which figures there are is known once the format is, and none can be saved before the set-up is.
  if (!report.setUpDone)
    return (
      <Card id="nba-figures" data-testid="nba-figures">
        <CardHeader title={t("nbaReport.page.figuresTitle")} description={t(report.canSetUp ? "nbaReport.page.figuresWaitOwn" : "nbaReport.page.figuresWait")} />
      </Card>
    );
  if (!report.typable.length) return null;
  const programmes = report.courses.map((c) => ({ id: c.id, allied: c.departmentId !== report.programme?.departmentId }));
  const under = new Map(report.typable.map((f) => [f, report.format ? itemOfTyped(report.format as NbaFormat, view.year, f as NbaTypable, programmes) : f.item]));
  const items = [...new Set(under.values())].sort();
  const course = new Map(report.courses.map((c) => [c.id, c.code]));
  const rows = items.map((item) => (
    <fieldset key={item} className="space-y-3" disabled={!view.canEdit}>
      <legend className="text-sm font-medium text-fg">{t("nbaReport.page.figureItem", { code: item })}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {report.typable.filter((f) => under.get(f) === item).map((f) => {
          const name = `figure|${f.item}|${f.figure}|${f.year}|${f.programmeId ?? ""}`;
          return (
            <div key={name}>
              <input type="hidden" name={`was.${name}`} value={f.value ?? ""} />
              <TextField name={name} type="number" min={0} step="any" label={[f.programmeId ? `${course.get(f.programmeId) ?? ""}: ` : "", figureWords({ t }, f.figure as NbaPart), ", ", yearOfFigureWords({ t }, f.figure, f.year)].join("")} hint={f.needsNoRecords ? t("nbaReport.page.figureNoRecords") : BLANK.includes(f.figure) ? t("nbaReport.page.figureMayBlank") : undefined} defaultValue={f.value ?? ""} />
            </div>
          );
        })}
      </div>
    </fieldset>
  ));
  return (
    <Card id="nba-figures" data-testid="nba-figures">
      <CardHeader title={t("nbaReport.page.figuresTitle")} description={t("nbaReport.page.figuresIntro")} />
      <CardBody>
        {view.canEdit ? (
          <ActionForm key={storedMark(...report.typable.flatMap((f) => [f.item, f.figure, f.year, f.value]))} action={saveNbaFiguresAction} className="space-y-5">
            <Which view={view} />
            {rows}
            <Button type="submit">{t("nbaReport.page.saveFigures")}</Button>
          </ActionForm>
        ) : (
          <div className="space-y-5">{rows}</div>
        )}
      </CardBody>
    </Card>
  );
}

/* ---------------------------------------------------------- the seats */

export function NbaSeats({ t, report, approvalsHref }: { t: Translate; report: NbaReport; approvalsHref: string | null }) {
  const nameOf = new Map(report.courses.map((c) => [c.id, `${c.code} · ${c.name}`]));
  return (
    <Card id="nba-seats" data-testid="nba-seats">
      <CardHeader title={t("nbaReport.page.seatsTitle")} description={t("nbaReport.page.seatsIntro")} action={approvalsHref ? <Link href={approvalsHref} className="text-sm text-accent-strong underline underline-offset-2">{t("approvals.title")}</Link> : undefined} />
      <CardBody className="text-sm">
        {report.seats.length ? (
          <TableScroll label={t("nbaReport.page.seatsTitle")}>
            <table className="w-full min-w-[32rem] text-left">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">{t("insights.nbaNew.programme")}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{t("nbaReport.page.seatsSession")}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{t("nbaReport.figure.APPROVED_SEATS")}</th>
                  <th scope="col" className="py-2 font-medium">{t("nbaReport.page.seatsFrom")}</th>
                </tr>
              </thead>
              <tbody>
                {report.seats.map((s) => (
                  <tr key={`${s.programmeId}|${s.year}`} className="border-b border-border">
                    <td className="py-2 pr-3">{nameOf.get(s.programmeId) ?? ""}</td>
                    <td className="py-2 pr-3 tabular-nums">{sessionWords(s.year)}</td>
                    {/* The number typed on the course is a help, said among what is missing; here it would read as an answer. */}
                    <td className="py-2 pr-3 tabular-nums">{s.notBegun ? "0" : s.known ? s.seats : "—"}</td>
                    <td className="py-2">{t(s.notBegun ? "nbaReport.page.seatsNotBegun" : s.known ? "nbaReport.page.seatsLetter" : "nbaReport.page.seatsNoLetter")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          <p className="text-fg-muted">{t("nbaReport.page.seatsNone")}</p>
        )}
      </CardBody>
    </Card>
  );
}

/* ---------------------------------------------------------- the teachers */

type TeacherYear = NbaReport["teachers"][number];
type Counted = TeacherYear["counted"][number];

/** `today`: the college's own day, or the day a sent report's paper was made, as a teacher who left an unfinished year was "not here on" it. */
export function NbaTeachers({ t, locale, view, today }: { t: Translate; locale: string; view: CouncilView; today: string }) {
  const report = view.report!;
  return (
    <Card id="nba-teachers" data-testid="nba-teachers">
      <CardHeader title={t("nbaReport.page.teachersTitle")} description={t("nbaReport.page.teachersIntro")} />
      <CardBody className="space-y-2 text-sm">
        {report.teachers.map((y) => (
          <details key={y.year} data-testid={`nba-teachers-${y.year}`}>
            <summary className="flex min-h-11 cursor-pointer items-center font-medium text-accent-strong">{y.held ? t("nbaReport.page.teachersYear", { year: sessionWords(y.year), counted: y.counted.length, out: y.leftOut.length }) : `${sessionWords(y.year)}: ${t("nbaReport.page.teachersNoYear")}`}</summary>
            {y.held ? <TeachersOf t={t} locale={locale} view={view} y={y} today={today} /> : null}
          </details>
        ))}
      </CardBody>
    </Card>
  );
}

const DAY = { day: "numeric", month: "numeric", year: "numeric" } as const;
function TeachersOf({ t, locale, view, y, today }: { t: Translate; locale: string; view: CouncilView; y: TeacherYear; today: string }) {
  const tt = keyed(t);
  const report = view.report!;
  const about = (p: Counted) => [p.designation ? tt(`iqac.designation.${p.designation}`) : null, p.joined ? t("nbaReport.joinedOn", { day: formatDateKey(p.joined, DAY) }) : t("nbaReport.page.teachersNoJoining"), p.left ? t("nbaReport.leftOn", { day: formatDateKey(p.left, DAY) }) : null].filter(Boolean).join(" · ");
  const w = { t, locale, today, role: null, courseName: () => "" };
  const suggested = new Map(y.suggested.map((s) => [s.membershipId, s.reason]));
  // Whom the college took off may be counted again; whom a rule leaves out may not.
  const taken = y.leftOut.filter((p) => (TAKE_OFF_REASONS as readonly string[]).includes(p.why));
  const rows = [...y.counted.map((p) => ({ p, why: "" })), ...taken.map((p) => ({ p, why: p.why }))];
  return (
    <div className="space-y-4 pb-3">
      <section className="space-y-1">
        <h3 className="font-medium text-fg">{t("nbaReport.page.teachersCountedList")}</h3>
        <ul className="list-inside list-disc space-y-1">
          {y.counted.map((p) => (
            <li key={p.membershipId}>{`${p.name} · ${about(p)}`}</li>
          ))}
        </ul>
      </section>
      {y.leftOut.length ? (
        <section className="space-y-1">
          <h3 className="font-medium text-fg">{t("nbaReport.page.teachersOutList")}</h3>
          <ul className="list-inside list-disc space-y-1">
            {y.leftOut.map((p) => (
              <li key={p.membershipId}>{`${p.name} · ${about(p)} · ${leftOutReason(w, y as Parameters<typeof leftOutReason>[1], p.why as Parameters<typeof leftOutReason>[2])}`}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {report.canSetUp && report.setUpDone && rows.length ? (
        <ActionForm key={storedMark(...rows.flatMap(({ p, why }) => [p.membershipId, why]))} action={saveNbaTeachersAction} className="space-y-3">
          <Which view={view} />
          <input type="hidden" name="of" value={y.year} />
          <h3 className="font-medium text-fg">{t("nbaReport.page.teachersTakeOff")}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {rows.map(({ p, why }) => {
              const hint = suggested.get(p.membershipId);
              return (
                <div key={p.membershipId}>
                  <input type="hidden" name={`was.off.${p.membershipId}`} value={why} />
                  <SelectField name={`off.${p.membershipId}`} label={p.name} hint={hint ? t("nbaReport.page.teachersSuggested", { reason: tt(`nbaReport.suggest.${hint}`) }) : undefined} defaultValue={why}>
                    <option value="">{t("nbaReport.page.teachersCountedList")}</option>
                    {TAKE_OFF_REASONS.map((r) => (
                      <option key={r} value={r}>{t(`nbaReport.why.${r}`)}</option>
                    ))}
                  </SelectField>
                </div>
              );
            })}
          </div>
          <Button type="submit" variant="secondary">{t("nbaReport.page.teachersSave", { year: sessionWords(y.year) })}</Button>
        </ActionForm>
      ) : null}
    </div>
  );
}

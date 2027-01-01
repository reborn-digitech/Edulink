import type { ReactNode } from "react";
import { APPRAISAL_ACR_MOST, APPRAISAL_ACTIVITIES, APPRAISAL_FIGURES, APPRAISAL_MARKS, APPRAISAL_PRINCIPALS_MARK, APPRAISAL_WORDS_MOST, type AppraisalForm, type AppraisalSheetView } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { TextAreaField, TextField } from "@/components/ui/field";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { mineAction, sheetAction } from "./actions";
import { daysOf, partLine, shareOf, STAGE_TONE, word } from "./words";

/**
 * One sheet of the yearly appraisal (26 Dec 2026), the same for its person, their head of department and the principal: what
 * each of them may read and do comes with it from lib/appraisal-rounds.ts.
 */
type Common = { t: Translate; locale: string; v: AppraisalSheetView };
const CELL = "py-2 pr-3 text-right tabular-nums";

/** Who the sheet waits for, in words that need no heading beside them; the reader themselves is "you". */
const standing = (t: Translate, v: AppraisalSheetView, reader: AppraisalSheetView["stage"]) => t(`appraisalRound.nowWith.${v.stage !== "DONE" && v.stage === reader ? "YOU" : v.stage}`, { name: v.name });

/** A round closed over an unfinished sheet: nobody can write in it any more, so it is "with" nobody. */
const waitsForNobody = (v: AppraisalSheetView) => v.roundClosed && v.stage !== "DONE";

/** `desk`: whose part the reader writes, where the sheet is not their own. */
export function AppraisalSheet({ t, locale, v, own, desk }: Common & ({ own: true; desk?: undefined } | { own: false; desk: "HEAD" | "REVIEWER" })) {
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const may = (step: AppraisalSheetView["can"][number]) => v.can.includes(step);
  const unsent = v.stage === "SELF" && !own;
  return (
    <div className="space-y-5" data-testid={`appraisal-${v.yearLabel}`}>
      <Card>
        <CardHeader title={own ? t("appraisalRound.yearTitle", { year: v.yearLabel }) : v.name} description={[own ? null : v.yearLabel, word(t, "form", v.form), v.departmentName].filter(Boolean).join(" · ")} action={waitsForNobody(v) ? null : <Badge tone={STAGE_TONE[v.stage]}>{standing(t, v, own ? "SELF" : desk)}</Badge>} />
        <CardBody className="space-y-2 text-sm">
          <p>{t("appraisalRound.daysOpen", { from: day(v.opensOn), to: day(v.closesOn) })}</p>
          {v.roundClosed ? <p className="text-fg-muted">{t("appraisalRound.closedNote")}</p> : null}
          {v.left && !own ? <p className="text-fg-muted">{t("appraisalRound.leftNote")}</p> : null}
          {v.returnedReason && own ? <p role="note" className="rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2">{t("appraisalRound.returnedLine", { reason: v.returnedReason })}</p> : null}
          {unsent ? <p className="text-fg-muted">{t(v.returned ? "appraisalRound.returnedWaiting" : "appraisalRound.notSent")}</p> : null}
          {v.partsHidden ? <p className="text-fg-muted">{t("appraisalRound.partsHidden")}</p> : null}
        </CardBody>
      </Card>
      {unsent ? null : (
        <>
          <Records t={t} v={v} day={day} />
          {may("SAVE") ? <OwnForm t={t} v={v} /> : <OwnWords t={t} v={v} own={own} />}
          {may("TAKE_BACK_OWN") ? (
            <Card>
              <CardHeader title={t("appraisalRound.fetchTitle")} description={t("appraisalRound.fetchBody")} />
              <CardBody>
                <ActionForm key={v.version} action={mineAction}>
                  <Hidden v={v} step="TAKE_BACK" />
                  <Button type="submit" variant="secondary">{t("appraisalRound.fetchButton")}</Button>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
          <SomebodysPart t={t} v={v} part={v.head} title={t("appraisalRound.headTitle")} />
          <SomebodysPart t={t} v={v} part={v.reviewer} title={t("appraisalRound.principalTitle")} />
          {v.score.parts.length ? <Result t={t} v={v} /> : null}
          {may("ACCEPT") ? <DecideForms t={t} v={v} /> : null}
        </>
      )}
      {may("TAKE_OVER") ? <OneButton t={t} v={v} step="TAKE_OVER" title={t("appraisalRound.takeOverTitle")} body={t("appraisalRound.takeOverBody")} button={t("appraisalRound.takeOverButton")} confirm={t("appraisalRound.takeOverConfirm")} /> : null}
      {may("TAKE_BACK") ? <OneButton t={t} v={v} step="TAKE_BACK" title={t("appraisalRound.undoTitle")} body={t("appraisalRound.undoBody")} button={t("appraisalRound.undoButton")} confirm={t("appraisalRound.undoConfirm")} /> : null}
    </div>
  );
}

function Hidden({ v, step }: { v: AppraisalSheetView; step?: string }) {
  return (
    <>
      <input type="hidden" name="sheetId" value={v.id} />
      <input type="hidden" name="version" value={v.version} />
      <input type="hidden" name="form" value={v.form} />
      {step ? <input type="hidden" name="step" value={step} /> : null}
    </>
  );
}

function Records({ t, v, day }: { t: Translate; v: AppraisalSheetView; day: (key: string) => string }) {
  const librarian = v.form === "LIBRARIAN";
  const there = v.score.parts.find((p) => p.code === "ATTENDANCE");
  const [due, held] = [v.teaching.reduce((n, c) => n + c.due, 0), v.teaching.reduce((n, c) => n + c.held, 0)];
  // A round closed on a sheet nobody sent took no figures.
  if (!v.live && v.sentAt === null) return null;
  return (
    <Card data-testid="appraisal-records">
      <CardHeader title={t("appraisalRound.recordsTitle")} description={v.live ? t("appraisalRound.recordsLive", { date: day(v.countedTo) }) : t("appraisalRound.recordsTaken", { date: day(v.countedTo) })} />
      <CardBody className="space-y-4 text-sm">
        {librarian ? (
          <p>{there ? partLine(t, v.form, { ...there, grade: null }) : t("appraisalRound.noDays")}</p>
        ) : v.teaching.length ? (
          <TableScroll label={t("appraisalRound.classesTitle")}>
            <table className="w-full text-sm">
              <thead className="text-left text-fg-muted">
                <tr className="border-b border-border">
                  <th scope="col" className="py-2 pr-3 font-medium">{t("appraisalRound.colCourse")}</th>
                  <th scope="col" className={`${CELL} font-medium`}>{t("appraisalRound.colDue")}</th>
                  <th scope="col" className={`${CELL} font-medium`}>{t("appraisalRound.colHeld")}</th>
                  <th scope="col" className={`${CELL} font-medium`}>{t("appraisalRound.colShare")}</th>
                </tr>
              </thead>
              <tbody>
                {[...v.teaching.map((c, i) => ({ ...c, key: String(i) })), { name: t("appraisalRound.allCourses"), due, held, key: "all" }].map((c) => (
                  <tr key={c.key} className={`border-b border-border ${c.key === "all" ? "font-semibold" : ""}`}>
                    <th scope="row" className="py-2 pr-3 text-left font-medium">{c.name}</th>
                    <td className={CELL}>{c.due}</td>
                    <td className={CELL}>{c.held}</td>
                    <td className={CELL}>{`${shareOf(c.held, c.due)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          <p>{t("appraisalRound.noClasses")}</p>
        )}
        <p className="text-fg-muted">{t(librarian ? "appraisalRound.daysHow" : v.form === "UGC_TEACHER" ? "appraisalRound.classesHowLeave" : "appraisalRound.classesHow")}</p>
        <p>{t("appraisalRound.leaveLine", { days: daysOf(v.leaveHalfDays) })}</p>
        {librarian ? null : (
          <>
            <div>
              <p className="font-medium">{t("appraisalRound.papersTitle")}</p>
              {v.papers.length ? <ul className="list-disc pl-5">{v.papers.map((p, i) => <li key={i} className="break-words">{`${p.title} (${p.year})`}</li>)}</ul> : <p className="text-fg-muted">{t("appraisalRound.noPapers")}</p>}
            </div>
            <p>{v.feedback ? t("appraisalRound.feedbackLine", { average: (v.feedback.averageHundredths / 100).toFixed(2), count: v.feedback.answers }) : t("appraisalRound.feedbackFew")}</p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

const linesOf = (v: AppraisalSheetView, code: string) => v.activities.filter((a) => a.code === code).map((a) => a.text);
const codesOf = (v: AppraisalSheetView): readonly string[] => APPRAISAL_ACTIVITIES[v.form as AppraisalForm] ?? [];

function OwnForm({ t, v }: { t: Translate; v: AppraisalSheetView }) {
  return (
    <Card>
      <CardHeader title={t("appraisalRound.ownTitle")} description={t(v.form === "AICTE_TEACHER" ? "appraisalRound.ownBodySemester" : "appraisalRound.ownBody")} />
      <CardBody>
        <ActionForm key={v.version} action={mineAction} className="space-y-4">
          <Hidden v={v} />
          {codesOf(v).map((code) => <TextAreaField key={code} name={`activity_${code}`} rows={2} label={word(t, "activity", code)} defaultValue={linesOf(v, code).join("\n")} />)}
          {v.figures ? <div className="grid gap-4 sm:grid-cols-3">{APPRAISAL_FIGURES.map((f) => <TextField key={f} name={f} inputMode="decimal" maxLength={7} label={word(t, "figure", f)} defaultValue={v.figures![f] ?? ""} />)}</div> : null}
          <TextAreaField name="words" rows={6} maxLength={APPRAISAL_WORDS_MOST} label={t("appraisalRound.fieldWords")} hint={t("appraisalRound.fieldWordsHint")} defaultValue={v.words} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" name="step" value="SAVE" variant="secondary">{t("appraisalRound.saveButton")}</Button>
            <ConfirmSubmit name="step" value="SEND" confirm={t("appraisalRound.sendConfirm")}>{t("appraisalRound.sendButton")}</ConfirmSubmit>
          </div>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

function OwnWords({ t, v, own }: { t: Translate; v: AppraisalSheetView; own: boolean }) {
  const named = codesOf(v).filter((code) => linesOf(v, code).length > 0);
  return (
    <Card>
      <CardHeader title={own ? t("appraisalRound.ownTitle") : t("appraisalRound.theirTitle", { name: v.name })} />
      <CardBody className="space-y-3 text-sm">
        {named.map((code) => (
          <div key={code}>
            <p className="font-medium">{word(t, "activity", code)}</p>
            <ul className="list-disc pl-5">{linesOf(v, code).map((line, i) => <li key={i} className="break-words">{line}</li>)}</ul>
          </div>
        ))}
        {named.length ? null : <p className="text-fg-muted">{t("appraisalRound.noActivities")}</p>}
        {v.figures ? <Lines rows={APPRAISAL_FIGURES.map((f) => [word(t, "figure", f), v.figures![f] === null ? t("appraisalRound.notSaid") : `${v.figures![f]}%`])} /> : null}
        {v.words ? <p className="whitespace-pre-line break-words">{v.words}</p> : null}
      </CardBody>
    </Card>
  );
}

function Lines({ rows }: { rows: (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[18rem_1fr]">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-fg-muted">{name}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SomebodysPart({ t, v, part, title }: { t: Translate; v: AppraisalSheetView; part: AppraisalSheetView["head"]; title: string }) {
  if (!part || part.at === null) return null;
  const codes: readonly string[] = APPRAISAL_MARKS[v.form as AppraisalForm] ?? [];
  const rows = codes.filter((c) => part.marks[c] !== undefined).map((c) => [word(t, "mark", c), (APPRAISAL_FIGURES as readonly string[]).includes(c) ? `${part.marks[c]}%` : String(part.marks[c])] as const);
  return (
    <Card>
      <CardHeader title={title} description={part.name ?? undefined} />
      <CardBody className="space-y-3 text-sm">
        <Lines rows={rows} />
        {part.words ? <p className="whitespace-pre-line break-words">{part.words}</p> : null}
      </CardBody>
    </Card>
  );
}

function Result({ t, v }: { t: Translate; v: AppraisalSheetView }) {
  const { score } = v;
  const missing = score.outOf !== null && score.outOf < 100;
  return (
    <Card data-testid="appraisal-result">
      <CardHeader title={t("appraisalRound.resultTitle")} description={t("appraisalRound.resultBody")} />
      <CardBody className="space-y-3 text-sm">
        <Lines rows={score.parts.map((p) => [word(t, "part", p.code), partLine(t, v.form, p)] as const)} />
        <p className="font-semibold">{score.total !== null ? t("appraisalRound.totalLine", { total: score.total, of: score.outOf ?? 0 }) : score.grade ? t("appraisalRound.gradeLine", { grade: word(t, "grade", score.grade) }) : t(v.form === "LIBRARIAN" ? "appraisalRound.noGradeDays" : "appraisalRound.noGradeClasses")}</p>
        {missing ? <p className="text-fg-muted">{t("appraisalRound.partsMissing")}</p> : null}
        {v.stage === "DONE" ? null : <p className="text-fg-muted">{t(v.partsHidden || v.live ? "appraisalRound.resultOwn" : "appraisalRound.resultSoFar")}</p>}
      </CardBody>
    </Card>
  );
}

function DecideForms({ t, v }: { t: Translate; v: AppraisalSheetView }) {
  const principal = v.stage === "REVIEWER";
  const mine = principal ? v.reviewer : v.head;
  const codes = (APPRAISAL_MARKS[v.form as AppraisalForm] as readonly string[]).filter((c) => principal || c !== APPRAISAL_PRINCIPALS_MARK);
  return (
    <>
      <Card>
        <CardHeader title={t(principal ? "appraisalRound.decideTitle" : "appraisalRound.headFormTitle")} description={t(principal ? "appraisalRound.decideBody" : "appraisalRound.headFormBody")} />
        <CardBody>
          <ActionForm key={v.version} action={sheetAction} className="space-y-4">
            <Hidden v={v} step="ACCEPT" />
            <div className="grid gap-4 sm:grid-cols-2">
              {codes.map((c) => {
                const figure = (APPRAISAL_FIGURES as readonly string[]).includes(c);
                const acr = c === APPRAISAL_PRINCIPALS_MARK;
                return <TextField key={c} name={c} label={word(t, "mark", c)} hint={acr ? t("appraisalRound.acrHint") : undefined} inputMode={figure || acr ? "decimal" : "numeric"} required={!figure} {...(figure ? { maxLength: 7 } : { type: "number", min: 0, step: acr ? "any" : 1, ...(acr ? { max: APPRAISAL_ACR_MOST } : {}) })} defaultValue={v.marksFrom[c] ?? ""} />;
              })}
            </div>
            <TextAreaField name="words" rows={5} maxLength={APPRAISAL_WORDS_MOST} label={t("appraisalRound.fieldRemarks")} hint={t("appraisalRound.fieldRemarksHint")} defaultValue={mine?.words ?? ""} />
            <Button type="submit">{t(principal ? "appraisalRound.finishButton" : "appraisalRound.acceptButton")}</Button>
          </ActionForm>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("appraisalRound.returnTitle")} description={t("appraisalRound.returnBody")} />
        <CardBody>
          <ActionForm key={v.version} action={sheetAction} className="space-y-4">
            <Hidden v={v} step="RETURN" />
            <TextAreaField name="reason" rows={3} required maxLength={1000} label={t("appraisalRound.fieldReason")} />
            <Button type="submit" variant="secondary">{t("appraisalRound.returnButton")}</Button>
          </ActionForm>
        </CardBody>
      </Card>
    </>
  );
}

function OneButton({ v, step, title, body, button, confirm }: { t: Translate; v: AppraisalSheetView; step: "TAKE_BACK" | "TAKE_OVER"; title: string; body: string; button: string; confirm: string }) {
  return (
    <Card>
      <CardHeader title={title} description={body} />
      <CardBody>
        <ActionForm key={v.version} action={sheetAction}>
          <Hidden v={v} step={step} />
          <ConfirmSubmit variant="secondary" confirm={confirm}>{button}</ConfirmSubmit>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

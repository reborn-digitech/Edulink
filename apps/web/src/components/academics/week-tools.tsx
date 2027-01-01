"use client";

import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import type { WeekCopied, WeekSheetResult } from "@edulink/contracts";
import { UploadSimpleIcon } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SelectField } from "@/components/ui/field";
import { fieldClass } from "@/components/ui/field-class";
import { TableScroll } from "@/components/ui/table-scroll";
import { TD, TH } from "@/components/module-flash";
import { copyWeekAction, weekSheetAction } from "@/app/(app)/admin/academics/actions";
import { readSpreadsheet, SPREADSHEET_ACCEPT } from "@/lib/spreadsheet-client";
import { useRouter } from "@/lib/navigation";
import { useLocale, useT } from "@/lib/i18n";
import { weekdayName } from "@/lib/school-day";

/** A term's week at once (ACAD-15): copied from another term, or pasted as a sheet. What was not written stays on the page, for the office to put right. */

const EXAMPLE = "day,period,course,division,kind,batch,room,teacher\nMonday,1,CS301,SE A,lecture,,,\nMonday,3,CS301,SE A,lab,A,Lab 1,\nMonday,3,CS301,SE A,lab,B,Lab 2,rao@example.com";
const NOTE = "text-sm text-fg-muted";
const Refused = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-[var(--radius-md)] border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger">{children}</p>
);

export function WeekCopyForm({ termId, terms }: { termId: string; terms: { id: string; name: string }[] }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<WeekCopied | null>(null);
  const course = (x: { courseCode: string; divisionName: string | null }) => [x.courseCode, x.divisionName].filter(Boolean).join(" · ");
  function copy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fromTermId = String(new FormData(event.currentTarget).get("fromTermId") ?? "");
    setError(null);
    start(async () => {
      const answer = await copyWeekAction({ fromTermId, toTermId: termId });
      if (!answer.ok) return setError(answer.message);
      setDone(answer.result);
      router.refresh();
    });
  }
  return (
    <div className="space-y-3">
      <form onSubmit={copy} className="flex flex-wrap items-end gap-3">
        <SelectField label={t("academics.weekCopyFrom")} name="fromTermId" required>
          {terms.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </SelectField>
        <Button type="submit" variant="secondary" loading={pending}>{t("academics.weekCopyDo")}</Button>
      </form>
      {error ? <Refused>{error}</Refused> : null}
      {done ? (
        <div role="status" className="space-y-3 rounded-[var(--radius-md)] border border-border p-3.5 text-sm">
          <p className="font-semibold text-fg">
            {done.copied === 0 ? t("academics.weekCopiedNone") : done.copied === 1 ? t("academics.weekCopiedOne") : t("academics.weekCopied", { n: done.copied })}{" "}
            {done.already === 0 ? null : <span className="font-normal text-fg-muted">{done.already === 1 ? t("academics.weekAlreadyOne") : t("academics.weekAlready", { n: done.already })}</span>}
          </p>
          {done.left.length ? (
            <section>
              <h4 className="font-semibold text-fg">{t("academics.weekLeftTitle", { n: done.left.length })}</h4>
              <ul className="mt-1 divide-y divide-border">
                {done.left.map((x, i) => (
                  <li key={i} className="py-1.5">
                    <span className="font-medium text-fg">{[course(x), x.batchName ? t("streamRecords.batchN", { name: x.batchName }) : null, weekdayName(x.weekday, locale), x.periodName].filter(Boolean).join(" · ")}</span>{" "}
                    <span className="text-fg-muted">{x.reason}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {done.unmatched.length ? (
            <section>
              <h4 className="font-semibold text-fg">{t("academics.weekUnmatchedTitle")}</h4>
              <ul className="mt-1 text-fg-muted">{done.unmatched.map((x, i) => <li key={i}>{x.hours === 1 ? t("academics.weekUnmatchedLineOne", { course: course(x) }) : t("academics.weekUnmatchedLine", { course: course(x), n: x.hours })}</li>)}</ul>
            </section>
          ) : null}
          {done.noHours.length ? (
            <section>
              <h4 className="font-semibold text-fg">{t("academics.weekNoHoursTitle")}</h4>
              <p className={NOTE}>{done.noHours.map(course).join(", ")}</p>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const TONE = { NEW: "ok", CHANGED: "info", SAME: "neutral", REFUSED: "danger" } as const;

export function WeekSheetForm({ termId }: { termId: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<WeekSheetResult | null>(null);
  const typed = (value: string) => {
    setText(value);
    setAnswer(null);
    setError(null);
  };
  async function readFile(file: File) {
    if (file.size > 2 * 1024 * 1024) return setError(t("invites.fileTooBig"));
    const content = await readSpreadsheet(file);
    if (content === null) return setError(t("invites.fileUnreadable"));
    typed(content);
  }
  /** The text stays in its box whatever comes back, also once saved while a line of it did not fit. */
  const ask = (save: boolean) => {
    setError(null);
    start(async () => {
      const back = await weekSheetAction({ termId, text, save });
      if (!back.ok) return setError(back.message);
      setAnswer(back.result);
      if (!save) return;
      if (!back.result.refused) setText("");
      router.refresh();
    });
  };
  const toWrite = answer ? answer.fresh + answer.changed : 0;
  // What is wrong first, then what would change; a line that stands already is only counted among them.
  const lines = answer ? [...answer.lines].sort((a, b) => Number(b.state === "REFUSED") - Number(a.state === "REFUSED") || a.line - b.line) : [];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) ask(false);
      }}
      noValidate
      className="space-y-3"
    >
      <div>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="week-sheet" className="block text-sm font-medium text-fg">{t("academics.weekSheetLabel")}</label>
          <Button type="button" size="sm" variant="ghost" icon={<UploadSimpleIcon weight="bold" />} onClick={() => fileRef.current?.click()}>{t("invites.uploadCsv")}</Button>
          <input
            ref={fileRef}
            type="file"
            accept={SPREADSHEET_ACCEPT}
            aria-label={t("invites.uploadCsv")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void readFile(file);
              e.target.value = "";
            }}
          />
        </div>
        <textarea id="week-sheet" value={text} onChange={(e) => typed(e.target.value)} rows={8} maxLength={500_000} placeholder={EXAMPLE} aria-describedby="week-sheet-rules" className={fieldClass("mt-1.5 font-mono text-sm leading-relaxed")} />
        <p id="week-sheet-rules" className="mt-1 text-xs text-fg-muted">{t("academics.weekSheetRules")}</p>
      </div>
      {error ? <Refused>{error}</Refused> : null}
      {answer ? (
        <div role="status" className="space-y-2">
          {answer.saved ? <p className="text-sm font-semibold text-fg">{toWrite === 1 ? t("academics.weekSheetSavedOne") : t("academics.weekSheetSaved", { n: toWrite })}</p> : toWrite === 0 && !answer.refused ? <p className={NOTE}>{t("academics.weekSheetNothing")}</p> : null}
          {answer.refused ? <p className="text-sm font-medium text-danger">{answer.refused === 1 ? t("academics.weekSheetRefusedOne") : t("academics.weekSheetRefused", { n: answer.refused })}</p> : null}
          <TableScroll>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={TH}>{t("academics.weekColLine")}</th>
                  <th scope="col" className={TH}>{t("academics.weekSheetLabel")}</th>
                  <th scope="col" className={TH}>{t("academics.weekColAnswer")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l) => (
                  <tr key={l.line}>
                    <td className={`${TD} tabular-nums`}>{l.line}</td>
                    <td className={TD}>{l.text}</td>
                    <td className={TD}><Badge tone={TONE[l.state]}>{t(`academics.weekLine${l.state}`)}</Badge>{l.reason ? <span className="block text-fg-muted">{l.reason}</span> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" loading={pending && !answer} disabled={!text.trim()}>{t("academics.weekSheetCheck")}</Button>
        {answer && !answer.saved && toWrite > 0 ? <Button type="button" loading={pending} onClick={() => ask(true)}>{toWrite === 1 ? t("academics.weekSheetSaveOne") : t("academics.weekSheetSave", { n: toWrite })}</Button> : null}
      </div>
    </form>
  );
}

"use client";

import { useRef, useState, useTransition } from "react";
import type { StudentLinesResult } from "@edulink/contracts";
import { TD, TH } from "@/components/module-flash";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { TableScroll } from "@/components/ui/table-scroll";
import { useToast } from "@/components/ui/toast";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { useRouter } from "@/lib/navigation";
import { readSpreadsheet, SPREADSHEET_ACCEPT } from "@/lib/spreadsheet-client";
import type { LinesActionResult } from "./college-actions";

/** What a class's paste or step would do or did, by name, and what is refused with its reason. Shared by the numbers and the university's page. */
export function StudentLines({ shown, what }: { shown: StudentLinesResult; what: "numbers" | "university" }) {
  const t = useT();
  const [more, setMore] = useState(false);
  const lines = more ? shown.lines : shown.lines.slice(0, 50);
  return (
    <div className="space-y-3" data-testid="student-lines">
      <h3 className="font-medium text-fg">{t(shown.preview ? "collegeOffice.placingPreviewTitle" : "collegeOffice.placingSavedTitle")}</h3>
      <p className="text-sm">{t(shown.preview ? "collegeOffice.numbersWill" : "collegeOffice.numbersDone", { changed: shown.changed, unchanged: shown.unchanged, refused: shown.refused.length })}</p>
      {shown.refused.length ? (
        <div>
          <h4 className="text-sm font-medium text-fg">{t("collegeOffice.placingRefusedTitle")}</h4>
          <ul className="max-h-64 overflow-y-auto text-sm" tabIndex={0} aria-label={t("collegeOffice.placingRefusedTitle")}>
            {shown.refused.map((r, i) => <li key={i}>{r.line === null ? `${r.name ?? ""}: ${r.reason}` : t("collegeOffice.placingRefusedLine", { line: r.line, name: r.name ? `${r.name}.` : "", reason: r.reason })}</li>)}
          </ul>
        </div>
      ) : null}
      {shown.preview && lines.length ? (
        <TableScroll>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className={TH}>{t("collegeOffice.placingName")}</th>
                {(what === "numbers" ? ["collegeOffice.apaar", "collegeOffice.abc"] as const : ["collegeOffice.prn", "collegeOffice.uniResult"] as const).map((k) => <th key={k} scope="col" className={TH}>{t(k)}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lines.map((l) => (
                <tr key={l.studentMembershipId}>
                  <td className={TD}>
                    <span className="font-medium text-fg">{l.name}</span> <span className="text-fg-muted">{l.studentCode ?? ""}</span>
                    {l.creditsBack ? <span className="block text-xs text-fg-muted">{t("collegeOffice.numbersCreditsBack", { n: l.creditsBack })}</span> : null}
                  </td>
                  <td className={TD}>{(what === "numbers" ? l.apaarId : l.prn) ?? "—"}</td>
                  <td className={TD}>{what === "numbers" ? (l.abcId ?? "—") : l.result ? t(`collegeOffice.uniState${l.result}` as TranslationKey) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      ) : null}
      {shown.preview && lines.length < shown.lines.length ? <Button type="button" variant="ghost" size="sm" onClick={() => setMore(true)}>{t("collegeOffice.placingAndMore", { n: shown.lines.length - lines.length })}</Button> : null}
    </div>
  );
}

/** Sends a class's lines; what was refused stays in sight with its reason, and the list is read again. `done` is told what was written, so that the form keeps what was not. */
export function useStudentLines(done: (written: StudentLinesResult) => void) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [shown, setShown] = useState<StudentLinesResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (call: () => Promise<LinesActionResult>) =>
    start(async () => {
      setError(null);
      const r = await call();
      if (!r.ok) return setError(t(r.errorKey, r.errorVars));
      if (r.result.preview) return setShown(r.result);
      toast({ tone: r.result.refused.length ? "warn" : "ok", title: t("collegeOffice.numbersDone", { changed: r.result.changed, unchanged: r.result.unchanged, refused: r.result.refused.length }) });
      setShown(r.result.refused.length ? r.result : null);
      router.refresh();
      done(r.result);
    });
  return { pending, shown, error, run, forget: () => { setShown(null); setError(null); } };
}

/** A class pasted or read from a file: shown first, saved second. */
export function StudentSheet({ what, title, body, ready, children, call }: { what: "numbers" | "university"; title: string; body: string; ready?: boolean; children?: React.ReactNode; call: (text: string, preview: boolean) => Promise<LinesActionResult> }) {
  const t = useT();
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [unreadable, setUnreadable] = useState<string | null>(null);
  // The answer names the refused by their line, so the lines stay: a line already written is passed over when they are sent again.
  const lines = useStudentLines((written) => void (written.refused.length ? null : setText("")));
  const take = (value: string) => {
    lines.forget();
    setUnreadable(null);
    setText(value);
  };
  async function readFile(picked: File) {
    if (picked.size > 2 * 1024 * 1024) return setUnreadable(t("invites.fileTooBig"));
    const content = await readSpreadsheet(picked);
    if (content === null) return setUnreadable(t("invites.fileUnreadable"));
    take(content);
  }
  const writes = lines.shown?.preview === true && lines.shown.changed > 0;
  return (
    <section className="space-y-4 rounded-[var(--radius-md)] border border-border p-4" data-testid={`${what}-sheet`}>
      <div>
        <h2 className="font-semibold text-fg">{title}</h2>
        <p className="text-sm text-fg-muted">{body}</p>
      </div>
      {children}
      <div>
        <Button type="button" variant="secondary" onClick={() => file.current?.click()}>{t("collegeOffice.placingSheetFile")}</Button>
        <input ref={file} type="file" accept={SPREADSHEET_ACCEPT} className="sr-only" tabIndex={-1} aria-label={t("collegeOffice.placingSheetFile")} onChange={(e) => { const picked = e.target.files?.[0]; if (picked) void readFile(picked); e.target.value = ""; }} />
      </div>
      {unreadable ? <p role="alert" className="text-sm font-medium text-danger">{unreadable}</p> : null}
      <TextAreaField label={t("collegeOffice.placingSheetText")} rows={6} value={text} onChange={(e) => take(e.target.value)} />
      <div className="space-y-3" aria-live="polite">
        {lines.error ? <p role="alert" className="text-sm font-medium text-danger">{lines.error}</p> : null}
        {lines.shown ? <StudentLines shown={lines.shown} what={what} /> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant={writes ? "secondary" : "primary"} disabled={!text.trim() || ready === false || lines.pending} loading={lines.pending && !writes} onClick={() => lines.run(() => call(text, true))}>{t("collegeOffice.placingCheck")}</Button>
          {writes ? <Button type="button" loading={lines.pending} onClick={() => lines.run(() => call(text, false))} data-testid={`${what}-save`}>{t("collegeOffice.placingSave")}</Button> : null}
        </div>
      </div>
    </section>
  );
}

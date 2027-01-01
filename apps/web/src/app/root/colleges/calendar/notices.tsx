"use client";

import { useState, useTransition, type FormEvent } from "react";
import { FloppyDiskIcon, TrashIcon } from "@phosphor-icons/react";
import { REGULATOR_DEADLINE_CODES, REGULATOR_DEADLINES, windowSession, type RegulatorNoticeView } from "@edulink/contracts";
import { useRouter } from "@/lib/navigation";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useT } from "@/lib/i18n";
import { formatDateKey } from "@/lib/dates";
import { proposeRegulatorNoticeAction, removeRegulatorNoticeAction, saveRegulatorNoticeAction } from "../actions";

type Typed = { code: string; opensOn: string; closesOn: string; lateUntil: string; note: string };
type Proposed = { year: number; from: string; to: string }[];

const day = (key: string) => formatDateKey(key, { day: "2-digit", month: "2-digit", year: "numeric" });
/** A council with no usual days (29 Dec 2026): its notice moves no window, so the operator confirms the session it is for. */
const bySession = (code: string) => Boolean(REGULATOR_DEADLINES.find((r) => r.code === code)?.noticeOnly);
const sessionOf = (year: number) => { const first = windowSession({ year }); return `${first}-${String((first + 1) % 100).padStart(2, "0")}`; };

/**
 * The councils' notices (COUNCIL-02): the operator enters a moved window once and every college reads it. Two steps, as
 * a notice may open in the calendar year after the one its window belongs to: the server proposes the nearest window,
 * and the operator confirms which one the notice moves before anything is saved.
 */
export function RegulatorNotices({ notices }: { notices: RegulatorNoticeView[] }) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const [typed, setTyped] = useState<Typed>({ code: "AICTE_EOA", opensOn: "", closesOn: "", lateUntil: "", note: "" });
  const [proposed, setProposed] = useState<Proposed | null>(null);
  const [year, setYear] = useState(0);
  const set = (field: keyof Typed) => (event: { target: { value: string } }) => {
    // Another date may move another window, so the year is asked for again.
    setProposed(null);
    setTyped((was) => ({ ...was, [field]: event.target.value }));
  };
  const standing = proposed ? notices.find((n) => n.code === typed.code && n.year === year) : undefined;

  const sent = { ...typed, lateUntil: typed.lateUntil || null };

  const refuse = (result: { error?: string; field?: string }) => setError({ text: result.error ?? t("root.didNotWork"), field: result.field });
  /** The refusal of one of the days stands under it; any other below the form. */
  const under = (field: "opensOn" | "closesOn" | "lateUntil") => (error?.field === field ? error.text : undefined);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      if (!proposed) {
        const result = await proposeRegulatorNoticeAction(sent);
        if (!result.ok || !result.proposed) return refuse(result);
        setProposed(result.proposed);
        return setYear(result.proposed[0]!.year);
      }
      const result = await saveRegulatorNoticeAction({ ...sent, year });
      if (!result.ok) return refuse(result);
      toast({ tone: "ok", title: t("operatorCollege.noticeSaved") });
      setProposed(null);
      setTyped((was) => ({ ...was, opensOn: "", closesOn: "", lateUntil: "", note: "" }));
      router.refresh();
    });
  }

  function remove(notice: RegulatorNoticeView) {
    if (!window.confirm(t(bySession(notice.code) ? "operatorCollege.noticeRemoveNone" : "operatorCollege.noticeRemoveConfirm", { name: t(`operatorCollege.deadline.${notice.code}`), from: day(notice.opensOn), to: day(notice.closesOn) }))) return;
    setError(null);
    startTransition(async () => {
      const result = await removeRegulatorNoticeAction(notice.id);
      if (!result.ok) return refuse(result);
      toast({ tone: "ok", title: t("operatorCollege.noticeRemoved") });
      router.refresh();
    });
  }

  return (
    <section className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface px-4 py-3" aria-label={t("operatorCollege.noticesTitle")}>
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-fg">{t("operatorCollege.noticesTitle")}</h2>
        <p className="text-sm text-fg-muted">{t("operatorCollege.noticesIntro")}</p>
      </div>
      {notices.length > 0 && (
        <ul className="space-y-2 text-sm">
          {notices.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium text-fg">{t(`operatorCollege.deadline.${n.code}`)}</span>
              <span className="text-fg-muted">{[bySession(n.code) ? t("operatorCollege.noticeOf", { session: sessionOf(n.year) }) : "", t("operatorCollege.window", { from: day(n.opensOn), to: day(n.closesOn) }), n.lateUntil ? t("operatorCollege.lateUntil", { date: day(n.lateUntil) }) : ""].filter(Boolean).join(" · ")}</span>
              {n.note && <span className="text-fg-muted">{n.note}</span>}
              <Button type="button" size="sm" variant="ghost" icon={<TrashIcon weight="bold" />} disabled={busy} onClick={() => remove(n)} aria-label={t("operatorCollege.noticeRemoveOf", { name: t(`operatorCollege.deadline.${n.code}`), from: day(n.opensOn) })}>
                {t("operatorCollege.noticeRemove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField label={t("operatorCollege.noticeFiling")} name="code" required value={typed.code} onChange={set("code")}>
            {REGULATOR_DEADLINE_CODES.map((code) => (
              <option key={code} value={code}>
                {t(`operatorCollege.deadline.${code}`)}
              </option>
            ))}
          </SelectField>
          <DateField label={t("operatorCollege.noticeOpens")} name="opensOn" required value={typed.opensOn} onChange={set("opensOn")} error={under("opensOn")} />
          <DateField label={t("operatorCollege.noticeCloses")} name="closesOn" required value={typed.closesOn} onChange={set("closesOn")} error={under("closesOn")} />
          <DateField label={t("operatorCollege.noticeLate")} name="lateUntil" hint={t("operatorCollege.noticeLateHint")} value={typed.lateUntil} onChange={set("lateUntil")} error={under("lateUntil")} />
        </div>
        <TextField label={t("operatorCollege.noticeNote")} name="note" maxLength={300} hint={t("operatorCollege.noticeNoteHint")} value={typed.note} onChange={set("note")} />
        {proposed && (
          <div className="space-y-1" data-testid="notice-year">
            <SelectField label={t(bySession(typed.code) ? "operatorCollege.noticeSession" : "operatorCollege.noticeYear")} name="year" required value={String(year)} onChange={(event) => setYear(Number(event.target.value))} hint={!standing ? undefined : standing.lateUntil ? t("operatorCollege.noticeReplacesLate", { from: day(standing.opensOn), to: day(standing.closesOn), late: day(standing.lateUntil) }) : t("operatorCollege.noticeReplaces", { from: day(standing.opensOn), to: day(standing.closesOn) })}>
              {proposed.map((w) => (
                <option key={w.year} value={w.year}>
                  {bySession(typed.code) ? sessionOf(w.year) : t("operatorCollege.window", { from: day(w.from), to: day(w.to) })}
                </option>
              ))}
            </SelectField>
          </div>
        )}
        <Button type="submit" size="sm" variant="secondary" icon={<FloppyDiskIcon weight="bold" />} loading={busy}>
          {t(proposed ? "operatorCollege.noticeSave" : "operatorCollege.noticeCheckYear")}
        </Button>
      </form>
      {error && !under("opensOn") && !under("closesOn") && !under("lateUntil") && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error.text}
        </p>
      )}
    </section>
  );
}

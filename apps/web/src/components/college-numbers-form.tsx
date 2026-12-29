"use client";

import { useState, useTransition } from "react";
import { OTHER_PROGRAMME_MODES, UNIVERSITY_RESULTS, type CollegeNumbers } from "@edulink/contracts";
import { saveNumbersAction, saveUniversityAction, type OneActionResult } from "@/app/(app)/admin/records/college-actions";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { UniversityEarlier } from "@/components/university-earlier";
import { useLocale, useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { useRouter } from "@/lib/navigation";

/** Saves one part of the card, and puts a refusal by its field or, with no field, above the button. */
function useSave() {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [refused, setRefused] = useState<{ field?: string; words: string } | null>(null);
  const save = (call: () => Promise<OneActionResult>) =>
    start(async () => {
      setRefused(null);
      const r = await call();
      if (!r.ok) return setRefused({ field: r.field, words: t(r.errorKey, r.errorVars) });
      toast({ tone: "ok", title: t("collegeOffice.numbersSaved") });
      router.refresh();
    });
  return { pending, save, of: (field: string) => (refused?.field === field ? refused.words : undefined), said: (...fields: string[]) => (refused && !fields.includes(refused.field ?? "") ? refused.words : null) };
}
const Said = ({ words }: { words: string | null }) => (words ? <p role="alert" className="text-sm font-medium text-danger">{words}</p> : null);

/** The office's card on one student's record: the numbers, the registration with the university and a second programme, each saved by itself. */
export function CollegeNumbersForm({ studentMembershipId, numbers }: { studentMembershipId: string; numbers: CollegeNumbers }) {
  const t = useT();
  return (
    <Card id="numbers" data-testid="college-numbers">
      <CardHeader title={t("collegeOffice.numbersCardTitle")} description={t("collegeOffice.numbersFormBody")} />
      <CardBody className="space-y-8">
        <Numbers key={`n${numbers.apaarId}${numbers.abcId}`} id={studentMembershipId} numbers={numbers} />
        <University key={`u${numbers.university.updatedAt}${numbers.prn}`} id={studentMembershipId} numbers={numbers} />
        <Other key={`o${JSON.stringify(numbers.otherProgramme)}`} id={studentMembershipId} numbers={numbers} />
      </CardBody>
    </Card>
  );
}

function Numbers({ id, numbers }: { id: string; numbers: CollegeNumbers }) {
  const t = useT();
  const [apaarId, setApaar] = useState(numbers.apaarId ?? "");
  const [abcId, setAbc] = useState(numbers.abcId ?? "");
  const s = useSave();
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); s.save(() => saveNumbersAction(id, { apaarId, abcId, was: { apaarId: numbers.apaarId, abcId: numbers.abcId } })); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("collegeOffice.apaar")} hint={t("collegeOffice.numbersNotAadhaar")} value={apaarId} onChange={(e) => setApaar(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={24} error={s.of("apaarId")} />
        <TextField label={t("collegeOffice.abc")} hint={t("collegeOffice.numbersNotAadhaar")} value={abcId} onChange={(e) => setAbc(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={24} error={s.of("abcId")} />
      </div>
      <Said words={s.said("apaarId", "abcId")} />
      <Button type="submit" size="sm" loading={s.pending}>{t("collegeOffice.numbersSave")}</Button>
    </form>
  );
}

type Objection = { on: string; text: string; repliedOn: string | null; reply: string };
const NEW: Objection = { on: "", text: "", repliedOn: null, reply: "" };

/** The registration as it stands, every part open to correction: an emptied day or an objection taken out takes the step back. */
function University({ id, numbers }: { id: string; numbers: CollegeNumbers }) {
  const t = useT();
  const locale = useLocale();
  const u = numbers.university;
  const [prn, setPrn] = useState(numbers.prn ?? "");
  const [sentOn, setSentOn] = useState(u.sentOn ?? "");
  const [reference, setReference] = useState(u.reference ?? "");
  const [objections, setObjections] = useState<Objection[]>(u.objections);
  const [result, setResult] = useState<string>(u.result ?? "");
  const [resultOn, setResultOn] = useState(u.resultOn ?? "");
  const s = useSave();
  const put = (i: number, part: Partial<Objection>) => setObjections((was) => was.map((o, x) => (x === i ? { ...o, ...part } : o)));
  const send = () => s.save(() => saveUniversityAction(id, { sentOn: sentOn || null, reference: reference.trim() || null, objections, result: result || null, resultOn: resultOn || null, prn, prnWas: numbers.prn, updatedAt: u.updatedAt }));
  return (
    <form className="space-y-3 border-t border-border pt-6" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <div>
        <h3 className="font-semibold text-fg">{t("collegeOffice.uniTitle")}</h3>
        <p className="text-sm text-fg-muted">{t("collegeOffice.uniOneBody")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <DateField label={t("collegeOffice.uniSentOn")} value={sentOn} onChange={(e) => setSentOn(e.target.value)} error={s.of("sentOn")} />
        <TextField label={t("collegeOffice.uniReference")} value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} />
      </div>
      {objections.map((o, i) => (
        <fieldset key={i} className="space-y-3 rounded-[var(--radius-md)] border border-border p-3">
          <legend className="px-1 text-sm font-medium text-fg">{t("collegeOffice.uniObjectionN", { n: i + 1 })}</legend>
          <DateField label={t("collegeOffice.uniObjectionOn")} value={o.on} onChange={(e) => put(i, { on: e.target.value })} />
          <TextAreaField label={t("collegeOffice.uniObjection")} hint={t("collegeOffice.uniTextHint")} rows={2} maxLength={600} value={o.text} onChange={(e) => put(i, { text: e.target.value })} />
          <DateField label={t("collegeOffice.uniRepliedOn")} value={o.repliedOn ?? ""} onChange={(e) => put(i, { repliedOn: e.target.value || null })} />
          <TextAreaField label={t("collegeOffice.uniReply")} rows={2} maxLength={600} value={o.reply} onChange={(e) => put(i, { reply: e.target.value })} />
          <Button type="button" variant="ghost" size="sm" onClick={() => setObjections((was) => was.filter((_, x) => x !== i))}>{t("collegeOffice.uniObjectionRemove", { n: i + 1 })}</Button>
        </fieldset>
      ))}
      {objections.length < 20 ? <Button type="button" variant="secondary" size="sm" onClick={() => setObjections((was) => [...was, NEW])}>{t("collegeOffice.uniObjectionAdd")}</Button> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={t("collegeOffice.uniResult")} value={result} onChange={(e) => setResult(e.target.value)} error={s.of("result")}>
          <option value="">{t("collegeOffice.uniNoResult")}</option>
          {UNIVERSITY_RESULTS.map((r) => <option key={r} value={r}>{t(`collegeOffice.uniState${r}` as TranslationKey)}</option>)}
        </SelectField>
        <DateField label={t("collegeOffice.uniResultOn")} value={resultOn} onChange={(e) => setResultOn(e.target.value)} error={s.of("resultOn")} />
        <TextField label={t("collegeOffice.prn")} value={prn} maxLength={40} autoComplete="off" onChange={(e) => setPrn(e.target.value)} error={s.of("prn")} />
      </div>
      <Said words={s.said("sentOn", "result", "resultOn", "prn")} />
      <Button type="submit" size="sm" loading={s.pending}>{t("collegeOffice.uniSave")}</Button>
      <UniversityEarlier university={u} t={t} locale={locale} />
    </form>
  );
}

function Other({ id, numbers }: { id: string; numbers: CollegeNumbers }) {
  const t = useT();
  const was = numbers.otherProgramme;
  const [name, setName] = useState(was?.name ?? "");
  const [institution, setInstitution] = useState(was?.institution ?? "");
  const [mode, setMode] = useState<string>(was?.mode ?? "");
  const [hoursClear, setHours] = useState(Boolean(was?.hoursClearOn));
  const s = useSave();
  // Another programme is another set of hours: the tick is of the one that was seen.
  const changed = <V,>(set: (v: V) => void) => (v: V) => { set(v); setHours(false); };
  return (
    <form className="space-y-3 border-t border-border pt-6" onSubmit={(e) => { e.preventDefault(); s.save(() => saveNumbersAction(id, { otherProgramme: { name, institution, mode, hoursClear } })); }}>
      <div>
        <h3 className="font-semibold text-fg">{t("collegeOffice.otherTitle")}</h3>
        <p className="text-sm text-fg-muted">{t("collegeOffice.otherBody")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t("collegeOffice.otherName")} value={name} required maxLength={160} onChange={(e) => changed(setName)(e.target.value)} />
        <TextField label={t("collegeOffice.otherInstitution")} value={institution} required maxLength={160} onChange={(e) => changed(setInstitution)(e.target.value)} />
        <SelectField label={t("collegeOffice.otherMode")} value={mode} required onChange={(e) => changed(setMode)(e.target.value)}>
          <option value="">{t("collegeOffice.choose")}</option>
          {OTHER_PROGRAMME_MODES.map((m) => <option key={m} value={m}>{t(`collegeOffice.otherMode${m}` as TranslationKey)}</option>)}
        </SelectField>
      </div>
      <CheckboxField label={t("collegeOffice.otherHoursTick")} checked={hoursClear} onChange={(e) => setHours(e.target.checked)} />
      <Said words={s.said()} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={s.pending} disabled={!name.trim() || !institution.trim() || !mode}>{t("collegeOffice.otherSave")}</Button>
        {was ? <Button type="button" size="sm" variant="secondary" disabled={s.pending} onClick={() => s.save(() => saveNumbersAction(id, { otherProgramme: null }))}>{t("collegeOffice.otherRemove")}</Button> : null}
      </div>
    </form>
  );
}

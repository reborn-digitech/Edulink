"use client";

import { useState, type ReactNode } from "react";
import { CITATION_SOURCES, PATENT_STATUSES, RESEARCH_DETAIL_KINDS, RESEARCH_INDEXING, RESEARCH_KINDS, RESEARCH_LEVELS, researchCountsIn, researchDetailFields, type ResearchDetail } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { addResearchAction, updateResearchAction } from "@/app/(app)/iqac/actions";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { useT } from "@/lib/i18n";

export type ResearchEntry = { id: string; kind: string; detailKind?: string; title: string; indexing: string; year: number; amountLakhs: number | null; endsOn?: string | null; detail?: ResearchDetail; faculty?: { id: string; name: string }[]; retractedOn?: string | null; updatedAt?: string };
type Who = {
  /** The teachers of the college, to name on an entry. */
  teachers: { id: string; name: string }[];
  /** The desk, which says whose entry it is; a teacher's own begins with themselves. */
  desk: boolean;
  me: string;
};

/** The kinds that bring an amount: a grant, a consultancy, seed money, an award or fellowship, money given for a conference. */
const WITH_AMOUNT = ["PROJECT", "CONSULTANCY", "SEED_MONEY", "CONFERENCE", "AWARD", "FELLOWSHIP"];

/** The form of the research register, to add an entry or to correct one: it asks what belongs to the kind chosen. */
export function ResearchForm({ back, item, today, ...who }: { back: string; item?: ResearchEntry; today: string } & Who) {
  const t = useT();
  return (
    <ActionForm action={item ? updateResearchAction : addResearchAction} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="back" value={back} />
      {item ? <input type="hidden" name="itemId" value={item.id} /> : null}
      {item?.updatedAt ? <input type="hidden" name="seen" value={item.updatedAt} /> : null}
      <ResearchFields key={item?.updatedAt ?? "new"} item={item} today={today} {...who} />
      <div className="sm:col-span-3">
        <Button type="submit">{t(item ? "papers.saveChange" : "iqac.addResearch")}</Button>
      </div>
    </ActionForm>
  );
}

function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-3 border-t border-border pt-3 sm:col-span-3 sm:grid-cols-3">
      <legend className="pr-2 text-sm font-semibold text-fg">{title}</legend>
      {hint ? <p className="text-xs text-fg-muted sm:col-span-3">{hint}</p> : null}
      {children}
    </fieldset>
  );
}

function ResearchFields({ item, today, teachers, desk, me }: { item?: ResearchEntry; today: string } & Who) {
  const t = useT();
  const tt = (key: string) => t(key as TranslationKey);
  const [kind, setKind] = useState<string>(item?.detailKind ?? item?.kind ?? "PUBLICATION");
  const [year, setYear] = useState(String(item?.year ?? today.slice(0, 4)));
  const d = item?.detail ?? {};
  const asks = new Set(researchDetailFields(kind));
  const options = (codes: readonly string[], group: string) => codes.map((k) => <option key={k} value={k}>{tt(`${group}.${k}`)}</option>);
  const text = (name: "journal" | "publisher" | "volume" | "issue" | "pages" | "doi" | "issn" | "isbn" | "affiliation" | "agency", max: number, more: { hint?: string; className?: string } = {}) => <TextField name={`detail.${name}`} maxLength={max} defaultValue={d[name] ?? ""} label={tt(`papers.${name}Field`)} {...more} />;
  // A teacher who has left stays in the list of an entry that names them: left out, a correction would take their name off.
  const everybody = [...teachers, ...(item?.faculty ?? []).filter((f) => !teachers.some((p) => p.id === f.id))];
  // An entry of the department's that names no teacher stays without one: its head corrects it and is not put on it.
  const first = item ? (item.faculty?.[0]?.id ?? "") : desk ? "" : me;
  const cites = [...(d.citations ?? []), null];
  return (
    <>
      <SelectField name="kind" label={t("iqac.researchKindField")} value={kind} onChange={(e) => setKind(e.target.value)}>
        {options([...RESEARCH_KINDS, ...RESEARCH_DETAIL_KINDS], "iqac.researchKind")}
      </SelectField>
      <TextField name="title" required minLength={3} maxLength={400} defaultValue={item?.title} label={t("iqac.titleField")} className="sm:col-span-2" />
      {kind === "PUBLICATION" ? (
        <SelectField name="indexing" required label={t("iqac.indexingField")} defaultValue={item && item.indexing !== "NONE" ? item.indexing : ""}>
          <option value="">{t("iqac.memberStaffChoose")}</option>
          {options(RESEARCH_INDEXING.filter((i) => i !== "NONE"), "iqac.indexing")}
        </SelectField>
      ) : null}
      <TextField name="year" type="number" required min={1950} max={2100} value={year} onChange={(e) => setYear(e.target.value)} label={t("iqac.yearField")} hint={kind === "MOU" ? t("papers.countsAgreement") : /^\d{4}$/.test(year) ? t("papers.countsIn", { year: researchCountsIn(Number(year)) }) : undefined} />
      {WITH_AMOUNT.includes(kind) || (item?.amountLakhs ?? null) !== null ? <TextField name="amountLakhs" type="number" min={0} step="any" defaultValue={item?.amountLakhs ?? ""} label={t("iqac.amountField")} hint={kind === "CONFERENCE" ? t("papers.conferenceMoneyHint") : undefined} /> : null}
      {kind === "MOU" ? <DateField name="endsOn" label={t("iqac.endsOnField")} hint={t("iqac.endsOnHint")} defaultValue={item?.endsOn ?? ""} className="sm:col-span-2" /> : null}
      {asks.has("agency") ? text("agency", 200, { hint: t("papers.agencyHint") }) : null}
      {asks.has("level") ? (
        <SelectField name="detail.level" label={t("papers.levelField")} defaultValue={d.level ?? ""}>
          <option value="">{t("papers.statusNone")}</option>
          {options(RESEARCH_LEVELS, "papers.level")}
        </SelectField>
      ) : null}
      {asks.has("usedPaise") ? <TextField name="detail.usedPaise" type="number" min={0} step="0.01" defaultValue={d.usedPaise === undefined ? "" : d.usedPaise / 100} label={t("papers.usedField")} /> : null}
      {desk ? (
        <SelectField name="facultyMembershipId" label={t("iqac.facultyField")} defaultValue={first}>
          <option value="">{t("iqac.facultyNone")}</option>
          {everybody.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectField>
      ) : (
        <>
          <input type="hidden" name="facultyMembershipId" value={first} />
          {first && first !== me ? <p className="self-end text-sm text-fg sm:col-span-3">{t("papers.enteredFor", { name: item?.faculty?.[0]?.name ?? "" })}</p> : null}
        </>
      )}
      {kind !== "SEED_MONEY" && kind !== "MOU" && everybody.some((p) => p.id !== first) ? (
        <SelectField name="colleagues" multiple label={t("papers.colleaguesField")} hint={t("papers.colleaguesHint")} defaultValue={(item?.faculty ?? []).slice(1).map((f) => f.id)} className="sm:col-span-2">
          {everybody.filter((p) => desk || p.id !== first).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </SelectField>
      ) : null}
      <FileField name="file" label={t("iqac.fileField")} hint={item ? t("papers.fileKeepHint") : undefined} accept="application/pdf,image/*" />
      {asks.has("journal") ? (
        <Part title={t("papers.moreTitle")}>
          {text("journal", 300, { className: "sm:col-span-2" })}
          {text("publisher", 200)}
          {text("volume", 40)}
          {text("issue", 40)}
          {text("pages", 40)}
          <DateField name="detail.publishedOn" label={t("papers.publishedOnField")} defaultValue={d.publishedOn ?? ""} />
          {text("issn", 20)}
          {text("isbn", 30)}
          {text("doi", 200, { hint: t("papers.doiHint") })}
          {item ? null : <CheckboxField name="joinDoi" label={t("papers.joinField")} className="sm:col-span-2" />}
          {text("affiliation", 300, { hint: t("papers.affiliationHint"), className: "sm:col-span-3" })}
        </Part>
      ) : null}
      {asks.has("authors") ? <TextAreaField name="detail.authors" rows={3} label={t(asks.has("journal") ? "papers.authorsField" : "papers.inventorsField")} hint={t("papers.authorsHint")} defaultValue={(d.authors ?? []).join("\n")} className="sm:col-span-3" /> : null}
      {asks.has("patent") ? (
        <Part title={t("papers.patentTitle")}>
          <SelectField name="detail.patent.status" label={t("papers.statusField")} defaultValue={d.patent?.status ?? ""}>
            <option value="">{t("papers.statusNone")}</option>
            {options(PATENT_STATUSES, "papers.status")}
          </SelectField>
          <TextField name="detail.patent.applicationNo" maxLength={60} label={t("papers.applicationNoField")} defaultValue={d.patent?.applicationNo ?? ""} />
          <TextField name="detail.patent.grantNo" maxLength={60} label={t("papers.grantNoField")} defaultValue={d.patent?.grantNo ?? ""} />
          <DateField name="detail.patent.filedOn" label={t("papers.filedOnField")} defaultValue={d.patent?.filedOn ?? ""} />
          <DateField name="detail.patent.publishedOn" label={t("papers.patentPublishedOnField")} defaultValue={d.patent?.publishedOn ?? ""} />
          <DateField name="detail.patent.grantedOn" label={t("papers.grantedOnField")} defaultValue={d.patent?.grantedOn ?? ""} />
          <TextField name="detail.patent.office" maxLength={100} label={t("papers.officeField")} defaultValue={d.patent?.office ?? ""} />
          <CheckboxField name="detail.patent.prototype" label={t("papers.prototypeField")} description={t("papers.prototypeHint")} defaultChecked={d.patent?.prototype ?? false} className="sm:col-span-2" />
        </Part>
      ) : null}
      {item && asks.has("citations") ? (
        <Part title={t("papers.citationsTitle")} hint={t("papers.citationsHint")}>
          {cites.map((c, i) => (
            <div key={i} className="grid gap-3 sm:col-span-3 sm:grid-cols-3">
              <SelectField name={`cite.${i}.source`} label={t("papers.sourceField")} defaultValue={c?.source ?? "SCOPUS"}>
                {options(CITATION_SOURCES, "papers.source")}
              </SelectField>
              <TextField name={`cite.${i}.count`} type="number" min={0} label={t("papers.countField")} defaultValue={c?.count ?? ""} />
              <DateField name={`cite.${i}.on`} label={t("papers.onField")} defaultValue={c?.on ?? today} />
            </div>
          ))}
        </Part>
      ) : null}
      {item && asks.has("retractedReason") ? (
        <Part title={t("papers.retractTitle")} hint={t("papers.retractHint")}>
          <DateField name="retractedOn" label={t("papers.retractedOnField")} defaultValue={item.retractedOn ?? ""} />
          <TextField name="detail.retractedReason" maxLength={500} label={t("papers.retractedReasonField")} defaultValue={d.retractedReason ?? ""} className="sm:col-span-2" />
        </Part>
      ) : null}
    </>
  );
}

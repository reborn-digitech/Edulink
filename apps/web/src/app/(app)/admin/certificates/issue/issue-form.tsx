"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "@/lib/navigation";
import { SealCheckIcon } from "@phosphor-icons/react";
import type { BehaviourAnswer, CertificateKind, RaggingAnswer } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { actionError } from "@/lib/action-error";
import { useT } from "@/lib/i18n";
import { issueAction } from "../actions";

type PupilOption = { id: string; name: string; code: string | null; className: string | null };
type TemplateOption = { id: string; name: string; kind: CertificateKind };

/**
 * The issue form. The pupil and the template are in the URL — changing
 * either reloads the page so the server can say what the record lacks for
 * that pupil — and the purpose, remark and leaving date are this form's
 * own. Issuing from a family's request starts with its purpose and carries
 * the request along, so the library can mark it answered. Issue lands on
 * the document, numbered and frozen.
 */
export function IssueForm({
  pupils,
  templates,
  selectedId,
  templateId,
  query,
  requestId,
  purpose: initialPurpose = "",
  asksRagging = false,
  raggingOrder = false,
  earlierTerms = null,
}: {
  pupils: PupilOption[];
  templates: TemplateOption[];
  selectedId: string;
  templateId: string;
  query: string;
  requestId?: string;
  purpose?: string;
  /** A college's transfer or migration certificate: the paper says whether the student was punished for ragging and whether they showed violent behaviour, and only the office can answer. */
  asksRagging?: boolean;
  /** An order for ragging stands against this student. It is said beside the question and answers it for nobody. */
  raggingOrder?: boolean;
  /** The paper says the programme was passed and some terms have no result here: the credits that are, or the courses where the scheme goes by them, and the office's word for the rest. */
  earlierTerms?: { earned: number; needed: number | "—"; courses: { passed: number; needed: number } | null; /** With the credits earned, the heads that are short. */ heads?: string } | null;
}) {
  const t = useT();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [purpose, setPurpose] = useState(initialPurpose);
  const [remark, setRemark] = useState("");
  const [leftOn, setLeftOn] = useState("");
  // Each answer is about one student and one paper, so another choice above asks again.
  const about = `${selectedId}:${templateId}`;
  const [ragging, setRagging] = useState<{ about: string; answer: RaggingAnswer | "" }>({ about, answer: "" });
  const raggingAnswer = ragging.about === about ? ragging.answer : "";
  const [behaviour, setBehaviour] = useState<{ about: string; answer: BehaviourAnswer | "" }>({ about, answer: "" });
  const behaviourAnswer = behaviour.about === about ? behaviour.answer : "";
  const [unansweredFor, setUnansweredFor] = useState<string | null>(null);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const termsChecked = checkedFor === about;
  const [error, setError] = useState<string | null>(null);
  // A refusal is announced where the person is looking: the alert scrolls into view when it appears.
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) alertRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [error]);

  const template = templates.find((x) => x.id === templateId) ?? null;
  const leaving = template?.kind === "TC" || template?.kind === "NIRGAM";

  function relocate(next: { membershipId?: string; templateId?: string }) {
    const params = new URLSearchParams();
    const membershipId = next.membershipId ?? selectedId;
    const tpl = next.templateId ?? templateId;
    if (membershipId) params.set("membershipId", membershipId);
    if (tpl) params.set("templateId", tpl);
    if (query) params.set("q", query);
    if (requestId) params.set("requestId", requestId);
    // The choice lives in the URL so the server can read the record, but the page must not jump to the top on
    // every change (10 Oct 2026: the office scrolled back down after each field); the position is kept.
    router.replace(`/admin/certificates/issue?${params.toString()}#issue`, { scroll: false });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setUnansweredFor(null);
    if (!selectedId || !templateId) {
      setError(t("common.checkTheForm"));
      return;
    }
    if (asksRagging && (!raggingAnswer || !behaviourAnswer)) {
      setUnansweredFor(about);
      event.currentTarget.querySelector<HTMLSelectElement>(`[data-testid="issue-${raggingAnswer ? "behaviour" : "ragging"}"]`)?.focus();
      return;
    }
    if (earlierTerms && !termsChecked) {
      setError(earlierTerms.courses ? t("certificates.refuseEarlierTermsCourses", earlierTerms.courses) : earlierTerms.heads ? t("certificates.refuseEarlierTermsHeads", { heads: earlierTerms.heads }) : t("certificates.refuseEarlierTerms", { earned: earlierTerms.earned, needed: earlierTerms.needed }));
      return;
    }
    startTransition(async () => {
      const result = await issueAction({
        templateId,
        studentMembershipId: selectedId,
        ...(purpose.trim() ? { purpose: purpose.trim().slice(0, 200) } : {}),
        ...(remark.trim() ? { remark: remark.trim().slice(0, 400) } : {}),
        ...(leaving && leftOn ? { leftOn } : {}),
        ...(requestId ? { requestId } : {}),
        ...(asksRagging && raggingAnswer ? { ragging: raggingAnswer } : {}),
        ...(asksRagging && behaviourAnswer ? { behaviour: behaviourAnswer } : {}),
        ...(earlierTerms ? { earlierTermsChecked: termsChecked } : {}),
      });
      if (!result.ok || !result.id) {
        setError(actionError(t, result, "common.tryAgain"));
        return;
      }
      toast({ tone: "ok", title: t("certificates.issuedDone", { serial: result.serial ?? "" }) });
      router.push(`/certificates/${result.id}?from=${encodeURIComponent("/admin/certificates/issued")}`);
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4" data-testid="issue-form">
      {requestId && <input type="hidden" name="requestId" value={requestId} />}
      {error && (
        <p ref={alertRef} role="alert" className="rounded-[var(--radius-md)] border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField className="sm:col-span-2" label={t("certificates.pupil")} required value={selectedId} onChange={(e) => relocate({ membershipId: e.target.value })} data-testid="issue-pupil">
          <option value="">—</option>
          {pupils.map((p) => (
            <option key={p.id} value={p.id}>
              {[p.name, p.className, p.code].filter(Boolean).join(" · ")}
            </option>
          ))}
        </SelectField>
        <SelectField label={t("certificates.template")} required value={templateId} onChange={(e) => relocate({ templateId: e.target.value })} data-testid="issue-template">
          {templates.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </SelectField>
      </div>
      <TextField label={t("certificates.purpose")} hint={t("certificates.purposeHint")} value={purpose} maxLength={200} autoComplete="off" onChange={(e) => setPurpose(e.target.value)} />
      <TextAreaField label={t("certificates.remark")} rows={2} value={remark} maxLength={400} onChange={(e) => setRemark(e.target.value)} />
      {leaving && <DateField label={t("certificates.leftOn")} hint={t("certificates.leftOnHint")} value={leftOn} onChange={(e) => setLeftOn(e.target.value)} className="max-w-xs" />}
      {asksRagging && (
        <SelectField label={t("certificates.raggingQuestion")} hint={t("certificates.raggingHint")} error={unansweredFor === about && !raggingAnswer ? t("certificates.raggingAnswerFirst") : undefined} required value={raggingAnswer} onChange={(e) => setRagging({ about, answer: e.target.value as RaggingAnswer | "" })} data-testid="issue-ragging">
          <option value="">—</option>
          <option value="NOT_PUNISHED">{t("certificateDefaults.raggingNOT_PUNISHED")}</option>
          <option value="PUNISHED">{t("certificateDefaults.raggingPUNISHED")}</option>
        </SelectField>
      )}
      {asksRagging && raggingOrder && (
        <p role="note" className="rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2 text-sm" data-testid="issue-ragging-order">
          {t("casePapers.raggingOrder")}
        </p>
      )}
      {asksRagging && (
        <SelectField label={t("certificates.behaviourQuestion")} hint={t("certificates.behaviourHint")} error={unansweredFor === about && !behaviourAnswer ? t("certificates.behaviourAnswerFirst") : undefined} required value={behaviourAnswer} onChange={(e) => setBehaviour({ about, answer: e.target.value as BehaviourAnswer | "" })} data-testid="issue-behaviour">
          <option value="">—</option>
          <option value="NOT_SHOWN">{t("certificateDefaults.behaviourNOT_SHOWN")}</option>
          <option value="SHOWN">{t("certificateDefaults.behaviourSHOWN")}</option>
        </SelectField>
      )}
      {earlierTerms && (
        <div className="space-y-1">
          <label className="flex items-start gap-2 text-sm text-fg">
            <input type="checkbox" className="mt-1 size-4 shrink-0" checked={termsChecked} onChange={(e) => setCheckedFor(e.target.checked ? about : null)} data-testid="issue-earlier-terms" />
            <span>{t("certificates.earlierTermsChecked")}</span>
          </label>
          <p className="text-xs text-fg-muted">{earlierTerms.courses ? t("certificates.earlierTermsHintCourses", earlierTerms.courses) : earlierTerms.heads ? t("certificates.earlierTermsHintHeads", { heads: earlierTerms.heads }) : t("certificates.earlierTermsHint", { earned: earlierTerms.earned, needed: earlierTerms.needed })}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={pending} disabled={!selectedId || !templateId} icon={<SealCheckIcon weight="bold" />} data-testid="issue-submit">
          {t("certificates.issue")}
        </Button>
      </div>
    </form>
  );
}

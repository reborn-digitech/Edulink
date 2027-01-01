import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { collegeFeeStructureSavedSchema, collegeFeeStructuresSchema } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Empty, Failed, Field, Loading, Row, Screen, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useRole } from "@/lib/session";
import { formatDateKey, Notice } from "../staff/shared";
import { Pill } from "../family/shared";
import { money } from "@/screens/shared/desk";

/**
 * This year's fee structures on the phone (the parity batch, 10 Oct 2026,
 * R-4), the web's /accounts/structures, read only: each structure as the
 * fee regulating authority approved it — programme year and fee group, the
 * approval reference, the terms with their due days and totals, the late-fee
 * slabs, and how many students are on it. Adding one and raising the
 * demands stay on the web.
 *
 * One above the amount of the authority's order says so, and the principal
 * writes the reason here, which publishes it (MONEY-16).
 */
export function FeeStructuresScreen() {
  const t = useT();
  const { locale } = useLocale();
  const role = useRole();
  const [notice, setNotice] = useState<string | null>(null);
  const query = useQuery({ queryKey: ["accounts", "fee-structures"], queryFn: async () => collegeFeeStructuresSchema.parse(unwrap(await api().get("/api/v1/accounts/fee-structures"))) });
  const d = query.data;
  // Those of another year that wait for the principal's reason stand after this year's, under their year's name.
  const others = d?.waitingInOtherYears ?? [];
  return (
    <Screen title={t("collegeOffice.navStructures")} description={d ? t("collegeOffice.structuresIntro", { year: d.year?.name ?? "—" }) : undefined} refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {notice ? <Notice text={notice} tone="ok" /> : null}
      {query.isPending ? <Loading /> : null}
      {query.isError ? <Failed message={query.error.message} onRetry={() => void query.refetch()} /> : null}
      {d && d.structures.length + others.length === 0 ? <Empty icon="receipt" title={t("collegeOffice.structuresEmpty")} body={t("collegeOffice.structuresEmptyBody")} action={<Button label={t("ui.refresh")} variant="secondary" onPress={() => void query.refetch()} />} /> : null}
      {[...(d?.structures ?? []), ...others].map((s) => (
        <Card key={s.id} title={s.name} action={<Pill label={t(s.published ? "deskParity.structurePublished" : "deskParity.structureDraft")} tone={s.published ? "ok" : "warn"} />}>
          <Text variant="sm" tone="muted">
            {[others.includes(s) ? s.yearName : null, t("deskParity.structureYearOf", { year: s.yearOfStudy }), `${t("collegeOffice.feeGroup")}: ${t(`collegeOffice.cat${s.category}` as TranslationKey)}`, s.approvalRef ? `${t("collegeOffice.colApproval")} ${s.approvalRef}` : null, t(s.students === 1 ? "deskParity.structureStudentsOne" : "deskParity.structureStudents", { count: s.students })].filter(Boolean).join(" · ")}
          </Text>
          {s.terms.map((term, i) => (
            <Row key={`${s.id}-${i}`} title={term.label} caption={t("deskParity.structureDue", { date: formatDateKey(term.dueDateKey, locale) })} right={<Text>{money(term.totalPaise, locale)}</Text>} />
          ))}
          <Row title={t("collegeOffice.colTotal")} right={<Text bold>{money(s.totalPaise, locale)}</Text>} />
          {s.approval ? (
            <Text variant="xs" tone="muted">
              {s.approval.approvedPaise === null ? t("collegeOffice.approvedNotTyped") : t("collegeOffice.approvedLine", { approved: money(s.approval.approvedPaise, locale), charged: money(s.approval.comparedPaise, locale) })}
            </Text>
          ) : null}
          {s.approval?.waits ? (
            <Text variant="sm" tone="warn">
              {t(s.published ? "collegeOffice.aboveStands" : "collegeOffice.aboveWaits", { amount: money(s.approval.abovePaise, locale) })}
            </Text>
          ) : null}
          {s.approval?.reason && s.approval.abovePaise > 0 ? <Text variant="sm">{t("collegeOffice.aboveReason", { amount: money(s.approval.abovePaise, locale), reason: s.approval.reason })}</Text> : null}
          {s.approval?.waits && role === "PRINCIPAL" ? <AboveForm key={s.id} id={s.id} version={s.approval.version} published={s.published} onDone={setNotice} /> : null}
          {s.lateFeeSlabs.length > 0 ? (
            <Text variant="xs" tone="muted">
              {t("deskParity.structureLateFees", { slabs: s.lateFeeSlabs.map((slab) => t(slab.afterDays === 1 ? "deskParity.structureLateSlabOne" : "deskParity.structureLateSlab", { days: slab.afterDays, amount: money(slab.paise, locale) })).join("; ") })}
            </Text>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}

/** The principal's reason for a fee above the order. Sent live, with what the principal read: an amount changed meanwhile is refused. */
function AboveForm({ id, version, published, onDone }: { id: string; version: string; published: boolean; onDone: (text: string) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => collegeFeeStructureSavedSchema.parse(unwrap(await api().post(`/api/v1/accounts/fee-structures/${id}/above`, { reason: reason.trim(), version }))),
    onSuccess: () => {
      onDone(t("collegeOffice.aboveSaved"));
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      // The head's home counts what waits, and a row there opens this screen.
      void qc.invalidateQueries({ queryKey: ["principal"] });
    },
    onError: (e: Error) => setError(e.message),
  });
  return (
    <>
      <Text variant="sm" tone="muted">
        {t("collegeOffice.aboveIntroPrincipal")}
      </Text>
      <Field label={t("collegeOffice.aboveReasonLabel")} value={reason} onChangeText={setReason} multiline maxLength={600} error={error ?? undefined} />
      <Button label={t(published ? "collegeOffice.aboveSaveReason" : "collegeOffice.abovePublish")} busy={save.isPending} onPress={() => (reason.trim().length < 10 ? setError(t("collegeOffice.refuseExcessReason")) : save.mutate())} />
    </>
  );
}

import { useState } from "react";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { collegeNumbersSchema, type CollegeNumbers, type StudentNumbersSave } from "@edulink/contracts";
import type { TranslationKey } from "@edulink/i18n";
import { Button, Card, Failed, Field, Row, Text, useToast } from "@/components";
import { api } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n";
import { formatDateKey } from "../family/shared";
import { must, Refusal } from "../staff/shared";

/**
 * A college student's national numbers, registration with the university and second programme elsewhere (24 December
 * 2026), under the record: the student and the head read them; the office also writes the two numbers here. The
 * registration and the second programme are written on the web's page of the same record.
 */
export function CollegeNumbersSection({ studentMembershipId, numbers, recordKey }: { studentMembershipId: string; numbers: CollegeNumbers; recordKey: QueryKey }) {
  const t = useT();
  const { locale } = useLocale();
  const u = numbers.university;
  const other = numbers.otherProgramme;
  const none = t("collegeOffice.numbersNotOnRecord");
  const day = (key: string) => formatDateKey(key, locale);
  return (
    <Card title={t("collegeOffice.numbersCardTitle")} testID="college-numbers">
      <Row title={t("collegeOffice.prn")} caption={numbers.prn ?? none} />
      {numbers.canEdit ? (
        <Numbers key={`${numbers.apaarId}|${numbers.abcId}`} studentMembershipId={studentMembershipId} numbers={numbers} recordKey={recordKey} />
      ) : (
        <>
          <Row title={t("collegeOffice.apaar")} caption={numbers.apaarId ?? none} />
          <Row title={t("collegeOffice.abc")} caption={numbers.abcId ?? none} />
        </>
      )}
      <Row title={t("collegeOffice.uniTitle")} caption={[t(`collegeOffice.uniState${u.state}` as TranslationKey), u.sentOn ? `${t("collegeOffice.uniSentOn")}: ${[day(u.sentOn), u.reference].filter(Boolean).join(", ")}` : null, u.result && u.resultOn ? (u.result === u.state ? `${t("collegeOffice.uniResultOn")}: ${day(u.resultOn)}` : `${t("collegeOffice.uniResult")}: ${t(`collegeOffice.uniState${u.result}` as TranslationKey)}, ${day(u.resultOn)}`) : null].filter(Boolean).join(" · ")} />
      {u.objections.map((o, i) => (
        <Row key={i} title={`${day(o.on)}: ${o.text}`} caption={o.repliedOn ? `${t("collegeOffice.uniReply")}, ${day(o.repliedOn)}: ${o.reply}` : t("collegeOffice.uniNotAnswered")} />
      ))}
      {(u.earlier ?? []).map((e, i) => (
        <Row
          key={`earlier-${i}`}
          title={t("collegeOffice.uniEarlier", { programme: e.programmeCode })}
          caption={[
            e.sentOn ? `${t("collegeOffice.uniSentOn")}: ${[day(e.sentOn), e.reference].filter(Boolean).join(", ")}` : null,
            ...e.objections.map((o) => `${day(o.on)}: ${o.text} ${o.repliedOn ? `${t("collegeOffice.uniReply")}, ${day(o.repliedOn)}: ${o.reply}` : t("collegeOffice.uniNotAnswered")}`),
            e.result ? [t(`collegeOffice.uniState${e.result}` as TranslationKey), e.resultOn ? day(e.resultOn) : null].filter(Boolean).join(", ") : t("collegeOffice.uniNoResult"),
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      ))}
      {other ? <Row title={t("collegeOffice.otherTitle")} caption={[other.name, other.institution, t(`collegeOffice.otherMode${other.mode}` as TranslationKey), other.hoursClearOn ? t("collegeOffice.otherHoursSeen", { date: day(other.hoursClearOn) }) : t("collegeOffice.otherHoursNotSeen")].join(" · ")} /> : null}
      {numbers.canEdit ? null : (
        <Text variant="sm" tone="muted">
          {t("collegeOffice.numbersCardBody")}
        </Text>
      )}
    </Card>
  );
}

function Numbers({ studentMembershipId, numbers, recordKey }: { studentMembershipId: string; numbers: CollegeNumbers; recordKey: QueryKey }) {
  const t = useT();
  const toast = useToast();
  const qc = useQueryClient();
  const [apaarId, setApaar] = useState(numbers.apaarId ?? "");
  const [abcId, setAbc] = useState(numbers.abcId ?? "");
  const [refusal, setRefusal] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (body: StudentNumbersSave) => collegeNumbersSchema.parse(must(await api().post(`/api/v1/admin/records/numbers/${studentMembershipId}`, body), t("common.somethingWrong"))),
    onSuccess: () => {
      setRefusal(null);
      toast.show(t("collegeOffice.numbersSaved"), "ok");
      void qc.invalidateQueries({ queryKey: recordKey });
    },
    onError: (e: unknown) => setRefusal(e instanceof Refusal ? e.message : t("common.somethingWrong")),
  });
  const hint = t("collegeOffice.numbersNotAadhaar");
  return (
    <>
      {refusal ? <Failed message={refusal} /> : null}
      <Field label={t("collegeOffice.apaar")} hint={hint} value={apaarId} onChangeText={setApaar} maxLength={24} keyboardType="number-pad" autoCapitalize="none" editable={!save.isPending} />
      <Field label={t("collegeOffice.abc")} hint={hint} value={abcId} onChangeText={setAbc} maxLength={24} keyboardType="number-pad" autoCapitalize="none" editable={!save.isPending} />
      <Button label={t("collegeOffice.numbersSave")} variant="secondary" busy={save.isPending} onPress={() => save.mutate({ apaarId, abcId, was: { apaarId: numbers.apaarId, abcId: numbers.abcId } })} />
    </>
  );
}

import { useState } from "react";
import { View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { teacherCredentialsSchema, type TeacherCredentialView } from "@edulink/contracts";
import { Button, Card, Failed, Loading, Text } from "@/components";
import { api } from "@/lib/api";
import { openFile } from "@/lib/open-file";
import { unwrap } from "@/lib/query";
import { useLocale, useT } from "@/lib/i18n";
import { useTheme } from "@/lib/theme";
import { formatDateKey, Pill } from "../family/shared";
import { Notice } from "../staff/shared";

const TONE = { PROPOSED: "muted", HOLDS: "ok", ENDING: "warn", LAPSED: "danger", ENDED: "muted" } as const;

/**
 * My university approvals, AICTE number and council registrations (24 December 2026), as the card of the same name on the
 * web's /faculty/profile: read only, as the office writes them from the letters. The closed ones are counted, not shown.
 */
export function TeacherCredentialsCard() {
  const t = useT();
  const th = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const query = useQuery({ queryKey: ["iqac", "teacher-credentials"], queryFn: async () => teacherCredentialsSchema.parse(unwrap(await api().get("/api/v1/iqac/faculty-records/credentials"))) });
  if (query.isPending) return <Loading />;
  if (query.isError) return <Failed message={query.error.message} onRetry={() => void query.refetch()} />;
  const all = query.data.items[0]?.rows ?? [];
  const rows = all.filter((r) => r.state !== "ENDED");
  return (
    <Card title={t("teacherCredential.title")}>
      <Text variant="sm" tone="muted">{t("teacherCredential.introOwn")}</Text>
      {failed ? <Notice text={failed} tone="danger" /> : null}
      {rows.length === 0 ? <Text variant="sm">{t("teacherCredential.noneRead")}</Text> : null}
      {rows.map((r) => (
        <View key={r.id} style={{ gap: th.space[1], paddingTop: th.space[2] }}>
          <Entry r={r} onFailed={setFailed} />
        </View>
      ))}
      {all.length > rows.length ? <Text variant="sm" tone="muted">{t("teacherCredential.closedTitle", { n: all.length - rows.length })}</Text> : null}
    </Card>
  );
}

function Entry({ r, onFailed }: { r: TeacherCredentialView; onFailed: (text: string | null) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const day = (key: string) => formatDateKey(key, locale);
  const standing =
    r.state === "PROPOSED" ? t("teacherCredential.stateProposed", { date: r.proposalSentOn ? day(r.proposalSentOn) : "" })
    : r.validUntil === null ? t("teacherCredential.stateNoEnd")
    : t(r.state === "LAPSED" ? "teacherCredential.stateLapsed" : "teacherCredential.stateUntil", { date: day(r.validUntil) });
  const facts = [
    r.approvalType ? t(`teacherCredential.type.${r.approvalType}`) : null,
    r.number ? t("teacherCredential.numberLine", { number: r.number }) : null,
    r.issuedOn ? t(r.kind === "COUNCIL_REGISTRATION" ? "teacherCredential.council.issuedLine" : "teacherCredential.issuedLine", { date: day(r.issuedOn) }) : null,
    r.portalJoinedOn ? t("teacherCredential.joinedLine", { date: day(r.portalJoinedOn) }) : null,
  ].filter(Boolean);
  const { fileId } = r;
  const open = t(r.kind === "COUNCIL_REGISTRATION" ? "teacherCredential.council.openLetter" : r.kind === "AICTE_FACULTY_ID" ? "teacherCredential.aicte.openLetter" : "teacherCredential.openLetter");
  return (
    <>
      <Text bold>{[t(`teacherCredential.kind.${r.kind}`), r.kind === "AICTE_FACULTY_ID" ? null : r.body, r.subject].filter(Boolean).join(", ")}</Text>
      {facts.length ? <Text variant="sm" tone="muted">{facts.join(" · ")}</Text> : null}
      <Pill label={standing} tone={r.replaced ? "muted" : TONE[r.state]} />
      {r.replaced ? <Text variant="sm" tone="muted">{t("teacherCredential.replaced")}</Text> : null}
      {fileId ? <Button label={open} accessibilityLabel={`${open}: ${r.body}`} variant="secondary" onPress={() => void openFile(fileId, t("common.tryAgain")).then(onFailed)} /> : null}
    </>
  );
}

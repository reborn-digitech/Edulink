import { useQuery } from "@tanstack/react-query";
import { courseHoursSchema, type CourseHoursRow } from "@edulink/contracts";
import { Card, Failed, Row, Text } from "@/components";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/query";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { lectureKindLabel } from "./words";

/** Hours held against hours prescribed (ACAD-05): one course for its teacher (`offeringId`), or the courses of the head's departments that will fall short. Nothing where no hours are prescribed. */
export function CourseHoursCard({ offeringId, termId }: { offeringId?: string; termId?: string }) {
  const t = useT();
  const session = useSession();
  const streams = session.status === "signed-in" ? (session.me.streams ?? []) : [];
  const query = offeringId ? `offeringId=${offeringId}` : `shortOnly=1${termId ? `&termId=${termId}` : ""}`;
  const hours = useQuery({ queryKey: ["academics", "hours", query], queryFn: async () => courseHoursSchema.parse(unwrap(await api().get(`/api/v1/academics/hours?${query}`))) });
  // The page around it says that it is loading.
  if (hours.isPending) return null;
  if (hours.isError) return <Failed message={hours.error.message} onRetry={() => void hours.refetch()} />;
  if (!hours.data.rows.length) return null;
  const line = (p: CourseHoursRow["parts"][number]) =>
    [
      t("academics.hoursLine", { kind: [lectureKindLabel(p.kind, t, streams), p.batchName ? t("streamRecords.batchN", { name: p.batchName }) : null].filter(Boolean).join(", "), held: p.held, prescribed: p.prescribed, toCome: p.toCome }),
      p.short > 0 ? t("academics.hoursMissing", { n: p.short }) : null,
    ].filter(Boolean).join(" · ");
  return (
    <Card title={t(offeringId ? "academics.hoursTitle" : "academics.hoursShortTitle")}>
      {hours.data.rows.map((r) =>
        offeringId ? (
          r.parts.map((p) => <Text key={p.kind} variant="sm" tone={p.short > 0 ? "warn" : undefined}>{line(p)}</Text>)
        ) : (
          <Row key={r.offeringId} title={`${r.courseCode} · ${r.courseName}`} caption={[r.divisionName, r.facultyName, ...r.parts.filter((p) => p.short > 0).map(line)].filter(Boolean).join(" · ")} />
        ),
      )}
      <Text variant="sm" tone="muted">{t("academics.hoursBody")}</Text>
    </Card>
  );
}

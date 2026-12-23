import type { AttendAgain } from "@edulink/contracts";
import { Card, Row, Text } from "@/components";
import { formatDate } from "@/lib/dates";
import { useT } from "@/lib/i18n";

const STATE_KEY = { NOT_TAUGHT: "academics.againNotTaught", TAUGHT: "academics.againTaught", REGISTERED: "academics.againRegistered" } as const;

/** What a student must attend again, on their exams and on their course registration alike, as the web has it. Nothing where there is nothing. */
export function AttendAgainCard({ items }: { items: AttendAgain[] | undefined }) {
  const t = useT();
  if (!items?.length) return null;
  return (
    <Card title={t("academics.againTitle")}>
      <Text variant="sm" tone="muted">{t("academics.againBody")}</Text>
      {items.map((a) => (
        <Row
          key={a.courseId}
          title={t("academics.againLine", { code: a.courseCode, name: a.courseName, term: a.barredTerm, percent: a.percent ?? "—", threshold: a.threshold ?? "—" })}
          caption={[t("examCell.lastDay", { date: formatDate(a.lastDay) }), a.thisTerm ? t(STATE_KEY[a.thisTerm]) : null].filter(Boolean).join(" · ")}
        />
      ))}
    </Card>
  );
}

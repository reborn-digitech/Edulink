import type { AttendAgain } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type { Translate } from "@/lib/i18n/dictionary";
import { isoToDisplayDate } from "@/lib/dates";

const STATE_KEY = { NOT_TAUGHT: "academics.againNotTaught", TAUGHT: "academics.againTaught", REGISTERED: "academics.againRegistered" } as const;

/** The bar's figure and term, and the last day the subject may be sat. */
export const againText = (t: Translate, a: AttendAgain) => `${t("academics.againLine", { code: a.courseCode, name: a.courseName, term: a.barredTerm, percent: a.percent ?? "—", threshold: a.threshold ?? "—" })} · ${t("examCell.lastDay", { date: isoToDisplayDate(a.lastDay) })}`;

/** What a student must attend again, on their exams page and on their course registration alike. Nothing where there is nothing. */
export function AttendAgainCard({ t, items }: { t: Translate; items: AttendAgain[] | undefined }) {
  if (!items?.length) return null;
  return (
    <Card>
      <CardHeader title={t("academics.againTitle")} description={t("academics.againBody")} />
      <CardBody>
        <ul className="space-y-2 text-sm">
          {items.map((a) => (
            <li key={a.courseId}>
              {againText(t, a)}
              {a.thisTerm ? <span className="block text-fg-muted">{t(STATE_KEY[a.thisTerm])}</span> : null}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

import { IdentificationBadgeIcon } from "@phosphor-icons/react/ssr";
import type { CollegeNumbers } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { UniversityEarlier } from "@/components/university-earlier";
import { formatDateKey } from "@/lib/dates";
import type { TranslationKey } from "@/lib/i18n/dictionary";

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

/** A college student's numbers, registration with the university and second programme, read and not written: the student's own page, and the head's. */
export function CollegeNumbersCard({ numbers, t, locale }: { numbers: CollegeNumbers; t: T; locale: string }) {
  const u = numbers.university;
  const other = numbers.otherProgramme;
  const day = (key: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, locale);
  const none = t("collegeOffice.numbersNotOnRecord");
  const lines: [string, string][] = [
    [t("collegeOffice.prn"), numbers.prn ?? none],
    [t("collegeOffice.apaar"), numbers.apaarId ?? none],
    [t("collegeOffice.abc"), numbers.abcId ?? none],
    [t("collegeOffice.uniTitle"), t(`collegeOffice.uniState${u.state}` as TranslationKey)],
    ...(u.sentOn ? ([[t("collegeOffice.uniSentOn"), [day(u.sentOn), u.reference].filter(Boolean).join(", ")]] as [string, string][]) : []),
    // Beside an objection made after it the decision is named: "Answered on" alone reads as the answer to the objection.
    ...(u.result && u.resultOn ? ([u.result === u.state ? [t("collegeOffice.uniResultOn"), day(u.resultOn)] : [t("collegeOffice.uniResult"), `${t(`collegeOffice.uniState${u.result}` as TranslationKey)}, ${day(u.resultOn)}`]] as [string, string][]) : []),
    ...(other ? ([[t("collegeOffice.otherTitle"), [other.name, other.institution, t(`collegeOffice.otherMode${other.mode}` as TranslationKey)].join(", ")], [t("collegeOffice.otherHours"), other.hoursClearOn ? t("collegeOffice.otherHoursSeen", { date: day(other.hoursClearOn) }) : t("collegeOffice.otherHoursNotSeen")]] as [string, string][]) : []),
  ];
  return (
    <Card id="numbers" data-testid="college-numbers">
      <CardHeader icon={<IdentificationBadgeIcon weight="duotone" className="size-5" />} title={t("collegeOffice.numbersCardTitle")} description={t("collegeOffice.numbersCardBody")} />
      <CardBody className="space-y-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          {lines.map(([label, value]) => (
            <div key={label}>
              <dt className="text-fg-muted">{label}</dt>
              <dd className="font-medium text-fg">{value}</dd>
            </div>
          ))}
        </dl>
        {u.objections.length ? (
          <div className="text-sm">
            <h3 className="font-medium text-fg">{t("collegeOffice.uniObjections")}</h3>
            <ul className="divide-y divide-border">
              {u.objections.map((o, i) => (
                <li key={i} className="space-y-1 py-2">
                  <p>{`${day(o.on)}: ${o.text}`}</p>
                  <p className="text-fg-muted">{o.repliedOn ? `${t("collegeOffice.uniReply")}, ${day(o.repliedOn)}: ${o.reply}` : t("collegeOffice.uniNotAnswered")}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <UniversityEarlier university={u} t={t} locale={locale} />
      </CardBody>
    </Card>
  );
}

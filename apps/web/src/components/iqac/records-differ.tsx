import Link from "next/link";
import type { MissingLine } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import type { Translate } from "@/lib/i18n/dictionary";

/** The teachers whose two records differ, before a return is made from one of them: a line each, opening the record. */
export function RecordsDiffer({ t, lines }: { t: Translate; lines: readonly MissingLine[] }) {
  if (!lines.length) return null;
  return (
    <Card data-testid="records-differ">
      <CardHeader title={t("iqac.recordsDifferTitle")} description={t("iqac.recordsDifferIntro")} />
      <CardBody>
        <ul className="list-inside list-disc space-y-1 text-sm">
          {lines.map((l) => (
            <li key={l.href ?? l.text}>{l.href ? <Link href={l.href} className="text-accent-strong underline underline-offset-2">{l.text}</Link> : l.text}</li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

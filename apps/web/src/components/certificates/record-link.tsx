import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { Translate } from "@/lib/i18n/dictionary";

/** From the family's certificates to the record they are drawn from: with a college, the national numbers and the university's answer are read there. */
export function RecordLink({ t, href }: { t: Translate; href: string }) {
  return (
    <Button asChild variant="secondary" size="sm">
      <Link href={href}>{t("pupilRecord.title")}</Link>
    </Button>
  );
}

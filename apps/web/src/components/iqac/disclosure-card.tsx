import Link from "next/link";
import { GlobeIcon } from "@phosphor-icons/react/ssr";
import type { DisclosureGoesOut } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { CheckboxField } from "@/components/ui/field";
import { dateKeyInZone } from "@/lib/dates";
import { DisclosedCommittees, DisclosedLetters } from "@/components/iqac/disclosed";
import { day } from "@/components/iqac/parts";
import { disclosureAction } from "@/app/(app)/iqac/actions";

/**
 * The public disclosure page's card. `applies`: the college's streams bring the disclosure (5 Oct 2026); a page
 * published before they stopped bringing it keeps its card, with the take-down only (TA-265). Before the button stand the
 * letters and the names that a publishing would put in public.
 */
export function DisclosureCard({ t, locale, zone, disclosure, applies, canEdit }: { t: Translate; locale: string; zone: string; disclosure: { publishedAt: string | null; url: string; finance?: boolean; goesOut?: DisclosureGoesOut }; applies: boolean; canEdit: boolean }) {
  return (
    <Card>
      <CardHeader icon={<GlobeIcon weight="duotone" className="size-5" />} title={t("iqac.disclosureTitle")} description={t("iqac.disclosureIntro")} />
      <CardBody className="flex flex-wrap items-center gap-3 text-sm">
        <span>{disclosure.publishedAt ? t("iqac.disclosurePublished", { date: day(dateKeyInZone(new Date(disclosure.publishedAt), zone), locale), url: disclosure.url }) : t("iqac.disclosureOff")}</span>
        {disclosure.finance ? <span>{t("iqac.disclosureFinanceShown")}</span> : null}
        {disclosure.publishedAt ? (
          <Button asChild size="sm" variant="secondary">
            <Link href={disclosure.url}>{t("iqac.view")}</Link>
          </Button>
        ) : null}
        {applies && disclosure.goesOut ? (
          <div className="w-full space-y-3">
            {disclosure.goesOut.behind ? <p className="font-medium">{t("iqac.disclosureBehind")}</p> : null}
            <h3 className="font-semibold">{t("iqac.disclosureGoesOut")}</h3>
            <p className="text-fg-muted">{t("iqac.disclosureGoesOutHint")}</p>
            <h4 className="font-medium">{t("iqac.publicLettersTitle")}</h4>
            {disclosure.goesOut.letters.length === 0 ? (
              <p className="text-fg-muted">{t("iqac.disclosureNoLetters")}</p>
            ) : (
              <DisclosedLetters t={t} locale={locale} letters={disclosure.goesOut.letters} found={disclosure.goesOut.lettersFound} paper={(l) => (l.fileId ? `/api/files/${l.fileId}` : null)} />
            )}
            <h4 className="font-medium">{t("iqac.publicCommitteesTitle")}</h4>
            <DisclosedCommittees t={t} committees={disclosure.goesOut.committees} />
          </div>
        ) : null}
        {canEdit ? (
          <>
            {applies ? (
              <ActionForm action={disclosureAction} className="w-full space-y-3">
                <input type="hidden" name="back" value="/iqac" />
                <input type="hidden" name="publish" value="1" />
                {/* Never ticked beforehand, also where the page now up shows the totals: a person says yes each time. */}
                <CheckboxField name="finance" value="1" label={t("iqac.disclosureFinance")} description={t("iqac.disclosureFinanceHint")} />
                <Button type="submit" size="sm">
                  {t("iqac.publishButton")}
                </Button>
              </ActionForm>
            ) : null}
            {disclosure.publishedAt ? (
              <ActionForm action={disclosureAction}>
                <input type="hidden" name="back" value="/iqac" />
                <input type="hidden" name="publish" value="0" />
                <Button type="submit" size="sm" variant="ghost">
                  {t("iqac.unpublishButton")}
                </Button>
              </ActionForm>
            ) : null}
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}

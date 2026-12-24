"use client";

import { useState, useTransition } from "react";
import { BuildingsIcon } from "@phosphor-icons/react";
import { FREE_MONTHS, SUBSCRIPTION_PRICE_CHIPS_PAISE } from "@edulink/contracts";
import { formatPaise, parsePercentBps, parseRupees } from "@edulink/i18n";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { TextField } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useRouter } from "@/lib/navigation";
import { useLocale, useT } from "@/lib/i18n";
import { offerAction } from "../actions";
import { Said } from "../sheet";

/** Our offer as the form holds it: the subscription's price and discount, and the free months. */
type OfferValues = { subscription: { pricePaise: number; discountBps: number }; freeMonths: number };

const rupees = (paise: number) => String(Math.round(paise / 100));
const percent = (bps: number) => (bps % 100 === 0 ? String(bps / 100) : (bps / 100).toFixed(2));

/** The fields as the form shows an offer: whole rupees and a percent, and the free months. */
function fieldsOf(values: OfferValues) {
  return {
    subPrice: rupees(values.subscription.pricePaise),
    subDiscount: percent(values.subscription.discountBps),
    freeMonths: values.freeMonths,
  };
}
type Fields = ReturnType<typeof fieldsOf>;

/** The fields once our prices have moved under the form: each takes the new value unless the operator changed it. */
function carried(form: Fields, filled: Fields, fresh: Fields): Fields {
  const pick = <K extends keyof Fields>(key: K): Fields[K] => (form[key] === filled[key] ? fresh[key] : form[key]);
  return {
    subPrice: pick("subPrice"),
    subDiscount: pick("subDiscount"),
    freeMonths: pick("freeMonths"),
  };
}

/**
 * THE PRICES TAB'S FORM (§2.2): our price and our discount for the subscription (whole rupees, ₹1 to ₹10,000; 0 to 100 %), and
 * the free months for a new school. Review change asks the server what the change does (rule 9: who moves
 * and to what, who does not, the year at last count, who is told, that nothing is charged) and shows its sentence; the save
 * carries a reason and our offer as read, so a change made meanwhile is refused by name. Put back fills the form with the
 * prices from before a recent change, to be reviewed and saved like any change.
 */
export function PricesForm({
  offer,
  updatedAt,
  starting,
  recent,
  lines,
}: {
  offer: OfferValues;
  updatedAt: string | null;
  starting: boolean;
  recent: { key: string; date: string; reason: string; before: OfferValues }[];
  lines: { colleges: string };
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState(() => fieldsOf(offer));
  const [reason, setReason] = useState("");
  const [sentence, setSentence] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Our prices as the form was filled from them. Whenever the page is drawn again with prices saved since (after a
  // refusal because they were changed meanwhile, after this form's own save, or on any other drawing), a field that
  // still holds what it was filled with takes the new value and a field that holds anything else keeps it; the
  // sentence goes, so that Save waits for a new Review, as review and save already take it away at such a refusal;
  // and the note of a Put back goes too. The refusal's sentence and the reason typed are left as they are. Adjusted
  // during render rather than in an effect, so the old values never paint.
  const [filled, setFilled] = useState(() => ({ updatedAt, fields: fieldsOf(offer) }));
  if (updatedAt !== filled.updatedAt) {
    const fresh = fieldsOf(offer);
    setFilled({ updatedAt, fields: fresh });
    setForm(carried(form, filled.fields, fresh));
    setSentence(null);
    setNote(null);
  }

  const edit = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setSentence(null);
  };

  /** The body, or null with the figures' rule when a figure is not one (whole rupees; a percent with at most two decimals). */
  function body(preview: boolean) {
    const subPrice = parseRupees(form.subPrice);
    const subDiscount = parsePercentBps(form.subDiscount || "0");
    if (subPrice === null || subDiscount === null) return null;
    return {
      subscription: { pricePaise: subPrice, discountBps: subDiscount },
      freeMonths: form.freeMonths,
      reason: reason.trim() || "-",
      expect: { updatedAt },
      preview,
    };
  }

  function review() {
    setError(null);
    const b = body(true);
    if (!b) return setError(t("subs.invalid"));
    startTransition(async () => {
      const said = await offerAction(b);
      if (!said.ok) {
        setError(said.error);
        if (said.stale) {
          setSentence(null);
          router.refresh();
        }
        return;
      }
      setSentence(said.sentence);
    });
  }

  function save() {
    setError(null);
    const b = body(false);
    if (!b) return setError(t("subs.invalid"));
    if (!sentence) return setError(t("subs.reviewFirst"));
    if (!reason.trim()) return setError(t("root.subscriptionReasonRequired"));
    startTransition(async () => {
      const said = await offerAction({ ...b, reason: reason.trim() });
      if (!said.ok) {
        setError(said.error);
        if (said.stale) {
          setSentence(null);
          router.refresh();
        }
        return;
      }
      toast({ tone: "ok", title: said.sentence });
      setSentence(null);
      setReason("");
      setNote(null);
      router.refresh();
    });
  }

  function putBack(before: OfferValues) {
    setForm(fieldsOf(before));
    setSentence(null);
    setNote(t("subs.putBackDone"));
  }

  const money = (paise: number) => formatPaise(paise, locale);
  const chipRow = (chips: readonly number[], value: string, set: (v: string) => void) => (
    <div className="flex flex-wrap gap-2">
      {chips.map((paise) => {
        const on = parseRupees(value) === paise;
        return (
          <Chip key={paise} pressed={on} onClick={() => set(rupees(paise))}>
            {money(paise)}
          </Chip>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4" data-testid="prices-form">
      {starting && <p className="text-sm text-fg-muted">{t("subs.startingNote")}</p>}
      <Card>
        <CardHeader icon={<BuildingsIcon weight="duotone" className="size-5" />} title={t("subs.numbered", { n: 1, name: t("subs.partSubscription") })} description={t("subs.part1Sub")} />
        <CardBody className="space-y-3">
          <TextField label={t("subs.aStudentAYear")} inputMode="numeric" value={form.subPrice} onChange={(e) => edit({ subPrice: e.target.value })} data-testid="offer-sub-price" />
          {chipRow(SUBSCRIPTION_PRICE_CHIPS_PAISE, form.subPrice, (v) => edit({ subPrice: v }))}
          <TextField label={t("subs.discountForAll")} inputMode="decimal" value={form.subDiscount} onChange={(e) => edit({ subDiscount: e.target.value })} data-testid="offer-sub-discount" />
          <p className="text-xs text-fg-muted">{t("subs.onePrice")}</p>
          <p className="text-xs text-fg-muted">{lines.colleges}</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("subs.numbered", { n: 2, name: t("subs.part3Title") })} description={t("subs.freeMonthsLabel")} />
        <CardBody>
          <div className="flex flex-wrap gap-2">
            {FREE_MONTHS.map((m) => (
              <Chip key={m} pressed={form.freeMonths === m} onClick={() => edit({ freeMonths: m })}>
                {String(m)}
              </Chip>
            ))}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="space-y-3">
          {note && <p className="text-sm text-fg-muted">{note}</p>}
          <Said sentence={sentence} />
          <TextField label={t("subs.reason")} hint={t("subs.reasonYourLog")} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} data-testid="offer-reason" />
          {error && (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" loading={pending} onClick={review} data-testid="offer-review">
              {t("subs.reviewChange")}
            </Button>
            <Button type="button" loading={pending} disabled={!sentence} onClick={save} data-testid="offer-save">
              {t("common.save")}
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("subs.recentTitle")} />
        <CardBody>
          {recent.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("subs.recentNone")}</p>
          ) : (
            <ul className="space-y-2">
              {recent.map((r) => (
                <li key={r.key} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-fg">{t("subs.recentItem", { date: r.date, reason: r.reason })}</span>
                  <Button type="button" size="sm" variant="ghost" onClick={() => putBack(r.before)}>
                    {t("subs.putBack")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

import type { ExamSessionView } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { fieldClass } from "@/components/ui/field-class";
import { seatNumbersAction } from "@/app/(app)/exam-cell/actions";
import type { Translate } from "@/lib/i18n/dictionary";
import { Hidden, Labelled } from "./parts";

/** An affiliated college's box for the seat numbers its university gives, once there are hall tickets to put them on. */
export function SeatNumbersCard({ t, session, back }: { t: Translate; session: Pick<ExamSessionView, "id" | "autonomous" | "status" | "canWrite" | "forms">; back: string }) {
  const tickets = session.forms.flatMap((f) => f.hallTicket ?? []);
  if (session.autonomous || !session.canWrite || session.status === "CLOSED" || tickets.length === 0) return null;
  return (
    <Card id="seat-numbers">
      <CardHeader title={t("examCell.seatNosTitle")} description={t("examCell.seatNosHint")} />
      <CardBody className="space-y-3">
        <p className="text-sm">{t("examCell.seatNosCount", { count: tickets.filter((x) => x.universitySeatNo).length, tickets: tickets.length })}</p>
        <ActionForm action={seatNumbersAction} className="space-y-3">
          <Hidden fields={{ sessionId: session.id, back }} />
          <Labelled label={t("examCell.seatNosLabel")}>
            <textarea name="text" required rows={5} placeholder="PRN,SEAT_NO" className={fieldClass("font-mono text-xs")} />
          </Labelled>
          <Button type="submit" variant="secondary">
            {t("examCell.seatNosSave")}
          </Button>
        </ActionForm>
      </CardBody>
    </Card>
  );
}
